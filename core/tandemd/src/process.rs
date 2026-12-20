use crate::metrics::{kb, read, share};
use proto::Process;
use std::{
    collections::{BTreeMap, BTreeSet, HashMap},
    fs,
    path::Path,
};

fn app(comm: &str, args: &[u8]) -> String {
    let mut argv = args
        .split(|b| *b == 0)
        .map(|s| std::str::from_utf8(s).unwrap_or(""));
    // Browsers rewrite their helpers' command line into one string, so the program is its first word.
    let first = argv.next().unwrap_or("");
    let exe = first
        .split(" --")
        .next()
        .unwrap_or("")
        .rsplit('/')
        .next()
        .unwrap_or("");
    let helper = first.contains(" --type=")
        || argv
            .clone()
            .any(|a| a == "-contentproc" || a.starts_with("--type="));
    if helper && !exe.is_empty() && !exe.contains(char::is_whitespace) {
        return match exe.trim_end_matches("-bin") {
            "chromium" | "chrome" => "Chromium".into(),
            "firefox" => "Firefox".into(),
            v => v.into(),
        };
    }
    let name = if matches!(exe, "node" | "nodejs" | "bun") {
        // Only skip flags known to consume no following argument.
        let script = argv
            .find(|v| {
                !matches!(
                    *v,
                    "--no-warnings"
                        | "--enable-source-maps"
                        | "--experimental-modules"
                        | "--trace-warnings"
                )
            })
            .unwrap_or("");
        if script.starts_with('-') {
            return "Node".into();
        }
        let base = script.rsplit('/').next().unwrap_or("");
        let tool = if matches!(
            base,
            "cli.js" | "index.js" | "main.js" | "bin.js" | "cli.mjs"
        ) {
            script
                .rsplit('/')
                .skip(1)
                .find(|s| !matches!(*s, "bin" | "dist" | "lib" | "src"))
                .unwrap_or("")
        } else {
            base.trim_end_matches(".js").trim_end_matches(".mjs")
        };
        if matches!(tool, "." | "..")
            || tool.is_empty()
            || tool.len() > 64
            || !tool
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || b"-_.".contains(&c))
        {
            return "Node".into();
        }
        tool
    } else {
        match exe {
            "claude" | "claude-code" | "codex" | "codex-linux-x64" => exe,
            // The kernel keeps 15 letters of a name. The command line has the rest.
            _ if comm.len() == 15 && exe.starts_with(comm) => exe,
            _ => comm,
        }
    };
    if name.contains(['/', ' ', '\n', '\t']) {
        return name
            .split_whitespace()
            .next()
            .unwrap_or("Kernel")
            .rsplit('/')
            .next()
            .unwrap_or("Kernel")
            .into();
    }
    match name {
        "claude" | "claude-code" => "Claude",
        "codex" | "codex-linux-x64" => "Codex",
        "node" | "nodejs" => "Node",
        "chromium" | "chrome" => "Chromium",
        "firefox" | "firefox-bin" => "Firefox",
        v => v,
    }
    .into()
}
fn parse(line: &str) -> Option<(&str, u64, u64)> {
    let (head, tail) = line.rsplit_once(')')?;
    let name = head.split_once('(')?.1;
    let mut f = tail.split_whitespace();
    let ticks = f
        .nth(11)?
        .parse::<u64>()
        .ok()?
        .checked_add(f.next()?.parse().ok()?)?;
    Some((name, ticks, f.nth(6)?.parse().ok()?))
}
#[derive(Default)]
pub struct Table {
    memory: HashMap<(u32, u64), u64>,
    last: Option<std::time::Instant>,
    total: Option<u64>,
    ticks: HashMap<(u32, u64), u64>,
}
impl Table {
    pub fn sample(&mut self, root: &Path) -> Vec<Process> {
        let total =
            read(root.join("stat")).and_then(|s| Some(crate::metrics::ticks(s.lines().next()?)?.0));
        let delta = total.zip(self.total).and_then(|(a, b)| a.checked_sub(b));
        self.total = total;
        let refresh = self.last.is_none_or(|t| t.elapsed().as_secs() >= 60);
        if refresh {
            self.last = Some(std::time::Instant::now());
            self.memory.clear();
        }
        let mut next = HashMap::new();
        let mut groups = BTreeMap::new();
        for dir in fs::read_dir(root).into_iter().flatten().flatten() {
            let Ok(pid) = dir.file_name().to_string_lossy().parse::<u32>() else {
                continue;
            };
            let p = dir.path();
            let Some(stat) = read(p.join("stat")) else {
                continue;
            };
            let Some((comm, time, start)) = parse(&stat) else {
                continue;
            };
            let key = (pid, start);
            next.insert(key, time);
            let args = fs::read(p.join("cmdline")).unwrap_or_default();
            let name = if args.is_empty() && fs::read_link(p.join("exe")).is_err() {
                "Kernel".into()
            } else {
                app(comm, &args)
            };
            let mem = self
                .memory
                .get(&key)
                .copied()
                .or_else(|| {
                    refresh
                        .then(|| read(p.join("smaps_rollup")))
                        .flatten()
                        .and_then(|s| kb(&s, "Pss:"))
                })
                .or_else(|| kb(&read(p.join("status"))?, "VmRSS:"));
            if refresh && let Some(m) = mem {
                self.memory.insert(key, m);
            }
            let cpu = self
                .ticks
                .get(&key)
                .and_then(|old| share(time.checked_sub(*old)?, delta?));
            let g = groups.entry(name.clone()).or_insert_with(|| Process {
                name,
                ..Default::default()
            });
            g.mem = if g.count == 0 {
                mem
            } else {
                g.mem.zip(mem).map(|(a, b)| a + b)
            };
            g.cpu = if g.count == 0 {
                cpu
            } else {
                g.cpu.zip(cpu).map(|(a, b)| (a + b).min(100.))
            };
            g.count += 1;
            let unit = if matches!(g.name.as_str(), "Claude" | "Codex") {
                "session"
            } else {
                "process"
            };
            g.detail = format!(
                "{} {unit}{}",
                g.count,
                if g.count == 1 {
                    ""
                } else if unit == "process" {
                    "es"
                } else {
                    "s"
                }
            );
        }
        self.ticks = next;
        let mut list: Vec<_> = groups.into_values().collect();
        list.sort_by_key(|p| std::cmp::Reverse(p.mem));
        let names: BTreeSet<_> = list
            .iter()
            .filter(|p| p.mem.is_some())
            .take(20)
            .map(|p| p.name.clone())
            .collect();
        list.sort_by(|a, b| b.cpu.partial_cmp(&a.cpu).unwrap());
        let mut rank = 0;
        list.retain(|p| {
            rank += 1;
            (rank <= 20 && p.cpu.is_some()) || names.contains(&p.name)
        });
        list
    }
}
/// What each agent uses, counting everything it started.
#[derive(Default)]
pub struct Trees {
    ticks: HashMap<(u32, u64), u64>,
    total: Option<u64>,
}
impl Trees {
    /// Share of the whole processor since the last call, and memory in bytes, for each of `pids`.
    pub fn sample(
        &mut self,
        root: &Path,
        pids: &[u32],
    ) -> HashMap<u32, (Option<f64>, Option<u64>)> {
        let total =
            read(root.join("stat")).and_then(|s| Some(crate::metrics::ticks(s.lines().next()?)?.0));
        let delta = total.zip(self.total).and_then(|(a, b)| a.checked_sub(b));
        self.total = total;
        let mut parents = HashMap::new();
        let mut stats = HashMap::new();
        for dir in fs::read_dir(root).into_iter().flatten().flatten() {
            let Ok(pid) = dir.file_name().to_string_lossy().parse::<u32>() else {
                continue;
            };
            let Some(stat) = read(dir.path().join("stat")) else {
                continue;
            };
            let parent = stat
                .rsplit_once(')')
                .and_then(|(_, t)| t.split_whitespace().nth(1)?.parse::<u32>().ok());
            if let (Some(parent), Some((_, time, start))) = (parent, parse(&stat)) {
                parents.insert(pid, parent);
                stats.insert(pid, ((pid, start), time));
            }
        }
        // The nearest agent above a process owns it, so an agent inside another is not counted twice.
        let owner = |mut pid: u32| {
            for _ in 0..64 {
                if pids.contains(&pid) {
                    return Some(pid);
                }
                pid = *parents.get(&pid)?;
            }
            None
        };
        let mut next = HashMap::new();
        let mut found = HashMap::new();
        for (pid, (key, time)) in stats {
            let Some(top) = owner(pid) else { continue };
            next.insert(key, time);
            let dir = root.join(pid.to_string());
            let mem = read(dir.join("smaps_rollup"))
                .and_then(|s| kb(&s, "Pss:"))
                .or_else(|| kb(&read(dir.join("status"))?, "VmRSS:"));
            let used = time.saturating_sub(self.ticks.get(&key).copied().unwrap_or(time));
            let sum = found.entry(top).or_insert((0u64, 0u64));
            sum.0 += used;
            sum.1 += mem.unwrap_or(0);
        }
        self.ticks = next;
        found
            .into_iter()
            .map(|(pid, (used, mem))| {
                (
                    pid,
                    (
                        delta.and_then(|d| share(used, d)),
                        Some(mem).filter(|m| *m > 0),
                    ),
                )
            })
            .collect()
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn privacy() {
        for (args, name) in [
            (
                "node\0/private/node_modules/@anthropic-ai/claude-code/cli.js\0secret",
                "Claude",
            ),
            ("node\0/dir/codex/bin/codex.js\0secret", "Codex"),
            ("node\0-e\0secret", "Node"),
            ("node\0/bin/vite.js\0secret", "vite"),
            ("bash\0claude\0secret", "bash"),
            (
                "/usr/lib/firefox/firefox-bin\0-contentproc\0-secret",
                "Firefox",
            ),
            (
                "/usr/lib/chromium/chromium --type=renderer --secret\0",
                "Chromium",
            ),
            ("/opt/zen/zen-bin\0-contentproc", "zen"),
        ] {
            assert_eq!(app("bash", args.as_bytes()), name)
        }
    }
    #[test]
    fn grouped() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        let mut t = Table::default();
        for i in 1..=2 {
            fs::write(root.join("stat"), format!("cpu  {} 0 0 100 0", i * 100)).unwrap();
            for id in ["1", "2"] {
                let p = root.join(id);
                fs::create_dir_all(&p).unwrap();
                fs::write(
                    p.join("stat"),
                    format!(
                        "{id} (node ) x) S 1 2 3 4 5 6 7 8 9 10 {} 0 1 2 3 4 5 6 44",
                        i * 10
                    ),
                )
                .unwrap();
                fs::write(p.join("cmdline"), "node\0/bin/vite\0secret").unwrap();
                fs::write(p.join("status"), "VmRSS: 5 kB").unwrap();
                if id == "1" {
                    fs::write(p.join("smaps_rollup"), "Pss: 3 kB").unwrap()
                }
            }
            let v = t.sample(root);
            assert_eq!(v.len(), 1);
            assert_eq!(v[0].mem, Some(8192));
            assert!(!serde_json::to_string(&v).unwrap().contains("secret"));
            if i == 2 {
                assert_eq!(v[0].cpu, Some(20.))
            }
        }
    }
    #[test]
    fn agents_with_all_they_started() {
        let root = tempfile::tempdir().unwrap();
        let put = |pid: u32, parent: u32, ticks: u64, kb: u64| {
            let dir = root.path().join(pid.to_string());
            fs::create_dir_all(&dir).unwrap();
            let rest = "0 ".repeat(9);
            fs::write(
                dir.join("stat"),
                format!("{pid} (x) S {parent} {rest}{ticks} 0 0 0 0 0 0 0 7 0"),
            )
            .unwrap();
            fs::write(dir.join("status"), format!("VmRSS: {kb} kB")).unwrap();
        };
        let cpu =
            |n: u64| fs::write(root.path().join("stat"), format!("cpu {n} 0 0 0 0 0 0 0")).unwrap();
        // 10 started 11, which started another agent 12, which started 13; 20 has nothing to do with it
        cpu(1000);
        for (pid, parent) in [(10, 1), (11, 10), (12, 11), (13, 12), (20, 1)] {
            put(pid, parent, 0, 100);
        }
        let mut t = Trees::default();
        let first = t.sample(root.path(), &[10, 12]);
        assert_eq!(first[&10], (None, Some(200 * 1024)));
        cpu(1100);
        put(11, 10, 25, 100);
        put(13, 12, 50, 300);
        let next = t.sample(root.path(), &[10, 12]);
        assert_eq!(next[&10], (Some(25.), Some(200 * 1024)));
        assert_eq!(next[&12], (Some(50.), Some(400 * 1024)));
    }
}
