//! How much Claude has been used. Claude Code tells a status line what share of the plan is gone, so with
//! `tandemd statusline` set up those figures are exact. Without it, tokens are added up from the transcripts.
use crate::transcript::{read_lines, stamp};
use proto::Limit;
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    sync::{LazyLock, Mutex},
};

const HOUR: i64 = 3_600_000;
const DAY: i64 = 24 * HOUR;

#[derive(Default)]
struct Tally {
    /// Identity and how far each transcript has been read.
    files: HashMap<PathBuf, ((u64, u64), u64)>,
    /// One entry per message. A resumed session repeats old messages in a new file, and they count once.
    messages: HashMap<String, (i64, u64)>,
}
static TALLY: LazyLock<Mutex<Tally>> = LazyLock::new(Default::default);

impl Tally {
    fn line(&mut self, raw: &str, now: i64) {
        // Most of a transcript is tool output. Looking for the word first avoids parsing it.
        if !raw.contains("\"usage\"") || !raw.contains("\"assistant\"") {
            return;
        }
        let Ok(row) = serde_json::from_str::<Value>(raw) else {
            return;
        };
        let msg = &row["message"];
        let (Some(id), Some(at)) = (msg["id"].as_str(), stamp(&row)) else {
            return;
        };
        if row["type"] != "assistant" || now - at > DAY {
            return;
        }
        let n = [
            "input_tokens",
            "cache_creation_input_tokens",
            "output_tokens",
        ]
        .iter()
        .filter_map(|k| msg["usage"][*k].as_u64())
        .sum();
        let e = self.messages.entry(id.into()).or_insert((at, 0));
        e.1 = e.1.max(n);
    }
    fn total(&self, now: i64, span: i64) -> u64 {
        self.messages
            .values()
            .filter(|(at, _)| now - at <= span)
            .map(|(_, n)| n)
            .sum()
    }
}
fn recent(dir: &Path, now: i64, depth: u8, out: &mut Vec<PathBuf>) {
    for e in std::fs::read_dir(dir).into_iter().flatten().flatten() {
        let path = e.path();
        let Ok(meta) = e.metadata() else { continue };
        if meta.is_dir() {
            if depth > 0 {
                recent(&path, now, depth - 1, out)
            }
        } else if path.extension().is_some_and(|x| x == "jsonl")
            && meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .is_some_and(|t| now - t.as_millis() as i64 <= DAY)
        {
            out.push(path)
        }
    }
}
fn tokens(bases: &[PathBuf]) -> Vec<Limit> {
    let now = crate::now();
    let mut found = Vec::new();
    for base in bases {
        // Accounts can share one folder through a link; canonical paths keep it from counting twice.
        if let Ok(dir) = base.join("projects").canonicalize() {
            recent(&dir, now, 4, &mut found)
        }
    }
    found.sort();
    found.dedup();
    let Ok(mut t) = TALLY.lock() else {
        return vec![];
    };
    t.files.retain(|p, _| found.contains(p));
    t.messages.retain(|_, (at, _)| now - *at <= DAY);
    for path in found {
        let (file, offset) = t.files.get(&path).copied().unwrap_or_default();
        let mut lines = Vec::new();
        let read = read_lines(&path, file, offset, &mut |l| {
            if l.contains("\"usage\"") {
                lines.push(l.to_owned())
            }
        });
        lines.iter().for_each(|l| t.line(l, now));
        if let Some((file, offset, ..)) = read {
            t.files.insert(path, (file, offset));
        }
    }
    [("Last 5 hours", 5 * HOUR), ("Last 24 hours", DAY)]
        .into_iter()
        .filter_map(|(name, span)| {
            let n = t.total(now, span);
            (n > 0).then(|| Limit {
                tool: "claude".into(),
                name: name.into(),
                used: None,
                tokens: Some(n),
                resets_at: None,
                at: Some(now),
                account: None,
                plan: None,
            })
        })
        .collect()
}
fn file(state: &Path) -> PathBuf {
    state.join("claude-limits.json")
}
/// The newest figures from the status line, one set per account.
fn plan(state: &Path, now: i64) -> Vec<Limit> {
    let Some(all) = std::fs::read(file(state))
        .ok()
        .and_then(|b| serde_json::from_slice::<Value>(&b).ok())
    else {
        return vec![];
    };
    let mut out = Vec::new();
    for (i, limits) in all
        .as_object()
        .into_iter()
        .flat_map(|o| o.values())
        .enumerate()
    {
        for (key, name) in [("five_hour", "5 hours"), ("seven_day", "Week")] {
            let w = &limits[key];
            let resets_at = w["resets_at"].as_i64().map(|s| s * 1000);
            // After a reset the old share means nothing, until Claude Code reports the new one.
            if let Some(used) = w["used_percentage"].as_f64()
                && resets_at.is_some_and(|t| t > now)
            {
                out.push(Limit {
                    tool: "claude".into(),
                    name: name.into(),
                    used: Some(used.clamp(0., 100.)),
                    tokens: None,
                    resets_at,
                    at: limits["at"].as_i64(),
                    account: (i > 0).then(|| format!("Account {}", i + 1)),
                    plan: None,
                })
            }
        }
    }
    out
}
/// Omarchy keeps a record of every plan for its own panel, asked for with each tool's own sign-in. Reading it
/// gives exact figures without Tandem ever touching a password or key. Email addresses in it are left there.
fn omarchy(home: &Path, tool: &str, now: i64) -> Option<(Vec<Limit>, Option<String>)> {
    let state =
        std::env::var_os("XDG_STATE_HOME").map_or_else(|| home.join(".local/state"), PathBuf::from);
    let file = state.join(format!("omarchy/agents/usage/{tool}.json"));
    record(
        &serde_json::from_slice(&std::fs::read(file).ok()?).ok()?,
        tool,
        now,
    )
}
fn record(v: &Value, tool: &str, now: i64) -> Option<(Vec<Limit>, Option<String>)> {
    let accounts = v["accounts"].as_array().filter(|a| a.len() > 1);
    let one = [
        json!({"limits":v["limits"],"fetchedAt":v["limitsFetchedAt"],"plan":v["tierLabel"],"usageStatusText":v["usageStatusText"]}),
    ];
    let mut out = Vec::new();
    let mut note = None;
    for a in accounts.map_or(&one[..], |a| &a[..]) {
        let first = out.len();
        let text = |k: &str| a[k].as_str().filter(|t| !t.is_empty() && !t.contains('@'));
        let at = a["fetchedAt"].as_i64().filter(|t| *t > 0);
        for w in a["limits"].as_array().into_iter().flatten() {
            let label = w["label"].as_str().unwrap_or_default().to_lowercase();
            let name = if label.contains("week") || label.contains("7-day") {
                "Week"
            } else if label.contains("5-hour") || label.contains("5h") {
                "5 hours"
            } else {
                continue;
            };
            // A model can have a week of its own. The plan's comes first.
            if out[first..].iter().any(|l: &Limit| l.name == name) {
                continue;
            }
            let resets_at = w["resetsAt"]
                .as_str()
                .and_then(|t| chrono::DateTime::parse_from_rfc3339(t).ok())
                .map(|t| t.timestamp_millis());
            // Past its reset the old share is wrong, and nobody has said what the new one is.
            let over = resets_at.is_some_and(|t| t <= now);
            out.push(Limit {
                tool: tool.into(),
                name: name.into(),
                used: w["percent"]
                    .as_f64()
                    .filter(|_| !over)
                    .map(|p| (p * 100.).clamp(0., 100.)),
                tokens: None,
                resets_at: resets_at.filter(|_| !over),
                at,
                account: accounts
                    .and(text("label"))
                    .map(|t| t.chars().take(24).collect()),
                plan: text("plan").map(|t| t.chars().take(24).collect()),
            })
        }
        note = note.or_else(|| text("usageStatusText").map(String::from));
    }
    (!out.is_empty()).then_some((out, note))
}
pub fn poll(
    state: &Path,
    home: &Path,
    bases: &[PathBuf],
    codex: Vec<Limit>,
) -> (Vec<Limit>, Value) {
    let now = crate::now();
    let mut all = Vec::new();
    let mut tools = json!({});
    for (tool, own) in [("claude", plan(state, now)), ("codex", codex)] {
        let (mut limits, note) = omarchy(home, tool, now).unwrap_or_default();
        // The tool's own report wins once it is newer, window by window. With several accounts there is no
        // telling whose it is.
        if limits.iter().all(|l| l.account.is_none()) {
            for l in own {
                match limits
                    .iter_mut()
                    .find(|o| o.name == l.name && l.account.is_none())
                {
                    Some(o) if o.at < l.at || o.used.is_none() => {
                        *o = Limit {
                            plan: o.plan.take(),
                            ..l
                        }
                    }
                    Some(_) => (),
                    None => limits.push(l),
                }
            }
        }
        if tool == "claude" && limits.is_empty() {
            limits = tokens(bases)
        }
        let here = !limits.is_empty()
            || crate::system::executable(tool)
            || home.join(format!(".{tool}")).is_dir();
        tools[tool] = json!({"installed":here,"note":note});
        all.extend(limits)
    }
    (all, tools)
}
/// Keeps the plan figures Claude Code hands its status line, and nothing else from it. Returns the line to show.
pub fn statusline(input: &str, state: &Path, account: &str) -> String {
    let v: Value = serde_json::from_str(input).unwrap_or_default();
    let limits = &v["rate_limits"];
    if limits.is_object() {
        let mut all: Value = std::fs::read(file(state))
            .ok()
            .and_then(|b| serde_json::from_slice(&b).ok())
            .filter(Value::is_object)
            .unwrap_or(json!({}));
        let mut kept = json!({"at":crate::now()});
        for k in ["five_hour", "seven_day"] {
            kept[k] = json!({"used_percentage":limits[k]["used_percentage"],"resets_at":limits[k]["resets_at"]});
        }
        let news = ["five_hour", "seven_day"]
            .iter()
            .any(|k| all[account][*k] != kept[*k])
            || crate::now() - all[account]["at"].as_i64().unwrap_or(0) > 60_000;
        if news {
            all[account] = kept;
            // Several sessions write at once. A rename keeps each version whole.
            let tmp = state.join(format!(".claude-limits.{}", std::process::id()));
            if std::fs::create_dir_all(state).is_ok()
                && std::fs::write(&tmp, all.to_string()).is_ok()
            {
                let _ = std::fs::rename(&tmp, file(state));
            }
        }
    }
    let part = |k: &str, name: &str| {
        limits[k]["used_percentage"]
            .as_f64()
            .map(|n| format!("{name} {n:.0}%"))
    };
    [
        v["model"]["display_name"].as_str().map(String::from),
        part("five_hour", "5 h"),
        part("seven_day", "week"),
    ]
    .into_iter()
    .flatten()
    .collect::<Vec<_>>()
    .join(" · ")
}
#[test]
fn counts_once() {
    let mut t = Tally::default();
    let now = crate::now();
    let at = chrono::DateTime::from_timestamp_millis(now - 6 * HOUR)
        .unwrap()
        .to_rfc3339();
    let row = |id: &str, n: u64| {
        json!({"type":"assistant","timestamp":at,"message":{"id":id,"usage":{"input_tokens":n,"output_tokens":5,"cache_read_input_tokens":900}}}).to_string()
    };
    t.line(&row("a", 10), now);
    t.line(&row("a", 20), now);
    t.line(&row("b", 1), now);
    assert_eq!(t.total(now, DAY), 31);
    assert_eq!(t.total(now, 5 * HOUR), 0);
}
#[test]
fn plan_figures() {
    let dir = tempfile::tempdir().unwrap();
    let soon = crate::now() / 1000 + 600;
    let input = json!({"model":{"display_name":"Opus"},"cwd":"/secret","rate_limits":{"five_hour":{"used_percentage":36.4,"resets_at":soon},"seven_day":{"used_percentage":12,"resets_at":soon-9000}}});
    assert_eq!(
        statusline(&input.to_string(), dir.path(), "main"),
        "Opus · 5 h 36% · week 12%"
    );
    let limits = plan(dir.path(), crate::now());
    assert_eq!(limits.len(), 1, "a window that has reset is left out");
    assert_eq!(limits[0].used, Some(36.4));
    assert!(
        !std::fs::read_to_string(file(dir.path()))
            .unwrap()
            .contains("secret")
    );
    assert_eq!(statusline("not json", dir.path(), "main"), "");
}
#[test]
fn omarchy_record() {
    let now = 1_700_000_000_000;
    let window = |label: &str, percent: f64, at: &str| json!({"label":label,"percent":percent,"resetsAt":at});
    let (list, note) = record(
        &json!({"accounts":[
            {"label":"Main","email":"me@example.com","plan":"Pro","fetchedAt":now-5000,"limits":[window("Session (5-hour)",0.,""),window("Weekly (7-day)",0.93,"2030-01-03T04:00:00+00:00")]},
            {"label":"me@example.com","plan":"Pro","fetchedAt":now-9000,"usageStatusText":"Limits paused","limits":[window("Session (5-hour)",0.6,"2001-01-01T00:00:00+00:00"),window("Weekly (7-day)",0.2,""),window("Opus weekly",0.9,"")]}
        ]}),
        "claude",
        now,
    )
    .unwrap();
    assert_eq!(
        list.iter()
            .map(|l| (l.name.as_str(), l.used))
            .collect::<Vec<_>>(),
        [
            ("5 hours", Some(0.)),
            ("Week", Some(93.)),
            ("5 hours", None),
            ("Week", Some(20.))
        ]
    );
    assert_eq!(list[0].account.as_deref(), Some("Main"));
    assert!(!serde_json::to_string(&list).unwrap().contains('@'));
    assert_eq!(note.as_deref(), Some("Limits paused"));
    let one = json!({"tierLabel":"Plus","limitsFetchedAt":now,"limits":[window("5h window",0.125,"2030-01-01T00:00:00+00:00")]});
    let (list, _) = record(&one, "codex", now).unwrap();
    assert_eq!((list[0].used, list[0].account.as_ref()), (Some(12.5), None));
}
