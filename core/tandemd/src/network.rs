//! A network is a room on one daemon. Messages-only guests have no route to the phone or
//! desktop command dispatcher. Public addresses are random, per connection.
use crate::{auth, metrics, state::Shared};
use axum::{
    extract::{
        State as App,
        ws::{Message, WebSocket, WebSocketUpgrade},
    },
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
};
use futures_util::{SinkExt, StreamExt};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    collections::{BTreeMap, BTreeSet},
    net::SocketAddr,
    path::PathBuf,
    time::Duration,
};
use subtle::ConstantTimeEq;
use tokio::{sync::mpsc, time::timeout};
use tokio_tungstenite::tungstenite::{Message as Wire, protocol::WebSocketConfig};

#[derive(Clone, Serialize, Deserialize)]
struct Grant {
    #[serde(default)]
    phone: bool,
    id: String,
    name: String,
    hash: [u8; 32],
}
#[derive(Clone, Serialize, Deserialize)]
struct Saved {
    address: SocketAddr,
    token: String,
}
#[derive(Clone, Default, Serialize, Deserialize)]
struct Settings {
    #[serde(default)]
    links: BTreeSet<[String; 2]>,
    grants: Vec<Grant>,
    saved: Option<Saved>,
}

#[derive(Clone, Serialize, Deserialize)]
struct Peer {
    id: String,
    name: String,
    kind: String,
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(tag = "event", rename_all = "snake_case")]
enum Notice {
    Roster { peers: Vec<Peer>, me: Peer },
    Message { from: Peer, text: String },
    Result { ok: bool },
}
impl Notice {
    fn wrap(self) -> Value {
        frame(json!(self))
    }
}
fn frame(data: Value) -> Value {
    json!({"type":"network","data":data})
}
fn fail(reason: &str) -> Value {
    frame(json!({"event":"failed","reason":reason}))
}
fn name(s: &str) -> String {
    s.trim()
        .chars()
        .filter(|c| !c.is_control() && !matches!(c,'\u{202a}'..='\u{202e}'|'\u{2066}'..='\u{2069}'))
        .take(48)
        .collect()
}
fn pc() -> String {
    name(&metrics::hostname().unwrap_or_else(|| "PC".into()))
}

fn pair(a: &str, b: &str) -> [String; 2] {
    if a < b {
        [a.to_owned(), b.to_owned()]
    } else {
        [b.to_owned(), a.to_owned()]
    }
}

