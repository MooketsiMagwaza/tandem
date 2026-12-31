//! Agents from end to end, with stand-ins for `claude`, `codex` and `tmux`.
use futures_util::{SinkExt, StreamExt};
use serde_json::{Value, json};
use std::{
    fs,
    io::{BufRead, BufReader, Write},
    os::unix::fs::PermissionsExt,
    path::Path,
    process::{Child, Command, Stdio},
    time::Duration,
};
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream, connect_async, tungstenite::Message};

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
async fn until(s: &mut Socket, what: &str, ok: impl Fn(&Value) -> bool) -> Value {
    tokio::time::timeout(Duration::from_secs(12), async {
        loop {
            if let Message::Text(t) = s.next().await.expect("closed").unwrap() {
                let known = serde_json::from_str::<proto::Server>(&t).unwrap();
                assert!(!matches!(known, proto::Server::Unknown), "unknown: {t}");
                let v: Value = serde_json::from_str(&t).unwrap();
                if ok(&v) {
                    return v;
                }
            }
        }
    })
    .await
    .unwrap_or_else(|_| panic!("never came: {what}"))
}
fn program(dir: &Path, name: &str, script: &str) {
    let path = dir.join(name);
    fs::write(&path, format!("#!/bin/sh\n{script}\n")).unwrap();
    fs::set_permissions(path, fs::Permissions::from_mode(0o700)).unwrap();
}
fn start(home: &Path) -> (Server, u16) {
    let mut server = Server(
        Command::new(env!("CARGO_BIN_EXE_tandemd"))
            .env_clear()
            .env("HOME", home)
            .env("PATH", format!("{}:/usr/bin:/bin", home.display()))
            .env("XDG_STATE_HOME", home)
            .args(["run", "--port", "0", "--loopback-only"])
            .stdout(Stdio::piped())
            .spawn()
            .unwrap(),
    );
    let mut line = String::new();
    BufReader::new(server.0.stdout.take().unwrap())
        .read_line(&mut line)
        .unwrap();
    let port = line.trim().rsplit(':').next().unwrap().parse().unwrap();
    (server, port)
}
async fn join(port: u16, token: &str, client: &str) -> Socket {
    let url = format!("ws://127.0.0.1:{port}/v1/ws");
    let mut s = connect_async(url).await.unwrap().0;
    send(
        &mut s,
        json!({"type":"hello","protocol":1,"client":client,"token":token.trim()}),
    )
    .await;
    s
}
fn codex(kind: &str, payload: Value) -> String {
    json!({"timestamp":chrono::Utc::now().to_rfc3339(),"type":kind,"payload":payload}).to_string()
        + "\n"
}
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn agents() {
    let temp = tempfile::tempdir().unwrap();
    let home = temp.path();
    let pid = std::process::id();
    program(home, "loginctl", "exit 0");
    program(
        home,
        "claude",
        &format!(
            r#"[ "$1" = agents ] && echo '[{{"sessionId":"live-1","pid":{pid},"cwd":"/x/shop","name":"Live","status":"busy"}},{{"sessionId":"over-1","cwd":"{}","name":"Over","state":"done"}}]' || printf '%s|' "$@" >"$HOME/claude.txt""#,
            home.display()
        ),
    );
    program(home, "codex", r#"printf '%s|' "$@" >"$HOME/codex.txt""#);
    program(home, "tmux", "exit 1");
    let claude = home.join(".claude/projects/-x-shop");
    fs::create_dir_all(&claude).unwrap();
    let talk = claude.join("live-1.jsonl");
    let said = |id: &str, block: Value| {
        json!({"type":"assistant","timestamp":"2026-01-01T00:00:00Z","message":{"id":id,"content":[block],"usage":{"input_tokens":5,"output_tokens":5}}}).to_string() + "\n"
    };
    fs::write(&talk, said("m1", json!({"type":"tool_use","id":"t1","name":"Bash","input":{"command":"make secret-target"}}))).unwrap();
    let days = home.join(".codex/sessions/2026/01/01");
    fs::create_dir_all(&days).unwrap();
    fs::write(days.join("rollout-cx-1.jsonl"),
        codex("session_meta", json!({"id":"cx-1","cwd":"/x/docs"}))
            + &codex("event_msg", json!({"type":"task_started"}))
            + &codex("response_item", json!({"type":"message","role":"user","content":[{"text":"Tidy the docs"}]}))
            + &codex("event_msg", json!({"type":"token_count","rate_limits":{"primary":{"used_percent":20,"window_minutes":300}}})),
    ).unwrap();

    let (server, port) = start(home);
    let token = fs::read_to_string(home.join("tandem/local.token")).unwrap();
    let mut desk = join(port, &token, "desktop").await;
    let find = |v: &Value, id: &str| {
        v["agents"]
            .as_array()
            .and_then(|l| l.iter().find(|a| a["id"] == id).cloned())
    };
    let v = until(&mut desk, "agents with memory", |v| {
        find(v, "live-1").is_some_and(|a| a["mem"].as_u64() > Some(0))
    })
    .await;
    let live = find(&v, "live-1").unwrap();
    assert_eq!(
        (&live["command"]["text"], &live["reach"]),
        (&json!("make secret-target"), &Value::Null)
    );
    assert!(
        live.get("pid").is_none() && live.get("cwd").is_none() && !v.to_string().contains("/x/")
    );
    let cx = find(&v, "cx-1").unwrap();
    assert_eq!(
        (&cx["tool"], &cx["title"], &cx["state"]),
        (&json!("codex"), &json!("Tidy the docs"), &json!("work"))
    );
    assert_eq!(v["limits"][0]["used"], 20.0);

    // a conversation, and what is added to it
    send(&mut desk, json!({"type":"thread_open","id":"live-1"})).await;
    let v = until(&mut desk, "thread", |v| v["type"] == "thread").await;
    assert_eq!(
        (&v["reset"], &v["items"][0]["who"]),
        (&json!(true), &json!("tool"))
    );
    let mut f = fs::OpenOptions::new().append(true).open(&talk).unwrap();
    f.write_all(said("m2", json!({"type":"text","text":"Nearly there"})).as_bytes())
        .unwrap();
    let v = until(&mut desk, "more", |v| v["type"] == "thread").await;
    assert_eq!(
        (&v["reset"], &v["items"][0]["text"]),
        (&json!(false), &json!("Nearly there"))
    );
    send(
        &mut desk,
        json!({"type":"thread_open","id":"../../etc/passwd"}),
    )
    .await;
    until(&mut desk, "refusal", |v| {
        v["type"] == "error" && v["code"] == "not_allowed"
    })
    .await;

    // messages, each by its own way in
    for (id, file, want) in [
        (
            "cx-1",
            "codex.txt",
            "queue|--resume|--thread|cx-1|--message=--help; $(reboot)|",
        ),
        (
            "over-1",
            "claude.txt",
            "--bg|--resume|over-1|--|--help; $(reboot)|",
        ),
    ] {
        send(
            &mut desk,
            json!({"type":"agent_say","id":id,"text":"--help; $(reboot)"}),
        )
        .await;
        let v = until(&mut desk, "said", |v| v["type"] == "said").await;
        assert_eq!((&v["id"], &v["ok"]), (&json!(id), &json!(true)));
        assert_eq!(fs::read_to_string(home.join(file)).unwrap(), want);
    }
    send(
        &mut desk,
        json!({"type":"agent_say","id":"live-1","text":"hi"}),
    )
    .await;
    assert_eq!(
        until(&mut desk, "said", |v| v["type"] == "said").await["code"],
        "no_way_in"
    );

    // copying to the phone is off until it is turned on, and the choice is kept
    #[cfg(feature = "desktop")]
    for auto in [true, false] {
        send(&mut desk, json!({"type":"set_clipboard","auto":auto})).await;
        let v = until(&mut desk, "clipboard", |v| v["type"] == "clipboard").await;
        assert_eq!(v["auto"], auto);
        assert_eq!(home.join("tandem/clipboard.auto").exists(), auto);
    }

    // rates
    let rates = json!({"stats":500,"procs":1000,"agents":2000,"phone":5000,"link":5000});
    send(&mut desk, json!({"type":"set_rates","rates":rates})).await;
    assert_eq!(
        until(&mut desk, "rates", |v| v["type"] == "rates"
            && v["rates"]["stats"] == 500)
        .await["rates"],
        rates
    );
    send(&mut desk, json!({"type":"subscribe","topics":["stats"]})).await;
    // The latest reading comes at once, and the next one closes a turn already under way.
    for _ in 0..2 {
        until(&mut desk, "stats", |v| v["type"] == "stats").await;
    }
    let begun = std::time::Instant::now();
    for _ in 0..4 {
        until(&mut desk, "stats", |v| v["type"] == "stats").await;
    }
    let took = begun.elapsed().as_millis();
    assert!((1500..3000).contains(&took), "four readings took {took} ms");
    let mut silly = rates.clone();
    silly["stats"] = json!(1);
    send(&mut desk, json!({"type":"set_rates","rates":silly})).await;
    until(&mut desk, "refusal", |v| {
        v["type"] == "error" && v["code"] == "bad_request"
    })
    .await;

    // a phone sees what the laptop lets it see
    send(&mut desk, json!({"type":"pair_start"})).await;
    let code = until(&mut desk, "pairing", |v| v["type"] == "pairing").await["code"].clone();
    let body = json!({"code":code,"name":"test","kind":"phone"}).to_string();
    let mut tcp = std::net::TcpStream::connect(("127.0.0.1", port)).unwrap();
    write!(tcp, "POST /v1/pair HTTP/1.1\r\nHost: localhost\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len()).unwrap();
    let mut reply = String::new();
    std::io::Read::read_to_string(&mut tcp, &mut reply).unwrap();
    let pair: Value = serde_json::from_str(reply.split_once("\r\n\r\n").unwrap().1).unwrap();
    let mut phone = join(port, pair["token"].as_str().unwrap(), "phone").await;
    let v = until(&mut phone, "agents", |v| find(v, "cx-1").is_some()).await;
    assert_eq!(
        find(&v, "cx-1").unwrap()["reach"],
        Value::Null,
        "reading is allowed, replying is not"
    );
    assert_eq!(find(&v, "live-1").unwrap()["tool"], "claude");
    for ask in [
        json!({"type":"set_rates","rates":rates}),
        json!({"type":"set_sharing","agents":"reply"}),
    ] {
        send(&mut phone, ask).await;
        until(&mut phone, "refusal", |v| {
            v["type"] == "error" && v["code"] == "not_allowed"
        })
        .await;
    }
    fs::remove_file(home.join("codex.txt")).unwrap();
    send(
        &mut phone,
        json!({"type":"agent_say","id":"cx-1","text":"hi"}),
    )
    .await;
    assert_eq!(
        until(&mut phone, "said", |v| v["type"] == "said").await["code"],
        "not_allowed"
    );
    assert!(!home.join("codex.txt").exists());
    // The phone answers pings only while it is being read.
    tokio::select! {
        _ = until(&mut desk, "delay", |v| v["type"] == "delay" && v["ms"].is_u64()) => (),
        _ = until(&mut phone, "nothing", |_| false) => (),
    }
    send(&mut phone, json!({"type":"thread_open","id":"live-1"})).await;
    until(&mut phone, "thread", |v| v["type"] == "thread").await;

    // switched off while the phone is reading: it stops, and commands go too
    send(&mut desk, json!({"type":"set_sharing","agents":"off"})).await;
    until(&mut phone, "refusal", |v| {
        v["type"] == "error" && v["code"] == "not_allowed"
    })
    .await;
    f.write_all(said("m3", json!({"type":"tool_use","id":"t3","name":"Bash","input":{"command":"make secret-target"}})).as_bytes()).unwrap();
    let v = until(&mut phone, "agents", |v| {
        find(v, "live-1").is_some_and(|a| a["activity"] == "Building")
    })
    .await;
    assert!(!v.to_string().contains("secret-target"));
    send(&mut desk, json!({"type":"set_sharing","agents":"reply"})).await;
    until(&mut phone, "sharing", |v| {
        v["type"] == "sharing" && v["agents"] == "reply"
    })
    .await;
    send(
        &mut phone,
        json!({"type":"agent_say","id":"cx-1","text":"hi"}),
    )
    .await;
    assert_eq!(
        until(&mut phone, "said", |v| v["type"] == "said").await["ok"],
        true
    );

    // kept after a restart
    drop(server);
    let (_server, port) = start(home);
    let mut desk = join(port, &token, "desktop").await;
    assert_eq!(
        until(&mut desk, "rates", |v| v["type"] == "rates").await["rates"],
        rates
    );
    assert_eq!(
        until(&mut desk, "sharing", |v| v["type"] == "sharing").await["agents"],
        "reply"
    );
}
