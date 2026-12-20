//! Reads Claude session transcripts as they grow. What leaves this module is counts, tool names, base file
//! names and the command that is running now: never prompts, replies or full paths.
use proto::Running;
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
    pub context: Option<u64>,
    pub model: Option<String>,
    pub command: Option<Running>,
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
    context: Option<u64>,
    model: Option<String>,
    log: Log,
    commands: Commands,
}
#[derive(Clone, PartialEq, Debug)]
pub struct Act {
    pub doing: &'static str,
    pub text: String,
    files: Vec<String>,
}
impl Act {
    pub fn new(doing: &'static str, text: impl Into<String>) -> Self {
        Act {
            doing,
            text: text.into(),
            files: vec![],
        }
    }
}
/// The last few things an agent did.
#[derive(Default)]
pub struct Log(VecDeque<(i64, Act)>);

/// Commands that have started and not ended yet, oldest first.
#[derive(Default)]
pub struct Commands(Vec<(String, Running, bool)>);
impl Commands {
    pub fn start(&mut self, id: &str, line: &str, note: Option<&str>, since: Option<i64>) {
        let short = |s: &str| s.trim().chars().take(400).collect::<String>();
        self.0.push((
            id.into(),
            Running {
                text: short(line),
                note: note.map(short),
                since,
                others: 0,
            },
            false,
        ));
        if self.0.len() > 40 {
            self.0.remove(0);
        }
    }
    pub fn end(&mut self, id: &str) {
        self.0.retain(|c| c.0 != id)
    }
    /// It went on in the background, so what the agent does next says nothing about it.
    fn detach(&mut self, id: &str) {
        for c in self.0.iter_mut().filter(|c| c.0 == id) {
            c.2 = true
        }
    }
    fn end_attached(&mut self) {
        self.0.retain(|c| c.2)
    }
    pub fn clear(&mut self) {
        self.0.clear()
    }
    /// The newest one the agent is waiting for, else the newest in the background.
    pub fn latest(&self) -> Option<Running> {
        let newest = self.0.iter().rev();
        let (_, c, _) = newest
            .clone()
            .find(|c| !c.2)
            .or_else(|| newest.clone().next())?;
        Some(Running {
            others: self.0.len() - 1,
            ..c.clone()
        })
    }
}
pub fn stamp(row: &Value) -> Option<i64> {
    let t = chrono::DateTime::parse_from_rfc3339(row["timestamp"].as_str()?).ok()?;
    Some(t.timestamp_millis())
}
/// Gives every new whole line since `offset` to `each`, up to [`BITE`]. Returns the file's identity, the new
/// offset, whether the end was reached, and whether this is another file than last time.
pub fn read_lines(
    path: &Path,
    file: (u64, u64),
    offset: u64,
    each: &mut dyn FnMut(&str),
) -> Option<((u64, u64), u64, bool, bool)> {
    read_bite(path, file, offset, BITE, each)
}
fn read_bite(
    path: &Path,
    last: (u64, u64),
    mut offset: u64,
    bite: u64,
    each: &mut dyn FnMut(&str),
) -> Option<((u64, u64), u64, bool, bool)> {
    let mut file = File::open(path).ok()?;
    let meta = file.metadata().ok()?;
    let id = (meta.dev(), meta.ino());
    let restarted = last != id || meta.len() < offset;
    if restarted {
        offset = 0;
    }
    file.seek(SeekFrom::Start(offset)).ok()?;
    let mut reader = BufReader::with_capacity(1 << 18, file);
    let stop = offset + bite;
    let mut line = Vec::new();
    while offset < stop {
        line.clear();
        let n = reader.read_until(b'\n', &mut line).ok()?;
        // A line without its end is still being written; take it next time.
        if n == 0 || line.last() != Some(&b'\n') {
            break;
        }
        offset += n as u64;
        each(&String::from_utf8_lossy(&line));
        line.clear();
    }
    Some((
        id,
        offset,
        offset + line.len() as u64 >= meta.len(),
        restarted,
    ))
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
pub fn command(line: &str) -> (&'static str, &'static str) {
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
pub fn tool(block: &Value) -> Act {
    let name = block["name"].as_str().unwrap_or("");
    let input = &block["input"];
    let file = base(&input["file_path"]).or_else(|| base(&input["notebook_path"]));
    let act = |doing, text: String| Act::new(doing, text);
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

impl Log {
    pub fn note(&mut self, at: i64, act: Act) {
        if let Some((when, last)) = self.0.back_mut() {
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
                self.0.pop_back();
                return self.note(at, act);
            }
        }
        self.0.push_back((at, act));
        if self.0.len() > 12 {
            self.0.pop_front();
        }
    }
    pub fn last(&self) -> Option<&Act> {
        self.0.back().map(|(_, a)| a)
    }
    pub fn view(&self) -> Option<Vec<Value>> {
        let newest = self.0.iter().rev();
        (!self.0.is_empty()).then(|| {
            newest
                .map(|(at, a)| json!({"at":at,"text":a.text}))
                .collect()
        })
    }
}
impl Session {
    fn update(&mut self, path: &Path, bite: u64) -> Option<Detail> {
        let mut lines = Vec::new();
        let (file, offset, complete, restarted) =
            read_bite(path, self.file, self.offset, bite, &mut |l| {
                // Only these can matter, and tool output can be very long.
                if l.contains("\"assistant\"")
                    || l.contains("tool_result")
                    || l.contains("task-notification")
                {
                    lines.push(l.to_owned())
                }
            })?;
        if restarted {
            *self = Session::default();
        }
        (self.file, self.offset) = (file, offset);
        for l in &lines {
            self.line(l);
        }
        Some(self.detail(complete))
    }
    fn line(&mut self, raw: &str) {
        if !raw.contains("\"type\":\"assistant\"") {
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
        let at = stamp(&row);
        // A new message means that whatever the last one was waiting for is over, even if it was cut off.
        if msg["id"].as_str().is_some_and(|id| id != self.message.0) {
            self.commands.end_attached();
        }
        self.count(msg);
        for block in msg["content"].as_array().into_iter().flatten() {
            let act = match block["type"].as_str() {
                Some("text") => Act::new("other", "Writing a reply"),
                Some("thinking") => Act::new("plan", "Thinking"),
                Some("tool_use") => {
                    if matches!(block["name"].as_str(), Some("Agent" | "Task"))
                        && let Some(id) = block["id"].as_str()
                    {
                        self.running.insert(id.into());
                    }
                    let input = &block["input"];
                    if let (Some("Bash"), Some(id), Some(line)) = (
                        block["name"].as_str(),
                        block["id"].as_str(),
                        input["command"].as_str(),
                    ) {
                        self.commands
                            .start(id, line, input["description"].as_str(), at);
                    }
                    tool(block)
                }
                _ => continue,
            };
            if let Some(at) = at {
                self.log.note(at, act);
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
        self.model = msg["model"]
            .as_str()
            .filter(|m| !m.starts_with('<'))
            .map(String::from)
            .or(self.model.take());
        let read = usage.get("cache_read_input_tokens").and_then(Value::as_u64);
        self.context = Some(n.saturating_add(read.unwrap_or(0)))
            .filter(|v| *v > 0)
            .or(self.context);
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
        let ended: Vec<_> = self
            .commands
            .0
            .iter()
            .map(|c| c.0.clone())
            .filter(|id| raw.contains(id.as_str()))
            .collect();
        for id in ended {
            if raw.contains("\"backgroundTaskId\"") || raw.contains("running in background with ID")
            {
                self.commands.detach(&id)
            } else {
                self.commands.end(&id)
            }
        }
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
    fn detail(&mut self, complete: bool) -> Detail {
        let last = self.log.last();
        Detail {
            activity: last.map(|a| a.text.clone()),
            doing: last.map(|a| a.doing),
            updated: self.log.0.back().map(|(at, _)| *at),
            tokens: (complete && !self.seen.is_empty()).then_some(self.tokens),
            subagents: complete.then_some(self.running.len()),
            context: self.context.filter(|_| complete),
            model: self.model.clone(),
            command: self.commands.latest().filter(|_| complete),
            log: self.log.view(),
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
            assert!(!format!("{:?} {:?}", d.activity, d.log).contains("secret"));
        }
    }
    #[test]
    fn knows_what_is_running() {
        let bash = |id: &str, line: &str| json!([{"type":"tool_use","id":id,"name":"Bash","input":{"command":line,"description":"Check it"}}]);
        let result = |id: &str, text: &str| {
            json!({"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":id,"content":text}]}}).to_string()
        };
        let mut s = Session::default();
        s.line(&row("a", 5, bash("t1", "cargo build")));
        let c = s.detail(true).command.unwrap();
        assert_eq!(
            (c.text.as_str(), c.note.as_deref(), c.others),
            ("cargo build", Some("Check it"), 0)
        );
        assert_eq!(s.detail(true).context, Some(5 + 10 + 9999 + 1));
        s.line(&result("t1", "Command running in background with ID: x"));
        s.line(&row("b", 0, bash("t2", "ls")));
        let c = s.detail(true).command.unwrap();
        assert_eq!((c.text.as_str(), c.others), ("ls", 1));
        s.line(&result("t2", "done"));
        assert_eq!(s.detail(true).command.unwrap().text, "cargo build");
        s.line(r#"{"type":"user","message":{"content":"<task-notification><tool-use-id>t1</tool-use-id>"}}"#);
        assert!(s.detail(true).command.is_none());
        // cut off without a result: over as soon as the next message starts
        s.line(&row("c", 0, bash("t3", "sleep 9")));
        s.line(&row("d", 0, json!([{"type":"text","text":"x"}])));
        assert!(s.detail(true).command.is_none());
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