struct Member {
    account: String,
    peer: Peer,
    tx: mpsc::Sender<Notice>,
}
pub struct Network {
    members: BTreeMap<u64, Member>,
    invite: Option<auth::Code>,
    path: PathBuf,
    settings: Settings,
    loopback: bool,
}
impl Network {
    pub fn load(path: PathBuf, loopback: bool) -> anyhow::Result<Self> {
        let settings = if path.exists() {
            serde_json::from_slice(&std::fs::read(&path)?)?
        } else {
            Settings::default()
        };
        Ok(Self {
            path,
            settings,
            loopback,
            invite: None,
            members: BTreeMap::new(),
        })
    }
    fn save(&mut self, grants: Vec<Grant>, saved: Option<Saved>) -> anyhow::Result<()> {
        let next = Settings {
            grants,
            saved,
            links: self.settings.links.clone(),
        };
        self.persist(next)
    }
    fn persist(&mut self, next: Settings) -> anyhow::Result<()> {
        auth::save(&self.path, &serde_json::to_vec(&next)?)?;
        self.settings = next;
        Ok(())
    }
    pub fn enroll(
        &mut self,
        id: &str,
        label: &str,
        token: &str,
        phone: bool,
    ) -> anyhow::Result<()> {
        let label = name(label);
        anyhow::ensure!(
            !label.is_empty() && self.settings.grants.len() < 32,
            "Enrollment unavailable"
        );
        let mut next = self.settings.clone();
        next.grants.push(Grant {
            phone,
            id: id.into(),
            name: label,
            hash: auth::hash(token),
        });
        self.persist(next)
    }
    fn linked(&self, a: &str, b: &str) -> bool {
        a == "local" || b == "local" || self.settings.links.contains(&pair(a, b))
    }
    fn admin(&self, phones: &[auth::Device]) -> Value {
        let grants: Vec<_> = self
            .settings
            .grants
            .iter()
            .map(|g| {
                let online = self.members.values().any(|m| m.account == g.id);
                json!({"id":g.id,"name":g.name,"online":online,"kind":if g.phone {"phone"}else{"pc"}})
            })
            .collect();
        let phones: Vec<_> = phones
            .iter()
            .map(|d| {
                let online = self.members.values().any(|m| m.account == d.id);
                json!({"id":d.id,"name":d.name,"kind":"phone","online":online})
            })
            .collect();
        frame(
            json!({"event":"settings","pcs":grants,"phones":phones,"links":self.settings.links,"saved":self.settings.saved.as_ref().map(|s|s.address)}),
        )
    }
    fn publish(&self) {
        for (key, m) in &self.members {
            let peers = self
                .members
                .iter()
                .filter(|(k, p)| *k != key && self.linked(&m.account, &p.account))
                .map(|(_, p)| p.peer.clone())
                .collect();
            let _ = m.tx.try_send(Notice::Roster {
                peers,
                me: m.peer.clone(),
            });
        }
    }
    fn enter(
        &mut self,
        key: u64,
        account: String,
        label: String,
        kind: &str,
    ) -> Option<mpsc::Receiver<Notice>> {
        if (self.members.len() >= 32 && !self.members.contains_key(&key))
            || self
                .members
                .iter()
                .any(|(k, m)| *k != key && m.account == account)
        {
            return None;
        }
        let (tx, rx) = mpsc::channel(32);
        let peer = Peer {
            id: auth::secret(),
            name: name(&label),
            kind: kind.into(),
        };
        self.members.insert(key, Member { account, peer, tx });
        self.publish();
        Some(rx)
    }
    pub fn leave(&mut self, key: u64) -> bool {
        if self.members.remove(&key).is_none() {
            return false;
        }
        self.publish();
        true
    }
    pub fn revoke(&mut self, id: &str) {
        // Deleted identities are never reassigned, even if cleanup cannot be persisted.
        self.settings.links.retain(|p| p.iter().all(|v| v != id));
        let _ = self.persist(self.settings.clone());
        self.members.retain(|_, m| m.account != id);
        self.publish();
    }
    fn route(&self, key: u64, v: &Value) -> Notice {
        let ok = self.members.get(&key).is_some_and(|me| {
            let Some(text) = v["text"]
                .as_str()
                .filter(|s| !s.trim().is_empty() && s.len() <= 4096)
            else {
                return false;
            };
            self.members
                .values()
                .find(|m| {
                    m.peer.id != me.peer.id
                        && v["to"] == m.peer.id
                        && self.linked(&me.account, &m.account)
                })
                .is_some_and(|m| {
                    m.tx.try_send(Notice::Message {
                        from: me.peer.clone(),
                        text: text.into(),
                    })
                    .is_ok()
                })
        });
        Notice::Result { ok }
    }
    fn admit(&mut self, v: &Value) -> Option<(String, String, Value)> {
        if let Some(token) = v["token"].as_str() {
            let hash = auth::hash(token);
            let g = self
                .settings
                .grants
                .iter()
                .find(|g| bool::from(g.hash.ct_eq(&hash)))?;
            return Some((
                g.id.clone(),
                g.name.clone(),
                json!({"ok":true,"phone":g.phone}),
            ));
        }
        let label = name(v["name"].as_str()?);
        if label.is_empty() || self.settings.grants.len() >= 32 {
            return None;
        }
        self.invite.as_mut()?.check(v["code"].as_str()?).ok()?;
        self.invite = None;
        let token = auth::secret();
        let id = auth::secret();
        self.enroll(&id, &label, &token, false).ok()?;
        Some((id, label, json!({"ok":true,"token":token})))
    }
}

