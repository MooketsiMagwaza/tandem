use crate::{
    auth,
    state::{Event, Shared, State, error},
};
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    time::{Duration, Instant},
};

pub fn fail(req: &Value, code: &str) -> Value {
    json!({"type":"result","req":req,"ok":false,"code":code,"message":code.replace('_'," ")})
}
#[derive(Default)]
pub struct Link {
    #[cfg(feature = "desktop")]
    pub last_clip: Option<[u8; 32]>,
    pub caps: HashMap<String, Value>,
    pub pending: HashMap<String, (String, u64, Value, Instant)>,
    pub routes: HashMap<u64, String>,
    pub events: HashMap<String, HashMap<String, Value>>,
    pub files: crate::files::Store,
    pub blobs: crate::files::Images,
}
pub fn valid(v: &Value) -> bool {
    match v {
        Value::String(t) => t.len() <= 16384,
        Value::Array(a) => a.iter().all(valid),
        Value::Object(o) => o.values().all(valid),
        _ => true,
    }
}
impl State {
    pub fn direct(&self, key: u64, v: Value) {
        self.emit(Event::Direct(key, v))
    }
    pub fn expire_routes(&mut self) {
        let mut replies = Vec::new();
        self.link.pending.retain(|_, (peer, key, id, at)| {
            let reason = if !self.connections.contains_key(peer) {
                Some("offline")
            } else if at.elapsed() >= Duration::from_secs(15) {
                Some("timeout")
            } else {
                None
            };
            if let Some(code) = reason {
                replies.push((*key, fail(id, code)));
                false
            } else {
                true
            }
        });
        for (key, v) in replies {
            self.direct(key, v)
        }
        self.link.files.clean();
        self.link.blobs.clean();
    }
    /// An empty file is complete with the offer.
    fn arrived(&self, id: &str) {
        if let Some((name, peer)) = self.link.files.name(id) {
            let msg = json!({"type":"transfer","device_id":peer,"id":id,"name":name,"size":0,"sent":0,"direction":"incoming","state":"done"});
            for (&dest, user) in &self.link.routes {
                if user == "local" {
                    self.direct(dest, msg.clone())
                }
            }
        }
    }
    pub fn route(&mut self, key: u64, id: &str, mut v: Value, _shared: Shared) -> Option<Value> {
        let local = id == "local";
        let req = v["req"].clone();
        let denied = || Some(error("not_allowed"));
        let kind = v["type"].as_str()?.to_string();
        let kind = kind.as_str();
        if matches!(kind, "phone_do" | "laptop_do") && !(req.is_string() || req.is_number()) {
            return Some(error("bad_request"));
        }
        if kind == "capabilities"
            && (!v["features"].is_object()
                || v["features"].as_object()?.values().any(|a| {
                    !matches!(
                        a.as_str(),
                        Some("on" | "off" | "unsupported" | "needs_permission")
                    )
                }))
        {
            return Some(error("bad_request"));
        }
        if !valid(&v) {
            return Some(if req.is_null() {
                error("bad_request")
            } else {
                fail(&req, "too_large")
            });
        }
        match kind {
            "phone_do" if local => {
                let path = v
                    .as_object_mut()?
                    .remove("_local_file")
                    .and_then(|x| x.as_str().map(std::path::PathBuf::from));
                let Some(peer) = self.current().filter(|s| self.online(s)).cloned() else {
                    return Some(fail(&req, "offline"));
                };
                // A reply or a call was meant for the phone that was on screen, not for one that took its place.
                if let Some(meant) = v.as_object_mut()?.remove("device_id")
                    && meant != json!(peer)
                {
                    return Some(fail(&req, "gone"));
                }
                if v["action"] == "chat_text"
                    && !v["text"]
                        .as_str()
                        .is_some_and(|s| !s.trim().is_empty() && s.len() <= 16000)
                {
                    return Some(fail(&req, "bad_request"));
                }
                let feature = match v["action"].as_str().unwrap_or("") {
                    "notification_action" | "notification_dismiss" => "notifications",
                    "threads" | "messages" | "send_message" => "messages",
                    "call_log" | "call" | "dial" => "calls",
                    "photo" | "photos" => "photos",
                    "offer_file" | "chat_text" => "files",
                    "ring" => "ring",
                    a @ ("media" | "volume" | "clipboard" | "dnd") => a,
                    _ => return Some(fail(&req, "bad_request")),
                };
                if self
                    .link
                    .caps
                    .get(&peer)
                    .is_some_and(|f| f[feature] == "needs_permission")
                {
                    return Some(fail(&req, "needs_permission"));
                }
                if self
                    .link
                    .caps
                    .get(&peer)
                    .is_some_and(|f| matches!(f[feature].as_str(), Some("off" | "unsupported")))
                {
                    return Some(fail(&req, "not_allowed"));
                }
                if v["action"] == "offer_file"
                    && let Err(e) = self.link.files.offer(&peer, &v, false, path)
                {
                    return Some(fail(&req, e));
                }
                if self.link.pending.len() >= 256 {
                    return Some(fail(&req, "too_large"));
                }
                let wire = auth::secret();
                v["req"] = json!(wire);
                self.link
                    .pending
                    .insert(wire, (peer.clone(), key, req, Instant::now()));
                for (&dest, user) in &self.link.routes {
                    if user == &peer {
                        self.direct(dest, v.clone());
                        break;
                    }
                }
            }
            "result" => {
                let wire = req.as_str()?;
                self.expire_routes();
                if self.link.pending.get(wire)?.0 != id {
                    return denied();
                }
                let (from, dest, original, _) = self.link.pending.remove(wire)?;
                v["req"] = original;
                if from != "local" {
                    v["device_id"] = json!(from)
                }
                self.direct(dest, v);
            }
            "capabilities" if !local => {
                v["device_id"] = json!(id);
                self.link.caps.insert(id.into(), v["features"].clone());
                if self.current().is_some_and(|c| c == id) {
                    self.emit(Event::Desktop(v))
                }
            }
            "message" | "call" | "media" | "controls" if !local => {
                if matches!(kind, "media" | "controls") && v["source"] != "phone" {
                    return denied();
                }
                // Who said it is known from the connection, whatever the message claims.
                v["device_id"] = json!(id);
                if kind != "message" {
                    let said = self.link.events.entry(id.into()).or_default();
                    said.insert(kind.into(), v.clone());
                }
                if self.current().is_some_and(|c| c == id) {
                    self.emit(Event::Desktop(v))
                }
            }
            // The desktop app may work this laptop's player too. Everything else it can do by itself.
            "laptop_do" if !local || v["action"] == "media" => {
                if self.demo {
                    return Some(fail(&req, "not_allowed"));
                }
                if v["action"] == "chat_text" {
                    if self.dir.join("files.off").exists() || self.current().is_none_or(|c| c != id)
                    {
                        return denied();
                    }
                    let Some(text) = v["text"]
                        .as_str()
                        .filter(|s| !s.trim().is_empty() && s.len() <= 16000)
                    else {
                        return Some(fail(&req, "bad_request"));
                    };
                    let Some((&desktop, _)) =
                        self.link.routes.iter().find(|(_, user)| *user == "local")
                    else {
                        return Some(fail(&req, "offline"));
                    };
                    self.expire_routes();
                    if self.link.pending.len() >= 256 {
                        return Some(fail(&req, "too_large"));
                    }
                    let wire = auth::secret();
                    self.link
                        .pending
                        .insert(wire.clone(), ("local".into(), key, req, Instant::now()));
                    self.direct(
                        desktop,
                        json!({"type":"chat_text","device_id":id,"req":wire,"text":text}),
                    );
                    return None;
                }
                if v["action"] == "offer_file" {
                    if self.dir.join("files.off").exists() {
                        return Some(fail(&req, "not_allowed"));
                    }
                    return Some(match self.link.files.offer(id, &v, true, None) {
                        Ok(data) => {
                            // No piece will follow that could tell the window about it.
                            if v["size"] == 0 {
                                self.arrived(v["transfer_id"].as_str()?)
                            }
                            json!({"type":"result","req":req,"ok":true,"data":data})
                        }
                        Err(code) => fail(&req, code),
                    });
                }
                if self.headless {
                    return Some(fail(&req, "not_allowed"));
                }
                #[cfg(feature = "desktop")]
                tokio::spawn(async move {
                    let shared = _shared;
                    let result = tokio::time::timeout(
                        Duration::from_secs(15),
                        crate::system::execute(&v, shared.clone()),
                    )
                    .await;
                    let response = match result {
                        Ok(Ok(data)) => json!({"type":"result","req":req,"ok":true,"data":data}),
                        Ok(Err(e)) => fail(&req, e),
                        Err(_) => fail(&req, "timeout"),
                    };
                    shared.lock().unwrap().direct(key, response);
                });
            }
            "transfer" | "transfer_cancel" => {
                let tid = v["id"].as_str()?;
                if !self.link.files.allowed(tid, id) {
                    return denied();
                }
                let peer = self.link.files.items.get(tid)?.peer.clone();
                if kind == "transfer_cancel" {
                    self.link.files.items.remove(tid);
                } else {
                    // Only a phone has something to say here: how saving what it was sent went.
                    v = match self.link.files.receipt(tid, &v) {
                        Some(v) if !local => v,
                        _ => return denied(),
                    };
                }
                v["device_id"] = json!(peer);
                for (&dst, user) in &self.link.routes {
                    if user != id && (user == "local" || user == &peer) {
                        self.direct(dst, v.clone());
                    }
                }
            }
            "phone_do" | "laptop_do" | "capabilities" | "message" | "call" | "media"
            | "controls" => return denied(),
            _ => return None,
        }
        None
    }
}
