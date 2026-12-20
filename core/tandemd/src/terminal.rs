//! A real terminal on this laptop, opened from a phone that its user has allowed.
//!
//! Whoever opens one can do anything the user can, so a pairing token is not enough: the phone must also sign a
//! fresh challenge with a key it can only use after a fingerprint, and that key counts only once the user has
//! compared its code and allowed it here. Input and output are never logged, saved or put in an error message.
use crate::{
    auth, now,
    state::{Event, Shared, State, error},
};
use axum::{
    extract::{
        State as App,
        ws::{CloseFrame, Message, WebSocket, WebSocketUpgrade},
    },
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
};
use base64::{Engine, engine::general_purpose::STANDARD};
use futures_util::{Sink, SinkExt, StreamExt};
use p256::{
    ecdsa::{Signature, VerifyingKey, signature::Verifier},
    pkcs8::DecodePublicKey,
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    path::PathBuf,
    sync::atomic::{AtomicI64, Ordering},
    time::Duration,
};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    time::timeout,
};

const MOST: usize = 2;
const IDLE_MS: i64 = 15 * 60_000;

/// The phone's signing key. Asking stores it; only the user, at the laptop, can allow it.
#[derive(Serialize, Deserialize, Clone, PartialEq)]
pub struct Key {
    pub public: String,
    pub allowed: bool,
}
pub struct Open {
    pub device: String,
    pub since: i64,
}

fn verifying(public: &str) -> Option<VerifyingKey> {
    if public.len() > 400 {
        return None;
    }
    VerifyingKey::from_public_key_der(&STANDARD.decode(public).ok()?).ok()
}
/// Shown on both screens. Long enough that nobody can make another key with the same code.
pub fn check(device: &str, public: &str) -> String {
    let alphabet = b"ABCDEFGHJKMNPQRSTVWXYZ23456789";
    let digest = auth::hash(&format!("tandem-terminal-key\n{device}\n{public}"));
    let code: Vec<char> = digest[..12]
        .iter()
        .map(|b| alphabet[*b as usize % alphabet.len()] as char)
        .collect();
    let part = |i: usize| code[i * 4..i * 4 + 4].iter().collect::<String>();
    format!("{}-{}-{}", part(0), part(1), part(2))
}
pub fn signed_text(device: &str, nonce: &str) -> String {
    format!("tandem-terminal-open-v1\n{device}\n{nonce}")
}
fn verified(public: &str, device: &str, nonce: &str, signature: &str) -> bool {
    let check = || {
        let bytes = STANDARD.decode(signature).ok()?;
        let signature = Signature::from_der(&bytes).ok()?;
        verifying(public)?
            .verify(signed_text(device, nonce).as_bytes(), &signature)
            .ok()
    };
    signature.len() <= 200 && check().is_some()
}

impl State {
    pub fn terminal(&self, device: &str) -> Value {
        let key = self
            .devices
            .iter()
            .find(|d| d.id == device)
            .and_then(|d| d.terminal.as_ref());
        let state = match key {
            Some(k) if k.allowed => "on",
            Some(_) => "asking",
            None => "off",
        };
        json!({"type":"terminal","state":state,"check":key.map(|k|check(device,&k.public)),"persistent":tmux().is_some()})
    }
    pub fn terminals(&self) -> Value {
        let open: Vec<_> = self
            .terms
            .iter()
            .map(|(id, t)| json!({"id":id.to_string(),"device_id":t.device,"name":self.name(&t.device),"since":t.since}))
            .collect();
        json!({"type":"terminals","open":open})
    }
    fn may(&self, device: &str, public: &str) -> bool {
        !self.demo
            && self.devices.iter().any(|d| {
                d.id == device
                    && d.terminal
                        .as_ref()
                        .is_some_and(|k| k.allowed && k.public == public)
            })
    }
    pub fn terminal_ask(&mut self, device: &str, public: String) -> Option<Value> {
        if self.demo {
            return Some(error("not_allowed"));
        }
        if verifying(&public).is_none() {
            return Some(error("bad_request"));
        }
        let index = self.devices.iter().position(|d| d.id == device)?;
        let old = self.devices[index].terminal.clone();
        if old.as_ref().is_none_or(|k| k.public != public) {
            // A new key always starts not allowed, whatever the old one was.
            self.devices[index].terminal = Some(Key {
                public,
                allowed: false,
            });
            if self.save().is_err() {
                self.devices[index].terminal = old;
                return Some(error("bad_request"));
            }
            self.emit(Event::Desktop(self.device_list()));
            let name = self.devices[index].name.clone();
            tell(
                "Terminal requested",
                format!(
                    "{name} asks to use a terminal on this laptop. Open Look in Tandem to decide."
                ),
            );
        }
        Some(self.terminal(device))
    }
    /// `code` must be the one the user has just compared, so a key swapped in meanwhile is not allowed by mistake.
    pub fn terminal_set(&mut self, device: &str, on: bool, code: Option<&str>) -> Option<Value> {
        let Some(index) = self.devices.iter().position(|d| d.id == device) else {
            return Some(error("gone"));
        };
        let old = self.devices[index].terminal.clone();
        if on {
            let matches = old
                .as_ref()
                .is_some_and(|k| code.is_some_and(|c| c == check(device, &k.public)));
            if !matches {
                return Some(error("gone"));
            }
            self.devices[index].terminal.as_mut()?.allowed = true;
        } else {
            self.devices[index].terminal = None;
        }
        if self.save().is_err() {
            // Turning it off holds even if it could not be written down.
            if on {
                self.devices[index].terminal = old;
            }
            return Some(error("bad_request"));
        }
        self.emit(Event::Device(device.into(), self.terminal(device)));
        Some(self.device_list())
    }
}

