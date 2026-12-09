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
    tokio::time::timeout(Duration::from_secs(8),async{
 while let Some(Ok(Message::Text(text)))=s.next().await{
 let v:Value=serde_json::from_str(&text).unwrap();
 assert!(matches!(serde_json::from_str::<proto::Server>(&text),Ok(msg) if !matches!(msg,proto::Server::Unknown)),"Invalid response type {}",v["type"]);
 if v["type"]==kind{return v}
 }
 panic!("Disconnected before {kind}")
 }).await.unwrap()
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
#[tokio::test]
async fn protocol() {
    let temp = tempfile::tempdir().unwrap();
    let mut server = Server(
        Command::new(BIN)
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
    assert_eq!(read(&mut desk, "welcome").await["demo"], false);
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
    let mut phone = connect_async(&endpoint).await.unwrap().0;
    send(&mut phone,json!({"type":"hello","client":"phone","token":pair["token"],"protocol":1,"can_approve":true})).await;
    read(&mut phone, "welcome").await;
    send(&mut phone, json!({"type":"devices"})).await;
    assert_eq!(read(&mut phone, "error").await["code"], "not_allowed");
    send(&mut desk, json!({"type":"ring_phone"})).await;
    read(&mut phone, "ring").await;
    send(
        &mut phone,
        json!({"type":"phone_stats","phone":{"at":100,"model":"unit","network":"wifi","cpu":null}}),
    )
    .await;
    while read(&mut desk, "phone").await["phone"].is_null() {}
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
    send(
        &mut desk,
        json!({"type":"forget","device_id":pair["device_id"]}),
    )
    .await;
    assert_eq!(read(&mut desk, "devices").await["devices"], json!([]));
    let closed = tokio::time::timeout(Duration::from_secs(3), async {
        while let Some(Ok(frame)) = phone.next().await {
            if let Message::Close(Some(frame)) = frame {
                return u16::from(frame.code);
            }
        }
        0
    })
    .await
    .unwrap();
    assert_eq!(closed, 4403)
}
