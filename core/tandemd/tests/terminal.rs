//! The terminal, end to end: a real service, a real shell, and every way in that must stay shut.
use base64::{Engine, engine::general_purpose::STANDARD};
use futures_util::{SinkExt, StreamExt};
use p256::{
    ecdsa::{Signature, SigningKey, signature::Signer},
    pkcs8::EncodePublicKey,
};
use serde_json::{Value, json};
use std::{
    fs,
    io::{BufRead, BufReader, Read, Write},
    path::Path,
    process::{Child, Command, Stdio},
    time::{Duration, Instant},
};
use tokio_tungstenite::{
    MaybeTlsStream, WebSocketStream, connect_async,
    tungstenite::{Message, client::IntoClientRequest},
};
type Socket = WebSocketStream<MaybeTlsStream<tokio::net::TcpStream>>;

struct Service {
    child: Child,
    port: u16,
    dir: tempfile::TempDir,
}
impl Drop for Service {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
        // Only the tmux server this test started, by its own socket.
        for d in fs::read_dir(self.dir.path()).unwrap().flatten() {
            if d.file_name().to_string_lossy().starts_with("tmux-") {
                let _ = Command::new("tmux")
                    .arg("-S")
                    .arg(d.path().join("default"))
                    .arg("kill-server")
                    .output();
            }
        }
    }
}
fn service(path: &str) -> Service {
    let dir = tempfile::tempdir().unwrap();
    let mut child = Command::new(env!("CARGO_BIN_EXE_tandemd"))
        .env("HOME", dir.path())
        // tmux also reads the user's configuration outside HOME on XDG desktops.
        .env("XDG_CONFIG_HOME", dir.path())
        .env("XDG_STATE_HOME", dir.path())
        .env("TMUX_TMPDIR", dir.path())
        .env("PATH", path)
        .env("SHELL", "/bin/sh")
        .env("TANDEM_PRIVATE", "leaked")
        .env("DBUS_SESSION_BUS_ADDRESS", "unix:path=/nonexistent")
        .args(["run", "--port", "0", "--loopback-only"])
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let mut line = String::new();
    BufReader::new(child.stdout.take().unwrap())
        .read_line(&mut line)
        .unwrap();
    let port = line.trim().rsplit(':').next().unwrap().parse().unwrap();
    Service { child, port, dir }
}
async fn send(s: &mut Socket, v: Value) {
    s.send(Message::Text(v.to_string().into())).await.unwrap()
}
async fn until(s: &mut Socket, kind: &str) -> Value {
    tokio::time::timeout(Duration::from_secs(8), async {
        loop {
            match s.next().await {
                Some(Ok(Message::Text(t))) => {
                    let v: Value = serde_json::from_str(&t).unwrap();
                    if v["type"] == kind {
                        return v;
                    }
                }
                Some(Ok(Message::Close(_)) | Err(_)) | None => panic!("closed before {kind}"),
                _ => (),
            }
        }
    })
    .await
    .unwrap_or_else(|_| panic!("no {kind}"))
}
/// Reads terminal bytes until `want` shows up.
async fn shows(s: &mut Socket, want: &str) -> String {
    let mut all = Vec::new();
    let found = tokio::time::timeout(Duration::from_secs(8), async {
        while let Some(Ok(m)) = s.next().await {
            if let Message::Binary(b) = m {
                all.extend_from_slice(&b);
                if String::from_utf8_lossy(&all).contains(want) {
                    return true;
                }
            }
        }
        false
    })
    .await;
    let text = String::from_utf8_lossy(&all).into_owned();
    assert_eq!(found, Ok(true), "wanted {want:?} in {text:?}");
    text
}
async fn types(s: &mut Socket, text: &[u8]) {
    s.send(Message::Binary(text.to_vec().into())).await.unwrap()
}
struct Phone {
    token: String,
    id: String,
    key: SigningKey,
    socket: Socket,
}
impl Service {
    async fn connect(&self, path: &str) -> Socket {
        connect_async(format!("ws://127.0.0.1:{}/v1/{path}", self.port))
            .await
            .unwrap()
            .0
    }
    async fn desk(&self) -> Socket {
        let mut s = self.connect("ws").await;
        let token = fs::read_to_string(self.dir.path().join("tandem/local.token")).unwrap();
        send(
            &mut s,
            json!({"type":"hello","protocol":1,"client":"desktop","token":token}),
        )
        .await;
        until(&mut s, "terminals").await;
        s
    }
    async fn phone(&self, desk: &mut Socket, seed: u8) -> Phone {
        send(desk, json!({"type":"pair_start"})).await;
        let code = until(desk, "pairing").await["code"].clone();
        let body = json!({"code":code,"name":"Test phone","kind":"phone"}).to_string();
        let mut tcp = std::net::TcpStream::connect(("127.0.0.1", self.port)).unwrap();
        tcp.set_read_timeout(Some(Duration::from_secs(3))).unwrap();
        write!(tcp, "POST /v1/pair HTTP/1.1\r\nHost: localhost\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len()).unwrap();
        let mut text = String::new();
        tcp.read_to_string(&mut text).unwrap();
        let v: Value = serde_json::from_str(text.split_once("\r\n\r\n").unwrap().1).unwrap();
        let token = v["token"].as_str().unwrap().to_owned();
        let mut socket = self.connect("ws").await;
        send(
            &mut socket,
            json!({"type":"hello","protocol":1,"client":"phone","token":token}),
        )
        .await;
        assert_eq!(until(&mut socket, "terminal").await["state"], "off");
        Phone {
            token,
            id: v["device_id"].as_str().unwrap().into(),
            key: SigningKey::from_slice(&[seed; 32]).unwrap(),
            socket,
        }
    }
    async fn allow(&self, desk: &mut Socket, p: &mut Phone) {
        let public = STANDARD.encode(
            p.key
                .verifying_key()
                .to_public_key_der()
                .unwrap()
                .as_bytes(),
        );
        send(
            &mut p.socket,
            json!({"type":"terminal_ask","public_key":public}),
        )
        .await;
        let asked = until(&mut p.socket, "terminal").await;
        assert_eq!(asked["state"], "asking");
        // The wrong code does nothing.
        send(
            desk,
            json!({"type":"terminal_set","device_id":p.id,"on":true,"check":"AAAA-AAAA-AAAA"}),
        )
        .await;
        assert_eq!(until(desk, "error").await["code"], "gone");
        send(
            desk,
            json!({"type":"terminal_set","device_id":p.id,"on":true,"check":asked["check"]}),
        )
        .await;
        assert_eq!(until(&mut p.socket, "terminal").await["state"], "on");
    }
    async fn challenge(&self, p: &Phone) -> (Socket, Value) {
        let mut s = self.connect("term").await;
        send(&mut s, json!({"type":"hello","token":p.token,"protocol":1})).await;
        let c = until(&mut s, "challenge").await;
        (s, c)
    }
    async fn open(&self, p: &Phone) -> (Socket, Value) {
        let mut s = self.enter(p, json!({})).await;
        let opened = until(&mut s, "opened").await;
        (s, opened)
    }
    /// Signs in and asks for what `more` says, without waiting for the answer.
    async fn enter(&self, p: &Phone, more: Value) -> Socket {
        let (mut s, c) = self.challenge(p).await;
        let signature = sign(&p.key, &p.id, c["nonce"].as_str().unwrap());
        let mut ask = json!({"type":"open","signature":signature,"cols":100,"rows":30});
        ask.as_object_mut()
            .unwrap()
            .extend(more.as_object().unwrap().clone());
        send(&mut s, ask).await;
        s
    }
}
fn sign(key: &SigningKey, device: &str, nonce: &str) -> String {
    let s: Signature = key.sign(format!("tandem-terminal-open-v1\n{device}\n{nonce}").as_bytes());
    STANDARD.encode(s.to_der().as_bytes())
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn stays_shut() {
    let svc = service("/nonexistent");
    let mut desk = svc.desk().await;
    let mut p = svc.phone(&mut desk, 1).await;

    let mut web = format!("ws://127.0.0.1:{}/v1/term", svc.port)
        .into_client_request()
        .unwrap();
    web.headers_mut()
        .insert("Origin", "tauri://localhost".parse().unwrap());
    assert!(connect_async(web).await.is_err(), "any Origin is refused");

    let local = fs::read_to_string(svc.dir.path().join("tandem/local.token")).unwrap();
    for (token, why) in [
        (p.token.as_str(), "switch is off"),
        (local.trim(), "desktop token"),
        ("x", "unknown token"),
    ] {
        let mut s = svc.connect("term").await;
        send(&mut s, json!({"type":"hello","token":token,"protocol":1})).await;
        assert_eq!(until(&mut s, "error").await["code"], "not_allowed", "{why}");
    }
    // A phone can ask but never grant.
    send(
        &mut p.socket,
        json!({"type":"terminal_set","device_id":p.id,"on":true}),
    )
    .await;
    assert_eq!(until(&mut p.socket, "error").await["code"], "not_allowed");
    send(
        &mut p.socket,
        json!({"type":"terminal_ask","public_key":"AAAA"}),
    )
    .await;
    assert_eq!(until(&mut p.socket, "error").await["code"], "bad_request");

    svc.allow(&mut desk, &mut p).await;
    let (_first, old) = svc.challenge(&p).await;
    let stale = sign(&p.key, &p.id, old["nonce"].as_str().unwrap());
    let other = SigningKey::from_slice(&[9; 32]).unwrap();
    for case in ["reused challenge", "another key", "garbage"] {
        let (mut s, c) = svc.challenge(&p).await;
        let signature = match case {
            "reused challenge" => stale.clone(),
            "another key" => sign(&other, &p.id, c["nonce"].as_str().unwrap()),
            _ => "AAAA".into(),
        };
        send(
            &mut s,
            json!({"type":"open","signature":signature,"cols":80,"rows":24}),
        )
        .await;
        assert_eq!(
            until(&mut s, "error").await["code"],
            "not_allowed",
            "{case}"
        );
    }
    // Asking with a new key takes the permission away until it is allowed again.
    p.key = other;
    let public = STANDARD.encode(
        p.key
            .verifying_key()
            .to_public_key_der()
            .unwrap()
            .as_bytes(),
    );
    send(
        &mut p.socket,
        json!({"type":"terminal_ask","public_key":public}),
    )
    .await;
    assert_eq!(until(&mut p.socket, "terminal").await["state"], "asking");
    let mut s = svc.connect("term").await;
    send(&mut s, json!({"type":"hello","token":p.token,"protocol":1})).await;
    assert_eq!(until(&mut s, "error").await["code"], "not_allowed");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn expires() {
    let svc = service("/nonexistent");
    let mut desk = svc.desk().await;
    let mut p = svc.phone(&mut desk, 1).await;
    svc.allow(&mut desk, &mut p).await;
    let (mut s, c) = svc.challenge(&p).await;
    tokio::time::sleep(Duration::from_millis(30_500)).await;
    let signature = sign(&p.key, &p.id, c["nonce"].as_str().unwrap());
    let _ = s
        .send(Message::Text(
            json!({"type":"open","signature":signature,"cols":80,"rows":24})
                .to_string()
                .into(),
        ))
        .await;
    assert_eq!(until(&mut s, "error").await["code"], "gone");
}

fn memory(pid: u32) -> u64 {
    let s = fs::read_to_string(format!("/proc/{pid}/status")).unwrap();
    let line = s.lines().find(|l| l.starts_with("VmRSS:")).unwrap();
    line.split_whitespace().nth(1).unwrap().parse().unwrap()
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn plain_shell() {
    let svc = service("/nonexistent");
    let mut desk = svc.desk().await;
    let mut p = svc.phone(&mut desk, 1).await;
    svc.allow(&mut desk, &mut p).await;
    let (mut a, opened) = svc.open(&p).await;
    assert_eq!(opened["persistent"], false);
    let list = until(&mut desk, "terminals").await;
    assert_eq!(list["open"][0]["name"], "Test phone");

    types(
        &mut a,
        b"PATH=/usr/bin; echo \"[$TANDEM_PRIVATE]\" $((40+2))\n",
    )
    .await;
    shows(&mut a, "[] 42").await;
    // A character cut in half by a frame border arrives whole.
    let text = "echo caf\u{e9}-\u{2713}-$((1+1))\n".as_bytes();
    let cut = text.iter().position(|b| *b > 0xc0).unwrap() + 1;
    types(&mut a, &text[..cut]).await;
    types(&mut a, &text[cut..]).await;
    shows(&mut a, "caf\u{e9}-\u{2713}-2").await;
    send(&mut a, json!({"type":"resize","cols":123,"rows":45})).await;
    types(&mut a, b"stty size\n").await;
    shows(&mut a, "45 123").await;

    // Two at most.
    let (mut b, _) = svc.open(&p).await;
    let (mut c, ch) = svc.challenge(&p).await;
    let signature = sign(&p.key, &p.id, ch["nonce"].as_str().unwrap());
    send(
        &mut c,
        json!({"type":"open","signature":signature,"cols":80,"rows":24}),
    )
    .await;
    assert_eq!(until(&mut c, "error").await["code"], "busy");

    // A flood nobody reads is held back at the source instead of piling up here.
    types(&mut b, b"PATH=/usr/bin; yes tandem-flood\n").await;
    tokio::time::sleep(Duration::from_secs(2)).await;
    let before = memory(svc.child.id());
    tokio::time::sleep(Duration::from_secs(6)).await;
    let after = memory(svc.child.id());
    assert!(after < before + 8_000, "grew from {before} to {after} kB");

    // End, at the laptop.
    while until(&mut desk, "terminals").await["open"]
        .as_array()
        .unwrap()
        .len()
        != 2
    {}
    send(
        &mut desk,
        json!({"type":"terminal_end","id":list["open"][0]["id"]}),
    )
    .await;
    let t = Instant::now();
    assert_eq!(until(&mut a, "exit").await["reason"], "ended");
    assert!(t.elapsed() < Duration::from_secs(1));

    // Forgetting the phone closes the other, even though it is stuck in the flood.
    send(&mut desk, json!({"type":"forget","device_id":p.id})).await;
    let t = Instant::now();
    while !until(&mut desk, "terminals").await["open"]
        .as_array()
        .unwrap()
        .is_empty()
    {}
    assert!(t.elapsed() < Duration::from_secs(1));
    let mut s = svc.connect("term").await;
    send(&mut s, json!({"type":"hello","token":p.token,"protocol":1})).await;
    assert_eq!(until(&mut s, "error").await["code"], "not_allowed");
}

fn has_tmux(path: &str) -> bool {
    path.split(':').any(|d| Path::new(d).join("tmux").is_file())
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn survives_a_lost_connection() {
    if !has_tmux("/usr/bin:/bin") {
        eprintln!("tmux is not installed; skipped");
        return;
    }
    let svc = service("/usr/bin:/bin");
    let mut desk = svc.desk().await;
    let mut p = svc.phone(&mut desk, 1).await;
    svc.allow(&mut desk, &mut p).await;
    let (mut a, opened) = svc.open(&p).await;
    assert_eq!(opened["persistent"], true);
    types(&mut a, b"KEPT=still-$((3*3)); echo ready-$((1+1))\n").await;
    shows(&mut a, "ready-2").await;
    drop(a);
    while !until(&mut desk, "terminals").await["open"]
        .as_array()
        .unwrap()
        .is_empty()
    {}
    let (mut b, _) = svc.open(&p).await;
    types(&mut b, b"echo \"$KEPT\" [$TANDEM_PRIVATE]\n").await;
    shows(&mut b, "still-9 []").await;
    // Leaving the shell ends it, with its exit code.
    types(&mut b, b"exit\n").await;
    assert_eq!(until(&mut b, "exit").await["reason"], "exited");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn keeps_several_sessions() {
    if !has_tmux("/usr/bin:/bin") {
        eprintln!("tmux is not installed; skipped");
        return;
    }
    let svc = service("/usr/bin:/bin");
    let home = svc.dir.path();
    // A Claude that only the login shell can find, as with most ways of installing it.
    fs::create_dir_all(home.join("tools")).unwrap();
    fs::create_dir_all(home.join("shop")).unwrap();
    let tool = home.join("tools/claude");
    fs::write(
        &tool,
        "#!/bin/sh\necho \"claude in $PWD\"\nread line\necho \"heard $line\"\n",
    )
    .unwrap();
    use std::os::unix::fs::PermissionsExt;
    fs::set_permissions(&tool, fs::Permissions::from_mode(0o755)).unwrap();
    fs::write(home.join(".profile"), "PATH=\"$HOME/tools:$PATH\"\n").unwrap();

    let mut desk = svc.desk().await;
    let mut p = svc.phone(&mut desk, 1).await;
    send(&mut p.socket, json!({"type":"terminal_sessions"})).await;
    assert_eq!(until(&mut p.socket, "error").await["code"], "not_allowed");
    svc.allow(&mut desk, &mut p).await;

    let mut a = svc
        .enter(&p, json!({"start":"claude","folder":"~/shop"}))
        .await;
    let first = until(&mut a, "opened").await["session"].clone();
    assert_eq!(first, "tandem-1");
    shows(&mut a, "/shop").await;
    drop(a);
    let mut b = svc.enter(&p, json!({"start":"shell"})).await;
    assert_eq!(until(&mut b, "opened").await["session"], "tandem-2");

    send(&mut p.socket, json!({"type":"terminal_sessions"})).await;
    let list = until(&mut p.socket, "sessions").await;
    let one = |id: &str| {
        let all = list["sessions"].as_array().unwrap();
        all.iter().find(|s| s["id"] == id).unwrap().clone()
    };
    assert_eq!(list["sessions"].as_array().unwrap().len(), 2);
    assert_eq!(
        (&one("tandem-1")["kind"], &one("tandem-1")["folder"]),
        (&json!("claude"), &json!("~/shop"))
    );
    assert_eq!(one("tandem-2")["kind"], "shell");
    assert_eq!(one("tandem-1")["ended"], false);

    // Back to the first one, which has been waiting. When the tool ends, a shell is left.
    let mut a = svc.enter(&p, json!({"session":"tandem-1"})).await;
    until(&mut a, "opened").await;
    types(&mut a, b"hello\n").await;
    shows(&mut a, "heard hello").await;
    types(&mut a, b"echo left-$((2+3))\n").await;
    shows(&mut a, "left-5").await;
    send(&mut p.socket, json!({"type":"terminal_sessions"})).await;
    let list = until(&mut p.socket, "sessions").await;
    let ended = |id: &str| {
        let all = list["sessions"].as_array().unwrap();
        all.iter().find(|s| s["id"] == id).unwrap()["ended"].clone()
    };
    assert_eq!(
        (ended("tandem-1"), ended("tandem-2")),
        (json!(true), json!(false))
    );
    drop(a);

    send(
        &mut p.socket,
        json!({"type":"terminal_close","session":"tandem-1"}),
    )
    .await;
    let left = until(&mut p.socket, "sessions").await;
    assert_eq!(left["sessions"].as_array().unwrap().len(), 1);
    drop(b);
    for (ask, why) in [
        (json!({"session":"tandem-1"}), "no_session"),
        (json!({"session":"tandem-2; ls"}), "no_session"),
        (json!({"start":"claude","folder":"~/nowhere"}), "no_folder"),
    ] {
        let mut s = svc.enter(&p, ask).await;
        assert_eq!(until(&mut s, "error").await["code"], why);
    }
}
