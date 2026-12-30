use crate::state::{Event, Shared};
use serde_json::{Value, json};
use std::collections::HashMap;
use std::process::Stdio;
use tokio::process::Command;
use zbus::{Connection, OwnedVariant, Proxy};
pub fn executable(name: &str) -> bool {
    std::env::split_paths(&std::env::var_os("PATH").unwrap_or_default())
        .any(|p| p.join(name).is_file())
}
pub fn caps(dir: &std::path::Path, demo: bool) -> Value {
    let status = |ok: bool| if ok { "on" } else { "unsupported" };
    let mut data = json!({"type":"capabilities","features":{"clipboard":status(executable("wl-copy")&&executable("wl-paste")&&std::env::var_os("WAYLAND_DISPLAY").is_some()),"lock":status(executable("loginctl")),"media":status(std::env::var_os("DBUS_SESSION_BUS_ADDRESS").is_some()),"volume":status(executable("wpctl")),"files":"on"}});
    for (feature, status) in data["features"].as_object_mut().unwrap() {
        if demo || dir.join(format!("{feature}.off")).exists() {
            *status = json!("off")
        }
    }
    data
}
async fn player(c: &Connection) -> Option<Proxy<'_>> {
    let bus = zbus::fdo::DBusProxy::new(c).await.ok()?;
    let name = bus
        .list_names()
        .await
        .ok()?
        .into_iter()
        .find(|v| v.starts_with("org.mpris.MediaPlayer2."))?;
    Proxy::new(
        c,
        name,
        "/org/mpris/MediaPlayer2",
        "org.mpris.MediaPlayer2.Player",
    )
    .await
    .ok()
}
async fn metadata(p: &Proxy<'_>) -> Option<HashMap<String, OwnedVariant>> {
    p.get_property("Metadata").await.ok()
}
async fn artwork(uri: &str, s: &Shared) -> Option<Value> {
    use sha2::{Digest, Sha256};
    let path = url::Url::parse(uri).ok()?.to_file_path().ok()?;
    let meta = tokio::fs::metadata(&path).await.ok()?;
    if !meta.is_file() || meta.len() > 20 << 20 {
        return None;
    }
    let bytes = tokio::fs::read(path).await.ok()?;
    let mime = image::guess_format(&bytes).ok()?.to_mime_type();
    let hash = Sha256::digest(&bytes)
        .iter()
        .map(|x| format!("{x:02x}"))
        .collect::<String>();
    let blob = json!({"hash":hash,"size":bytes.len(),"mime":mime});
    s.lock()
        .unwrap()
        .link
        .blobs
        .put(hash, bytes.into(), mime.into())
        .ok()?;
    Some(blob)
}
async fn media(shared: &Shared) -> Option<Value> {
    let c = Connection::session().await.ok()?;
    let p = player(&c).await?;
    let m = metadata(&p).await?;
    let field = |k: &str| <&str>::try_from(m.get(k)?).ok();
    let art = if let Some(uri) = field("mpris:artUrl") {
        artwork(uri, shared).await
    } else {
        None
    };
    let artist = m
        .get("xesam:artist")
        .and_then(|a| a.try_clone().ok())
        .and_then(|v| Vec::<String>::try_from(v).ok())
        .map(|a| a.join(", "));
    let position = p
        .get_property::<i64>("Position")
        .await
        .ok()
        .map(|n| n / 1000);
    let duration = m
        .get("mpris:length")
        .and_then(|x| i64::try_from(x).ok())
        .map(|n| n / 1000);
    let playing = p
        .get_property::<String>("PlaybackStatus")
        .await
        .ok()
        .map(|v| v == "Playing");
    Some(
        json!({"app":p.destination().as_str().split('.').nth(3),"title":field("xesam:title"),"artist":artist,"playing":playing,"art":art,"position_ms":position,"duration_ms":duration,"at":crate::now()}),
    )
}
fn control(v: &Value) -> Option<Vec<String>> {
    match v["action"].as_str()? {
        "lock" => Some(vec![
            "loginctl".into(),
            "lock-session".into(),
            std::env::var("XDG_SESSION_ID").unwrap_or("auto".into()),
        ]),
        "volume" => Some(vec![
            "wpctl".into(),
            "set-volume".into(),
            "@DEFAULT_AUDIO_SINK@".into(),
            format!("{}%", v["level"].as_u64().filter(|n| *n <= 100)?),
        ]),
        _ => None,
    }
}
pub async fn execute(v: &Value, s: Shared) -> Result<Value, &'static str> {
    let bad = "bad_request";
    let off = "offline";
    if s.lock()
        .unwrap()
        .dir
        .join(format!(
            "{}.off",
            match v["action"].as_str() {
                Some(a @ ("lock" | "volume" | "media" | "clipboard")) => a,
                _ => return Err(bad),
            }
        ))
        .exists()
    {
        return Err("not_allowed");
    }
    if let Some(args) = control(v) {
        if !Command::new(&args[0])
            .args(&args[1..])
            .kill_on_drop(true)
            .output()
            .await
            .map_err(|_| off)?
            .status
            .success()
        {
            return Err(off);
        }
    } else if v["action"] == "media" {
        let c = Connection::session().await.map_err(|_| off)?;
        let p = player(&c).await.ok_or("not_found")?;
        let method = match v["do"].as_str().ok_or(bad)? {
            "play" => "Play",
            "pause" => "Pause",
            "next" => "Next",
            "previous" => "Previous",
            "seek" => "SetPosition",
            _ => return Err(bad),
        };
        if method == "SetPosition" {
            let m = metadata(&p).await.ok_or(off)?;
            let track = zbus::OwnedObjectPath::try_from(
                m.get("mpris:trackid")
                    .ok_or(off)?
                    .try_clone()
                    .map_err(|_| off)?,
            )
            .map_err(|_| off)?;
            let pos = v["position_ms"]
                .as_i64()
                .filter(|v| *v >= 0)
                .and_then(|n| n.checked_mul(1000))
                .ok_or(bad)?;
            p.call::<_, _, ()>(method, &(track, pos))
                .await
                .map_err(|_| off)?
        } else {
            p.call::<_, _, ()>(method, &()).await.map_err(|_| off)?
        }
    } else if v["action"] == "clipboard" {
        use tokio::io::AsyncWriteExt;
        if v["sensitive"] == true || v["password"] == true {
            return Err("not_allowed");
        }
        let (bytes, mime) = if let Some(text) = v["text"].as_str() {
            (
                axum::body::Bytes::copy_from_slice(text.as_bytes()),
                "text/plain".into(),
            )
        } else {
            s.lock()
                .unwrap()
                .link
                .blobs
                .get(v["image"]["hash"].as_str().ok_or(bad)?)
                .ok_or("not_found")?
        };
        s.lock().unwrap().link.last_clip =
            Some(crate::auth::hash(&String::from_utf8_lossy(&bytes)));
        let mut child = Command::new("wl-copy")
            .args(["--type", &mime])
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .kill_on_drop(true)
            .spawn()
            .map_err(|_| off)?;
        child
            .stdin
            .take()
            .ok_or(off)?
            .write_all(&bytes)
            .await
            .map_err(|_| off)?;
        if !child.wait().await.map_err(|_| off)?.success() {
            return Err(off);
        }
    } else {
        return Err(bad);
    }
    Ok(Value::Null)
}
pub fn bar(phone: &Value) -> Value {
    let level = phone["phone"]["battery"]["level"]
        .as_f64()
        .map(|v| format!("{v:.0}%"))
        .unwrap_or_else(|| "—".into());
    let online = phone["online"] == true;
    let status = if online { "Connected" } else { "Disconnected" };
    json!({"text":if online{level.as_str()}else{"—"},"tooltip":format!("{status} · {level} · {}",phone["phone"]["network"].as_str().unwrap_or("—")),"class":if online{"online"}else{"offline"},"charging":phone["phone"]["battery"]["charging"],"network":phone["phone"]["network"],"online":online})
}
pub fn open() {
    if let Ok(mut child) = std::process::Command::new("tandem-desktop").spawn() {
        std::thread::spawn(move || {
            let _ = child.wait();
        });
    }
}
struct Tray(Shared, String);
impl ksni::Tray for Tray {
    fn id(&self) -> String {
        "tandem".into()
    }
    fn title(&self) -> String {
        self.1.clone()
    }
    fn tool_tip(&self) -> ksni::ToolTip {
        ksni::ToolTip {
            title: "Tandem".into(),
            description: self.1.clone(),
            ..Default::default()
        }
    }
    fn icon_pixmap(&self) -> Vec<ksni::Icon> {
        let phone = self.0.lock().unwrap().phone();
        let level = bar(&phone);
        vec![badge(level["text"].as_str().unwrap_or("—"))]
    }
    fn activate(&mut self, _: i32, _: i32, _: Option<String>) {
        open()
    }
    fn menu(&self) -> Vec<ksni::MenuItem<Self>> {
        use ksni::menu::StandardItem;
        vec![
            StandardItem {
                label: self.1.clone(),
                enabled: false,
                ..Default::default()
            }
            .into(),
            StandardItem {
                label: "Open".into(),
                activate: Box::new(|_, _| open()),
                ..Default::default()
            }
            .into(),
            StandardItem {
                label: "Ring phone".into(),
                activate: Box::new(|t: &mut Self, _| {
                    t.0.lock().unwrap().ring();
                }),
                ..Default::default()
            }
            .into(),
            StandardItem {
                label: "Send clipboard".into(),
                activate: Box::new(|t: &mut Self, _| {
                    tokio::spawn(clipboard(t.0.clone()));
                }),
                ..Default::default()
            }
            .into(),
        ]
    }
}
async fn clipboard(shared: Shared) {
    // Reading takes a moment. If another phone takes over meanwhile, this was not meant for it.
    let phone = {
        let s = shared.lock().unwrap();
        if s.dir.join("clipboard.off").exists() {
            return;
        }
        s.current().cloned()
    };
    use sha2::{Digest, Sha256};
    if crate::agents::locked().await {
        return;
    }
    let Some(data) = crate::agents::output("wl-paste", &["--list-types"], 2).await else {
        return;
    };
    let types = String::from_utf8_lossy(&data);
    if sensitive(&types) {
        return;
    }
    let Some(mime) = types.lines().find(|k| {
        matches!(
            *k,
            "image/png" | "image/jpeg" | "image/webp" | "text/plain" | "text/plain;charset=utf-8"
        )
    }) else {
        return;
    };
    let Some(data) = crate::agents::output("wl-paste", &["--no-newline", "--type", mime], 2).await
    else {
        return;
    };
    let Some(recheck) = crate::agents::output("wl-paste", &["--list-types"], 2).await else {
        return;
    };
    if sensitive(&String::from_utf8_lossy(&recheck)) {
        return;
    }
    let mut s = shared.lock().unwrap();
    if s.link.last_clip == Some(crate::auth::hash(&String::from_utf8_lossy(&data))) {
        return;
    }
    let mut v = json!({"type":"phone_do","action":"clipboard","device_id":phone,"req":crate::auth::secret()});
    if mime.starts_with("image/") {
        let hash = Sha256::digest(&data)
            .iter()
            .map(|x| format!("{x:02x}"))
            .collect::<String>();
        v["image"] = json!({"hash":hash,"mime":mime,"size":data.len()});
        if s.link.blobs.put(hash, data.into(), mime.into()).is_err() {
            return;
        }
    } else if data.len() <= 16384 {
        v["text"] = json!(String::from_utf8(data).ok())
    } else {
        return;
    }
    s.route(0, "local", v, shared.clone());
}
fn sensitive(types: &str) -> bool {
    let lower = types.to_lowercase();
    [
        "password",
        "sensitive",
        "keepass",
        "bitwarden",
        "1password",
        "x-kde-passwordmanagerhint",
        "x-kde-onlyreplacempty",
        "x-kde-force-image-copy",
    ]
    .iter()
    .any(|v| lower.contains(v))
}
pub async fn start(shared: Shared) {
    use ksni::TrayMethods;
    let clips = shared.clone();
    tokio::spawn(async move {
        loop {
            watch(clips.clone()).await;
            tokio::time::sleep(std::time::Duration::from_secs(30)).await
        }
    });
    let target = shared.clone();
    tokio::spawn(async move {
        loop {
            crate::popup::run(target.clone()).await;
            tokio::time::sleep(std::time::Duration::from_secs(30)).await
        }
    });
    let initial = bar(&shared.lock().unwrap().phone());
    let handle = Tray(
        shared.clone(),
        initial["tooltip"].as_str().unwrap_or("Tandem").into(),
    )
    .spawn()
    .await
    .ok();
    let mut events = shared.lock().unwrap().events.subscribe();
    let mut previous = Value::Null;
    let mut tick = tokio::time::interval(std::time::Duration::from_secs(3));
    loop {
        tokio::select! {
               _=tick.tick()=>{
               if shared.lock().unwrap().connections.is_empty(){continue}
               let flags={let s=shared.lock().unwrap();caps(&s.dir,s.demo)};
        if previous!=flags{shared.lock().unwrap().emit(Event::Laptop(flags.clone()));previous=flags.clone();}
        let data=if flags["features"]["media"]=="on"{media(&shared).await}else{None};
               let volume=if flags["features"]["volume"]=="on"{crate::agents::output("wpctl",&["get-volume","@DEFAULT_AUDIO_SINK@"],2).await.and_then(|b|String::from_utf8(b).ok()?.split_whitespace().nth(1)?.parse::<f64>().ok()).map(|n|(n*100.).round().min(100.))}else{None};
               let s=shared.lock().unwrap();
               let playing=json!({"type":"media","source":"laptop","media":data});
               s.emit(Event::Desktop(playing.clone()));
               s.emit(Event::Laptop(playing));
               s.emit(Event::Laptop(json!({"type":"controls","source":"laptop","volume_media":volume,"volume_ring":null,"dnd":null})));
               }
               Ok(Event::Phone)=events.recv()=>{
               let info=bar(&shared.lock().unwrap().phone());
               if let Some(h)=&handle{h.update(|t|t.1=format!("Tandem · {}",info["tooltip"].as_str().unwrap_or("—"))).await;}
               }
               }
    }
}
#[test]
fn safety() {
    assert!(sensitive("x-kde-passwordManagerHint"));
    assert!(control(&json!({"action":"volume","level":101})).is_none());
}

