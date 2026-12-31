use crate::{
    agents,
    approval::Requests,
    auth::{self, Code, Device},
    history::History,
    now,
};
use proto::{Agent, Client, Limit, Mode, Notification, Phone, Rates, Sharing, Stats};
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
    #[cfg(feature = "desktop")]
    Laptop(Value),
    Direct(u64, Value),
    Desktop(Value),
    Device(String, Value),
    Agents,
    Phone,
    All(Value),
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
    pub network: crate::network::Network,
    pub link: crate::link::Link,
    pub watchers: usize,
    pub dir: PathBuf,
    pub port: u16,
    pub demo: bool,
    pub headless: bool,
    pub vpn: &'static str,
    pub local: [u8; 32],
    pub devices: Vec<Device>,
    pub pairing: Option<Code>,
    pub mode: Mode,
    pub idle: bool,
    pub connections: HashMap<String, usize>,
    /// Open connections that can answer a request: from phones, then from this laptop.
    pub approvers: [usize; 2],
    pub phones: HashMap<String, SharedPhone>,
    /// The connected phone that the desktop shows and talks to.
    pub target: Option<String>,
    pub terms: BTreeMap<u64, crate::terminal::Open>,
    pub pending: Requests,
    pub agents: Option<Vec<Agent>>,
    pub limits: Vec<Limit>,
    /// What is known about each coding tool, whether or not it has reported any use.
    pub tools: Value,
    pub rates: Rates,
    /// Wakes the loops that wait for the next turn, so a new rate counts at once.
    pub paced: Arc<Notify>,
    pub sharing: Sharing,
    pub history: History,
    /// What each phone said about itself over the week, read from disk when it is first needed.
    pub phone_history: HashMap<String, History>,
    pub stats: Stats,
    pub laptop: Value,
    pub procs: Value,
    pub events: broadcast::Sender<Event>,
    pub refresh: Arc<Notify>,
}
pub type Shared = Arc<Mutex<State>>;
fn tool_name(tool: &str) -> &str {
    match tool {
        "claude" => "Claude",
        "codex" => "Codex",
        other => other,
    }
}
pub fn error(code: &str) -> Value {
    let message = match code {
        "gone" => "Request expired",
        "not_allowed" => "Not allowed",
        "offline" => "Phone offline",
        "busy" => "Two terminals are already open",
        "no_session" => "That session has ended",
        "no_folder" => "That folder is gone",
        "too_many" => "Too many sessions are running",
        "failed" => "Could not start a shell",
        _ => "Invalid request",
    };
    json!({"type":"error","code":code,"message":message})
}
impl State {
    /// A demo keeps nothing, and reads nothing either.
    pub fn phone_history(&mut self, id: &str) -> &mut History {
        let (dir, demo) = (&self.dir, self.demo);
        self.phone_history.entry(id.into()).or_insert_with(|| {
            if demo {
                History::default()
            } else {
                History::load_phone(dir, id, now())
            }
        })
    }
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
        json!({"type":"welcome","protocol":1,"laptop":self.laptop,"away":{"mode":self.mode,"active":self.active()},"demo":self.demo,"headless":self.headless,"vpn":self.vpn})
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
    /// Phones do not get titles or commands when conversations are not shared with them.
    pub fn agents(&self, local: bool) -> Value {
        let list = self.agents.as_deref().unwrap_or_default();
        let agents = (self.agents.is_some() || !self.pending.0.is_empty())
            .then(|| self.pending.overlay(list));
        let hide = !local && self.sharing == Sharing::Off;
        let agents = agents.map(|mut list| {
            for a in list.iter_mut().filter(|_| hide) {
                // Codex has no title of its own, so it is the start of what somebody asked.
                a.title = Some(tool_name(&a.tool).into());
                a.command = None;
                a.approval = None;
            }
            for a in list
                .iter_mut()
                .filter(|_| !local && self.sharing != Sharing::Reply)
            {
                a.reach = None;
            }
            list
        });
        json!({"type":"agents","agents":agents,"limits":self.limits,"tools":self.tools})
    }
    /// The phone on screen, and the only one that anything is sent to.
    pub fn current(&self) -> Option<&String> {
        self.target.as_ref().filter(|id| self.online(id)).or(self
            .phones
            .iter()
            .max_by_key(|(id, p)| (self.online(id), p.seen))
            .map(|(id, _)| id))
    }
    /// One phone stays on screen for as long as it is connected. Every phone reports all the time, so the latest to
    /// speak would be another one every few seconds. When it leaves, the next one takes over with all it has said.
    pub fn settle(&mut self) {
        let next = self.current().filter(|id| self.online(id)).cloned();
        if next == self.target {
            return;
        }
        self.target = next;
        self.emit(Event::Phone);
        for v in self.said() {
            self.emit(Event::Desktop(v))
        }
    }
    /// What the phone on screen can do, and what it last said about calls and music.
    pub fn said(&self) -> Vec<Value> {
        let Some(id) = self.current().filter(|id| self.demo || self.online(id)) else {
            return Vec::new();
        };
        let caps = self.link.caps.get(id);
        caps.map(|f| json!({"type":"capabilities","device_id":id,"features":f}))
            .into_iter()
            .chain(
                self.link
                    .events
                    .get(id)
                    .into_iter()
                    .flat_map(|m| m.values().cloned()),
            )
            .collect()
    }
    /// Nothing a phone said outlives its connection.
    pub fn left(&mut self, id: &str) {
        self.link.caps.remove(id);
        self.link.events.remove(id);
        self.expire_routes();
        self.settle()
    }
    pub fn ring(&self) -> bool {
        let Some(id) = self.current().filter(|id| self.online(id)) else {
            return false;
        };
        self.emit(Event::Device(id.clone(), json!({"type":"ring"})));
        true
    }
    pub fn phone(&self) -> Value {
        let p = self.current().and_then(|id| self.phones.get(id));
        let mut notes: Vec<_> = p.into_iter().flat_map(|v| v.notes.values()).collect();
        notes.sort_by_key(|n| std::cmp::Reverse(n.at));
        let mut msg = json!({"type":"phone","device_id":self.current(),"online":self.demo||self.connections.keys().any(|id|id!="local"),"seen_at":p.and_then(|v|v.seen),"phone":p.and_then(|v|v.phone.as_ref()),"notifications":notes});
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
    /// Whether what is copied here goes to the phone by itself. Off until somebody turns it on.
    pub fn clipboard(&self) -> Value {
        json!({"type":"clipboard","auto":!self.headless && self.dir.join("clipboard.auto").exists()})
    }
    /// Written down now and then, so that a crash or an empty battery does not lose it.
    fn note_seen(&mut self, id: &str) {
        let at = now();
        if let Some(d) = self.devices.iter_mut().find(|d| d.id == id)
            && d.seen_at.is_none_or(|old| at - old >= 600_000)
        {
            d.seen_at = Some(at);
            let _ = self.save();
        }
    }
    pub fn device_list(&self) -> Value {
        let devices: Vec<_> = self
            .devices
            .iter()
            .map(|d| {
                let t = self.terminal(&d.id);
                let seen = self.phones.get(&d.id).and_then(|p| p.seen).max(d.seen_at);
                json!({"id":d.id,"name":d.name,"kind":"phone","online":self.online(&d.id),"seen_at":seen,"terminal":t["state"],"check":t["check"]})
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
    fn keep(&self, name: &str, value: &impl serde::Serialize) -> bool {
        serde_json::to_vec(value).is_ok_and(|v| auth::save(&self.dir.join(name), &v).is_ok())
    }
    /// A request shows what an agent wants to run. Without sharing no phone may see that, so none can answer.
    pub fn approvers(&self) -> usize {
        let [phones, laptop] = self.approvers;
        laptop
            + if self.sharing == Sharing::Off {
                0
            } else {
                phones
            }
    }
    pub fn expire(&mut self) {
        for id in self.pending.expired(self.active() && self.approvers() > 0) {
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
            GetHistory {
                hours,
                device_id: Some(phone),
            } if (1..=168).contains(&hours) => {
                if !local {
                    return denied();
                }
                if !self.demo && !self.devices.iter().any(|d| d.id == phone) {
                    return Some(error("gone"));
                }
                return Some(self.phone_history(&phone).view_phone(hours, now()));
            }
            GetHistory { hours, .. } if (1..=168).contains(&hours) => {
                return Some(self.history.view(
                    hours,
                    now(),
                    local || self.sharing != Sharing::Off,
                ));
            }
            Decide {
                approval_id,
                decision,
            } if can => {
                if !local && self.sharing == Sharing::Off {
                    return denied();
                }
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
                if p.received.is_some_and(|v| v.elapsed().as_secs() < 4) {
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
                p.phone = Some(phone.clone());
                p.seen = Some(now());
                let (dir, demo) = (self.dir.clone(), self.demo);
                let history = self.phone_history(id);
                if history.sample_phone(&phone, now()) && !demo && history.store(&dir).is_err() {
                    eprintln!("Could not save the phone's history")
                }
                self.note_seen(id);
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
            Hello { .. } | GetHistory { .. } | TerminalSessions | TerminalClose { .. } => {
                return bad();
            }
            _ if !local => return denied(),
            RingPhone { device_id } => {
                if device_id.is_some_and(|meant| self.current() != Some(&meant)) {
                    return Some(error("gone"));
                }
                if !self.ring() {
                    return Some(error("offline"));
                }
            }
            PairStart | PairGuest => {
                let limited = matches!(msg, PairGuest);
                let (mut code, mut msg) = Code::start(self.port);
                code.network_only = limited;
                msg["network_only"] = json!(code.network_only);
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
            PairCancel => {
                self.pairing = None;
                return Some(json!({"type":"pair_cancelled"}));
            }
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
                self.phone_history.remove(&device_id);
                History::forget_phone(&self.dir, &device_id);
                // Its connection is no longer counted once it ends, so nothing else would clear what it said.
                self.connections.remove(&device_id);
                self.left(&device_id);
                self.network.revoke(&device_id);
                self.emit(Event::Desktop(
                    json!({"type":"network","data":{"event":"changed"}}),
                ));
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
            SetRates { rates } => {
                if !rates.sensible() || !self.keep("rates.json", &rates) {
                    return bad();
                }
                self.rates = rates;
                self.paced.notify_waiters();
                self.refresh.notify_one();
                self.emit(Event::All(json!({"type":"rates","rates":rates})))
            }
            SetSharing { agents } => {
                if !self.keep("sharing.json", &agents) {
                    return bad();
                }
                self.sharing = agents;
                self.expire();
                self.emit(Event::All(json!({"type":"sharing","agents":agents})));
                self.emit(Event::Agents)
            }
            SetClipboard { auto } => {
                if self.headless {
                    return denied();
                }
                let path = self.dir.join("clipboard.auto");
                let done = if auto {
                    auth::save(&path, b"").is_ok()
                } else {
                    !path.exists() || std::fs::remove_file(&path).is_ok()
                };
                if !done {
                    return bad();
                }
                self.emit(Event::Desktop(self.clipboard()))
            }
            _ => return denied(),
        }
        None
    }
}
pub async fn watch(state: Shared) {
    let signal = state.lock().unwrap().refresh.clone();
    let mut trees = crate::process::Trees::default();
    loop {
        let start = tokio::time::Instant::now();
        // Asking every tool for its sessions can take a while. How much is used is known at once.
        let dir = state.lock().unwrap().dir.clone();
        if let Some((limits, tools)) = agents::usage(dir).await {
            let mut s = state.lock().unwrap();
            if s.limits != limits || s.tools != tools {
                (s.limits, s.tools) = (limits, tools);
                s.emit(Event::Agents)
            }
        }
        let mut agents = agents::poll().await;
        // Adding up memory reads a file per process, so only while somebody looks.
        if let Some(list) = agents.as_mut()
            && !state.lock().unwrap().connections.is_empty()
        {
            let pids: Vec<u32> = list.iter().filter_map(|a| a.pid).collect();
            let sampled = tokio::task::spawn_blocking(move || {
                let use_ = trees.sample("/proc".as_ref(), &pids);
                (trees, use_)
            });
            let Ok((next, using)) = sampled.await else {
                return;
            };
            trees = next;
            for a in list {
                if let Some((cpu, mem)) = a.pid.and_then(|p| using.get(&p)) {
                    (a.cpu, a.mem) = (cpu.map(f64::round), mem.map(|m| m >> 20 << 20));
                }
            }
        }
        let wait = {
            let mut s = state.lock().unwrap();
            if let Some(list) = &agents {
                s.history.observe(list, now())
            }
            if serde_json::to_value(&s.agents).ok() != serde_json::to_value(&agents).ok() {
                s.agents = agents;
                s.emit(Event::Agents)
            }
            if s.connections.is_empty() {
                30_000
            } else {
                s.rates.agents
            }
        };
        tokio::select! {_=signal.notified()=>(),_=tokio::time::sleep_until(start+std::time::Duration::from_millis(wait.into()))=>()}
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
