//! Reads Claude session transcripts as they grow. Only counts, tool names and base file names leave this
//! module: never prompts, replies, commands or full paths.
use serde_json::{Value, json};
use std::{
    collections::{HashMap, HashSet, VecDeque},
    fs::File,
    io::{BufRead, BufReader, Seek, SeekFrom},
    os::unix::fs::MetadataExt,
    path::{Path, PathBuf},
    sync::{LazyLock, Mutex},
};

#[derive(Default, Clone, Debug)]
pub struct Detail {
    pub activity: Option<String>,
    pub doing: Option<&'static str>,
    pub tokens: Option<u64>,
    pub subagents: Option<usize>,
    pub log: Option<Vec<Value>>,
    pub updated: Option<i64>,
}
/// At most this much is read per session and poll, so a huge old transcript is caught up over several polls.
const BITE: u64 = 48 << 20;

#[derive(Default)]
struct Session {
    file: (u64, u64),
    offset: u64,
    /// Tokens of the message being written. Claude repeats a message id once per block.
    message: (String, u64),
    tokens: u64,
    seen: HashSet<u64>,
    running: HashSet<String>,
    log: VecDeque<(i64, Act)>,
}
#[derive(Clone, PartialEq, Debug)]
struct Act {
    doing: &'static str,
    text: String,
    files: Vec<String>,
}
static SESSIONS: LazyLock<Mutex<HashMap<PathBuf, Session>>> = LazyLock::new(Default::default);

pub fn read(path: &Path) -> Option<Detail> {
    let mut all = SESSIONS.lock().ok()?;
    if all.len() > 400 {
        all.clear();
    }
    all.entry(path.into()).or_default().update(path, BITE)
}

fn base(v: &Value) -> Option<String> {
    let name = v.as_str()?.rsplit('/').next()?;
    let clean: String = name.chars().filter(|c| !c.is_control()).take(48).collect();
    (!clean.is_empty()).then_some(clean)
}
/// Says what kind of command it is without ever repeating it.
fn command(line: &str) -> (&'static str, &'static str) {
    let words: Vec<&str> = line
        .split(|c: char| c.is_whitespace() || ";&|()".contains(c))
        .filter(|w| !w.is_empty())
        .collect();
    let has = |set: &[&str]| words.iter().any(|w| set.contains(w));
    if has(&[
        "test",
        "tests",
        "pytest",
        "vitest",
        "jest",
        "--test",
        "testDebugUnitTest",
    ]) {
        return ("run", "Running tests");
    }
    if has(&[
        "build",
        "make",
        "gradlew",
        "./gradlew",
        "tsc",
        "clippy",
        "rustc",
    ]) {
        return ("run", "Building");
    }
    let first = words
        .iter()
        .find(|w| !w.contains('=') && **w != "cd")
        .copied();
    match first.unwrap_or("") {
        "git" | "gh" => ("run", "Using git"),
        "grep" | "rg" | "find" | "fd" => ("search", "Searching files"),
        "cat" | "ls" | "head" | "tail" | "wc" | "less" => ("read", "Looking through files"),
        _ => ("run", "Running a command"),
    }
}
fn tool(block: &Value) -> Act {
    let name = block["name"].as_str().unwrap_or("");
    let input = &block["input"];
    let file = base(&input["file_path"]).or_else(|| base(&input["notebook_path"]));
    let act = |doing, text: String| Act {
        doing,
        text,
        files: vec![],
    };
    match name {
        "Read" => Act {
            doing: "read",
            text: file
                .as_ref()
                .map_or("Reading a file".into(), |f| format!("Reading {f}")),
            files: file.into_iter().collect(),
        },
        "Edit" | "Write" | "NotebookEdit" | "MultiEdit" => act(
            "edit",
            file.map_or("Editing a file".into(), |f| format!("Editing {f}")),
        ),
        "Bash" => {
            let (doing, text) = command(input["command"].as_str().unwrap_or(""));
            act(doing, text.into())
        }
        "Grep" | "Glob" | "LSP" => act("search", "Searching files".into()),
        "WebSearch" => act("search", "Searching the web".into()),
        "WebFetch" => act("read", "Reading a web page".into()),
        "Agent" | "Task" => act("other", "Started a subagent".into()),
        "TodoWrite" | "ExitPlanMode" | "EnterPlanMode" => act("plan", "Planning".into()),
        "AskUserQuestion" => act("other", "Asked a question".into()),
        _ => act("other", "Using a tool".into()),
    }
}
fn hash(s: &str) -> u64 {
    use std::hash::{Hash, Hasher};
    let mut h = std::collections::hash_map::DefaultHasher::new();
    s.hash(&mut h);
    h.finish()
}

