use serde::{Deserialize, Serialize};
use serde_json::Value;
pub const LIMIT: usize = 256 * 1024;
pub const VERSION: u8 = 1;
pub const PORT: u16 = 8737;

#[derive(Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum Client {
    Network {
        action: String,
    },
    Hello {
        token: String,
        protocol: u8,
        client: String,
        #[serde(default)]
        can_approve: bool,
    },
    Subscribe {
        topics: Vec<String>,
    },
    PhoneStats {
        phone: Phone,
    },
    PhoneNotifications {
        notifications: Vec<Notification>,
    },
    PhoneNotification {
        notification: Notification,
    },
    PhoneNotificationRemoved {
        id: String,
    },
    Decide {
        approval_id: String,
        decision: Decision,
    },
    GetHistory {
        hours: u32,
        /// A phone's history instead of the laptop's. Only this laptop may ask for one.
        #[serde(default)]
        device_id: Option<String>,
    },
    RingPhone {
        #[serde(default)]
        device_id: Option<String>,
    },
    /// From a phone: it would like to open terminals, and this is its key.
    TerminalAsk {
        public_key: String,
    },
    TerminalSet {
        device_id: String,
        on: bool,
        check: Option<String>,
    },
    TerminalEnd {
        id: String,
    },
    /// From a phone that may open terminals: what is running, and what can be started where.
    TerminalSessions,
    /// Ends a session and everything in it, not only the view of it.
    TerminalClose {
        session: String,
    },
    PairStart,
    PairGuest,
    PairCancel,
    Devices,
    Forget {
        device_id: String,
    },
    SetAway {
        mode: Mode,
    },
    SetRates {
        rates: Rates,
    },
    /// Whether what is copied on the laptop goes to the phone by itself.
    SetClipboard {
        auto: bool,
    },
    /// What phones may do with conversations. Set on the laptop only.
    SetSharing {
        agents: Sharing,
    },
    /// Follow one conversation. Opening another replaces it.
    ThreadOpen {
        id: String,
    },
    ThreadClose,
    AgentSay {
        id: String,
        text: String,
    },
    Ping,
    PhoneDo {
        req: Value,
        action: String,
        #[serde(flatten)]
        fields: serde_json::Map<String, Value>,
    },
    LaptopDo {
        req: Value,
        action: String,
        #[serde(flatten)]
        fields: serde_json::Map<String, Value>,
    },

    Capabilities {
        features: Value,
    },
    Result {
        req: Value,
        ok: bool,
        data: Option<Value>,
        code: Option<String>,
        message: Option<String>,
    },
    Transfer {
        id: String,
        name: String,
        sent: u64,
        size: u64,
        state: String,
        direction: String,
        #[serde(default)]
        saved: bool,
        #[serde(default)]
        code: Option<String>,
    },
    TransferCancel {
        id: String,
    },
    Call {
        call: Option<Value>,
    },
    Media {
        source: String,
        media: Option<Value>,
    },
    Message {
        thread_id: String,
        message: Value,
    },
    Controls {
        source: String,
        volume_media: Option<f64>,
        volume_ring: Option<f64>,
        dnd: Option<bool>,
    },
    #[serde(other)]
    Unknown,
}
#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Default)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    #[default]
    Auto,
    On,
    Off,
}
#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Default, Debug)]
#[serde(rename_all = "lowercase")]
pub enum Sharing {
    Off,
    #[default]
    Read,
    Reply,
}
/// How often each thing is read or sent, in milliseconds.
#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
pub struct Rates {
    pub stats: u32,
    pub procs: u32,
    pub agents: u32,
    pub phone: u32,
    pub link: u32,
}
impl Default for Rates {
    fn default() -> Self {
        Self {
            stats: 1000,
            procs: 2000,
            agents: 5000,
            phone: 30_000,
            link: 20_000,
        }
    }
}
impl Rates {
    /// Fast enough to be useful, slow enough not to wear the laptop out. A link silent for 45 s counts as dead.
    pub fn sensible(&self) -> bool {
        (500..=10_000).contains(&self.stats)
            && (1000..=30_000).contains(&self.procs)
            && (2000..=60_000).contains(&self.agents)
            && (5000..=300_000).contains(&self.phone)
            && (5000..=20_000).contains(&self.link)
    }
}
#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Decision {
    Allow,
    Deny,
}
#[derive(Serialize, Deserialize)]
pub struct Pair {
    pub code: String,
    pub name: String,
    pub kind: String,
}