fn tmux() -> Option<PathBuf> {
    std::env::split_paths(&std::env::var_os("PATH")?)
        .filter(|p| p.is_absolute())
        .map(|p| p.join("tmux"))
        .find(|p| p.is_file())
}
fn private(name: &str) -> bool {
    name.starts_with("TANDEM_")
        || name.starts_with("SYSTEMD_")
        || name.starts_with("CLAUDE")
        || [
            "TMUX",
            "TMUX_PANE",
            "INVOCATION_ID",
            "JOURNAL_STREAM",
            "NOTIFY_SOCKET",
            "MAINPID",
            "MANAGERPID",
            "LISTEN_FDS",
            "LISTEN_PID",
            "MEMORY_PRESSURE_WATCH",
            "MEMORY_PRESSURE_WRITE",
        ]
        .contains(&name)
}
fn command() -> (pty_process::Command, bool) {
    let shell = std::env::var_os("SHELL")
        .map(PathBuf::from)
        .filter(|p| p.is_absolute() && p.is_file())
        .unwrap_or_else(|| "/bin/sh".into());
    let (mut cmd, persistent) = match tmux() {
        Some(tmux) => (
            pty_process::Command::new(tmux).args(["-u", "new-session", "-A", "-s", "tandem"]),
            true,
        ),
        None => {
            let name = shell.file_name().unwrap_or_default().to_string_lossy();
            let login = format!("-{name}");
            (pty_process::Command::new(&shell).arg0(login), false)
        }
    };
    for (key, _) in std::env::vars_os() {
        if private(&key.to_string_lossy()) {
            cmd = cmd.env_remove(key);
        }
    }
    if let Some(home) = std::env::var_os("HOME") {
        cmd = cmd.current_dir(home);
    }
    (
        cmd.env("SHELL", shell)
            .env("TERM", "xterm-256color")
            .env("COLORTERM", "truecolor")
            .kill_on_drop(true),
        persistent,
    )
}
fn tell(summary: &'static str, body: String) {
    tokio::spawn(timeout(Duration::from_secs(4), async move {
        let bus = zbus::Connection::session().await.ok()?;
        let hints = std::collections::HashMap::<&str, zbus::zvariant::Value>::new();
        let body = body
            .replace('&', "&amp;")
            .replace('<', "&lt;")
            .replace('>', "&gt;");
        bus.call_method(
            Some("org.freedesktop.Notifications"),
            "/org/freedesktop/Notifications",
            Some("org.freedesktop.Notifications"),
            "Notify",
            &(
                "Tandem",
                0u32,
                "utilities-terminal",
                summary,
                body,
                Vec::<&str>::new(),
                hints,
                10_000i32,
            ),
        )
        .await
        .ok()
    }));
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
enum Control {
    Hello {
        token: String,
        protocol: u8,
    },
    Open {
        signature: String,
        cols: u16,
        rows: u16,
    },
    Resize {
        cols: u16,
        rows: u16,
    },
    Ping,
    #[serde(other)]
    Unknown,
}
fn control(m: Message) -> Option<Control> {
    let Message::Text(t) = m else { return None };
    serde_json::from_str(&t).ok()
}
fn size(cols: u16, rows: u16) -> pty_process::Size {
    pty_process::Size::new(rows.clamp(2, 400), cols.clamp(8, 500))
}

pub async fn upgrade(
    ws: WebSocketUpgrade,
    App(shared): App<Shared>,
    headers: HeaderMap,
) -> Response {
    // Only the phone app comes here, and it sends no Origin. Browsers and the desktop page always do.
    if headers.contains_key("origin") || shared.lock().unwrap().demo {
        return StatusCode::FORBIDDEN.into_response();
    }
    ws.max_frame_size(64 * 1024)
        .max_message_size(64 * 1024)
        .on_upgrade(move |socket| async move {
            let (mut tx, mut rx) = socket.split();
            let (code, last) = match session(&mut tx, &mut rx, &shared).await {
                Ok((code, reason)) => (1000, json!({"type":"exit","code":code,"reason":reason})),
                Err("unauthorized") => (4401, error("not_allowed")),
                Err(why) => (4403, error(why)),
            };
            let _ = timeout(Duration::from_secs(2), async {
                let _ = tx.send(Message::Text(last.to_string().into())).await;
                let _ = tx
                    .send(Message::Close(Some(CloseFrame {
                        code,
                        reason: "".into(),
                    })))
                    .await;
            })
            .await;
        })
}
async fn say(tx: &mut (impl Sink<Message> + Unpin), v: Value) -> Result<(), &'static str> {
    timeout(
        Duration::from_secs(5),
        tx.send(Message::Text(v.to_string().into())),
    )
    .await
    .ok()
    .and_then(Result::ok)
    .ok_or("gone")
}

