use crate::{
    agents,
    approval::Requests,
    auth::{self, Code, Device},
    history::History,
    now,
};
use proto::{Agent, Client, Mode, Notification, Phone, Stats};
use serde_json::{Value, json};
use std::{
    collections::{BTreeMap, HashMap},
    path::PathBuf,
    sync::{Arc, Mutex},
    time::Instant,
};
use tokio::sync::{Notify, broadcast};

#[derive(Clone)]
pub enum Event {
    Laptop(Value),
    Direct(u64, Value),
    Desktop(Value),
    Device(String, Value),
    Agents,
    Phone,
    All(Value),
    Ring,
    Revoke(String),
    Stats,
    Procs,
}
#[derive(Default)]
pub struct SharedPhone {
    pub phone: Option<Phone>,
    pub notes: BTreeMap<String, Notification>,
    pub received: Option<Instant>,
    pub seen: Option<i64>,
}
pub struct State {
    pub link: crate::link::Link,
    pub watchers: usize,
    pub dir: PathBuf,
    pub port: u16,
    pub demo: bool,
    pub local: [u8; 32],
    pub devices: Vec<Device>,
    pub pairing: Option<Code>,
    pub mode: Mode,
    pub idle: bool,
    pub connections: HashMap<String, usize>,
    pub approvers: usize,
    pub phones: HashMap<String, SharedPhone>,
    pub terms: BTreeMap<u64, crate::terminal::Open>,
    pub pending: Requests,
    pub agents: Option<Vec<Agent>>,
    pub history: History,
    pub stats: Stats,
    pub laptop: Value,
    pub procs: Value,
    pub events: broadcast::Sender<Event>,
    pub refresh: Arc<Notify>,
}
pub type Shared = Arc<Mutex<State>>;
pub fn error(code: &str) -> Value {
    let message = match code {
        "gone" => "Request expired",
        "not_allowed" => "Not allowed",
        "offline" => "Phone offline",
        "busy" => "Two terminals are already open",
        "failed" => "Could not start a shell",
        _ => "Invalid request",
    };
    json!({"type":"error","code":code,"message":message})
}
impl State {
    pub fn emit(&self, event: Event) {
        let _ = self.events.send(event);
    }
    pub fn active(&self) -> bool {
        match self.mode {
            Mode::On => true,
            Mode::Off => false,
            Mode::Auto => self.idle,
        }
    }
    pub fn away(&self) -> Value {
        json!({"type":"away","mode":self.mode,"active":self.active()})
    }
    pub fn welcome(&self) -> Value {
        json!({"type":"welcome","protocol":1,"laptop":self.laptop,"away":{"mode":self.mode,"active":self.active()},"demo":self.demo})
    }
    pub fn online(&self, id: &str) -> bool {
        self.connections.contains_key(id)
    }
    pub fn name(&self, id: &str) -> Option<String> {
        if id == "local" {
            crate::metrics::hostname()
        } else {
            self.devices
                .iter()
                .find(|d| d.id == id)
                .map(|d| d.name.clone())
        }
    }
    pub fn agents(&self) -> Value {
        let list = self.agents.as_deref().unwrap_or_default();
        let agents = (self.agents.is_some() || !self.pending.0.is_empty())
            .then(|| self.pending.overlay(list));
        json!({"type":"agents","agents":agents})
    }
    pub fn phone(&self) -> Value {
        let p = self
            .phones
            .iter()
            .max_by_key(|(id, p)| (self.online(id), p.seen))
            .map(|(_, v)| v);
        let mut notes: Vec<_> = p.into_iter().flat_map(|v| v.notes.values()).collect();
        notes.sort_by_key(|n| std::cmp::Reverse(n.at));
        let mut msg = json!({"type":"phone","online":self.demo||self.connections.keys().any(|id|id!="local"),"seen_at":p.and_then(|v|v.seen),"phone":p.and_then(|v|v.phone.as_ref()),"notifications":notes});
        let mut bytes = msg.to_string().len();
        while bytes > proto::LIMIT
            && msg["notifications"]
                .as_array()
                .is_some_and(|v| !v.is_empty())
        {
            if let Some(note) = msg["notifications"].as_array_mut().unwrap().pop() {
                bytes = bytes.saturating_sub(note.to_string().len());
            }
        }
        msg
    }
    pub fn device_list(&self) -> Value {
        let devices: Vec<_> = self
            .devices
            .iter()
            .map(|d| {
                let t = self.terminal(&d.id);
                json!({"id":d.id,"name":d.name,"kind":"phone","online":self.online(&d.id),"seen_at":d.seen_at,"terminal":t["state"],"check":t["check"]})
            })
            .collect();
        json!({"type":"devices","devices":devices})
    }
    pub fn save(&self) -> anyhow::Result<()> {
        auth::save(
            &self.dir.join("devices.json"),
            &serde_json::to_vec(&self.devices)?,
        )
    }
    pub fn expire(&mut self) {
        for id in self.pending.expired(self.active() && self.approvers > 0) {
            self.decide(&id, None, None);
        }
    }
    fn decide(
        &mut self,
        id: &str,
        d: Option<proto::Decision>,
        by: Option<String>,
    ) -> Option<&'static str> {
        let decision = self.pending.finish(id, d)?;
        self.emit(Event::All(json!({"type":"decided","approval_id":id,"decision":decision,"by":if decision=="expired"{None}else{by}})));
        self.emit(Event::Agents);
        self.refresh.notify_one();
        Some(decision)
    }
    pub fn handle(&mut self, id: &str, can: bool, msg: Client) -> Option<Value> {
        if !self.online(id) {
            return None;
        }
        use Client::*;
        let local = id == "local";
        let bad = || Some(error("bad_request"));
        let denied = || Some(error("not_allowed"));
        match msg {
            Ping => return Some(json!({"type":"pong"})),
            GetHistory { hours } if (1..=168).contains(&hours) => {
                return Some(self.history.view(hours, now()));
            }
            Decide {
                approval_id,
                decision,
            } if can => {
                if !self.active() {
                    return Some(error("gone"));
                }
                if self
                    .pending
                    .0
                    .get(&approval_id)
                    .and_then(|p| p.agent.approval.as_ref())
                    .is_some_and(|a| a.truncated)
                    && decision == proto::Decision::Allow
                {
                    return denied();
                }
                if !matches!(
                    self.decide(&approval_id, Some(decision), self.name(id)),
                    Some("allow" | "deny")
                ) {
                    return Some(error("gone"));
                }
            }
            PhoneStats { phone } if !local => {
                if serde_json::to_vec(&phone).ok()?.len() > 16384 {
                    return bad();
                }
                let p = self.phones.entry(id.into()).or_default();
                if p.received.is_some_and(|v| v.elapsed().as_secs() < 5) {
                    return None;
                }
                if phone
                    .battery
                    .as_ref()
                    .and_then(|b| b.level)
                    .is_some_and(|v| !(0.0..=100.0).contains(&v))
                {
                    return bad();
                }
                p.received = Some(Instant::now());
                p.phone = Some(phone);
                p.seen = Some(now());
                self.emit(Event::Phone)
            }
            PhoneNotifications { notifications } if !local => {
                let p = self.phones.entry(id.into()).or_default();
                p.notes.clear();
                for mut n in notifications {
                    n.limit();
                    p.notes.insert(n.id.clone(), n);
                }
                p.trim();
                self.emit(Event::Phone)
            }
            PhoneNotification { mut notification } if !local => {
                notification.limit();
                let p = self.phones.entry(id.into()).or_default();
                p.notes.insert(notification.id.clone(), notification);
                p.trim();
                p.seen = Some(now());
                self.emit(Event::Phone)
            }
            PhoneNotificationRemoved { id: key } if !local => {
                self.phones.entry(id.into()).or_default().notes.remove(&key);
                self.emit(Event::Phone)
            }
            TerminalAsk { public_key } if !local => {
                return self.terminal_ask(id, public_key);
            }
            Unknown => (),
            Hello { .. } | GetHistory { .. } => return bad(),
            _ if !local => return denied(),
            RingPhone => {
                if !self.connections.keys().any(|k| k != "local") {
                    return Some(error("offline"));
                }
                self.emit(Event::Ring)
            }
            PairStart => {
                let (code, msg) = Code::start(self.port);
                self.pairing = Some(code);
                return Some(msg);
            }
            TerminalSet {
                device_id,
                on,
                check,
            } => return self.terminal_set(&device_id, on, check.as_deref()),
            TerminalEnd { id } => {
                self.terms.remove(&id.parse().ok()?);
                return Some(self.terminals());
            }
            PairCancel => self.pairing = None,
            Devices => return Some(self.device_list()),
            Forget { device_id } => {
                let Some(index) = self.devices.iter().position(|d| d.id == device_id) else {
                    return Some(error("gone"));
                };
                let removed = self.devices.remove(index);
                if self.save().is_err() {
                    self.devices.insert(index, removed);
                    return bad();
                }
                self.phones.remove(&device_id);
                self.connections.remove(&device_id);
                self.emit(Event::Revoke(device_id));
                self.emit(Event::Phone);
                return self.handle(id, can, Devices);
            }
            SetAway { mode } => {
                if auth::save(
                    &self.dir.join("away.json"),
                    &serde_json::to_vec(&mode).ok()?,
                )
                .is_err()
                {
                    return bad();
                }
                self.mode = mode;
                self.expire();
                self.emit(Event::All(self.away()))
            }
            _ => return denied(),
        }
        None
    }
}
pub async fn watch(state: Shared) {
    let signal = state.lock().unwrap().refresh.clone();
    loop {
        let start = tokio::time::Instant::now();
        let agents = agents::poll().await;
        let seconds = {
            let mut s = state.lock().unwrap();
            if let Some(list) = &agents {
                s.history.observe(list, now())
            }
            if serde_json::to_value(&s.agents).ok() != serde_json::to_value(&agents).ok() {
                s.agents = agents;
                s.emit(Event::Agents)
            }
            if s.connections.is_empty() { 30 } else { 5 }
        };
        tokio::select! {_=signal.notified()=>(),_=tokio::time::sleep_until(start+std::time::Duration::from_secs(seconds))=>()}
    }
}
impl SharedPhone {
    fn trim(&mut self) {
        while self.notes.len() > 200 {
            let key = self.notes.values().min_by_key(|n| n.at).unwrap().id.clone();
            self.notes.remove(&key);
        }
    }
}