#[derive(Serialize, Deserialize, Clone, Default)]
pub struct Phone {
    pub at: i64,
    pub name: Option<String>,
    pub model: Option<String>,
    pub android: Option<String>,
    /// Of the Tandem app. Early builds do not send it.
    #[serde(default)]
    pub version: Option<String>,
    pub battery: Option<PhoneBattery>,
    pub mem_used: Option<u64>,
    pub mem_total: Option<u64>,
    pub disk_used: Option<u64>,
    pub disk_total: Option<u64>,
    pub network: Option<Network>,
    pub cpu: Option<()>,
}
#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "lowercase")]
pub enum Network {
    Wifi,
    Mobile,
    None,
    Other,
}
#[derive(Serialize, Deserialize, Clone)]
pub struct PhoneBattery {
    pub level: Option<f64>,
    pub charging: Option<bool>,
    pub temp: Option<f64>,
    /// Until full while charging, until empty otherwise. Android's own estimate.
    #[serde(default)]
    pub minutes: Option<u64>,
}
#[derive(Serialize, Deserialize, Clone)]
pub struct Notification {
    #[serde(flatten)]
    pub extra: serde_json::Map<String, Value>,
    pub id: String,
    pub app: String,
    pub title: Option<String>,
    pub text: Option<String>,
    pub at: i64,
}
#[derive(Serialize, Deserialize, Clone, Default)]
pub struct Stats {
    pub at: i64,
    pub cpu: Option<f64>,
    pub cores: Vec<Option<f64>>,
    pub mem_used: Option<u64>,
    pub mem_total: Option<u64>,
    pub swap_used: Option<u64>,
    pub swap_total: Option<u64>,
    pub temp: Option<f64>,
    pub net_down: Option<u64>,
    pub net_up: Option<u64>,
    pub disk_used: Option<u64>,
    pub disk_total: Option<u64>,
    pub uptime_s: Option<u64>,
    pub battery: Option<Battery>,
}
#[derive(Serialize, Deserialize, Clone)]
pub struct Battery {
    pub level: Option<f64>,
    pub state: Option<String>,
    pub watts: Option<f64>,
    pub minutes: Option<u64>,
}
#[derive(Serialize, Deserialize, Default)]
pub struct Process {
    pub name: String,
    pub detail: String,
    pub count: usize,
    pub cpu: Option<f64>,
    pub mem: Option<u64>,
}
#[derive(Serialize, Deserialize, Clone, Default)]
pub struct Agent {
    pub id: String,
    pub tool: String,
    pub title: Option<String>,
    pub project: Option<String>,
    pub state: Option<String>,
    pub activity: Option<String>,
    /// What the latest tool does: read, search, edit, run, plan or other.
    #[serde(default)]
    pub doing: Option<String>,
    pub started_at: Option<i64>,
    pub updated_at: Option<i64>,
    pub tokens: Option<u64>,
    pub subagents: Option<usize>,
    /// Tokens in the conversation right now, and how many fit when that is known.
    #[serde(default)]
    pub context: Option<u64>,
    #[serde(default)]
    pub window: Option<u64>,
    #[serde(default)]
    pub model: Option<String>,
    /// Memory in bytes and share of the processor, with everything the agent started.
    #[serde(default)]
    pub mem: Option<u64>,
    #[serde(default)]
    pub cpu: Option<f64>,
    #[serde(default)]
    pub command: Option<Running>,
    /// How a message can be sent to it: queue, tmux, resume, or null when it cannot.
    #[serde(default)]
    pub reach: Option<String>,
    #[serde(skip)]
    pub pid: Option<u32>,
    #[serde(skip)]
    pub cwd: Option<String>,
    #[serde(skip)]
    pub account: Option<String>,
    pub log: Option<Vec<Value>>,
    pub approval: Option<Approval>,
}
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Running {
    pub text: String,
    /// What the agent says it is for.
    pub note: Option<String>,
    pub since: Option<i64>,
    /// Others running at the same time.
    pub others: usize,
}
/// How much of a plan has been used.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Limit {
    pub tool: String,
    pub name: String,
    /// Percent of the plan, or null when the tool does not say.
    pub used: Option<f64>,
    /// New tokens, when that is all there is to go by.
    #[serde(default)]
    pub tokens: Option<u64>,
    pub resets_at: Option<i64>,
    /// When the tool said so.
    #[serde(default)]
    pub at: Option<i64>,
    /// Which account, when there is more than one.
    #[serde(default)]
    pub account: Option<String>,
    #[serde(default)]
    pub plan: Option<String>,
}
#[derive(Serialize, Deserialize, Clone)]
pub struct Approval {
    pub id: String,
    pub tool: String,
    pub summary: String,
    pub command: String,
    pub expires_at: i64,
    pub truncated: bool,
}

