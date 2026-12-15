//! One conversation, read as it grows, for the screen that shows it. Nothing here is kept or logged.
use crate::{codex, transcript};
use serde_json::{Value, json};
use std::{
    fs::File,
    io::{Read, Seek, SeekFrom},
    os::unix::fs::MetadataExt,
    path::{Path, PathBuf},
};

/// How far back opening a conversation looks, how many entries it shows and how long one may be.
const BACK: u64 = 2 << 20;
const ENTRIES: usize = 120;
const LONGEST: usize = 6000;
const BYTES: usize = 180_000;

pub struct Follow {
    pub id: String,
    path: PathBuf,
    codex: bool,
    file: (u64, u64),
    offset: u64,
    fresh: bool,
}
fn find(home: &Path, tool: &str, id: &str) -> Option<PathBuf> {
    if id.len() > 100 || !id.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-') {
        return None;
    }
    if tool == "codex" {
        let end = format!("{id}.jsonl");
        return codex::files(home)
            .into_iter()
            .map(|f| f.0)
            .find(|p| p.to_string_lossy().ends_with(&end));
    }
    let name = format!("{id}.jsonl");
    crate::agents::accounts(home).iter().find_map(|base| {
        std::fs::read_dir(base.join("projects"))
            .ok()?
            .flatten()
            .map(|d| d.path().join(&name))
            .find(|p| p.is_file())
    })
}
impl Follow {
    pub fn open(home: &Path, tool: &str, id: &str) -> Option<Self> {
        Some(Self::at(find(home, tool, id)?, tool == "codex", id))
    }
    fn at(path: PathBuf, codex: bool, id: &str) -> Self {
        Follow {
            id: id.into(),
            path,
            codex,
            file: (0, 0),
            offset: 0,
            fresh: true,
        }
    }
    /// What was added since the last look, or everything recent the first time. `None` when nothing changed.
    pub fn poll(&mut self) -> Option<Value> {
        let mut file = File::open(&self.path).ok()?;
        let meta = file.metadata().ok()?;
        let inode = (meta.dev(), meta.ino());
        if inode != self.file || meta.len() < self.offset {
            self.file = inode;
            self.fresh = true;
            self.offset = meta.len().saturating_sub(BACK);
        } else if meta.len() == self.offset {
            return None;
        }
        // Starting in the middle of the file means starting in the middle of a line.
        let cut = self.fresh && self.offset > 0;
        file.seek(SeekFrom::Start(self.offset)).ok()?;
        let mut data = Vec::new();
        file.take(BACK * 4).read_to_end(&mut data).ok()?;
        let end = data.iter().rposition(|b| *b == b'\n').map_or(0, |i| i + 1);
        self.offset += end as u64;
        let text = String::from_utf8_lossy(&data[..end]);
        let mut items = Vec::new();
        for line in text.lines().skip(usize::from(cut)) {
            let Ok(row) = serde_json::from_str::<Value>(line) else {
                continue;
            };
            if self.codex {
                codex_items(&row, &mut items)
            } else {
                claude_items(&row, &mut items)
            }
        }
        let reset = std::mem::take(&mut self.fresh);
        if items.is_empty() && !reset {
            return None;
        }
        let mut bytes = 0;
        let keep = items
            .iter()
            .rev()
            .take(ENTRIES)
            .take_while(|i| {
                bytes += i.to_string().len();
                bytes < BYTES
            })
            .count();
        let more = cut || keep < items.len();
        items.drain(..items.len() - keep);
        Some(json!({"type":"thread","id":self.id,"reset":reset,"more":reset && more,"items":items}))
    }
}
fn item(row: &Value, who: &str, text: &str, note: Option<&str>) -> Value {
    let cut = |s: &str| -> String {
        let mut t: String = s.chars().take(LONGEST).collect();
        if t.len() < s.len() {
            t.push('…');
        }
        t
    };
    json!({"at":transcript::stamp(row),"who":who,"text":cut(text),"note":note.map(cut)})
}
/// The user's own words, without the notes Claude Code adds around them.
fn spoken(text: &str) -> Option<String> {
    let mut left = text.to_owned();
    while let Some(a) = left.find("<system-reminder>") {
        let end = left[a..]
            .find("</system-reminder>")
            .map_or(left.len(), |b| a + b + 18);
        left.replace_range(a..end, "");
    }
    let t = left.trim();
    (!t.is_empty() && !t.starts_with('<')).then(|| t.to_owned())
}
fn claude_items(row: &Value, out: &mut Vec<Value>) {
    if row["isSidechain"] == true || row["isMeta"] == true || row["isCompactSummary"] == true {
        return;
    }
    let content = &row["message"]["content"];
    match row["type"].as_str() {
        Some("user") => {
            let blocks = content.as_array().into_iter().flatten();
            let texts = blocks
                .filter(|b| b["type"] == "text")
                .filter_map(|b| b["text"].as_str())
                .chain(content.as_str());
            for t in texts.filter_map(spoken) {
                out.push(item(row, "you", &t, None));
            }
        }
        // Something typed while Claude was busy.
        Some("attachment") if row["attachment"]["type"] == "queued_command" => {
            if let Some(t) = row["attachment"]["prompt"].as_str().and_then(spoken) {
                out.push(item(row, "you", &t, None))
            }
        }
        Some("assistant") => {
            for b in content.as_array().into_iter().flatten() {
                match b["type"].as_str() {
                    Some("text") => {
                        if let Some(t) = b["text"].as_str().map(str::trim).filter(|t| !t.is_empty())
                        {
                            out.push(item(row, "agent", t, None))
                        }
                    }
                    Some("tool_use") => {
                        let act = transcript::tool(b);
                        out.push(item(row, "tool", &act.text, b["input"]["command"].as_str()))
                    }
                    _ => (),
                }
            }
        }
        _ => (),
    }
}
fn codex_items(row: &Value, out: &mut Vec<Value>) {
    if let Some((user, text)) = codex::message(row) {
        out.push(item(row, if user { "you" } else { "agent" }, &text, None))
    } else if row["type"] == "response_item"
        && let Some((act, line)) = codex::tool(&row["payload"])
    {
        out.push(item(row, "tool", &act.text, line.as_deref()))
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    #[test]
    fn follows_a_claude_conversation() {
        let mut f = tempfile::NamedTempFile::new().unwrap();
        let add = |f: &mut tempfile::NamedTempFile, v: Value| writeln!(f, "{v}").unwrap();
        add(
            &mut f,
            json!({"type":"user","message":{"content":"Hello <system-reminder>hidden</system-reminder>"}}),
        );
        add(
            &mut f,
            json!({"type":"user","isMeta":true,"message":{"content":"meta"}}),
        );
        add(
            &mut f,
            json!({"type":"user","message":{"content":[{"type":"tool_result","content":"output"}]}}),
        );
        add(
            &mut f,
            json!({"type":"assistant","message":{"content":[{"type":"text","text":"Hi"},{"type":"tool_use","name":"Bash","input":{"command":"ls"}}]}}),
        );
        let mut t = Follow::at(f.path().into(), false, "a");
        let v = t.poll().unwrap();
        let said: Vec<_> = v["items"]
            .as_array()
            .unwrap()
            .iter()
            .map(|i| (i["who"].as_str().unwrap(), i["text"].as_str().unwrap()))
            .collect();
        assert_eq!(
            said,
            [
                ("you", "Hello"),
                ("agent", "Hi"),
                ("tool", "Looking through files")
            ]
        );
        assert_eq!(
            (&v["reset"], &v["items"][2]["note"]),
            (&json!(true), &json!("ls"))
        );
        assert!(t.poll().is_none());
        // half a line waits for its end
        let next =
            json!({"type":"assistant","message":{"content":[{"type":"text","text":"More"}]}})
                .to_string();
        f.write_all(&next.as_bytes()[..30]).unwrap();
        assert!(t.poll().is_none());
        f.write_all(&next.as_bytes()[30..]).unwrap();
        f.write_all(b"\n").unwrap();
        let v = t.poll().unwrap();
        assert_eq!(
            (&v["reset"], &v["items"][0]["text"]),
            (&json!(false), &json!("More"))
        );
    }
    #[test]
    fn a_long_conversation_fits_one_message() {
        let mut f = tempfile::NamedTempFile::new().unwrap();
        for i in 0..900 {
            writeln!(f, "{}", json!({"type":"assistant","message":{"content":[{"type":"text","text":format!("{i} {}", "é".repeat(5000))}]}})).unwrap();
        }
        let v = Follow::at(f.path().into(), false, "a").poll().unwrap();
        assert!(v.to_string().len() < proto::LIMIT && v["more"] == true);
        let items = v["items"].as_array().unwrap();
        assert!(
            items.len() > 5
                && items.last().unwrap()["text"]
                    .as_str()
                    .unwrap()
                    .starts_with("899 ")
        );
    }
    #[test]
    fn only_finds_plain_ids() {
        let home = tempfile::tempdir().unwrap();
        for id in ["../x", "a/b", "", "a b"] {
            assert!(Follow::open(home.path(), "claude", id).is_none());
        }
        let dir = home.path().join(".claude/projects/p");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("abc-1.jsonl"), "").unwrap();
        assert!(Follow::open(home.path(), "claude", "abc-1").is_some());
    }
}
