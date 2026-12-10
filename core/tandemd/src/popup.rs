use crate::state::{Event, Shared};
use futures_util::StreamExt;
use serde_json::{Value, json};
use std::collections::HashMap;
use zbus::{Connection, Proxy, zvariant::Value as Variant};
fn escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}
fn content(n: &Value, locked: bool, reply: bool) -> (String, String, Vec<String>) {
    let mut actions = vec!["default".into(), "Open".into()];
    if locked {
        return (
            n["app"].as_str().unwrap_or("—").into(),
            String::new(),
            vec![],
        );
    }
    for a in n["actions"].as_array().into_iter().flatten() {
        if let (Some(id), Some(label)) = (a["id"].as_str(), a["label"].as_str()) {
            actions.push(if a["reply"] == true {
                if reply {
                    "inline-reply".into()
                } else {
                    "default".into()
                }
            } else {
                format!("action:{id}")
            });
            actions.push(label.into())
        }
    }
    let mut body = ["conversation", "title", "text"]
        .iter()
        .filter_map(|k| n[k].as_str().map(escape))
        .collect::<Vec<_>>()
        .join("\n");
    if let Some(messages) = n["messages"].as_array().filter(|m| !m.is_empty()) {
        for message in messages {
            body.push('\n');
            if let Some(sender) = message["sender"].as_str() {
                body.push_str(&escape(sender));
                body.push_str(" · ")
            }
            if let Some(text) = message["text"].as_str() {
                body.push_str(&escape(text))
            }
        }
    }
    (n["app"].as_str().unwrap_or("—").into(), body, actions)
}
async fn notify(
    proxy: &Proxy<'_>,
    replace: u32,
    n: &Value,
    name: &str,
    locked: bool,
    reply: bool,
    s: Option<&Shared>,
) -> Option<u32> {
    let (app, body, actions) = content(n, locked, reply);
    let summary = if locked {
        app
    } else {
        format!("{app} · {name}")
    };
    let summary = escape(&summary);
    let mut hints = HashMap::<&str, Variant>::new();
    hints.insert("transient", Variant::from(true));
    if !locked {
        if let Some(data) = ["picture", "large_icon", "app_icon"]
            .iter()
            .find_map(|key| s?.lock().unwrap().link.blobs.get(n[key]["hash"].as_str()?))
        {
            let mut reader = image::ImageReader::new(std::io::Cursor::new(data.0))
                .with_guessed_format()
                .ok()?;
            let mut limits = image::Limits::default();
            limits.max_image_width = Some(8192);
            limits.max_image_height = Some(8192);
            limits.max_alloc = Some(64 << 20);
            reader.limits(limits);
            if let Ok(img) = reader.decode() {
                let rgba = img.thumbnail(512, 512).into_rgba8();
                let w = rgba.width() as i32;
                hints.insert(
                    "image-data",
                    Variant::from((w, rgba.height() as i32, 4 * w, true, 8, 4, rgba.into_raw())),
                );
            }
        }
        if let (Some(value), Some(max)) = (
            n["progress"]["value"].as_u64(),
            n["progress"]["max"].as_u64(),
        ) && max > 0
        {
            hints.insert(
                "value",
                Variant::from((value.saturating_mul(100) / max).min(100) as i32),
            );
        }
    }
    proxy
        .call(
            "Notify",
            &(
                "Tandem",
                replace,
                if locked { "" } else { "phone-symbolic" },
                summary,
                body,
                actions,
                hints,
                -1i32,
            ),
        )
        .await
        .ok()
}
pub async fn run(shared: Shared) -> Option<()> {
    let bus = Connection::session().await.ok()?;
    let p = Proxy::new(
        &bus,
        "org.freedesktop.Notifications",
        "/org/freedesktop/Notifications",
        "org.freedesktop.Notifications",
    )
    .await
    .ok()?;
    let mut actions = p.receive_signal("ActionInvoked").await.ok()?;
    let mut closed = p.receive_signal("NotificationClosed").await.ok()?;
    let mut replies = p.receive_signal("NotificationReplied").await.ok()?;
    let caps: Vec<String> = p.call("GetCapabilities", &()).await.ok()?;
    let reply = caps.iter().any(|v| v == "inline-reply");
    let mut events = shared.lock().unwrap().events.subscribe();
    let mut shown = HashMap::<String, (u32, Value, bool)>::new();
    let mut tick = tokio::time::interval(std::time::Duration::from_secs(5));
    let mut last = None;
    let mut current = HashMap::<String, Value>::new();
    let mut lost = None;
    loop {
        let mut input = None;
        tokio::select! {
        ev=events.recv()=>if !matches!(ev,Ok(Event::Phone)){continue},
        _=tick.tick()=>{},
        Some(msg)=actions.next()=>{let (id,k)=msg.body().deserialize::<(u32,String)>().ok()?;if k=="default"{crate::system::open();continue}input=Some((id,if let Some(action)=k.strip_prefix("action:"){action.to_owned()}else{continue},Value::Null));}
        Some(msg)=closed.next()=>{let (id,why)=msg.body().deserialize::<(u32,u32)>().ok()?;if why!=2{continue}input=Some((id,String::new(),Value::Null));}
        Some(msg)=replies.next()=>{let (id,text)=msg.body().deserialize::<(u32,String)>().ok()?;if !reply{continue}input=Some((id,String::new(),json!(text)));}
        }
        if let Some((id, mut key, text)) = input {
            if let Some((nid, (_, note, false))) = shown.iter().find(|(_, v)| v.0 == id) {
                if crate::agents::locked().await {
                    continue;
                }
                if !key.is_empty()
                    && !note["actions"]
                        .as_array()
                        .is_some_and(|a| a.iter().any(|b| b["id"] == key && b["reply"] != true))
                {
                    continue;
                }
                if !text.is_null() {
                    let Some(k) = note["actions"]
                        .as_array()?
                        .iter()
                        .find(|a| a["reply"] == true)
                    else {
                        continue;
                    };
                    key = k["id"].as_str()?.into()
                }
                if key.is_empty() && note["dismissable"] == false {
                    continue;
                }
                let action = if key.is_empty() {
                    "notification_dismiss"
                } else {
                    "notification_action"
                };
                let msg = json!({"type":"phone_do","action":action,"req":crate::auth::secret(),"id":nid,"action_id":key,"reply":text});
                shared
                    .lock()
                    .unwrap()
                    .route(0, "local", msg, shared.clone());
            }
            continue;
        }
        let phone = shared.lock().unwrap().phone();
        if phone["online"] != true {
            if last.is_some() && shared.lock().unwrap().dir.join("disconnect.on").exists() {
                let t = lost.get_or_insert_with(std::time::Instant::now);
                if t.elapsed().as_secs() >= 600 {
                    notify(
                        &p,
                        0,
                        &json!({"app":"Tandem","title":"Phone disconnected"}),
                        "Phone",
                        false,
                        false,
                        Some(&shared),
                    )
                    .await;
                    last = None;
                }
            }
            current.clear();
            for (_, (id, _, _)) in shown.drain() {
                let _ = p.call::<_, _, ()>("CloseNotification", &(id,)).await;
            }
            continue;
        }
        if phone["notifications"].as_array().is_some_and(Vec::is_empty)
            && shown.is_empty()
            && phone["phone"]["battery"].is_null()
        {
            continue;
        }
        lost = None;
        let locked = crate::agents::locked().await;
        let name = phone["phone"]["name"].as_str().unwrap_or("Phone");
        let muted = shared
            .lock()
            .unwrap()
            .dir
            .join("notifications.off")
            .exists();
        let list = if muted {
            &[][..]
        } else {
            phone["notifications"].as_array()?.as_slice()
        };
        let removed: Vec<_> = shown
            .keys()
            .filter(|id| !list.iter().any(|n| n["id"] == **id))
            .cloned()
            .collect();
        for key in removed {
            if let Some((id, _, _)) = shown.remove(&key) {
                let _ = p.call::<_, _, ()>("CloseNotification", &(id,)).await;
            }
        }
        let level = phone["phone"]["battery"]["level"].as_f64();
        if let (Some(old), Some(new)) = (last, level)
            && !shared.lock().unwrap().dir.join("battery.off").exists()
            && ((old > 20. && new <= 20.) || (old < 100. && new >= 100.))
        {
            let title = if new >= 100. {
                "Phone full"
            } else {
                "Phone battery low"
            };
            notify(
                &p,
                0,
                &json!({"app":"Tandem","title":title}),
                name,
                locked,
                false,
                Some(&shared),
            )
            .await;
        }
        last = level;
        current.retain(|k, _| list.iter().any(|n| n["id"] == **k));
        for n in list {
            let Some(key) = n["id"].as_str() else {
                continue;
            };
            if current.get(key) == Some(n) && !shown.contains_key(key) {
                continue;
            }
            current.insert(key.to_owned(), n.clone());
            if n["silent"] == true
                && let Some((id, _, _)) = shown.remove(key)
            {
                let _ = p.call::<_, _, ()>("CloseNotification", &(id,)).await;
            }
            if n["silent"] == true
                || shown
                    .get(key)
                    .is_some_and(|(_, old, l)| old == n && *l == locked)
            {
                continue;
            }
            let old = shown.get(key).map_or(0, |v| v.0);
            if let Some(id) = notify(&p, old, n, name, locked, reply, Some(&shared)).await {
                shown.insert(key.to_owned(), (id, n.clone(), locked));
            }
        }
    }
}
#[test]
fn privacy() {
    let v = json!({"app":"App","text":"<b>","actions":[{"label":"Reply","id":"1","reply":true}]});
    assert_eq!(content(&v, true, true), ("App".into(), "".into(), vec![]));
    assert_eq!(content(&v, false, false).1, "&lt;b&gt;");
    assert!(content(&v, false, true).2.contains(&"inline-reply".into()));
}
#[cfg(test)]
mod test {
    use super::*;
    struct Fake;
    #[zbus::interface(name = "org.freedesktop.Notifications")]
    impl Fake {
        #[allow(clippy::too_many_arguments)]
        async fn notify(
            &self,
            _app: String,
            old: u32,
            _icon: String,
            title: String,
            body: String,
            actions: Vec<String>,
            _hints: HashMap<String, zbus::zvariant::OwnedValue>,
            _expiry: i32,
        ) -> u32 {
            assert_eq!(title, "Calendar");
            assert!(body.is_empty() && actions.is_empty());
            old + 1
        }
    }
    #[tokio::test]
    async fn private_bus() {
        let dir = tempfile::tempdir().unwrap();
        let mut daemon = tokio::process::Command::new("dbus-daemon")
            .env("XDG_RUNTIME_DIR", dir.path())
            .args(["--session", "--nofork", "--print-address=1"])
            .arg(format!("--address=unix:path={}/mock", dir.path().display()))
            .stdout(std::process::Stdio::piped())
            .kill_on_drop(true)
            .spawn()
            .unwrap();
        use tokio::io::AsyncBufReadExt;
        let mut addr = String::new();
        tokio::io::BufReader::new(daemon.stdout.take().unwrap())
            .read_line(&mut addr)
            .await
            .unwrap();
        let service = zbus::connection::Builder::address(addr.trim())
            .unwrap()
            .name("org.freedesktop.Notifications")
            .unwrap()
            .serve_at("/org/freedesktop/Notifications", Fake)
            .unwrap()
            .build()
            .await
            .unwrap();
        let proxy = Proxy::new(
            &service,
            "org.freedesktop.Notifications",
            "/org/freedesktop/Notifications",
            "org.freedesktop.Notifications",
        )
        .await
        .unwrap();
        assert_eq!(
            notify(
                &proxy,
                12,
                &json!({"app":"Calendar","title":"Private","text":"Hidden"}),
                "Phone",
                true,
                true,
                None
            )
            .await,
            Some(13)
        );
        daemon.kill().await.unwrap();
        daemon.wait().await.unwrap();
    }
}
