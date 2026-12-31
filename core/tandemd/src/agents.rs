use crate::transcript;
use proto::{Agent, Limit};
use serde_json::Value;
use std::{
    path::{Path, PathBuf},
    time::Duration,
};

fn state(s: &str, status: &str) -> Option<&'static str> {
    if s == "blocked" || status == "waiting" {
        return Some("needs");
    }
    match s {
        "working" | "busy" => Some("work"),
        "idle" => Some("idle"),
        "done" | "stopped" => Some("done"),
        "failed" => Some("failed"),
        _ => None,
    }
}
pub fn project(path: &str) -> Option<String> {
    Some(Path::new(path).file_name()?.to_str()?.to_string())
}
fn parse(data: &[u8], bases: &[PathBuf], account: Option<String>) -> Option<Vec<Agent>> {
    let rows: Value = serde_json::from_slice(data).ok()?;
    rows.as_array()?
        .iter()
        .map(|row| {
            let field = |key: &str| row.get(key)?.as_str();
            let id = field("sessionId").or_else(|| field("id"))?;
            let cwd = field("cwd");
            let detail = (|| {
                if !id.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-') {
                    return None;
                }
                let dir = cwd?.replace(|c: char| !c.is_ascii_alphanumeric(), "-");
                let dir = PathBuf::from(dir).join(format!("{id}.jsonl"));
                bases
                    .iter()
                    .find_map(|b| transcript::read(&b.join("projects").join(&dir)))
            })()
            .unwrap_or_default();
            let status = field("status").unwrap_or("");
            let state = state(field("state").unwrap_or(status), status);
            let over = matches!(state, Some("done" | "failed"));
            Some(Agent {
                id: id.into(),
                tool: "claude".into(),
                title: field("name").or_else(|| field("title")).map(String::from),
                project: cwd.and_then(project),
                state: state.map(String::from),
                activity: detail.activity,
                doing: detail.doing.map(String::from),
                started_at: row["startedAt"].as_i64(),
                updated_at: row["updatedAt"].as_i64().or(detail.updated),
                tokens: detail.tokens,
                // A session that has ended cannot have any left, whatever its transcript last said.
                subagents: if over {
                    detail.subagents.map(|_| 0)
                } else {
                    detail.subagents
                },
                log: detail.log,
                context: detail.context,
                model: detail.model,
                command: detail.command.filter(|_| !over),
                pid: row["pid"].as_u64().and_then(|p| u32::try_from(p).ok()),
                cwd: cwd.map(String::from),
                account: account.clone(),
                ..Default::default()
            })
        })
        .collect()
}
pub async fn output(program: &str, args: &[&str], seconds: u64) -> Option<Vec<u8>> {
    let result = tokio::time::timeout(
        Duration::from_secs(seconds),
        tokio::process::Command::new(program)
            .args(args)
            .kill_on_drop(true)
            .output(),
    )
    .await
    .ok()?
    .ok()?;
    result.status.success().then_some(result.stdout)
}
/// Every Claude account on this computer: `~/.claude`, and folders like `~/.claude-2` used through CLAUDE_CONFIG_DIR.
pub fn accounts(home: &Path) -> Vec<PathBuf> {
    let mut found: Vec<_> = std::fs::read_dir(home)
        .into_iter()
        .flatten()
        .flatten()
        .filter(|d| d.file_name().to_string_lossy().starts_with(".claude"))
        .map(|d| d.path())
        .filter(|p| p.join("projects").is_dir())
        .collect();
    found.extend(
        std::env::var_os("CLAUDE_CONFIG_DIR")
            .map(PathBuf::from)
            .filter(|p| p.is_absolute() && p.join("projects").is_dir()),
    );
    found.sort();
    found.dedup();
    found.truncate(6);
    found
}
/// How much of each plan is used, and whether the tools are here at all.
pub async fn usage(state: PathBuf) -> Option<(Vec<Limit>, Value)> {
    let home = std::env::var_os("HOME").map(PathBuf::from)?;
    tokio::task::spawn_blocking(move || {
        let (_, codex) = crate::codex::poll(&home);
        crate::usage::poll(&state, &home, &accounts(&home), codex)
    })
    .await
    .ok()
}
pub async fn poll() -> Option<Vec<Agent>> {
    let home = std::env::var_os("HOME").map(PathBuf::from)?;
    let bases = accounts(&home);
    let mut all: Vec<Agent> = Vec::new();
    let mut answered = false;
    // One at a time: each call starts a whole Claude process.
    for base in &bases {
        let mut cmd = tokio::process::Command::new("claude");
        cmd.args(["agents", "--json", "--all"]).kill_on_drop(true);
        // The default folder is left unset, as Claude keeps some of its files elsewhere when it is named.
        let usual = base.file_name().is_some_and(|n| n == ".claude");
        if usual {
            cmd.env_remove("CLAUDE_CONFIG_DIR");
        } else {
            cmd.env("CLAUDE_CONFIG_DIR", base);
        }
        let account = (!usual).then(|| base.to_string_lossy().into_owned());
        let Ok(Ok(out)) = tokio::time::timeout(Duration::from_secs(15), cmd.output()).await else {
            continue;
        };
        if !out.status.success() {
            continue;
        }
        let dirs = bases.clone();
        let Ok(Some(list)) =
            tokio::task::spawn_blocking(move || parse(&out.stdout, &dirs, account)).await
        else {
            continue;
        };
        answered = true;
        for a in list {
            if !all.iter().any(|b| b.id == a.id) {
                all.push(a);
            }
        }
    }
    if all.iter().any(|a| a.tool == "claude") {
        let panes = crate::talk::panes().await;
        for a in &mut all {
            a.reach = crate::talk::reach(a, &panes);
        }
    }
    let codex = tokio::task::spawn_blocking(move || crate::codex::poll(&home).0)
        .await
        .unwrap_or_default();
    answered |= !codex.is_empty();
    // Without Claude there is nobody left to ask, and an empty list is the answer.
    answered |= !crate::host::executable("claude") && !bases.iter().any(|b| b.is_dir());
    all.extend(codex);
    answered.then_some(all)
}
pub async fn away() -> bool {
    let session = std::env::var("XDG_SESSION_ID").unwrap_or_else(|_| "auto".into());
    let Some(data) = output(
        "loginctl",
        &[
            "show-session",
            &session,
            "-p",
            "LockedHint",
            "-p",
            "IdleHint",
        ],
        1,
    )
    .await
    else {
        return false;
    };
    hints(&data)
}
fn hints(data: &[u8]) -> bool {
    String::from_utf8_lossy(data)
        .lines()
        .any(|s| matches!(s, "LockedHint=yes" | "IdleHint=yes"))
}
#[test]
fn mapping() {
    for (key, value) in [
        ("blocked", "needs"),
        ("working", "work"),
        ("busy", "work"),
        ("idle", "idle"),
        ("done", "done"),
        ("stopped", "done"),
        ("failed", "failed"),
    ] {
        assert_eq!(state(key, ""), Some(value))
    }
    assert_eq!(state("idle", "waiting"), Some("needs"));
    assert_eq!(state("unknown", ""), None);
    assert_eq!(project("/home/private/site/").as_deref(), Some("site"));
}

#[test]
fn session_hints() {
    assert!(hints(b"LockedHint=yes\nIdleHint=no"));
    assert!(hints(b"IdleHint=yes"));
    assert!(!hints(b"LockedHint=no\nIdleHint=no"));
    assert!(!hints(b"garbage"));
}
#[cfg(feature = "desktop")]
pub async fn locked() -> bool {
    let session = std::env::var("XDG_SESSION_ID").unwrap_or_else(|_| "auto".into());
    output(
        "loginctl",
        &["show-session", &session, "-p", "LockedHint", "--value"],
        1,
    )
    .await
    .is_none_or(|v| v.trim_ascii() != b"no")
}
#[test]
fn finds_every_account() {
    let home = tempfile::tempdir().unwrap();
    for d in [
        ".claude/projects",
        ".claude-2/projects",
        ".claude-empty",
        ".config/projects",
    ] {
        std::fs::create_dir_all(home.path().join(d)).unwrap();
    }
    let names: Vec<_> = accounts(home.path())
        .iter()
        .filter(|p| p.starts_with(home.path()))
        .map(|p| p.file_name().unwrap().to_str().unwrap().to_owned())
        .collect();
    assert_eq!(names, [".claude", ".claude-2"]);
}