#[derive(Default)]
pub struct Session {
    rx: Option<mpsc::Receiver<Notice>>,
    relay: Option<(mpsc::Sender<Value>, tokio::task::JoinHandle<()>)>,
}
impl Drop for Session {
    fn drop(&mut self) {
        self.stop()
    }
}
impl Session {
    fn stop(&mut self) {
        if let Some((_, task)) = self.relay.take() {
            task.abort()
        }
        self.rx = None;
    }
    pub async fn recv(&mut self) -> Value {
        let Some(rx) = &mut self.rx else {
            return std::future::pending().await;
        };
        if let Some(n) = rx.recv().await {
            return n.wrap();
        }
        self.stop();
        fail("disconnected")
    }
    pub fn handle(&mut self, shared: &Shared, key: u64, id: &str, v: Value) -> Option<Value> {
        let mut s = shared.lock().unwrap();
        let local = id == "local";
        if !local && !s.online(id) {
            return None;
        }
        let action = v["action"].as_str()?;
        let port = s.port;
        let state = &mut *s;
        let phones = &state.devices;
        let network = &mut state.network;
        match action {
            "leave" => {
                self.stop();
                if network.leave(key) {
                    s.emit(crate::state::Event::Desktop(frame(
                        json!({"event":"changed"}),
                    )));
                }
                Some(frame(json!({"event":"left"})))
            }
            "open" => {
                let label = s.name(id).unwrap_or_default();
                self.stop();
                if let Some(rx) =
                    s.network
                        .enter(key, id.into(), label, if local { "pc" } else { "phone" })
                {
                    self.rx = Some(rx);
                    s.emit(crate::state::Event::Desktop(frame(
                        json!({"event":"changed"}),
                    )));
                    None
                } else {
                    Some(fail("busy"))
                }
            }
            "send" => Some(
                if let Some((tx, _)) = &self.relay {
                    if tx.try_send(json!({"to":v["to"],"text":v["text"]})).is_ok() {
                        return None;
                    }
                    Notice::Result { ok: false }
                } else {
                    network.route(key, &v)
                }
                .wrap(),
            ),
            _ if !local => Some(fail("denied")),
            "settings" => Some(network.admin(phones)),
            "link" | "unlink" => {
                let known = |id: &str| {
                    phones.iter().any(|p| p.id == id)
                        || network.settings.grants.iter().any(|g| g.id == id)
                };
                let (Some(a), Some(b)) = (v["id"].as_str(), v["peer"].as_str()) else {
                    return Some(fail("device"));
                };
                if a == b || !known(a) || !known(b) {
                    return Some(fail("device"));
                }
                let mut next = network.settings.clone();
                if action == "link" {
                    next.links.insert(pair(a, b));
                } else {
                    next.links.remove(&pair(a, b));
                }
                if network.persist(next).is_err() {
                    return Some(fail("save"));
                }
                network.publish();
                let settings = network.admin(phones);
                s.emit(crate::state::Event::Desktop(frame(
                    json!({"event":"changed"}),
                )));
                Some(settings)
            }
            "cancel" => {
                network.invite = None;
                Some(network.admin(phones))
            }
            "invite" => {
                let (code, info) = auth::Code::start(port);
                network.invite = Some(code);
                let address = if network.loopback {
                    Some(format!("127.0.0.1:{port}"))
                } else {
                    info["host"]
                        .as_str()
                        .and_then(|host| host.parse().ok())
                        .map(|ip| SocketAddr::new(ip, port).to_string())
                };
                Some(frame(
                    json!({"event":"invite","address":address,"code":info["code"],"expires":info["expires_at"]}),
                ))
            }
            "forget" => {
                let mut next = network.settings.clone();
                let guest = v["id"].as_str();
                if let Some(id) = guest {
                    if !next.grants.iter().any(|g| g.id == id) {
                        return Some(fail("device"));
                    }
                    next.grants.retain(|g| g.id != id);
                    next.links.retain(|pair| pair.iter().all(|v| v != id));
                } else {
                    next.saved = None
                }
                if network.persist(next).is_err() {
                    return Some(fail("save"));
                }
                if let Some(id) = guest {
                    network.members.retain(|_, m| m.account != id);
                    network.publish();
                } else if self.relay.is_some() {
                    self.stop()
                }
                let settings = network.admin(phones);
                s.emit(crate::state::Event::Desktop(frame(
                    json!({"event":"changed"}),
                )));
                Some(settings)
            }
            "join" => {
                // The UI has left the previous network even if the new address is invalid.
                self.stop();
                network.leave(key);
                let (address, hello) = if let Some(code) = v["code"].as_str() {
                    let Some(a) = v["address"]
                        .as_str()
                        .and_then(|a| a.parse::<SocketAddr>().ok())
                    else {
                        return Some(fail("address"));
                    };
                    (a, json!({"name":pc(),"code":code.trim()}))
                } else if let Some(saved) = &network.settings.saved {
                    (saved.address, json!({"token":saved.token}))
                } else {
                    return Some(fail("missing"));
                };
                let allowed = if network.loopback {
                    address.ip().is_loopback() && address.port() != port
                } else {
                    auth::tail_ip(address.ip()) && !auth::tails().contains(&address.ip())
                };
                if !allowed || address.port() == 0 {
                    return Some(fail("address"));
                }
                let (tx, out) = mpsc::channel(8);
                let (events, rx) = mpsc::channel(32);
                self.rx = Some(rx);
                self.relay = Some((
                    tx,
                    tokio::spawn(relay(shared.clone(), address, hello, events, out)),
                ));
                None
            }
            _ => Some(fail("unknown")),
        }
    }
}