async fn watch(s: Shared) {
    use tokio::io::{AsyncBufReadExt, BufReader};
    // Stopping the service only ends its main process, so that terminals go on. This one must not.
    let Ok(mut child) = Command::new("setpriv")
        .args(["--pdeathsig", "TERM", "wl-paste", "--watch", "printenv"])
        .arg("CLIPBOARD_STATE")
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .spawn()
    else {
        return;
    };
    let mut lines = BufReader::new(child.stdout.take().unwrap()).lines();
    while let Ok(Some(state)) = lines.next_line().await {
        if state != "data" {
            continue;
        }
        let enabled = {
            let state = s.lock().unwrap();
            state
                .link
                .caps
                .iter()
                .any(|(id, f)| state.online(id) && f["clipboard"] == "on")
                && !state.dir.join("clipboard.off").exists()
                && state.dir.join("clipboard.auto").exists()
        };
        if enabled {
            clipboard(s.clone()).await
        }
    }
    let _ = child.wait().await;
}

fn badge(text: &str) -> ksni::Icon {
    // Draw the level into the pixmap because many hosts hide StatusNotifierItem titles.
    let digits = [
        0x7b6f, 0x2492, 0x73e7, 0x73cf, 0x5bc9, 0x79cf, 0x79ef, 0x7249, 0x7bef, 0x7bcf,
    ];
    let mut data = vec![0u8; 32 * 32 * 4];
    let count = text.chars().count().min(4);
    for (col, c) in text.chars().take(count).enumerate() {
        let mask = c
            .to_digit(10)
            .map(|n| digits[n as usize])
            .unwrap_or(if c == '%' { 0x5295 } else { 0x1c0 });
        for y in 0..10 {
            for x in 0..6 {
                if mask & (1 << (14 - y / 2 * 3 - x / 2)) != 0 {
                    let pos = ((11 + y) * 32 + (32 - count * 8) / 2 + 1 + 8 * col + x) * 4;
                    data[pos..pos + 4].copy_from_slice(&[255, 255, 80, 40])
                }
            }
        }
    }
    ksni::Icon {
        width: 32,
        height: 32,
        data,
    }
}
#[test]
fn tray_level() {
    assert_ne!(badge("100%").data, badge("—").data);
    assert_eq!(badge("87%").data.len(), 4096);
}