/// `println!` panics when nobody reads the output any more, which must never take the service with it.
fn note(line: &str) {
    use std::io::Write;
    let _ = writeln!(std::io::stdout(), "{line}");
}
struct Listed(Shared, u64);
impl Drop for Listed {
    fn drop(&mut self) {
        let mut s = self.0.lock().unwrap();
        s.terms.remove(&self.1);
        s.emit(Event::Desktop(s.terminals()));
        note("Terminal closed");
    }
}

async fn session(
    tx: &mut futures_util::stream::SplitSink<WebSocket, Message>,
    rx: &mut futures_util::stream::SplitStream<WebSocket>,
    shared: &Shared,
) -> Result<(Option<i32>, &'static str), &'static str> {
    let first = timeout(Duration::from_secs(5), rx.next()).await;
    let Ok(Some(Ok(frame))) = first else {
        return Err("unauthorized");
    };
    let Some(Control::Hello { token, protocol: 1 }) = control(frame) else {
        return Err("unauthorized");
    };
    let (device, public) = {
        let s = shared.lock().unwrap();
        // Never the desktop's own token, so `loopback` is false here on purpose.
        let id =
            auth::identify(&s.local, &s.devices, &token, false, "phone").ok_or("unauthorized")?;
        let key = s
            .devices
            .iter()
            .find(|d| d.id == id)
            .and_then(|d| d.terminal.clone());
        let key = key.filter(|k| k.allowed).ok_or("not_allowed")?;
        (id, key.public)
    };
    // One challenge per connection and one try at it, so there is nothing to replay or guess.
    let nonce = auth::secret();
    say(
        tx,
        json!({"type":"challenge","device_id":device,"nonce":nonce,"expires_at":now()+30_000}),
    )
    .await?;
    let answer = timeout(Duration::from_secs(30), rx.next())
        .await
        .map_err(|_| "gone")?;
    let Some(Control::Open {
        signature,
        cols,
        rows,
    }) = answer.and_then(Result::ok).and_then(control)
    else {
        return Err("bad_request");
    };
    if !verified(&public, &device, &nonce, &signature) {
        return Err("not_allowed");
    }
    let key = rand::random::<u64>();
    let listed = {
        let mut s = shared.lock().unwrap();
        // It may have been turned off while the phone was waiting for a finger.
        if !s.may(&device, &public) {
            return Err("not_allowed");
        }
        if s.terms.len() >= MOST {
            return Err("busy");
        }
        s.terms.insert(
            key,
            Open {
                device: device.clone(),
                since: now(),
            },
        );
        s.emit(Event::Desktop(s.terminals()));
        note("Terminal opened");
        let name = s.name(&device).unwrap_or_else(|| "A phone".into());
        tell(
            "Terminal open",
            format!("{name} is using a terminal on this laptop."),
        );
        Listed(shared.clone(), key)
    };
    let (pty, pts) = pty_process::open().map_err(|_| "failed")?;
    pty.resize(size(cols, rows)).map_err(|_| "failed")?;
    let (cmd, persistent) = command();
    let mut child = cmd.spawn(pts).map_err(|_| "failed")?;
    let (mut output, mut input) = pty.into_split();
    say(tx, json!({"type":"opened","persistent":persistent})).await?;

    let used = AtomicI64::new(now());
    let push = async {
        let mut ping = tokio::time::interval(Duration::from_secs(20));
        let mut buffer = vec![0; 16 * 1024];
        loop {
            // The next read waits until the phone has taken this one, so a flood stops at the source.
            let frame = tokio::select! {
                n = output.read(&mut buffer) => match n {
                    Ok(n) if n > 0 => Message::Binary(buffer[..n].to_vec().into()),
                    _ => return "exited",
                },
                _ = ping.tick() => Message::Ping(Default::default()),
            };
            if tx.send(frame).await.is_err() {
                return "lost";
            }
        }
    };
    let pull = async {
        loop {
            let Ok(Some(Ok(frame))) = timeout(Duration::from_secs(45), rx.next()).await else {
                return "lost";
            };
            let quiet = matches!(frame, Message::Ping(_) | Message::Pong(_));
            match frame {
                Message::Binary(bytes) => {
                    used.store(now(), Ordering::Relaxed);
                    if input.write_all(&bytes).await.is_err() {
                        return "exited";
                    }
                }
                Message::Close(_) => return "lost",
                m => match control(m) {
                    Some(Control::Resize { cols, rows }) => {
                        used.store(now(), Ordering::Relaxed);
                        let _ = input.resize(size(cols, rows));
                    }
                    Some(Control::Ping | Control::Unknown) => (),
                    None if quiet => (),
                    _ => return "ended",
                },
            }
        }
    };
    let watch = async {
        let mut tick = tokio::time::interval(Duration::from_millis(300));
        loop {
            tick.tick().await;
            if now() - used.load(Ordering::Relaxed) > IDLE_MS {
                return "idle";
            }
            let s = shared.lock().unwrap();
            if !s.terms.contains_key(&key) || !s.may(&device, &public) {
                return "ended";
            }
        }
    };
    let reason = tokio::select! { r = push => r, r = pull => r, r = watch => r };
    drop((output, input, listed));
    // Ending the tmux client only detaches it; the session and everything in it goes on.
    let code = if reason == "exited" {
        timeout(Duration::from_secs(1), child.wait())
            .await
            .ok()
            .and_then(Result::ok)
            .and_then(|s| s.code())
    } else {
        None
    };
    let _ = child.start_kill();
    let _ = timeout(Duration::from_secs(1), child.wait()).await;
    Ok((code, reason))
}

#[cfg(test)]
mod tests {
    use super::*;
    use p256::{
        ecdsa::{SigningKey, signature::Signer},
        pkcs8::EncodePublicKey,
    };
    fn key(seed: u8) -> (SigningKey, String) {
        let k = SigningKey::from_slice(&[seed; 32]).unwrap();
        let der = k.verifying_key().to_public_key_der().unwrap();
        (k, STANDARD.encode(der.as_bytes()))
    }
    fn sign(k: &SigningKey, text: &str) -> String {
        let s: Signature = k.sign(text.as_bytes());
        STANDARD.encode(s.to_der().as_bytes())
    }
    #[test]
    fn signatures() {
        let ((a, public), (b, other)) = (key(1), key(2));
        let good = sign(&a, &signed_text("phone", "nonce"));
        assert!(verified(&public, "phone", "nonce", &good));
        assert!(!verified(&public, "phone", "another", &good));
        assert!(!verified(&public, "tablet", "nonce", &good));
        assert!(!verified(&other, "phone", "nonce", &good));
        assert!(!verified(
            &public,
            "phone",
            "nonce",
            &sign(&b, &signed_text("phone", "nonce"))
        ));
        for bad in ["", "AAAA", "not base64", &"A".repeat(4000)] {
            assert!(!verified(&public, "phone", "nonce", bad));
            assert!(verifying(bad).is_none());
        }
    }
    #[test]
    fn codes() {
        let ((_, a), (_, b)) = (key(1), key(2));
        assert_eq!(check("x", &a).len(), 14);
        assert_ne!(check("x", &a), check("x", &b));
        assert_ne!(check("x", &a), check("y", &a));
    }
    #[test]
    fn environment() {
        for k in [
            "TANDEM_STATE_DIR",
            "TMUX",
            "NOTIFY_SOCKET",
            "CLAUDE_CODE_SESSION",
        ] {
            assert!(private(k));
        }
        for k in ["PATH", "HOME", "TMUX_TMPDIR", "WAYLAND_DISPLAY"] {
            assert!(!private(k));
        }
    }
}
