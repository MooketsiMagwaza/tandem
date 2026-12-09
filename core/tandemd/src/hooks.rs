use crate::auth::save;
use anyhow::{Result, ensure};
use serde_json::{Value, json};
use std::path::Path;

const EVENTS: [&str; 7] = [
    "SessionStart",
    "UserPromptSubmit",
    "PreToolUse",
    "PostToolUse",
    "Stop",
    "SessionEnd",
    "PermissionRequest",
];
pub fn settings() -> Result<std::path::PathBuf> {
    let root = if let Some(p) = std::env::var_os("CLAUDE_CONFIG_DIR") {
        p.into()
    } else {
        std::path::PathBuf::from(
            std::env::var_os("HOME").ok_or_else(|| anyhow::anyhow!("Missing home"))?,
        )
        .join(".claude")
    };
    Ok(root.join("settings.json"))
}
fn group(event: &str) -> Value {
    json!({"matcher":"","hooks":[{"type":"command","command":format!("tandemd hook {event}"),"timeout":125}]})
}
pub fn print() -> Value {
    let mut v = json!({"hooks":{}});
    for e in EVENTS {
        v["hooks"][e] = json!([group(e)])
    }
    v
}
pub fn installed() -> Option<bool> {
    let data: Value = serde_json::from_slice(&std::fs::read(settings().ok()?).ok()?).ok()?;
    Some(EVENTS.iter().all(|e| {
        data["hooks"][*e]
            .as_array()
            .is_some_and(|a| a.contains(&group(e)))
    }))
}
pub fn update(path: &Path, install: bool) -> Result<()> {
    let dir = path.parent().unwrap();
    std::fs::create_dir_all(dir)?;
    let lock = std::fs::File::open(dir)?;
    lock.try_lock()?;
    ensure!(!path.is_symlink(), "Settings is a symbolic link");
    let old = if path.exists() {
        Some(std::fs::read(path)?)
    } else {
        None
    };
    let mut settings: Value = match &old {
        Some(bytes) => serde_json::from_slice(bytes)?,
        None => json!({}),
    };
    let obj = settings
        .as_object_mut()
        .ok_or_else(|| anyhow::anyhow!("Invalid settings"))?;
    if !install && !obj.contains_key("hooks") {
        return Ok(());
    }
    let hooks = obj
        .entry("hooks")
        .or_insert(json!({}))
        .as_object_mut()
        .ok_or_else(|| anyhow::anyhow!("Invalid hooks"))?;
    for e in EVENTS {
        if !install && !hooks.contains_key(e) {
            continue;
        }
        let groups = hooks
            .entry(e)
            .or_insert(json!([]))
            .as_array_mut()
            .ok_or_else(|| anyhow::anyhow!("Invalid hook list"))?;
        let ours = group(e);
        if install {
            if !groups.contains(&ours) {
                groups.push(ours)
            }
        } else if let Some(i) = groups.iter().position(|g| g == &ours) {
            groups.remove(i);
            if groups.is_empty() {
                hooks.remove(e);
            }
        }
    }
    if hooks.is_empty() {
        obj.remove("hooks");
    }
    if let Some(data) = old {
        if serde_json::from_slice::<Value>(&data)? == settings {
            return Ok(());
        }
        let mut backup = tempfile::Builder::new()
            .prefix("settings.json.bak.")
            .tempfile_in(dir)?;
        std::io::Write::write_all(&mut backup, &data)?;
        backup.as_file().sync_all()?;
        backup.keep()?;
    }
    save(path, &serde_json::to_vec_pretty(&settings)?)
}
pub fn response(value: &str) -> Value {
    if value == "expired" {
        return Value::Null;
    }
    json!({"hookSpecificOutput":{"hookEventName":"PermissionRequest","decision":{"behavior":value}}})
}
#[test]
fn merge() {
    let t = tempfile::tempdir().unwrap();
    let p = t.path().join("settings.json");
    let before = json!({"extra":1,"hooks":{"Stop":[{"hooks":[{"type":"command","command":"other"}]}],"Other":[{}]}});
    std::fs::write(&p, before.to_string()).unwrap();
    let read = || serde_json::from_slice::<Value>(&std::fs::read(&p).unwrap()).unwrap();
    for _ in 0..2 {
        update(&p, true).unwrap()
    }
    assert_eq!(read()["hooks"]["Stop"].as_array().unwrap().len(), 2);
    update(&p, false).unwrap();
    assert_eq!(read(), before);
    assert_eq!(std::fs::read_dir(t.path()).unwrap().count(), 3);
}