pub async fn upgrade(
    ws: WebSocketUpgrade,
    App(shared): App<Shared>,
    headers: HeaderMap,
) -> Response {
    if headers.contains_key("origin") {
        return StatusCode::FORBIDDEN.into_response();
    }
    ws.max_frame_size(16384)
        .max_message_size(16384)
        .on_upgrade(move |socket| async move {
            guest(socket, shared).await;
        })
}
struct Guest(Shared, u64);
impl Drop for Guest {
    fn drop(&mut self) {
        let mut s = self.0.lock().unwrap();
        if s.network.members.contains_key(&self.1) {
            s.network.leave(self.1);
            s.emit(crate::state::Event::Desktop(frame(
                json!({"event":"changed"}),
            )));
        }
    }
}
const WAIT: Duration = Duration::from_secs(10);
async fn guest(mut ws: WebSocket, shared: Shared) -> Option<()> {
    let Message::Text(t) = timeout(WAIT, ws.recv()).await.ok()??.ok()? else {
        return None;
    };
    let hello = serde_json::from_str(&t).ok()?;
    let key = rand::random();
    let _guard = Guest(shared.clone(), key);
    let admission = (|| {
        let mut s = shared.lock().unwrap();
        if s.network.members.len() >= 32 {
            return None;
        }
        let Some((id, label, reply)) = s.network.admit(&hello) else {
            return Some(Err(4401));
        };
        let kind = if reply["phone"] == true {
            "phone"
        } else {
            "pc"
        };
        let rx = s.network.enter(key, id, label, kind)?;
        s.emit(crate::state::Event::Desktop(frame(
            json!({"event":"changed","used":hello["code"].is_string()}),
        )));
        Some(Ok((reply, rx)))
    })()?;
    let (reply, mut rx) = match admission {
        Ok(session) => session,
        Err(code) => {
            crate::server::close(&mut ws, code).await;
            return None;
        }
    };
    timeout(WAIT, ws.send(Message::Text(reply.to_string().into())))
        .await
        .ok()?
        .ok()?;
    loop {
        let notice=timeout(WAIT*5,async {
            tokio::select!{
                msg=rx.recv()=>msg.map(Some),
                data=ws.recv()=>match data?.ok()?{
                    Message::Text(t)=>Some(Some(shared.lock().unwrap().network.route(key,&serde_json::from_str(&t).ok()?))),
                    Message::Ping(_)|Message::Pong(_)=>Some(None),
                    _=>None
                }
            }
        }).await.ok()?;
        if !shared.lock().unwrap().network.members.contains_key(&key) {
            crate::server::close(&mut ws, 4403).await;
            return None;
        }
        if let Some(n) = notice? {
            timeout(WAIT, ws.send(Message::Text(json!(n).to_string().into())))
                .await
                .ok()?
                .ok()?;
        }
    }
}

