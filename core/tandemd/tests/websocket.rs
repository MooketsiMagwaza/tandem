use futures_util::{SinkExt, StreamExt};
use serde_json::{Value, json};
use std::{
    fs,
    io::{BufRead, BufReader, Write},
    net::TcpListener,
    process::{Child, Command, Stdio},
    time::Duration,
};
use tokio_tungstenite::{
    MaybeTlsStream, WebSocketStream, connect_async,
    tungstenite::{Message, client::IntoClientRequest},
};
const BIN: &str = env!("CARGO_BIN_EXE_tandemd");
struct Server(Child);
impl Drop for Server {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}
type Socket = WebSocketStream<MaybeTlsStream<tokio::net::TcpStream>>;
async fn send(s: &mut Socket, v: Value) {
    s.send(Message::Text(v.to_string().into())).await.unwrap()
}
async fn read(s: &mut Socket, kind: &str) -> Value {
    tokio::time::timeout(Duration::from_secs(8), async {
        while let Some(Ok(frame)) = s.next().await {
            // The service also sends pings.
            let Message::Text(text) = frame else { continue };
            let v: Value = serde_json::from_str(&text).unwrap();
            assert!(
                matches!(serde_json::from_str::<proto::Server>(&text), Ok(msg) if !matches!(msg, proto::Server::Unknown)),
                "Invalid response type {}",
                v["type"]
            );
            if v["type"] == kind {
                return v;
            }
        }
        panic!("Disconnected before {kind}")
    })
    .await
    .unwrap()
}
/// The code the service hangs up with.
async fn closed(s: &mut Socket) -> u16 {
    tokio::time::timeout(Duration::from_secs(8), async {
        while let Some(Ok(frame)) = s.next().await {
            if let Message::Close(Some(frame)) = frame {
                return u16::from(frame.code);
            }
        }
        0
    })
    .await
    .unwrap()
}
fn hook(dir: &std::path::Path, port: u16) -> Child {
    let mut c = Command::new(BIN)
        .env("XDG_STATE_HOME", dir)
        .env("TANDEM_PORT", port.to_string())
        .args(["hook", "PermissionRequest"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    c.stdin
        .take()
        .unwrap()
        .write_all(br#"{"session_id":"test","tool_name":"Bash","tool_input":{"command":"sample"}}"#)
        .unwrap();
    c
}
#[test]
fn down() {
    let dir = tempfile::tempdir().unwrap();
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    fs::create_dir(dir.path().join("tandem")).unwrap();
    fs::write(dir.path().join("tandem/local.token"), "x").unwrap();
    let port = listener.local_addr().unwrap().port();
    drop(listener);
    let out = hook(dir.path(), port).wait_with_output().unwrap();
    assert!(out.status.success() && out.stdout.is_empty() && out.stderr.is_empty())
}
#[cfg(feature = "desktop")]
struct Player;
#[cfg(feature = "desktop")]
#[zbus::interface(name = "org.mpris.MediaPlayer2.Player")]
impl Player {
    async fn pause(&self) {}
    async fn play(&self) {}
    async fn next(&self) {}
    async fn previous(&self) {}
    async fn set_position(&self, _track: zbus::OwnedObjectPath, position: i64) {
        assert_eq!(position, 5000)
    }
    #[zbus(property)]
    fn metadata(&self) -> std::collections::HashMap<String, zbus::OwnedVariant> {
        let path = zbus::ObjectPath::try_from("/track").unwrap();
        [("mpris:trackid".to_string(), zbus::OwnedVariant::from(path))].into()
    }
}
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn protocol() {
    let temp = tempfile::tempdir().unwrap();
    use std::os::unix::fs::PermissionsExt;
    for bin in ["wpctl", "loginctl", "wl-copy", "wl-paste"] {
        let path = temp.path().join(bin);
        fs::write(
            &path,
            if bin == "wl-copy" {
                "#!/bin/sh\n/bin/cat >/dev/null"
            } else {
                "#!/bin/sh\nexit 0"
            },
        )
        .unwrap();
        fs::set_permissions(path, fs::Permissions::from_mode(0o700)).unwrap();
    }
    #[cfg(feature = "desktop")]
    let mut bus = Server(
        Command::new("dbus-daemon")
            .env("XDG_RUNTIME_DIR", temp.path())
            .args(["--session", "--nofork", "--print-address=1"])
            .arg(format!("--address=unix:path={}/bus", temp.path().display()))
            .stdout(Stdio::piped())
            .spawn()
            .unwrap(),
    );
    #[cfg(feature = "desktop")]
    let mut address = String::new();
    #[cfg(not(feature = "desktop"))]
    let address = "";
    #[cfg(feature = "desktop")]
    BufReader::new(bus.0.stdout.take().unwrap())
        .read_line(&mut address)
        .unwrap();
    #[cfg(feature = "desktop")]
    let _fake = zbus::connection::Builder::address(address.trim())
        .name("org.mpris.MediaPlayer2.Test")
        .serve_at("/org/mpris/MediaPlayer2", Player)
        .build()
        .await
        .unwrap();
    let mut server = Server(
        Command::new(BIN)
            .env("HOME", temp.path())
            .env("TMPDIR", temp.path())
            .env("PATH", temp.path())
            .env("DBUS_SESSION_BUS_ADDRESS", address.trim())
            .env_remove("WAYLAND_DISPLAY")
            .args(["run", "--port", "0", "--loopback-only"])
            .env("XDG_STATE_HOME", temp.path())
            .stdout(Stdio::piped())
            .spawn()
            .unwrap(),
    );
    let mut line = String::new();
    BufReader::new(server.0.stdout.take().unwrap())
        .read_line(&mut line)
        .unwrap();
    let port: u16 = line.trim().rsplit(':').next().unwrap().parse().unwrap();
    let endpoint = format!("ws://127.0.0.1:{port}/v1/ws");
    let mut bad = endpoint.as_str().into_client_request().unwrap();
    bad.headers_mut()
        .insert("Origin", "https://evil.invalid".parse().unwrap());
    assert!(connect_async(bad).await.is_err());
    let mut desk = connect_async(&endpoint).await.unwrap().0;
    let dir = temp.path().join("tandem");
    let token = fs::read_to_string(dir.join("local.token")).unwrap();
    send(
        &mut desk,
        json!({"type":"hello","protocol":1,"client":"desktop","token":token}),
    )
    .await;
    let hi = read(&mut desk, "welcome").await;
    assert_eq!(hi["demo"], false);
    assert_eq!(hi["headless"], !cfg!(feature = "desktop"));
    assert_eq!(hi["laptop"]["version"], env!("CARGO_PKG_VERSION"));
    read(&mut desk, "agents").await;
    send(
        &mut desk,
        json!({"type":"subscribe","topics":["phone","stats","procs"]}),
    )
    .await;
    read(&mut desk, "stats").await;
    read(&mut desk, "procs").await;
    send(&mut desk, json!({"type":"get_history","hours":24})).await;
    assert_eq!(
        read(&mut desk, "history").await["cpu"]
            .as_array()
            .unwrap()
            .len(),
        48
    );
    send(&mut desk, json!({"type":"pair_start"})).await;
    let pairing = read(&mut desk, "pairing").await;
    let body = json!({"code":pairing["code"],"name":"test","kind":"phone"}).to_string();
    let mut tcp = std::net::TcpStream::connect(("127.0.0.1", port)).unwrap();
    tcp.set_read_timeout(Some(Duration::from_secs(3))).unwrap();
    write!(tcp,"POST /v1/pair HTTP/1.1\r\nHost: localhost\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",body.len()).unwrap();
    let mut response = String::new();
    std::io::Read::read_to_string(&mut tcp, &mut response).unwrap();
    let pair: Value = serde_json::from_str(response.split_once("\r\n\r\n").unwrap().1).unwrap();
    assert!(pair["token"].is_string());
    assert!(
        !fs::read_to_string(dir.join("devices.json"))
            .unwrap()
            .contains(pair["token"].as_str().unwrap())
    );
    let http = |method: &str, path: &str, fields: &str, bytes: &[u8]| {
        let mut socket = std::net::TcpStream::connect(("127.0.0.1", port)).unwrap();
        socket
            .set_read_timeout(Some(Duration::from_secs(4)))
            .unwrap();
        write!(socket,"{method} /v1/{path} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\nAuthorization: Bearer {}\r\nContent-Length: {}\r\n{fields}\r\n",token.trim(),bytes.len()).unwrap();
        socket.write_all(bytes).unwrap();
        let mut data = vec![];
        std::io::Read::read_to_end(&mut socket, &mut data).unwrap();
        data
    };
    use sha2::{Digest, Sha256};
    let image = image::DynamicImage::new_rgba8(2, 2);
    let mut bytes = std::io::Cursor::new(vec![]);
    image.write_to(&mut bytes, image::ImageFormat::Png).unwrap();
    let bytes = bytes.into_inner();
    let hash = Sha256::digest(&bytes)
        .iter()
        .map(|x| format!("{x:02x}"))
        .collect::<String>();
    let url = format!("blob/{hash}");
    assert!(http("HEAD", &url, "", &[]).starts_with(b"HTTP/1.1 404"));
    assert!(http("PUT", &url, "Content-Type: image/png\r\n", &bytes).starts_with(b"HTTP/1.1 200"));
    assert!(http("HEAD", &url, "", &[]).starts_with(b"HTTP/1.1 200"));
    assert!(http("GET", &url, "", &[]).ends_with(&bytes));
    // Says nothing for too long. That is not a refusal, and the same pairing works right after.
    let mut late = connect_async(&endpoint).await.unwrap().0;
    assert_eq!(closed(&mut late).await, 4408);
    let mut phone = connect_async(&endpoint).await.unwrap().0;
    send(&mut phone,json!({"type":"hello","client":"phone","token":pair["token"],"protocol":1,"can_approve":true})).await;
    read(&mut phone, "welcome").await;
    let caps = read(&mut phone, "capabilities").await;
    assert_eq!(caps["features"]["files"], "on");
    if !cfg!(feature = "desktop") {
        for feature in ["lock", "media", "volume", "clipboard"] {
            assert_eq!(caps["features"][feature], "unsupported");
        }
    }
    send(&mut phone, json!({"type":"devices"})).await;
    assert_eq!(read(&mut phone, "error").await["code"], "not_allowed");
    send(
        &mut phone,
        json!({"type":"phone_do","req":"invalid","action":"threads"}),
    )
    .await;
    assert_eq!(read(&mut phone, "error").await["code"], "not_allowed");
    send(
        &mut desk,
        json!({"type":"laptop_do","req":"invalid","action":"lock"}),
    )
    .await;
    assert_eq!(read(&mut desk, "error").await["code"], "not_allowed");
    send(
        &mut phone,
        json!({"type":"capabilities","features":{"photos":"needs_permission"}}),
    )
    .await;
    read(&mut desk, "capabilities").await;
    send(
        &mut desk,
        json!({"type":"phone_do","req":"permission","action":"photos"}),
    )
    .await;
    assert_eq!(read(&mut desk, "result").await["code"], "needs_permission");
    send(
        &mut phone,
        json!({"type":"capabilities","features":{"photos":"on"}}),
    )
    .await;
    read(&mut desk, "capabilities").await;
    // Device messages must reach the open conversation without touching the clipboard.
    send(
        &mut phone,
        json!({"type":"laptop_do","req":"note","action":"chat_text","text":"☐ pack charger"}),
    )
    .await;
    let note = read(&mut desk, "chat_text").await;
    assert_eq!(note["text"], "☐ pack charger");
    assert_eq!(note["device_id"], pair["device_id"]);
    send(
        &mut desk,
        json!({"type":"result","req":note["req"],"ok":true}),
    )
    .await;
    assert_eq!(read(&mut phone, "result").await["req"], "note");
    send(
        &mut desk,
        json!({"type":"phone_do","req":"reply","action":"chat_text","text":"Done"}),
    )
    .await;
    let reply = read(&mut phone, "phone_do").await;
    assert_eq!(reply["text"], "Done");
    send(
        &mut phone,
        json!({"type":"result","req":reply["req"],"ok":true}),
    )
    .await;
    assert_eq!(read(&mut desk, "result").await["req"], "reply");
    for typ in ["media", "controls", "message", "call"] {
        send(&mut phone,json!({"type":typ,"source":"phone","thread_id":"x","message":{},"call":null,"media":null})).await;
        read(&mut desk, typ).await;
    }
    send(
        &mut desk,
        json!({"type":"phone_do","req":"expire","action":"threads"}),
    )
    .await;
    read(&mut phone, "phone_do").await;
    assert_eq!(
        tokio::time::timeout(Duration::from_secs(18), async {
            loop {
                let frame = desk.next().await.expect("lost desktop").unwrap();
                let Message::Text(t) = frame else { continue };
                let v: Value = serde_json::from_str(&t).unwrap();
                if v["req"] == "expire" {
                    break v["code"].clone();
                }
            }
        })
        .await
        .unwrap(),
        "timeout"
    );
    for action in [
        "notification_action",
        "notification_dismiss",
        "threads",
        "messages",
        "send_message",
        "call_log",
        "call",
        "dial",
        "photos",
        "photo",
        "media",
        "volume",
        "dnd",
        "ring",
        "clipboard",
        "offer_file",
    ] {
        send(&mut desk,json!({"type":"phone_do","req":"test","action":action,"transfer_id":"qwertyuio12345","size":8,"name":"file"})).await;
        let request = read(&mut phone, "phone_do").await;
        assert_eq!(request["action"], action);
        send(
            &mut phone,
            json!({"type":"result","req":request["req"],"ok":true,"data":[]}),
        )
        .await;
        assert_eq!(read(&mut desk, "result").await["req"], "test");
    }
    for op in ["play", "pause", "next", "previous", "seek"] {
        send(&mut phone,json!({"type":"laptop_do","req":"fake-player","action":"media","do":op,"position_ms":5})).await;
        assert_eq!(
            read(&mut phone, "result").await["ok"],
            cfg!(feature = "desktop"),
            "{op}"
        );
    }
    send(
        &mut phone,
        json!({"type":"laptop_do","req":"s","action":"clipboard","sensitive":true,"text":"fake"}),
    )
    .await;
    assert_eq!(read(&mut phone, "result").await["ok"], false);
    send(&mut phone,json!({"type":"laptop_do","req":"i","action":"clipboard","image":{"hash":hash,"mime":"image/png","size":bytes.len()}})).await;
    assert_eq!(
        read(&mut phone, "result").await["ok"],
        cfg!(feature = "desktop")
    );
    for action in ["lock", "volume", "media", "clipboard", "offer_file"] {
        send(&mut phone,json!({"type":"laptop_do","req":"l","action":action,"level":40,"do":"pause","text":"fixture","size":6,"transfer_id":"incoming-example","name":"../test.dat"})).await;
        let res = read(&mut phone, "result").await;
        assert_eq!(
            res["ok"],
            cfg!(feature = "desktop") || action == "offer_file",
            "{action}"
        );
    }
    let request = |range: &str, data: &str| {
        let mut c = std::net::TcpStream::connect(("127.0.0.1", port)).unwrap();
        c.set_read_timeout(Some(Duration::from_secs(3))).unwrap();
        write!(c,"PUT /v1/file/incoming-example HTTP/1.1\r\nHost: localhost\r\nAuthorization: Bearer {}\r\nContent-Range: bytes {range}/6\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{data}",pair["token"].as_str().unwrap(),data.len()).unwrap();
        let mut response = String::new();
        std::io::Read::read_to_string(&mut c, &mut response).unwrap();
        response.starts_with("HTTP/1.1 200")
    };
    assert!(request("0-2", "abc"));
    assert!(!request("0-2", "abc"));
    assert!(request("3-5", "def"));
    assert_eq!(
        fs::read(temp.path().join("Downloads/Tandem/test.dat")).unwrap(),
        b"abcdef"
    );
    // A file for the phone counts as saved when the phone says so, not when the last byte has gone out.
    let fetch = |id: &str, receipt: &str| {
        let mut c = std::net::TcpStream::connect(("127.0.0.1", port)).unwrap();
        c.set_read_timeout(Some(Duration::from_secs(3))).unwrap();
        write!(c,"GET /v1/file/{id} HTTP/1.1\r\nHost: localhost\r\nAuthorization: Bearer {}\r\nRange: bytes=0-\r\n{receipt}Connection: close\r\n\r\n",pair["token"].as_str().unwrap()).unwrap();
        let mut response = String::new();
        std::io::Read::read_to_string(&mut c, &mut response).unwrap();
        assert!(response.ends_with("abc"), "{response}");
    };
    for (id, receipt) in [
        ("to-a-new-phone", "Tandem-Receipt: 1\r\n"),
        ("to-an-old-phone", ""),
    ] {
        send(&mut desk,json!({"type":"phone_do","req":"f","action":"offer_file","transfer_id":id,"size":3,"name":"notes.txt"})).await;
        let asked = read(&mut phone, "phone_do").await;
        send(&mut phone,json!({"type":"result","req":asked["req"],"ok":true,"data":{"receipt":!receipt.is_empty()}})).await;
        read(&mut desk, "result").await;
        let put = http(
            "PUT",
            &format!("file/{id}"),
            "Content-Range: bytes 0-2/3\r\n",
            b"abc",
        );
        assert!(put.starts_with(b"HTTP/1.1 200"));
        let news = read(&mut desk, "transfer").await;
        assert_eq!(
            (&news["id"], &news["state"]),
            (&json!(id), &json!("active"))
        );
        fetch(id, receipt);
        let news = read(&mut desk, "transfer").await;
        let state = if receipt.is_empty() { "done" } else { "active" };
        assert_eq!((&news["id"], &news["state"]), (&json!(id), &json!(state)));
    }
    send(&mut phone,json!({"type":"transfer","id":"to-a-new-phone","name":"else","sent":3,"size":3,"state":"done","direction":"outgoing"})).await;
    let news = read(&mut desk, "transfer").await;
    assert_eq!(
        (&news["state"], &news["saved"], &news["name"]),
        (&json!("done"), &json!(true), &json!("notes.txt"))
    );
    // The command line waits for the same word, and fails when the phone could not keep the file.
    let file = temp.path().join("report.txt");
    fs::write(&file, "abc").unwrap();
    for (state, says) in [
        ("done", "Saved on the phone"),
        ("failed", "could not save it"),
    ] {
        let sender = Command::new(BIN)
            .env("XDG_STATE_HOME", temp.path())
            .env("TANDEM_PORT", port.to_string())
            .arg("send")
            .arg(&file)
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .unwrap();
        let asked = read(&mut phone, "phone_do").await;
        send(
            &mut phone,
            json!({"type":"result","req":asked["req"],"ok":true,"data":{"receipt":true}}),
        )
        .await;
        send(&mut phone,json!({"type":"transfer","id":asked["transfer_id"],"name":"report.txt","sent":3,"size":3,"state":state,"code":"storage","direction":"outgoing"})).await;
        let out = tokio::task::spawn_blocking(move || sender.wait_with_output().unwrap())
            .await
            .unwrap();
        assert_eq!(out.status.success(), state == "done");
        let text = [out.stdout, out.stderr].concat();
        assert!(String::from_utf8_lossy(&text).contains(says));
        assert_eq!(read(&mut desk, "transfer").await["state"], state);
    }
    // With no body to download the phone can report success before it acknowledges the offer.
    fs::write(&file, b"").unwrap();
    let mut sender = Command::new(BIN)
        .env("XDG_STATE_HOME", temp.path())
        .env("TANDEM_PORT", port.to_string())
        .arg("send")
        .arg(&file)
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let asked = read(&mut phone, "phone_do").await;
    assert_eq!(asked["size"], 0);
    send(&mut phone,json!({"type":"transfer","id":asked["transfer_id"],"name":"report.txt","sent":0,"size":0,"state":"done","direction":"outgoing"})).await;
    send(
        &mut phone,
        json!({"type":"result","req":asked["req"],"ok":true,"data":{"receipt":true}}),
    )
    .await;
    let until = std::time::Instant::now() + Duration::from_secs(4);
    while sender.try_wait().unwrap().is_none() {
        if std::time::Instant::now() > until {
            let _ = sender.kill();
            panic!("Missed early receipt");
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    let out = sender.wait_with_output().unwrap();
    assert!(out.status.success());
    assert_eq!(out.stdout, b"Saved on the phone\n");
    // An empty file is there as soon as it is offered, and the window hears of it.
    send(&mut phone,json!({"type":"laptop_do","req":"e","action":"offer_file","size":0,"transfer_id":"nothing-in-it","name":"empty.txt"})).await;
    assert_eq!(read(&mut phone, "result").await["ok"], true);
    loop {
        let m = read(&mut desk, "transfer").await;
        if m["id"] == "nothing-in-it" {
            assert_eq!(
                (&m["state"], &m["name"]),
                (&json!("done"), &json!("empty.txt"))
            );
            break;
        }
    }
    assert_eq!(
        fs::read(temp.path().join("Downloads/Tandem/empty.txt")).unwrap(),
        b""
    );
    send(&mut phone,json!({"type":"phone_notifications","notifications":[{"id":"one","app":"Test","at":10,"title":"First"}]})).await;
    while read(&mut desk, "phone").await["notifications"]
        .as_array()
        .unwrap()
        .is_empty()
    {}
    send(&mut phone,json!({"type":"phone_notification","notification":{"id":"one","app":"Test","at":11,"title":"Second"}})).await;
    let updated = read(&mut desk, "phone").await;
    assert_eq!(updated["notifications"].as_array().unwrap().len(), 1);
    assert_eq!(updated["notifications"][0]["title"], "Second");
    send(
        &mut phone,
        json!({"type":"phone_notification_removed","id":"one"}),
    )
    .await;
    assert_eq!(read(&mut desk, "phone").await["notifications"], json!([]));
    let range = http("GET", "file/incoming-example", "Range: bytes=2-4\r\n", &[]);
    assert!(range.starts_with(b"HTTP/1.1 206") && range.ends_with(b"cde"));
    send(
        &mut phone,
        json!({"type":"transfer_cancel","id":"incoming-example"}),
    )
    .await;
    read(&mut desk, "transfer_cancel").await;
    assert!(http("GET", "file/incoming-example", "", &[]).starts_with(b"HTTP/1.1 404"));
    send(&mut desk, json!({"type":"ring_phone"})).await;
    read(&mut phone, "ring").await;
    send(
        &mut phone,
        json!({"type":"phone_stats","phone":{"at":100,"model":"unit","version":"0.9.1","network":"wifi","cpu":null}}),
    )
    .await;
    loop {
        let phone = read(&mut desk, "phone").await;
        if !phone["phone"].is_null() {
            assert_eq!(phone["phone"]["version"], "0.9.1");
            break;
        }
    }
    // When it last reported is known while it is connected, and is on disk already in case this ends badly.
    send(&mut desk, json!({"type":"devices"})).await;
    let list = read(&mut desk, "devices").await;
    assert!(list["devices"][0]["seen_at"].is_i64());
    let kept: Value = serde_json::from_slice(&fs::read(dir.join("devices.json")).unwrap()).unwrap();
    assert!(kept[0]["seen_at"].is_i64(), "{kept}");
    send(&mut desk, json!({"type":"set_away","mode":"off"})).await;
    read(&mut desk, "away").await;
    assert!(
        hook(temp.path(), port)
            .wait_with_output()
            .unwrap()
            .stdout
            .is_empty()
    );
    send(&mut desk, json!({"type":"set_away","mode":"on"})).await;
    read(&mut desk, "away").await;
    // With conversations kept to the laptop, a request stays there too: nothing reaches the phone, and nobody waits for it.
    send(&mut desk, json!({"type":"set_sharing","agents":"off"})).await;
    while read(&mut phone, "sharing").await["agents"] != "off" {}
    let out = hook(temp.path(), port).wait_with_output().unwrap();
    assert!(out.stdout.is_empty(), "the laptop's own prompt takes over");
    // Switched off while a request is waiting, it is withdrawn.
    send(&mut desk, json!({"type":"set_sharing","agents":"read"})).await;
    while read(&mut phone, "sharing").await["agents"] != "read" {}
    let request = hook(temp.path(), port);
    while !read(&mut phone, "agents")
        .await
        .to_string()
        .contains("expires_at")
    {}
    send(&mut desk, json!({"type":"set_sharing","agents":"off"})).await;
    assert_eq!(read(&mut phone, "decided").await["decision"], "expired");
    assert!(
        !read(&mut phone, "agents")
            .await
            .to_string()
            .contains("expires_at")
    );
    assert!(request.wait_with_output().is_ok());
    send(&mut desk, json!({"type":"set_sharing","agents":"read"})).await;
    let request = hook(temp.path(), port);
    let id = loop {
        let v = read(&mut phone, "agents").await;
        if let Some(a) = v["agents"]
            .as_array()
            .and_then(|list| list.iter().find(|a| a["id"] == "test"))
        {
            break a["approval"]["id"].clone();
        }
    };
    assert!(id.is_string());
    let decide = json!({"type":"decide","approval_id":id,"decision":"deny"});
    send(&mut phone, decide.clone()).await;
    assert_eq!(read(&mut phone, "decided").await["decision"], "deny");
    let out = request.wait_with_output().unwrap();
    let decision: Value = serde_json::from_slice(&out.stdout).unwrap();
    assert_eq!(
        decision["hookSpecificOutput"]["decision"]["behavior"],
        "deny"
    );
    send(&mut phone, decide).await;
    assert_eq!(read(&mut phone, "error").await["code"], "gone");
    send(&mut phone, json!({"type":"call","call":{"state":"ringing","name":"Sample","number":null,"photo":null,"since":1}})).await;
    read(&mut desk, "call").await;
    // A second phone connects and rings. The desktop goes on showing the first one, and only that one is spoken to.
    send(&mut desk, json!({"type":"pair_start"})).await;
    let pairing = read(&mut desk, "pairing").await;
    let body = json!({"code":pairing["code"],"name":"other","kind":"phone"}).to_string();
    let answer = http(
        "POST",
        "pair",
        "Content-Type: application/json\r\n",
        body.as_bytes(),
    );
    let answer = String::from_utf8(answer).unwrap();
    let other: Value = serde_json::from_str(answer.split_once("\r\n\r\n").unwrap().1).unwrap();
    let mut second = connect_async(&endpoint).await.unwrap().0;
    send(&mut second,json!({"type":"hello","client":"phone","token":other["token"],"protocol":1,"can_approve":false})).await;
    read(&mut second, "welcome").await;
    send(&mut second, json!({"type":"call","call":{"state":"ringing","name":"Second","number":null,"photo":null,"since":2}})).await;
    send(&mut second, json!({"type":"ping"})).await;
    read(&mut second, "pong").await;
    send(
        &mut desk,
        json!({"type":"phone_do","req":"wrong","action":"threads","device_id":other["device_id"]}),
    )
    .await;
    let refused = tokio::time::timeout(Duration::from_secs(8), async {
        loop {
            if let Some(Ok(Message::Text(text))) = desk.next().await {
                assert!(!text.contains("Second"), "the other phone's call was shown");
                let v: Value = serde_json::from_str(&text).unwrap();
                if v["type"] == "result" {
                    return v;
                }
            }
        }
    })
    .await
    .unwrap();
    assert_eq!(refused["code"], "gone");
    // Both leave and come back, in either order. Whoever is back first is the one on screen, and nothing meant for one reaches the other.
    let (a, b) = (&pair, &other);
    for (early, late) in [(b, a), (a, b)] {
        let before = [phone, second];
        for mut gone in before {
            gone.close(None).await.unwrap();
        }
        while read(&mut desk, "phone").await["online"] != false {}
        let mut back = Vec::new();
        for who in [early, late] {
            let mut s = connect_async(&endpoint).await.unwrap().0;
            send(&mut s,json!({"type":"hello","client":"phone","token":who["token"],"protocol":1,"can_approve":true})).await;
            read(&mut s, "welcome").await;
            let name = if who == b { "Second" } else { "Sample" };
            // It cannot pass for the other one by saying so.
            send(&mut s, json!({"type":"call","device_id":"else","call":{"state":"ringing","name":name,"number":null,"photo":null,"since":2}})).await;
            send(&mut s, json!({"type":"ping"})).await;
            read(&mut s, "pong").await;
            back.push(s)
        }
        let call = read(&mut desk, "call").await;
        assert_eq!(call["device_id"], early["device_id"]);
        for kind in ["ring_phone", "phone_do"] {
            let ask = |who: &Value| json!({"type":kind,"req":"r","action":"clipboard","text":"x","device_id":who["device_id"]});
            let answer = if kind == "phone_do" {
                "result"
            } else {
                "error"
            };
            send(&mut desk, ask(late)).await;
            assert_eq!(read(&mut desk, answer).await["code"], "gone");
            send(&mut desk, ask(early)).await;
            let got = read(&mut back[0], if kind == "phone_do" { kind } else { "ring" }).await;
            if kind == "phone_do" {
                send(
                    &mut back[0],
                    json!({"type":"result","req":got["req"],"ok":true}),
                )
                .await;
                assert_eq!(
                    read(&mut desk, "result").await["device_id"],
                    early["device_id"]
                );
            }
        }
        // The other one was sent nothing at all.
        send(&mut back[1], json!({"type":"ping"})).await;
        while let Some(Ok(frame)) = back[1].next().await {
            let Message::Text(text) = frame else { continue };
            assert!(
                !text.contains("phone_do") && !text.contains("\"ring\""),
                "{text}"
            );
            if text.contains("pong") {
                break;
            }
        }
        let y = back.pop().unwrap();
        let x = back.pop().unwrap();
        (phone, second) = if early == a { (x, y) } else { (y, x) };
    }
    send(
        &mut desk,
        json!({"type":"forget","device_id":pair["device_id"]}),
    )
    .await;
    // Now the other one takes its place, with the call it had all along.
    assert_eq!(read(&mut desk, "call").await["call"]["name"], "Second");
    send(
        &mut desk,
        json!({"type":"forget","device_id":other["device_id"]}),
    )
    .await;
    while read(&mut desk, "devices").await["devices"] != json!([]) {}
    assert_eq!(closed(&mut phone).await, 4403);
    // It stays out when it comes back with the pairing it had.
    let mut again = connect_async(&endpoint).await.unwrap().0;
    send(&mut again,json!({"type":"hello","client":"phone","token":pair["token"],"protocol":1,"can_approve":true})).await;
    assert_eq!(closed(&mut again).await, 4401);
    // What a forgotten phone last said goes with it. A window opened later is told nothing of it.
    let mut later = connect_async(&endpoint).await.unwrap().0;
    send(
        &mut later,
        json!({"type":"hello","protocol":1,"client":"desktop","token":token}),
    )
    .await;
    let told = tokio::time::timeout(Duration::from_secs(8), async {
        let mut kinds = Vec::new();
        while let Some(Ok(frame)) = later.next().await {
            let Message::Text(text) = frame else { continue };
            let v: Value = serde_json::from_str(&text).unwrap();
            let kind = v["type"].as_str().unwrap().to_string();
            if kind == "clipboard" {
                break;
            }
            kinds.push(kind)
        }
        kinds
    })
    .await
    .unwrap();
    assert!(!told.iter().any(|k| k == "call" || k == "capabilities"));
}
