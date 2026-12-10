use crate::transcript;
use proto::Agent;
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
fn parse(data: &[u8], base: Option<&Path>) -> Option<Vec<Agent>> {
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
                transcript::tail(&base?.join(dir).join(format!("{id}.jsonl")))
            })()
            .unwrap_or_default();
            let status = field("status").unwrap_or("");
            Some(Agent {
                id: id.into(),
                tool: "claude".into(),
                title: field("name").or_else(|| field("title")).map(String::from),
                project: cwd.and_then(project),
                state: state(field("state").unwrap_or(status), status).map(String::from),
                activity: detail.activity,
                started_at: row["startedAt"].as_i64(),
                updated_at: row["updatedAt"].as_i64().or(detail.updated),
                tokens: detail.tokens,
                subagents: detail.subagents,
                log: detail.log,
                approval: None,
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
pub async fn poll() -> Option<Vec<Agent>> {
    let data = output("claude", &["agents", "--json", "--all"], 15).await?;
    tokio::task::spawn_blocking(move || {
        let base = std::env::var_os("HOME").map(|p| PathBuf::from(p).join(".claude/projects"));
        parse(&data, base.as_deref())
    })
    .await
    .ok()?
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