// Connect to a numeric address directly. A redirect must never carry the pairing code.
async fn relay(
    shared: Shared,
    address: SocketAddr,
    hello: Value,
    events: mpsc::Sender<Notice>,
    mut out: mpsc::Receiver<Value>,
) {
    let connected = timeout(WAIT, async {
        let socket = if address.is_ipv4() {
            tokio::net::TcpSocket::new_v4()
        } else {
            tokio::net::TcpSocket::new_v6()
        }
        .ok()?;
        // A carrier may route the same numeric ranges. Never send a grant on that interface.
        if !address.ip().is_loopback() {
            socket.bind_device(Some(b"tailscale0")).ok()?;
        }
        let stream = socket.connect(address).await.ok()?;
        let config = WebSocketConfig::default()
            .max_message_size(Some(65536))
            .max_frame_size(Some(65536));
        let (mut ws, _) = tokio_tungstenite::client_async_with_config(
            format!("ws://{address}/v1/network"),
            stream,
            Some(config),
        )
        .await
        .ok()?;
        ws.send(Wire::Text(hello.to_string().into())).await.ok()?;
        let Wire::Text(t) = ws.next().await?.ok()? else {
            return None;
        };
        let reply: Value = serde_json::from_str(&t).ok()?;
        if reply["ok"] != true {
            return None;
        }
        if hello["code"].is_string() {
            let token = reply["token"].as_str()?.to_owned();
            let mut s = shared.lock().unwrap();
            let grants = s.network.settings.grants.clone();
            s.network
                .save(grants, Some(Saved { address, token }))
                .ok()?;
        }
        Some(ws)
    })
    .await;
    let Ok(Some(mut ws)) = connected else { return };
    let mut beat = tokio::time::interval(WAIT * 2);
    let mut last = tokio::time::Instant::now();
    loop {
        let send = tokio::select! {
            _=beat.tick()=>{
                if last.elapsed()>WAIT*5{break}
                Wire::Ping(Default::default())
            }
            msg=out.recv()=>if let Some(v)=msg{Wire::Text(v.to_string().into())}else{break},
            data=ws.next()=>{
                last=tokio::time::Instant::now();
                match data{
                    Some(Ok(Wire::Text(t)))=>{
                        // Only these three typed notices can cross back into the local UI.
                        let Ok(n)=serde_json::from_str::<Notice>(&t) else{break};
                        if events.try_send(n).is_err(){break}
                        continue
                    }
                    Some(Ok(Wire::Pong(_)|Wire::Ping(_)))=>continue,
                    _=>break
                }
            }
        };
        if !matches!(timeout(WAIT, ws.send(send)).await, Ok(Ok(()))) {
            break;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_network_events_can_cross_from_a_host() {
        for payload in [
            json!({"type":"phone_do","action":"call"}),
            json!({"event":"settings","pcs":[]}),
            json!({"event":"invite","code":"attacker"}),
        ] {
            assert!(serde_json::from_value::<Notice>(payload).is_err());
        }
        let n: Notice = serde_json::from_value(
            json!({"event":"result","ok":true,"type":"phone_do","action":"call"}),
        )
        .unwrap();
        assert_eq!(
            n.wrap(),
            json!({"type":"network","data":{"event":"result","ok":true}})
        );
    }

    #[test]
    fn reconnecting_invalidates_the_old_address() {
        let dir = tempfile::tempdir().unwrap();
        let mut room = Network::load(dir.path().join("test"), true).unwrap();
        let _first = room
            .enter(1, "one".into(), "Phone".into(), "phone")
            .unwrap();
        let _other = room.enter(2, "two".into(), "PC".into(), "pc").unwrap();
        let old = room.members[&1].peer.id.clone();
        assert!(
            room.enter(3, "one".into(), "Phone".into(), "phone")
                .is_none()
        );
        room.leave(1);
        let _new = room
            .enter(3, "one".into(), "Phone".into(), "phone")
            .unwrap();
        assert!(matches!(
            room.route(2, &json!({"to":old,"text":"Private"})),
            Notice::Result { ok: false }
        ));
        assert!(matches!(
            room.route(3, &json!({"to":room.members[&3].peer.id,"text":"Self"})),
            Notice::Result { ok: false }
        ));
    }

    #[test]
    fn accepts_only_tailnet_address_ranges() {
        for addr in ["100.64.0.1", "100.127.255.254", "fd7a:115c:a1e0::42"] {
            assert!(auth::tail_ip(addr.parse().unwrap()));
        }
        for addr in [
            "100.63.255.255",
            "100.128.0.0",
            "192.168.0.1",
            "::ffff:127.0.0.1",
            "::1",
            "fd7a:115c:a1e1::1",
        ] {
            assert!(!auth::tail_ip(addr.parse().unwrap()));
        }
    }
}