#[derive(Deserialize, Serialize)]
pub struct Paired {
    pub device_id: String,
    pub token: String,
    pub laptop_name: Option<String>,
}
#[derive(Deserialize, Serialize)]
pub struct Laptop {
    pub name: Option<String>,
    pub os: Option<String>,
    pub kernel: Option<String>,
    /// Of Tandem on the laptop. Early builds do not send it.
    #[serde(default)]
    pub version: Option<String>,
    pub cpu: Option<String>,
    pub threads: Option<usize>,
    pub mem_total: Option<u64>,
    pub disk_total: Option<u64>,
}
#[derive(Deserialize, Serialize)]
pub struct Away {
    pub mode: Mode,
    pub active: bool,
}
#[derive(Deserialize, Serialize)]
pub struct Device {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub online: bool,
    pub seen_at: Option<i64>,
    pub terminal: String,
    pub check: Option<String>,
}
#[derive(Deserialize, Serialize)]
pub struct Run {
    pub title: Option<String>,
    pub start: i64,
    pub end: Option<i64>,
}
#[derive(Deserialize, Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum Server {
    Network {
        data: Value,
    },
    ChatText {
        device_id: String,
        req: String,
        text: String,
    },
    Capabilities {
        #[serde(default)]
        device_id: Option<String>,
        features: Value,
    },
    Result {
        #[serde(default)]
        device_id: Option<String>,
        req: Value,
        ok: bool,
        data: Option<Value>,
        code: Option<String>,
        message: Option<String>,
    },
    PhoneDo {
        req: Value,
        action: String,
        #[serde(flatten)]
        fields: serde_json::Map<String, Value>,
    },
    Transfer {
        #[serde(default)]
        device_id: Option<String>,
        id: String,
        name: String,
        sent: u64,
        size: u64,
        state: String,
        direction: String,
        #[serde(default)]
        saved: bool,
        #[serde(default)]
        code: Option<String>,
    },
    TransferCancel {
        #[serde(default)]
        device_id: Option<String>,
        id: String,
    },
    Call {
        #[serde(default)]
        device_id: Option<String>,
        call: Option<Value>,
    },
    Media {
        #[serde(default)]
        device_id: Option<String>,
        source: String,
        media: Option<Value>,
    },
    Message {
        #[serde(default)]
        device_id: Option<String>,
        thread_id: String,
        message: Value,
    },
    Controls {
        #[serde(default)]
        device_id: Option<String>,
        source: String,
        volume_media: Option<f64>,
        volume_ring: Option<f64>,
        dnd: Option<bool>,
    },
    Clipboard {
        auto: bool,
    },
    Welcome {
        protocol: u8,
        laptop: Laptop,
        away: Away,
        demo: bool,
        #[serde(default)]
        headless: bool,
    },
    Stats {
        stats: Stats,
    },
    Procs {
        procs: Option<Vec<Process>>,
    },
    Agents {
        agents: Option<Vec<Agent>>,
        #[serde(default)]
        limits: Vec<Limit>,
        /// By tool: installed, and what the owner can do when a figure is missing.
        #[serde(default)]
        tools: Value,
    },
    Rates {
        rates: Rates,
    },
    Sharing {
        agents: Sharing,
    },
    /// How long a phone took to answer, in milliseconds.
    Delay {
        device_id: String,
        ms: u64,
    },
    Thread {
        id: String,
        reset: bool,
        more: bool,
        items: Vec<Value>,
    },
    Said {
        id: String,
        ok: bool,
        code: Option<String>,
    },
    Phone {
        #[serde(default)]
        device_id: Option<String>,
        online: bool,
        seen_at: Option<i64>,
        phone: Option<Phone>,
        notifications: Vec<Notification>,
    },
    History {
        step_ms: i64,
        start: i64,
        cpu: Vec<Option<f64>>,
        mem: Vec<Option<f64>>,
        temp: Vec<Option<f64>>,
        battery: Vec<Option<f64>>,
        runs: Vec<Run>,
    },
    Decided {
        approval_id: String,
        decision: String,
        by: Option<String>,
    },
    Away {
        mode: Mode,
        active: bool,
    },
    Ring,
    Terminal {
        state: String,
        check: Option<String>,
        persistent: bool,
    },
    Terminals {
        open: Vec<Value>,
    },
    Pairing {
        code: String,
        host: String,
        port: u16,
        uri: String,
        expires_at: i64,
        /// Whether a phone can reach this laptop, which takes Tailscale.
        tailscale: bool,
    },
    Devices {
        devices: Vec<Device>,
    },
    Error {
        code: String,
        message: String,
    },
    Pong,
    #[serde(other)]
    Unknown,
}
impl Notification {
    pub fn limit(&mut self) {
        if let Some(a) = self.extra.get_mut("messages").and_then(Value::as_array_mut) {
            a.drain(..a.len().saturating_sub(25));
        }
    }
}
