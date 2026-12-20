//! Hands a written message to an agent, by the way in that its own tool offers.
use proto::Agent;
use std::{collections::HashMap, process::Stdio, time::Duration};
use tokio::{io::AsyncWriteExt, process::Command};

pub const LONGEST: usize = 8000;

/// The terminal a process runs in, as `/dev/pts/3`.
fn tty(stat: &str) -> Option<String> {
    let nr: u32 = stat
        .rsplit_once(')')?
        .1
        .split_whitespace()
        .nth(4)?
        .parse()
        .ok()?;
    let (major, minor) = ((nr >> 8) & 0xfff, (nr & 0xff) | ((nr >> 12) & 0xfff00));
    (136..144)
        .contains(&major)
        .then(|| format!("/dev/pts/{}", (major - 136) * 256 + minor))
}
/// tmux panes by their terminal. Empty when tmux is missing or not running.
pub async fn panes() -> HashMap<String, String> {
    let list = ["list-panes", "-a", "-F", "#{pane_tty} #{pane_id}"];
    let out = crate::agents::output("tmux", &list, 2)
        .await
        .unwrap_or_default();
    String::from_utf8_lossy(&out)
        .lines()
        .filter_map(|l| l.split_once(' '))
        .map(|(a, b)| (a.into(), b.into()))
        .collect()
}
/// How a message can get to a Claude session: typed into its tmux pane, or by picking a finished one up again.
pub fn reach(a: &Agent, panes: &HashMap<String, String>) -> Option<String> {
    let Some(pid) = a.pid else {
        return matches!(a.state.as_deref(), Some("done" | "failed")).then(|| "resume".into());
    };
    let stat = crate::metrics::read(format!("/proc/{pid}/stat"))?;
    panes.contains_key(&tty(&stat)?).then(|| "tmux".into())
}
async fn run(mut cmd: Command, input: Option<&str>) -> Option<()> {
    cmd.stdin(if input.is_some() {
        Stdio::piped()
    } else {
        Stdio::null()
    })
    .stdout(Stdio::null())
    .stderr(Stdio::null())
    .kill_on_drop(true);
    let mut child = cmd.spawn().ok()?;
    if let Some(text) = input {
        child.stdin.take()?.write_all(text.as_bytes()).await.ok()?;
    }
    let done = tokio::time::timeout(Duration::from_secs(30), child.wait()).await;
    done.ok()?.ok()?.success().then_some(())
}
/// Sends `text`. The error is a short code for the screen that asked.
pub async fn say(a: &Agent, text: &str) -> Result<(), &'static str> {
    let text = text.trim();
    if text.is_empty() || text.chars().count() > LONGEST || text.contains('\0') {
        return Err("bad_request");
    }
    match a.reach.as_deref() {
        Some("queue") => {
            let mut c = Command::new("codex");
            c.args(["queue", "--resume", "--thread", &a.id])
                .arg(format!("--message={text}"));
            run(c, None).await.ok_or("failed")
        }
        Some("resume") => {
            let mut c = Command::new("claude");
            c.args(["--bg", "--resume", &a.id, "--", text]);
            match &a.account {
                Some(dir) => c.env("CLAUDE_CONFIG_DIR", dir),
                None => c.env_remove("CLAUDE_CONFIG_DIR"),
            };
            c.current_dir(a.cwd.as_deref().ok_or("failed")?);
            run(c, None).await.ok_or("failed")
        }
        Some("tmux") => {
            // Text typed into a question would pick one of its answers.
            if a.state.as_deref() == Some("needs") {
                return Err("answer_first");
            }
            let stat = a
                .pid
                .and_then(|p| crate::metrics::read(format!("/proc/{p}/stat")));
            let pane = panes()
                .await
                .remove(&stat.as_deref().and_then(tty).ok_or("gone")?);
            let pane = pane.ok_or("gone")?;
            let tmux = |args: &[&str]| {
                let mut c = Command::new("tmux");
                c.args(args);
                c
            };
            // Escape codes could end the paste early and press keys.
            let clean: String = text
                .chars()
                .filter(|c| !c.is_control() || *c == '\n')
                .collect();
            // Its own buffer, so two messages sent at once cannot swap places.
            let buffer = format!("tandem-{:x}", rand::random::<u64>());
            let sent = async {
                run(tmux(&["load-buffer", "-b", &buffer, "-"]), Some(&clean)).await?;
                run(
                    tmux(&["paste-buffer", "-p", "-d", "-b", &buffer, "-t", &pane]),
                    None,
                )
                .await?;
                tokio::time::sleep(Duration::from_millis(150)).await;
                run(tmux(&["send-keys", "-t", &pane, "Enter"]), None).await
            };
            sent.await.ok_or("failed")
        }
        _ => Err("no_way_in"),
    }
}
#[test]
fn terminals() {
    assert_eq!(
        tty("1 (a) b) S 1 1 1 34819 1").as_deref(),
        Some("/dev/pts/3")
    );
    assert_eq!(
        tty("1 (a) S 1 1 1 35072 1").as_deref(),
        Some("/dev/pts/256")
    );
    assert_eq!(tty("1 (a) S 1 1 1 0 1"), None);
}
#[tokio::test]
async fn refuses_what_it_cannot_deliver() {
    let mut a = Agent {
        state: Some("work".into()),
        ..Default::default()
    };
    assert_eq!(say(&a, "hello").await, Err("no_way_in"));
    a.reach = Some("tmux".into());
    a.state = Some("needs".into());
    assert_eq!(say(&a, "1").await, Err("answer_first"));
    assert_eq!(say(&a, "  ").await, Err("bad_request"));
    assert_eq!(say(&a, &"x".repeat(LONGEST + 1)).await, Err("bad_request"));
}
