use serde_json::{Value, json};
use std::{
    fs::File,
    io::{Read, Seek, SeekFrom},
    path::Path,
};

#[derive(Default)]
pub struct Detail {
    pub activity: Option<String>,
    pub tokens: Option<u64>,
    pub subagents: Option<usize>,
    pub log: Option<Vec<Value>>,
    pub updated: Option<i64>,
}
pub fn tail(path: &Path) -> Option<Detail> {
    if !path.is_file() {
        return None;
    }
    let mut file = File::open(path).ok()?;
    let offset = file.metadata().ok()?.len().saturating_sub(65536);
    file.seek(SeekFrom::Start(offset)).ok()?;
    let mut data = String::new();
    file.take(65536).read_to_string(&mut data).ok()?;
    parse(if offset > 0 {
        data.split_once('\n')?.1
    } else {
        &data
    })
}
fn parse(data: &str) -> Option<Detail> {
    let mut detail = Detail::default();
    let mut log = Vec::new();
    let mut ids = std::collections::HashSet::new();
    let mut agents = 0;
    let mut tokens = 0u64;
    for line in data.lines() {
        let Ok(row) = serde_json::from_str::<Value>(line) else {
            continue;
        };
        if row["type"] != "assistant" {
            continue;
        }
        match row["type"].as_str()? {
            "user" | "system" | "progress" | "file-history-snapshot" | "queue-operation" => {
                continue;
            }
            "assistant" => (),
            _ => return None,
        }
        let at = chrono::DateTime::parse_from_rfc3339(row["timestamp"].as_str()?)
            .ok()?
            .timestamp_millis();
        let msg = &row["message"];
        if ids.insert(msg["id"].as_str()?.to_string()) {
            let usage = &msg["usage"];
            for k in ["input_tokens", "output_tokens"] {
                tokens = tokens.checked_add(usage[k].as_u64()?)?
            }
        }
        for block in msg["content"].as_array()? {
            let text = match block["type"].as_str()? {
                "text" => "Replied",
                "thinking" => "Thinking",
                "tool_use" => match block["name"].as_str()? {
                    "Agent" | "Task" => {
                        agents += 1;
                        "Started a subagent"
                    }
                    "Read" => "Reading a file",
                    "Write" | "Edit" => "Editing a file",
                    "Bash" => "Running a command",
                    _ => "Using a tool",
                },
                _ => return None,
            };
            detail.activity = Some(text.into());
            detail.updated = Some(at);
            log.push(json!({"at":at,"text":text}));
        }
    }
    if log.is_empty() {
        return None;
    }
    detail.log = Some(log.into_iter().rev().take(12).collect());
    detail.tokens = Some(tokens);
    detail.subagents = Some(agents);
    Some(detail)
}
#[test]
fn garbage() {
    for data in [
        "",
        "{}",
        "null",
        "garbage",
        "{",
        "{\"type\":\"assistant\"}",
        "[]",
        "{\"type\":\"user\"}",
    ] {
        assert!(parse(data).is_none())
    }
}
#[test]
fn mixed() {
    let d=parse(r#"{"type":"assistant","timestamp":"2026-01-01T00:00:00Z","message":{"id":"a","usage":{"input_tokens":2,"output_tokens":4},"content":[{"type":"text","text":"invented"}]}}
{"type":"metadata","sessionId":"a","modelUsage":{}}"#).unwrap();
    assert_eq!(d.tokens, Some(6));
    assert!(d.activity.is_some() && d.log.is_some());
}