impl Session {
    fn update(&mut self, path: &Path, bite: u64) -> Option<Detail> {
        let mut file = File::open(path).ok()?;
        let meta = file.metadata().ok()?;
        let id = (meta.dev(), meta.ino());
        if self.file != id || meta.len() < self.offset {
            *self = Session {
                file: id,
                ..Default::default()
            };
        }
        file.seek(SeekFrom::Start(self.offset)).ok()?;
        let mut reader = BufReader::with_capacity(1 << 18, file);
        let stop = self.offset + bite;
        let mut line = Vec::new();
        while self.offset < stop {
            line.clear();
            let n = reader.read_until(b'\n', &mut line).ok()?;
            // A line without its end is still being written; take it next time.
            if n == 0 || line.last() != Some(&b'\n') {
                break;
            }
            self.offset += n as u64;
            self.line(&String::from_utf8_lossy(&line));
        }
        Some(self.detail(self.offset + line.len() as u64 >= meta.len()))
    }
    fn line(&mut self, raw: &str) {
        if !self.running.is_empty() && !raw.contains("\"type\":\"assistant\"") {
            self.finish(raw);
        }
        if !raw.contains("\"assistant\"") {
            return;
        }
        let Ok(row) = serde_json::from_str::<Value>(raw) else {
            return;
        };
        if row["type"] != "assistant" || row["isSidechain"] == true {
            return;
        }
        let msg = &row["message"];
        let at = row["timestamp"]
            .as_str()
            .and_then(|s| chrono::DateTime::parse_from_rfc3339(s).ok())
            .map(|t| t.timestamp_millis());
        self.count(msg);
        for block in msg["content"].as_array().into_iter().flatten() {
            let act = match block["type"].as_str() {
                Some("text") => Act {
                    doing: "other",
                    text: "Writing a reply".into(),
                    files: vec![],
                },
                Some("thinking") => Act {
                    doing: "plan",
                    text: "Thinking".into(),
                    files: vec![],
                },
                Some("tool_use") => {
                    if matches!(block["name"].as_str(), Some("Agent" | "Task"))
                        && let Some(id) = block["id"].as_str()
                    {
                        self.running.insert(id.into());
                    }
                    tool(block)
                }
                _ => continue,
            };
            if let Some(at) = at {
                self.note(at, act);
            }
        }
    }
    /// New tokens only: fresh input, input written to the cache, and output. Cache reads are left out,
    /// because every turn reads the same conversation again and would be counted many times over.
    fn count(&mut self, msg: &Value) {
        let (Some(id), Some(usage)) = (msg["id"].as_str(), msg["usage"].as_object()) else {
            return;
        };
        let n = [
            "input_tokens",
            "cache_creation_input_tokens",
            "output_tokens",
        ]
        .iter()
        .filter_map(|k| usage.get(*k)?.as_u64())
        .fold(0u64, u64::saturating_add);
        if self.message.0 == id {
            // the same message, another block: keep its largest count
            self.tokens = self.tokens.saturating_add(n.saturating_sub(self.message.1));
            self.message.1 = self.message.1.max(n);
        } else if self.seen.insert(hash(id)) {
            self.tokens = self.tokens.saturating_add(n);
            self.message = (id.into(), n);
        }
    }
    /// A subagent ends with its tool result, unless that only says it was started in the background;
    /// then it ends with the notification that names it.
    fn finish(&mut self, raw: &str) {
        let done: Vec<String> = self
            .running
            .iter()
            .filter(|id| raw.contains(id.as_str()))
            .filter(|_| !raw.contains("async_launched") && !raw.contains("\"isAsync\":true"))
            .cloned()
            .collect();
        for id in done {
            self.running.remove(&id);
        }
    }
    fn note(&mut self, at: i64, act: Act) {
        if let Some((when, last)) = self.log.back_mut() {
            if act.doing == "read"
                && last.doing == "read"
                && !act.files.is_empty()
                && !last.files.is_empty()
            {
                for f in act.files {
                    if !last.files.contains(&f) {
                        last.files.push(f);
                    }
                }
                if last.files.len() > 1 {
                    last.text = format!("Reading {} files", last.files.len());
                }
                *when = at;
                return;
            }
            if last.text == act.text {
                *when = at;
                return;
            }
            // Thinking happens before every step; it is only worth a line while it is the latest one.
            if last.text == "Thinking" {
                self.log.pop_back();
                return self.note(at, act);
            }
        }
        self.log.push_back((at, act));
        if self.log.len() > 12 {
            self.log.pop_front();
        }
    }
    fn detail(&mut self, complete: bool) -> Detail {
        let last = self.log.back();
        Detail {
            activity: last.map(|(_, a)| a.text.clone()),
            doing: last.map(|(_, a)| a.doing),
            updated: last.map(|(at, _)| *at),
            tokens: (complete && !self.seen.is_empty()).then_some(self.tokens),
            subagents: complete.then_some(self.running.len()),
            log: (!self.log.is_empty()).then(|| {
                self.log
                    .iter()
                    .rev()
                    .map(|(at, a)| json!({"at":at,"text":a.text}))
                    .collect()
            }),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    fn row(id: &str, tokens: u64, content: Value) -> String {
        json!({"type":"assistant","timestamp":"2026-01-01T00:00:00Z","message":{"id":id,"content":content,
            "usage":{"input_tokens":tokens,"cache_creation_input_tokens":10,"cache_read_input_tokens":9999,"output_tokens":1}}})
        .to_string()
            + "\n"
    }
    fn used(name: &str, input: Value) -> Value {
        json!([{"type":"tool_use","id":"tool-1","name":name,"input":input}])
    }
    #[test]
    fn garbage() {
        let mut s = Session::default();
        for l in [
            "",
            "{}",
            "null",
            "{",
            "[]",
            "{\"type\":\"assistant\"}",
            "{\"type\":\"user\"}",
        ] {
            s.line(l);
        }
        let d = s.detail(true);
        assert!(d.tokens.is_none() && d.activity.is_none() && d.log.is_none());
    }
    #[test]
    fn counts_once_and_follows_growth() {
        let mut f = tempfile::NamedTempFile::new().unwrap();
        let mut s = Session::default();
        f.write_all(row("a", 5, json!([{"type":"text","text":"private words"}])).as_bytes())
            .unwrap();
        // the same message again with its second block
        f.write_all(
            row(
                "a",
                5,
                used("Read", json!({"file_path":"/secret/dir/one.rs"})),
            )
            .as_bytes(),
        )
        .unwrap();
        assert_eq!(s.update(f.path(), BITE).unwrap().tokens, Some(16));
        // a half-written line waits
        let next = row(
            "b",
            7,
            used("Edit", json!({"file_path":"/secret/dir/auth.test.ts"})),
        );
        f.write_all(&next.as_bytes()[..20]).unwrap();
        assert_eq!(s.update(f.path(), BITE).unwrap().tokens, Some(16));
        f.write_all(&next.as_bytes()[20..]).unwrap();
        let d = s.update(f.path(), BITE).unwrap();
        assert_eq!(d.tokens, Some(34));
        assert_eq!(
            (d.activity.as_deref(), d.doing),
            (Some("Editing auth.test.ts"), Some("edit"))
        );
        let text = format!("{d:?}");
        assert!(!text.contains("private") && !text.contains("secret"));
        // cut short and started again: counted from zero
        f.as_file().set_len(0).unwrap();
        std::io::Seek::rewind(f.as_file_mut()).unwrap();
        f.write_all(row("c", 1, json!([])).as_bytes()).unwrap();
        assert_eq!(s.update(f.path(), BITE).unwrap().tokens, Some(12));
    }
    #[test]
    fn unfinished_count_is_unknown() {
        let mut f = tempfile::NamedTempFile::new().unwrap();
        for i in 0..50 {
            f.write_all(row(&format!("m{i}"), 1, json!([])).as_bytes())
                .unwrap();
        }
        let mut s = Session::default();
        assert_eq!(s.update(f.path(), 900).unwrap().tokens, None);
        assert_eq!(s.update(f.path(), BITE).unwrap().tokens, Some(600));
    }
    #[test]
    fn says_what_is_happening() {
        let mut s = Session::default();
        for (i, f) in ["a.rs", "b.rs", "a.rs", "c.rs"].iter().enumerate() {
            s.line(&row(
                &i.to_string(),
                0,
                used("Read", json!({"file_path":format!("/x/{f}")})),
            ));
        }
        assert_eq!(s.detail(true).activity.as_deref(), Some("Reading 3 files"));
        for (cmd, want, doing) in [
            ("cd /secret && cargo test --offline", "Running tests", "run"),
            ("./gradlew :app:assembleDebug", "Building", "run"),
            ("TOKEN=abc curl https://secret", "Running a command", "run"),
            ("rg secret", "Searching files", "search"),
            ("git push", "Using git", "run"),
        ] {
            s.line(&row(cmd, 0, used("Bash", json!({"command":cmd}))));
            let d = s.detail(true);
            assert_eq!((d.activity.as_deref(), d.doing), (Some(want), Some(doing)));
            assert!(!format!("{d:?}").contains("secret"));
        }
    }
    #[test]
    fn subagents_running() {
        let mut s = Session::default();
        s.line(&row("a", 0, used("Agent", json!({"prompt":"x"}))));
        assert_eq!(s.detail(true).subagents, Some(1));
        s.line(r#"{"type":"user","toolUseResult":{"status":"async_launched"},"message":{"content":[{"type":"tool_result","tool_use_id":"tool-1"}]}}"#);
        assert_eq!(s.detail(true).subagents, Some(1));
        s.line(r#"{"type":"user","message":{"content":"<task-notification><tool-use-id>tool-1</tool-use-id>"}}"#);
        assert_eq!(s.detail(true).subagents, Some(0));
    }
}
