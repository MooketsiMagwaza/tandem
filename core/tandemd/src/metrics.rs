use crate::now;
use proto::{Battery, Stats};
use serde_json::{Value, json};
use std::{collections::BTreeMap, fs, path::Path, time::Instant};

pub fn read(path: impl AsRef<Path>) -> Option<String> {
    Some(fs::read_to_string(path).ok()?.trim().to_owned())
}
fn number(path: impl AsRef<Path>) -> Option<f64> {
    read(path)?.parse::<f64>().ok().filter(|n| n.is_finite())
}
fn entries(path: impl AsRef<Path>) -> impl Iterator<Item = std::path::PathBuf> {
    fs::read_dir(path)
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.path())
}
pub fn kb(input: &str, key: &str) -> Option<u64> {
    input
        .lines()
        .find_map(|l| l.strip_prefix(key))?
        .split_whitespace()
        .next()?
        .parse::<u64>()
        .ok()?
        .checked_mul(1024)
}
type Cpu = (u64, u64);
pub fn ticks(line: &str) -> Option<Cpu> {
    let fields = line
        .split_whitespace()
        .skip(1)
        .take(8)
        .map(str::parse::<u64>)
        .collect::<Result<Vec<_>, _>>()
        .ok()?;
    let total = fields.iter().try_fold(0u64, |x, &y| x.checked_add(y))?;
    Some((total, fields.get(3)?.checked_add(*fields.get(4)?)?))
}
pub fn share(part: u64, total: u64) -> Option<f64> {
    (total > 0).then(|| (100. * part as f64 / total as f64).min(100.))
}
fn load(new: Cpu, old: Cpu) -> Option<f64> {
    let dt = new.0.checked_sub(old.0)?;
    share(dt.checked_sub(new.1.saturating_sub(old.1))?, dt)
}
fn battery(root: &Path) -> Option<Battery> {
    let dir = entries(root).find(|d| {
        read(d.join("type")).as_deref() == Some("Battery")
            && read(d.join("present")).as_deref() != Some("0")
    })?;
    let get = |k: &str| number(dir.join(k)).filter(|v| *v >= 0.);
    let state = match read(dir.join("status")).as_deref() {
        Some("Charging") => Some("charging"),
        Some("Discharging") => Some("discharging"),
        Some("Full") => Some("full"),
        Some("Not charging") => Some("idle"),
        _ => None,
    };
    let voltage = get("voltage_now").filter(|v| *v > 0.).map(|v| v / 1e6);
    let energy = |suffix: &str| {
        get(&format!("energy_{suffix}"))
            .or_else(|| Some(get(&format!("charge_{suffix}"))? * voltage?))
    };
    let current = energy("now");
    let full = energy("full").filter(|v| *v > 0.);
    let power = get("power_now").or_else(|| Some(get("current_now")? * voltage?));
    let level = get("capacity")
        .or_else(|| Some(100. * current? / full?))
        // A full battery may hold a little more than its rated charge, and some then give no number at all.
        .map(|v| v.min(100.))
        .or_else(|| (state == Some("full")).then_some(100.));
    let remaining = match state {
        Some("charging") => full.zip(current).map(|(f, c)| f - c),
        Some("discharging") => current,
        _ => None,
    };
    let minutes = remaining
        .zip(power)
        .filter(|(r, p)| *p > 0. && *r >= 0.)
        .map(|(r, p)| (60. * r / p).round() as u64);
    Some(Battery {
        level,
        state: state.map(String::from),
        watts: power.map(|p| p / 1e6),
        minutes,
    })
}
fn temperature(root: &Path) -> Option<f64> {
    let mut fallback = None;
    for d in entries(root) {
        let name = read(d.join("name"));
        for p in entries(&d) {
            let Some(stem) = p
                .file_stem()
                .and_then(|s| s.to_str())
                .and_then(|s| s.strip_suffix("_input"))
                .filter(|s| s.starts_with("temp"))
            else {
                continue;
            };
            let Some(t) = number(&p)
                .map(|t| t / 1000.)
                .filter(|v| (-50.0..150.).contains(v))
            else {
                continue;
            };
            match read(d.join(format!("{stem}_label"))).as_deref() {
                Some("Package id 0" | "Tdie" | "CPU Package") => return Some(t),
                Some("Tctl") if name.as_deref() == Some("k10temp") => fallback = Some(t),
                _ => (),
            }
        }
    }
    fallback
}
fn network(root: &Path) -> Option<(u64, u64)> {
    entries(root)
        .filter(|d| d.join("device").exists())
        .filter_map(|d| {
            let bytes = |k: &str| read(d.join("statistics").join(k))?.parse::<u64>().ok();
            Some((bytes("rx_bytes")?, bytes("tx_bytes")?))
        })
        .reduce(|a, b| (a.0 + b.0, a.1 + b.1))
}
#[derive(Default)]
pub struct Monitor {
    previous: BTreeMap<String, Cpu>,
    net: Option<((u64, u64), Instant)>,
}
impl Monitor {
    pub fn sample(&mut self, proc: &Path, sys: &Path) -> Stats {
        let mut s = Stats {
            at: now(),
            ..Stats::default()
        };
        let mut next = BTreeMap::new();
        for line in read(proc.join("stat"))
            .unwrap_or_default()
            .lines()
            .take_while(|l| l.starts_with("cpu"))
        {
            let key = line.split_whitespace().next().unwrap();
            let value = ticks(line).and_then(|t| {
                next.insert(key.to_string(), t);
                load(t, *self.previous.get(key)?)
            });
            if key == "cpu" {
                s.cpu = value
            } else {
                s.cores.push(value)
            }
        }
        self.previous = next;
        let mem = read(proc.join("meminfo")).unwrap_or_default();
        let field = |key| kb(&mem, key);
        s.mem_total = field("MemTotal:");
        s.mem_used = s
            .mem_total
            .and_then(|n| n.checked_sub(field("MemAvailable:")?));
        s.swap_total = field("SwapTotal:");
        s.swap_used = s
            .swap_total
            .and_then(|n| n.checked_sub(field("SwapFree:")?));
        s.uptime_s = read(proc.join("uptime")).and_then(|v| v.split('.').next()?.parse().ok());
        s.temp = temperature(&sys.join("class/hwmon")).or_else(|| {
            entries(sys.join("class/thermal")).find_map(|d| {
                if !matches!(
                    read(d.join("type")).as_deref(),
                    Some("x86_pkg_temp" | "cpu-thermal")
                ) {
                    return None;
                }
                Some(number(d.join("temp"))? / 1000.)
            })
        });
        s.battery = battery(&sys.join("class/power_supply"));
        if let Ok(d) = rustix::fs::statvfs("/") {
            s.disk_total = d.f_blocks.checked_mul(d.f_frsize);
            s.disk_used = Some((d.f_blocks - d.f_bfree) * d.f_frsize);
        }
        let net = network(&sys.join("class/net"));
        if let (Some((a, b)), Some(((c, d), last))) = (net, self.net) {
            let rate = |v: u64, old| {
                Some((v.checked_sub(old)? as f64 / last.elapsed().as_secs_f64()).round() as u64)
            };
            s.net_down = rate(a, c);
            s.net_up = rate(b, d);
        }
        self.net = net.map(|v| (v, Instant::now()));
        s
    }
}
pub fn hostname() -> Option<String> {
    read("/proc/sys/kernel/hostname")
}
pub fn laptop(s: &Stats) -> Value {
    let os = read("/etc/os-release").and_then(|x| {
        Some(
            x.lines()
                .find_map(|l| l.strip_prefix("PRETTY_NAME="))?
                .trim_matches('"')
                .to_owned(),
        )
    });
    let cpu = read("/proc/cpuinfo").and_then(|x| {
        Some(
            x.lines()
                .find(|l| l.starts_with("model name"))?
                .split_once(':')?
                .1
                .trim()
                .to_string(),
        )
    });
    json!({"name":hostname(),"version":env!("CARGO_PKG_VERSION"),"os":os,"kernel":read("/proc/sys/kernel/osrelease"),"cpu":cpu,"threads":(!s.cores.is_empty()).then_some(s.cores.len()),"mem_total":s.mem_total,"disk_total":s.disk_total})
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn fixtures() {
        let root = tempfile::tempdir().unwrap();
        let dir = root.path();
        let put = |path: &str, v: &str| {
            let p = dir.join(path);
            fs::create_dir_all(p.parent().unwrap()).unwrap();
            fs::write(p, v).unwrap()
        };
        put(
            "meminfo",
            "MemTotal: 16 kB\nMemAvailable: 6 kB\nSwapTotal: 4 kB\nSwapFree: 3 kB",
        );
        put("stat", "cpu 10 0 0 10 0 0 0 0 1 0\ncpu0 10 0 0 10 0 0 0 0");
        put("uptime", "13.44 40.11");
        put("class/hwmon/a/temp1_input", "54700");
        put("class/hwmon/a/temp1_label", "Package id 0");
        for (k, v) in [
            ("type", "Battery"),
            ("status", "Charging"),
            ("charge_now", "2000000"),
            ("charge_full", "5000000"),
            ("voltage_now", "12000000"),
            ("current_now", "1500000"),
        ] {
            put(&format!("class/power_supply/b/{k}"), v)
        }
        let mut m = Monitor::default();
        let a = m.sample(dir, dir);
        assert_eq!(a.cpu, None);
        assert_eq!(a.temp, Some(54.7));
        assert_eq!(a.uptime_s, Some(13));
        assert_eq!(a.mem_used, Some(10240));
        assert_eq!(a.swap_used, Some(1024));
        let b = a.battery.unwrap();
        assert_eq!(b.level, Some(40.));
        assert_eq!(b.minutes, Some(120));
        assert_eq!(b.watts, Some(18.));
        put("stat", "cpu 15 0 0 25 0 0 0 0 5 0\ncpu0 15 0 0 25 0 0 0 0");
        put("class/power_supply/b/current_now", "0");
        let s = m.sample(dir, dir);
        assert_eq!(s.cpu, Some(25.));
        assert_eq!(s.cores, [Some(25.)]);
        assert!(s.battery.unwrap().minutes.is_none());
        put("class/power_supply/b/status", "Full");
        put("class/power_supply/b/capacity", "104");
        let level = |m: &mut Monitor| m.sample(dir, dir).battery.unwrap().level;
        assert_eq!(level(&mut m), Some(100.));
        for k in ["capacity", "charge_now"] {
            fs::remove_file(dir.join(format!("class/power_supply/b/{k}"))).unwrap()
        }
        assert_eq!(level(&mut m), Some(100.));
        put("class/power_supply/b/status", "Discharging");
        assert_eq!(level(&mut m), None);
        assert_eq!(ticks("cpu foo"), None);
        assert_eq!(kb("", "MemTotal:"), None);
    }
}
