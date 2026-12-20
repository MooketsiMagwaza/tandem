//! Reads Codex sessions from the rollout files Codex writes under `~/.codex/sessions`.
use crate::{
    agents::project,
    transcript::{Act, Commands, Log, command, read_lines, stamp},
};
use proto::{Agent, Limit};
use serde_json::Value;
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    sync::{LazyLock, Mutex},
};

const DAYS: i64 = 3 * 86_400_000;
const NEWEST: usize = 6;
/// Finished sessions are shown for this long. Codex keeps every session it ever had.
const RECENT: i64 = 12 * 3_600_000;

#[derive(Default)]
struct Session {
    file: (u64, u64),
    offset: u64,
    id: Option<String>,
    cwd: Option<String>,
    child: bool,
    title: Option<String>,
    model: Option<String>,
    started: Option<i64>,
    updated: Option<i64>,
    working: bool,
    failed: bool,
    tokens: Option<u64>,
    context: Option<u64>,
    window: Option<u64>,
    limits: Vec<Limit>,
    limits_at: i64,
    log: Log,
    commands: Commands,
}
static SESSIONS: LazyLock<Mutex<HashMap<PathBuf, Session>>> = LazyLock::new(Default::default);

/// Rollout files changed in the last days, newest first, with the time of their last change.
pub fn files(home: &Path) -> Vec<(PathBuf, i64)> {
    fn walk(dir: &Path, depth: u8, out: &mut Vec<(PathBuf, i64)>) {
        for e in std::fs::read_dir(dir).into_iter().flatten().flatten() {
            let path = e.path();
            if depth > 0 {
                walk(&path, depth - 1, out)
            } else if path.extension().is_some_and(|x| x == "jsonl")
                && let Some(at) = e
                    .metadata()
                    .ok()
                    .and_then(|m| m.modified().ok())
                    .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            {
                out.push((path, at.as_millis() as i64));
            }
        }
    }
    let mut out = Vec::new();
    walk(&home.join(".codex/sessions"), 3, &mut out);
    out.retain(|(_, at)| crate::now() - at < DAYS);
    out.sort_by_key(|(_, at)| std::cmp::Reverse(*at));
    out
}
/// Which process has each rollout file open. Codex keeps the file open for as long as a session lives.
fn writers(root: &Path) -> HashMap<PathBuf, u32> {
    let mut found = HashMap::new();
    for dir in std::fs::read_dir(root).into_iter().flatten().flatten() {
        let Ok(pid) = dir.file_name().to_string_lossy().parse::<u32>() else {
            continue;
        };
        let path = dir.path();
        if crate::metrics::read(path.join("comm")).is_none_or(|c| !c.starts_with("codex")) {
            continue;
        }
        for fd in std::fs::read_dir(path.join("fd"))
            .into_iter()
            .flatten()
            .flatten()
        {
            if let Ok(file) = std::fs::read_link(fd.path())
                && file.extension().is_some_and(|x| x == "jsonl")
            {
                found.insert(file, pid);
            }
        }
    }
    found
}
pub fn poll(home: &Path) -> (Vec<Agent>, Vec<Limit>) {
    let mut recent = files(home);
    if recent.is_empty() {
        return Default::default();
    }
    let writers = writers("/proc".as_ref());
    // Subagents are in the list too and are left out below, so look a little further than is shown.
    recent.truncate(NEWEST * 4);
    let Ok(mut all) = SESSIONS.lock() else {
        return Default::default();
    };
    all.retain(|p, _| recent.iter().any(|(r, _)| r == p));
    let mut agents = Vec::new();
    let mut limits: Vec<Limit> = Vec::new();
    for (path, changed) in recent {
        let s = all.entry(path.clone()).or_default();
        let complete = s.update(&path).unwrap_or(false);
        // Each window on its own: a newer report that leaves one out does not take the other away.
        for l in &s.limits {
            let l = Limit {
                at: Some(s.limits_at),
                ..l.clone()
            };
            match limits.iter_mut().find(|o| o.name == l.name) {
                Some(o) if o.at < l.at => *o = l,
                None => limits.push(l),
                _ => (),
            }
        }
        if agents.len() < NEWEST
            && let Some(mut a) = s.agent(complete)
        {
            let writer = writers.get(&path).copied();
            // A session cut off by a crash never says that it ended.
            if a.state.as_deref() == Some("work")
                && writer.is_none()
                && crate::now() - changed > 180_000
            {
                a.state = Some("idle".into());
                a.command = None;
            }
            if a.state.as_deref() != Some("work") && crate::now() - changed > RECENT {
                continue;
            }
            // One Codex process can serve many sessions. Its memory then belongs to none of them.
            a.pid = writer.filter(|pid| writers.values().filter(|p| *p == pid).count() == 1);
            agents.push(a);
        }
    }
    limits.retain(|l| l.resets_at.is_none_or(|t| t > crate::now()));
    limits.sort_by_key(|l| l.name == "Week");
    (agents, limits)
}
fn plain(content: &Value) -> Option<String> {
    let text = content
        .as_array()?
        .iter()
        .filter_map(|b| b["text"].as_str())
        .collect::<Vec<_>>()
        .join("\n");
    let text = text.trim();
    // Codex sends its own notes about the folder and its rules as if the user had written them.
    (!text.is_empty() && !text.starts_with('<') && !text.starts_with("# AGENTS.md"))
        .then(|| text.to_owned())
}
/// The words of a message, and whether the user wrote it.
pub fn message(row: &Value) -> Option<(bool, String)> {
    let p = &row["payload"];
    if row["type"] != "response_item" || p["type"] != "message" {
        return None;
    }
    let user = match p["role"].as_str()? {
        "user" => true,
        "assistant" => false,
        _ => return None,
    };
    Some((user, plain(&p["content"])?))
}
/// The shell command inside a tool call, in any of the forms Codex has used.
fn shell(p: &Value) -> Option<String> {
    if let Some(list) = p["action"]["command"].as_array() {
        return Some(words(list));
    }
    let raw = p["arguments"].as_str().or_else(|| p["input"].as_str())?;
    if let Ok(v) = serde_json::from_str::<Value>(raw) {
        return match (&v["cmd"], &v["command"]) {
            (Value::String(s), _) | (_, Value::String(s)) => Some(s.clone()),
            (_, Value::Array(list)) => Some(words(list)),
            _ => None,
        };
    }
    // A script that calls tools: take the first command out of it.
    let after = &raw[raw.find("cmd")? + 3..];
    let quote = after.find('"').filter(|i| *i < 6)?;
    let mut reader = serde_json::Deserializer::from_str(&after[quote..]).into_iter::<String>();
    reader.next()?.ok()
}
fn words(list: &[Value]) -> String {
    let list: Vec<_> = list.iter().filter_map(Value::as_str).collect();
    match list[..] {
        [_, "-lc" | "-c", script] => script.into(),
        _ => list.join(" "),
    }
}
/// What a tool call does, and its command if it runs one.
pub fn tool(p: &Value) -> Option<(Act, Option<String>)> {
    if !matches!(
        p["type"].as_str()?,
        "function_call" | "custom_tool_call" | "local_shell_call"
    ) {
        return None;
    }
    let name = p["name"].as_str().unwrap_or("");
    let patch = |v: &Value| v.as_str().is_some_and(|s| s.contains("*** Begin Patch"));
    if name == "apply_patch" || patch(&p["input"]) || patch(&p["arguments"]) {
        return Some((Act::new("edit", "Editing files"), None));
    }
    if let Some(line) = shell(p) {
        let (doing, text) = command(&line);
        return Some((Act::new(doing, text), Some(line)));
    }
    Some((
        match name {
            "update_plan" => Act::new("plan", "Planning"),
            "web_search" => Act::new("search", "Searching the web"),
            "view_image" => Act::new("read", "Looking at a picture"),
            "spawn_agent" => Act::new("other", "Started a subagent"),
            _ => Act::new("other", "Using a tool"),
        },
        None,
    ))
}
fn limits(v: &Value) -> Vec<Limit> {
    ["primary", "secondary"]
        .iter()
        .filter_map(|k| {
            let w = &v[*k];
            let minutes = w["window_minutes"].as_u64()?;
            Some(Limit {
                tool: "codex".into(),
                name: match minutes {
                    m if m >= 10_000 => "Week".into(),
                    m if m >= 1440 => format!("{} days", m / 1440),
                    m => format!("{} hours", m.div_ceil(60)),
                },
                used: Some(w["used_percent"].as_f64()?.clamp(0., 100.)),
                tokens: None,
                resets_at: w["resets_at"].as_i64().map(|s| s * 1000),
                at: None,
                account: None,
                plan: None,
            })
        })
        .collect()
}
impl Session {
    fn update(&mut self, path: &Path) -> Option<bool> {
        let mut lines = Vec::new();
        let (file, offset, complete, restarted) =
            read_lines(path, self.file, self.offset, &mut |l| {
                lines.push(l.to_owned())
            })?;
        if restarted {
            *self = Default::default();
        }
        (self.file, self.offset) = (file, offset);
        for l in &lines {
            self.line(l);
        }
        Some(complete)
    }
    fn line(&mut self, raw: &str) {
        let Ok(row) = serde_json::from_str::<Value>(raw) else {
            return;
        };
        let p = &row["payload"];
        let at = stamp(&row);
        if at.is_some() {
            self.updated = at;
        }
        match (row["type"].as_str(), p["type"].as_str()) {
            (Some("session_meta"), _) => {
                self.id = p["id"].as_str().map(String::from);
                self.cwd = p["cwd"].as_str().map(String::from);
                self.child =
                    p["source"].get("subagent").is_some() || p["thread_source"] == "subagent";
                self.started = at;
            }
            (Some("turn_context"), _) => self.model = p["model"].as_str().map(String::from),
            (_, Some("task_started")) => {
                (self.working, self.failed) = (true, false);
                self.window = p["model_context_window"].as_u64().or(self.window);
            }
            (_, Some("task_complete" | "turn_aborted")) => {
                self.working = false;
                self.commands.clear();
            }
            (_, Some("error")) => (self.working, self.failed) = (false, true),
            (_, Some("token_count")) => {
                let info = &p["info"];
                let n = |v: &Value| v.as_u64().unwrap_or(0);
                let total = &info["total_token_usage"];
                if total.is_object() {
                    self.tokens = Some(
                        n(&total["input_tokens"]).saturating_sub(n(&total["cached_input_tokens"]))
                            + n(&total["output_tokens"]),
                    );
                }
                self.context = info["last_token_usage"]["total_tokens"]
                    .as_u64()
                    .or(self.context);
                self.window = info["model_context_window"].as_u64().or(self.window);
                let found = limits(&p["rate_limits"]);
                if !found.is_empty() {
                    (self.limits, self.limits_at) = (found, at.unwrap_or(0));
                }
            }
            (Some("response_item"), Some("function_call_output" | "custom_tool_call_output")) => {
                if let Some(id) = p["call_id"].as_str() {
                    self.commands.end(id)
                }
            }
            (Some("response_item"), Some("message")) => match message(&row) {
                Some((true, text)) if self.title.is_none() => {
                    self.title = text.lines().next().map(|l| l.chars().take(60).collect())
                }
                Some((false, _)) => self.note(at, Act::new("other", "Writing a reply")),
                _ => (),
            },
            (Some("response_item"), Some("reasoning")) => {
                self.note(at, Act::new("plan", "Thinking"))
            }
            (Some("response_item"), _) => {
                if let Some((act, line)) = tool(p) {
                    self.note(at, act);
                    if let (Some(line), Some(id)) = (line, p["call_id"].as_str()) {
                        self.commands.start(id, &line, None, at)
                    }
                }
            }
            _ => (),
        }
    }
    fn note(&mut self, at: Option<i64>, act: Act) {
        if let Some(at) = at {
            self.log.note(at, act)
        }
    }
    fn agent(&self, complete: bool) -> Option<Agent> {
        if self.child {
            return None;
        }
        let last = self.log.last();
        Some(Agent {
            id: self.id.clone()?,
            tool: "codex".into(),
            title: self.title.clone(),
            project: self.cwd.as_deref().and_then(project),
            state: Some(
                match (self.working, self.failed) {
                    (true, _) => "work",
                    (_, true) => "failed",
                    _ => "idle",
                }
                .into(),
            ),
            activity: last.map(|a| a.text.clone()),
            doing: last.map(|a| a.doing.into()),
            started_at: self.started,
            updated_at: self.updated,
            tokens: self.tokens.filter(|_| complete),
            context: self.context,
            window: self.window,
            model: self.model.clone(),
            command: self.commands.latest(),
            log: self.log.view(),
            cwd: self.cwd.clone(),
            reach: Some("queue".into()),
            ..Default::default()
        })
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    fn row(kind: &str, payload: Value) -> String {
        json!({"timestamp":"2026-01-01T00:00:00Z","type":kind,"payload":payload}).to_string()
    }
    #[test]
    fn follows_a_session() {
        let mut s = Session::default();
        for l in [
            row(
                "session_meta",
                json!({"id":"abc","cwd":"/home/private/shop","source":"cli"}),
            ),
            row(
                "event_msg",
                json!({"type":"task_started","model_context_window":1000}),
            ),
            row(
                "response_item",
                json!({"type":"message","role":"user","content":[{"type":"input_text","text":"<environment_context>x"}]}),
            ),
            row(
                "response_item",
                json!({"type":"message","role":"user","content":[{"type":"input_text","text":"Fix the basket\nplease"}]}),
            ),
            row(
                "response_item",
                json!({"type":"function_call","name":"exec_command","call_id":"c1","arguments":"{\"cmd\":\"cargo test\"}"}),
            ),
            row(
                "event_msg",
                json!({"type":"token_count","info":{"total_token_usage":{"input_tokens":100,"cached_input_tokens":60,"output_tokens":5},"last_token_usage":{"total_tokens":105}},
                "rate_limits":{"primary":{"used_percent":12.5,"window_minutes":300,"resets_at":99},"secondary":{"used_percent":40,"window_minutes":10080}}}),
            ),
        ] {
            s.line(&l);
        }
        let a = s.agent(true).unwrap();
        assert_eq!(
            (a.title.as_deref(), a.project.as_deref()),
            (Some("Fix the basket"), Some("shop"))
        );
        assert_eq!(
            (a.state.as_deref(), a.activity.as_deref()),
            (Some("work"), Some("Running tests"))
        );
        assert_eq!(
            (a.tokens, a.context, a.window),
            (Some(45), Some(105), Some(1000))
        );
        assert_eq!(a.command.unwrap().text, "cargo test");
        assert_eq!(
            s.limits.iter().map(|l| l.name.as_str()).collect::<Vec<_>>(),
            ["5 hours", "Week"]
        );
        s.line(&row(
            "response_item",
            json!({"type":"function_call_output","call_id":"c1","output":"ok"}),
        ));
        assert!(s.agent(true).unwrap().command.is_none());
        s.line(&row("event_msg", json!({"type":"task_complete"})));
        assert_eq!(s.agent(true).unwrap().state.as_deref(), Some("idle"));
    }
    #[test]
    fn finds_commands() {
        for (p, want) in [
            (
                json!({"arguments":"{\"command\":[\"bash\",\"-lc\",\"ls -a\"]}"}),
                Some("ls -a"),
            ),
            (
                json!({"action":{"command":["git","status"]}}),
                Some("git status"),
            ),
            (
                json!({"input":"const r = await tools.exec_command({cmd:\"rg \\\"a b\\\" src\"});"}),
                Some("rg \"a b\" src"),
            ),
            (json!({"input":"text(1)"}), None),
            (json!({}), None),
        ] {
            assert_eq!(shell(&p).as_deref(), want);
        }
    }
    #[test]
    fn leaves_out_subagents_and_rubbish() {
        let mut s = Session::default();
        for l in ["", "{", "null", "[]", "{\"type\":\"response_item\"}"] {
            s.line(l);
        }
        assert!(s.agent(true).is_none());
        s.line(&row(
            "session_meta",
            json!({"id":"x","source":{"subagent":{}}}),
        ));
        assert!(s.agent(true).is_none());
    }
}
