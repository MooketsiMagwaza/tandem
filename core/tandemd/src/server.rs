use crate::{
    agents, auth,
    history::History,
    metrics, now, process,
    state::{Event, Shared, State, error},
};
use anyhow::Result;
use axum::{
    Json, Router,
    extract::{
        ConnectInfo, DefaultBodyLimit, State as App,
        ws::{CloseFrame, Message, WebSocket, WebSocketUpgrade},
    },
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use proto::{Client, LIMIT, Pair};
use serde_json::{Value, json};
use std::{
    net::{IpAddr, SocketAddr},
    path::PathBuf,
    sync::{Arc, Mutex},
    time::Duration,
};
use tokio::{
    net::TcpListener,
    sync::{Notify, broadcast},
    time::{Instant, sleep_until, timeout},
};

async fn pair(
    App(shared): App<Shared>,
    Json(input): Json<Pair>,
) -> Result<Json<Value>, StatusCode> {
    let mut s = shared.lock().unwrap();
    if input.kind != "phone" || input.name.trim().is_empty() || input.name.len() > 256 {
        return Err(StatusCode::BAD_REQUEST);
    }
    s.pairing
        .as_mut()
        .ok_or(StatusCode::FORBIDDEN)?
        .check(&input.code)?;
    let id = auth::secret();
    let token = auth::secret();
    if s.pairing.as_ref().is_some_and(|code| code.network_only) {
        s.network
            .enroll(&id, &input.name, &token, true)
            .map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?;
        s.pairing = None;
        s.emit(Event::Desktop(
            json!({"type":"network","data":{"event":"changed","paired":true}}),
        ));
        return Ok(Json(
            json!({"device_id":id,"token":token,"laptop_name":metrics::hostname(),"network_only":true}),
        ));
    }
    s.devices.push(auth::Device {
        id: id.clone(),
        name: input.name,
        hash: auth::hash(&token),
        seen_at: None,
        terminal: None,
    });
    if s.save().is_err() {
        s.devices.pop();
        return Err(StatusCode::INTERNAL_SERVER_ERROR);
    }
    s.pairing = None;
    s.emit(Event::Desktop(
        json!({"type":"network","data":{"event":"changed"}}),
    ));
    Ok(Json(
        json!({"device_id":id,"token":token,"laptop_name":metrics::hostname()}),
    ))
}
async fn upgrade(
    ws: WebSocketUpgrade,
    App(shared): App<Shared>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
) -> Response {
    if !auth::origin(&headers) {
        return StatusCode::FORBIDDEN.into_response();
    }
    ws.max_frame_size(LIMIT)
        .max_message_size(LIMIT)
        .on_upgrade(move |socket| async move {
            session(socket, shared, peer.ip().is_loopback()).await;
        })
}
async fn send(ws: &mut WebSocket, v: Value) -> Option<()> {
    let data = v.to_string();
    let text = if data.len() > LIMIT {
        error("bad_request").to_string()
    } else {
        data
    };
    timeout(Duration::from_secs(4), ws.send(Message::Text(text.into())))
        .await
        .ok()?
        .ok()
}
pub(crate) async fn close(ws: &mut WebSocket, code: u16) {
    let _ = timeout(
        Duration::from_secs(1),
        ws.send(Message::Close(Some(CloseFrame {
            code,
            reason: "".into(),
        }))),
    )
    .await;
}
async fn session(mut ws: WebSocket, shared: Shared, local: bool) -> Option<()> {
    // Too late is not the same as refused: a phone on a slow network still has a good pairing.
    let Ok(first) = timeout(Duration::from_secs(5), ws.recv()).await else {
        close(&mut ws, 4408).await;
        return None;
    };
    // A connection that broke before it said anything was not refused either.
    let frame = first?.ok()?;
    let hello = Some(frame).and_then(|frame| {
        let Message::Text(data) = frame else {
            return None;
        };
        let Client::Hello {
            token,
            client,
            protocol: 1,
            can_approve,
        } = serde_json::from_str(&data).ok()?
        else {
            return None;
        };
        let s = shared.lock().unwrap();
        Some((
            auth::identify(&s.local, &s.devices, &token, local, &client)?,
            can_approve,
        ))
    });
    let Some((id, can)) = hello else {
        close(&mut ws, 4401).await;
        return None;
    };
    let key = rand::random::<u64>();
    let _registration = Registration(shared.clone(), key);
    let (mut events, welcome, agents) = {
        let mut s = shared.lock().unwrap();
        if s.name(&id).is_none() && id != "local" {
            return None;
        }
        if s.connections.is_empty() {
            s.refresh.notify_one()
        }
        s.link.routes.insert(key, id.clone());
        *s.connections.entry(id.clone()).or_default() += 1;
        s.approvers[usize::from(id == "local")] += usize::from(can);
        if id != "local" {
            s.phones.entry(id.clone()).or_default().seen = Some(now());
            s.settle();
            s.emit(Event::Phone)
        }
        (s.events.subscribe(), s.welcome(), s.agents(id == "local"))
    };
    let _guard = Connection {
        shared: shared.clone(),
        id: id.clone(),
        can,
    };
    send(&mut ws, welcome).await?;
    send(&mut ws, agents).await?;
    let (rates, sharing) = {
        let s = shared.lock().unwrap();
        (s.rates, s.sharing)
    };
    send(&mut ws, json!({"type":"rates","rates":rates})).await?;
    send(&mut ws, json!({"type":"sharing","agents":sharing})).await?;
    if id != "local" {
        let features = {
            let s = shared.lock().unwrap();
            crate::host::caps(&s.dir, s.demo, s.headless)
        };
        send(&mut ws, features).await?;
        let terminal = shared.lock().unwrap().terminal(&id);
        send(&mut ws, terminal).await?
    } else {
        let msgs = {
            let s = shared.lock().unwrap();
            // Which phone it is and what that phone said belong together. Read apart, another one could take over in between.
            std::iter::once(s.phone())
                .chain(s.said())
                .chain([s.terminals(), s.clipboard()])
                .collect::<Vec<_>>()
        };
        for msg in msgs {
            send(&mut ws, msg).await?
        }
    }
    // The first one is early, so the delay is known soon after connecting.
    let mut heartbeat = Instant::now() + Duration::from_secs(2);
    let mut pinged: Option<Instant> = None;
    let mut follow: Option<crate::thread::Follow> = None;
    let mut look = Instant::now();
    let mut topics: Vec<String> = Vec::new();
    let mut network = crate::network::Session::default();
    // A v1 desktop may reject unfamiliar event types. Opening or querying
    // the optional network panel opts this socket in to its live updates.
    let mut network_events = false;
    let mut watching = Watching(shared.clone(), false);
    let mut deadline = Instant::now() + Duration::from_secs(45);
    loop {
        let response = tokio::select! {
                          notice = network.recv() => Some(notice),
                          _ = sleep_until(look), if follow.is_some() => {
                              look = Instant::now() + Duration::from_millis(350);
                              if id != "local" && shared.lock().unwrap().sharing == proto::Sharing::Off {
                                  follow = None;
                                  Some(error("not_allowed"))
                              } else {
                                  let mut f = follow.take()?;
                                  let (f, news) = tokio::task::spawn_blocking(move || { let news = f.poll(); (f, news) }).await.ok()?;
                                  follow = Some(f);
                                  news
                              }
                          }
                          _ = sleep_until(heartbeat) => {
                              heartbeat = Instant::now() + Duration::from_millis(shared.lock().unwrap().rates.link.into());
                              pinged = Some(Instant::now());
                              timeout(Duration::from_secs(4),ws.send(Message::Ping(Default::default()))).await.ok()?.ok()?;
                              None
                          }
                          _ = sleep_until(deadline) => {
                              close(&mut ws,1001).await;
                              return None
                          }
                          frame = ws.recv() => {
                              deadline=Instant::now()+Duration::from_secs(45);
                              match frame?.ok()? {
                                  Message::Text(t) => {
               let value=serde_json::from_str::<Value>(&t).unwrap_or_default();
               if !crate::link::valid(&value){Some(if value["req"].is_null(){error("bad_request")}else{crate::link::fail(&value["req"],"too_large")})}else{match serde_json::from_str::<Client>(&t) {
               Ok(Client::Network{..})=>{
                   network_events=true;
                   network.handle(&shared,key,&id,value)
               },
               Ok(Client::Unknown)=>None,
        Ok(Client::PhoneDo{..}|Client::LaptopDo{..}|Client::Capabilities{..}|Client::Result{..}|Client::Transfer{..}|Client::TransferCancel{..}|Client::Call{..}|Client::Media{..}|Client::Message{..}|Client::Controls{..})=>shared.lock().unwrap().route(key,&id,value,shared.clone()),
                                      Ok(Client::Subscribe{topics:new}) => {
                                          let mut s=shared.lock().unwrap();
               if topics.iter().any(|t|t=="procs"){s.watchers-=1}
               topics=new;
               let procs=topics.iter().any(|t|t=="procs");
               if procs {
                   s.watchers += 1;
                   // An old list would pass for a live one, so ask for a new one instead.
                   if s.watchers == 1 && !s.demo { s.procs = Value::Null; s.paced.notify_waiters() }
                   else if !s.procs.is_null() { s.direct(key, json!({"type":"procs","procs":s.procs})) }
               }
               watching.1=procs;
               // The latest reading, so the page has something to show before the next turn.
               if topics.iter().any(|t|t=="stats") && now()-s.stats.at<3000 { s.direct(key, json!({"type":"stats","stats":s.stats})) }
               drop(s);
                                          (id=="local"&&topics.iter().any(|t|t=="phone")).then(||shared.lock().unwrap().phone())
                                      }
                                      Ok(Client::ThreadOpen{id:agent}) => {
                                          let (tool, demo) = {
                                              let s = shared.lock().unwrap();
                                              let known = s.agents.iter().flatten().find(|a| a.id == agent).map(|a| a.tool.clone());
                                              (known.filter(|_| id == "local" || s.sharing != proto::Sharing::Off), s.demo)
                                          };
                                          follow = None;
                                          match (tool, std::env::var_os("HOME")) {
                                              (Some(_), _) if demo => Some(crate::demo::thread(&agent)),
                                              (Some(tool), Some(home)) => {
                                                  let key = agent.clone();
                                                  follow = tokio::task::spawn_blocking(move || crate::thread::Follow::open(home.as_ref(), &tool, &key)).await.ok()?;
                                                  look = Instant::now();
                                                  follow.is_none().then(|| json!({"type":"thread","id":agent,"reset":true,"more":false,"gone":true,"items":[]}))
                                              }
                                              _ => Some(error("not_allowed")),
                                          }
                                      }
                                      Ok(Client::ThreadClose) => { follow = None; None }
                                      Ok(Client::AgentSay{id:agent,text}) => {
                                          let (found, allowed, demo) = {
                                              let s = shared.lock().unwrap();
                                              (s.agents.iter().flatten().find(|a| a.id == agent).cloned(),
                                               id == "local" || s.sharing == proto::Sharing::Reply, s.demo)
                                          };
                                          let shared = shared.clone();
                                          tokio::spawn(async move {
                                              let result = match found {
                                                  _ if !allowed => Err("not_allowed"),
                                                  _ if demo => Err("demo"),
                                                  None => Err("gone"),
                                                  Some(a) => crate::talk::say(&a, &text).await,
                                              };
                                              let s = shared.lock().unwrap();
                                              s.refresh.notify_one();
                                              s.direct(key, json!({"type":"said","id":agent,"ok":result.is_ok(),"code":result.err()}));
                                          });
                                          None
                                      }
                                      Ok(msg @ (Client::TerminalSessions | Client::TerminalClose{..})) if id != "local" => {
                                          let (shared, id) = (shared.clone(), id.clone());
                                          tokio::spawn(async move {
                                              let said = match msg {
                                                  Client::TerminalClose{session} => crate::terminal::close(&shared, &id, &session).await,
                                                  _ => crate::terminal::overview(&shared, &id).await,
                                              };
                                              shared.lock().unwrap().direct(key, said);
                                          });
                                          None
                                      }
                                      Ok(msg) => shared.lock().unwrap().handle(&id,can,msg),
                                      Err(_) => Some(error("bad_request"))
                                  }
                                  }}Message::Close(_) => return None,
                                  Message::Binary(_) => Some(error("bad_request")),
                                  Message::Pong(_) => {
                                      if id != "local" && let Some(at) = pinged.take() {
                                          let ms = at.elapsed().as_millis() as u64;
                                          shared.lock().unwrap().emit(Event::Desktop(json!({"type":"delay","device_id":id,"ms":ms})));
                                      }
                                      None
                                  }
                                  _ => None
                              }
                          }
                          event = events.recv() => {
                              let Ok(event)=event else {
                                  let code=if shared.lock().unwrap().online(&id){1013}else{4403};
                                  close(&mut ws,code).await;
                                  return None
                              };
                              let subscribed=|key:&str|topics.iter().any(|t|t==key);
                              let s=shared.lock().unwrap();
                              match event {#[cfg(feature="desktop")] Event::Laptop(v) if id!="local"=>Some(v),Event::Direct(k,v) if k==key=>Some(v),Event::Desktop(v) if id=="local" && (network_events || !matches!(v["type"].as_str(),Some("network"|"vpn")))=>Some(v),
                                  Event::Device(to,v) if to==id => Some(v),
                                  Event::Revoke(key) if key==id => None,
                                  Event::Agents => Some(s.agents(id=="local")),
                                  Event::All(v) => Some(v),
                                  Event::Stats if subscribed("stats") => Some(json!({"type":"stats","stats":s.stats})),
                                  Event::Procs if subscribed("procs") => Some(json!({"type":"procs","procs":s.procs})),
                                  Event::Phone if id=="local"&&subscribed("phone") => Some(s.phone()),
                                  _ => None
                              }
                          }
                      };
        if !shared.lock().unwrap().online(&id) {
            close(&mut ws, 4403).await;
            return None;
        }
        if let Some(v) = response {
            send(&mut ws, v).await?
        }
    }
}
struct Watching(Shared, bool);
impl Drop for Watching {
    fn drop(&mut self) {
        if self.1 {
            self.0.lock().unwrap().watchers -= 1
        }
    }
}
struct Connection {
    shared: Shared,
    id: String,
    can: bool,
}
impl Drop for Connection {
    fn drop(&mut self) {
        let mut s = self.shared.lock().unwrap();
        s.approvers[usize::from(self.id == "local")] -= usize::from(self.can);
        if let Some(count) = s.connections.get_mut(&self.id) {
            *count -= 1;
            if *count == 0 {
                s.connections.remove(&self.id);
                if self.id != "local" {
                    s.left(&self.id);
                }
                if let Some(d) = s.devices.iter_mut().find(|d| d.id == self.id) {
                    d.seen_at = Some(now());
                    let _ = s.save();
                }
                if let Some(p) = s.phones.get_mut(&self.id) {
                    p.seen = Some(now());
                    p.notes.clear();
                    s.emit(Event::Phone)
                }
            }
        }
        s.expire()
    }
}
async fn hook(
    App(shared): App<Shared>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(input): Json<Value>,
) -> Result<Response, StatusCode> {
    use subtle::ConstantTimeEq;
    let token = headers
        .get("authorization")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.strip_prefix("Bearer "))
        .ok_or(StatusCode::UNAUTHORIZED)?;
    let auto = {
        let s = shared.lock().unwrap();
        if !peer.ip().is_loopback()
            || !bool::from(s.local.ct_eq(&auth::hash(token)))
            || headers.contains_key("origin")
            || s.demo
        {
            return Err(StatusCode::FORBIDDEN);
        }
        s.refresh.notify_one();
        if input["hook_event_name"] != "PermissionRequest" {
            return Ok(Json(Value::Null).into_response());
        }
        !s.headless && s.mode == proto::Mode::Auto && s.approvers() > 0
    };
    // Recheck the lock before disclosing tool input, even between scheduled samples.
    let idle = if auto {
        Some(agents::away().await)
    } else {
        None
    };
    let pending = {
        let mut s = shared.lock().unwrap();
        if let Some(idle) = idle
            && s.idle != idle
        {
            s.idle = idle;
            s.expire();
            s.emit(Event::All(s.away()));
        }
        let active = s.active();
        let count = s.approvers();
        let pair = s.pending.begin(&input, active, count);
        if pair.is_some() {
            s.emit(Event::Agents)
        }
        pair
    };
    let Some((id, rx)) = pending else {
        return Ok(Json(Value::Null).into_response());
    };
    // Sending headers now lets the CLI distinguish a real hold from an unresponsive service.
    let guard = Held(shared, id);
    let body = axum::body::Body::from_stream(futures_util::stream::once(async move {
        let _guard = guard;
        let result = timeout(Duration::from_secs(120), rx)
            .await
            .ok()
            .and_then(Result::ok)
            .unwrap_or("expired");
        Ok::<_, std::convert::Infallible>(crate::hooks::response(result).to_string())
    }));
    Ok((
        [("x-tandem-held", "1"), ("content-type", "application/json")],
        body,
    )
        .into_response())
}
struct Held(Shared, String);
impl Drop for Held {
    fn drop(&mut self) {
        let mut s = self.0.lock().unwrap();
        if s.pending.0.remove(&self.1).is_some() {
            s.emit(Event::Agents);
            s.emit(Event::All(
                json!({"type":"decided","approval_id":self.1,"decision":"expired","by":null}),
            ))
        }
    }
}
fn serve(listener: TcpListener, router: Router) -> tokio::task::JoinHandle<()> {
    tokio::spawn(async move {
        if axum::serve(
            listener,
            router.into_make_service_with_connect_info::<SocketAddr>(),
        )
        .await
        .is_err()
        {
            eprintln!("Listener stopped")
        }
    })
}
async fn interfaces(router: Router, port: u16, shared: Shared) {
    let mut active = std::collections::HashMap::<IpAddr, tokio::task::JoinHandle<()>>::new();
    loop {
        let addresses = auth::tails();
        let detected = !addresses.is_empty();
        active.retain(|ip, job| {
            if addresses.contains(ip) && !job.is_finished() {
                true
            } else {
                job.abort();
                false
            }
        });
        for ip in addresses {
            if !active.contains_key(&ip)
                && let Ok(l) = TcpListener::bind((ip, port)).await
            {
                active.insert(ip, serve(l, router.clone()));
            }
        }
        let vpn = if !active.is_empty() {
            "listening"
        } else if detected {
            "bind_failed"
        } else {
            "missing"
        };
        {
            let mut s = shared.lock().unwrap();
            if s.vpn != vpn {
                s.vpn = vpn;
                s.emit(Event::Desktop(json!({"type":"vpn","vpn":vpn})));
            }
        }
        tokio::time::sleep(Duration::from_secs(5)).await;
    }
}
pub async fn run(
    dir: PathBuf,
    port: u16,
    demo: bool,
    loopback: bool,
    headless: bool,
) -> Result<()> {
    use std::os::unix::fs::PermissionsExt;
    anyhow::ensure!(!dir.is_symlink(), "State directory is a symbolic link");
    std::fs::create_dir_all(&dir)?;
    std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o700))?;
    let lock = std::fs::File::open(&dir)?;
    lock.try_lock()?;
    let listener = TcpListener::bind(("127.0.0.1", port)).await?;
    let port = listener.local_addr()?.port();
    let local = auth::hash(&auth::local(&dir)?);
    let load = |key: &str| -> Result<Value> {
        let path = dir.join(key);
        Ok(if path.exists() {
            serde_json::from_slice(&std::fs::read(path)?)?
        } else {
            Value::Null
        })
    };
    let devices = serde_json::from_value::<Option<Vec<auth::Device>>>(load("devices.json")?)?
        .unwrap_or_default();
    let mode =
        serde_json::from_value::<Option<proto::Mode>>(load("away.json")?)?.unwrap_or_default();
    let rates = serde_json::from_value::<proto::Rates>(load("rates.json")?)
        .ok()
        .filter(proto::Rates::sensible)
        .unwrap_or_default();
    // Unreadable means nothing is shared.
    let sharing = match load("sharing.json")? {
        Value::Null => proto::Sharing::default(),
        v => serde_json::from_value(v).unwrap_or(proto::Sharing::Off),
    };
    let mut monitor = metrics::Monitor::default();
    let stats = monitor.sample("/proc".as_ref(), "/sys".as_ref());
    let laptop = metrics::laptop(&stats);
    let history = if demo {
        History::default()
    } else {
        History::load(&dir, now())
    };
    let s = Arc::new(Mutex::new(State {
        port,
        vpn: if loopback { "local_only" } else { "checking" },
        network: crate::network::Network::load(dir.join("network.json"), loopback)?,
        dir,
        local,
        devices,
        mode,
        demo,
        headless,
        history,
        phone_history: Default::default(),
        stats,
        laptop,
        idle: false,
        pairing: None,
        link: Default::default(),
        watchers: 0,
        connections: Default::default(),
        approvers: [0; 2],
        phones: Default::default(),
        target: None,
        terms: Default::default(),
        pending: Default::default(),
        agents: None,
        limits: vec![],
        tools: Value::Null,
        rates,
        paced: Default::default(),
        sharing,
        procs: Value::Null,
        events: broadcast::channel(128).0,
        refresh: Arc::new(Notify::new()),
    }));
    if demo {
        let mut state = s.lock().unwrap();
        crate::demo::update(&mut state, 0);
    }
    let router = Router::new()
        .route(
            "/v1/health",
            get(|| async { Json(json!({"ok":true,"protocol":1})) }),
        )
        .route(
            "/v1/blob/{id}",
            get(crate::files::blob).put(crate::files::blob),
        )
        .route(
            "/v1/file/{id}",
            get(crate::files::file).put(crate::files::file),
        )
        .route("/v1/ws", get(upgrade))
        .route("/v1/network", get(crate::network::upgrade))
        .route("/v1/term", get(crate::terminal::upgrade))
        .route("/v1/pair", post(pair))
        .route("/internal/hook", post(hook))
        .layer(DefaultBodyLimit::max(LIMIT))
        .with_state(s.clone());
    if !loopback {
        #[cfg(feature = "desktop")]
        if !demo && !headless {
            tokio::spawn(crate::system::start(s.clone()));
        }
        tokio::spawn(interfaces(router.clone(), port, s.clone()));
    }
    if let Ok(ipv6) = TcpListener::bind(("::1", port)).await {
        serve(ipv6, router.clone());
    }
    let server = serve(listener, router);
    println!("Listening on 127.0.0.1:{port}");
    if !demo {
        tokio::spawn(crate::state::watch(s.clone()));
    }
    tokio::spawn(collect(s.clone(), monitor));
    let mut interval = tokio::time::interval(Duration::from_secs(1));
    loop {
        interval.tick().await;
        if server.is_finished() {
            anyhow::bail!("Listener stopped")
        }
        let mut state = s.lock().unwrap();
        state.expire();
        state.expire_routes();
    }
}
/// Waits out what is left of a turn. A changed rate ends the wait early.
async fn pace(shared: &Shared, last: Instant, rate: fn(&proto::Rates) -> u32) {
    let (wait, paced) = {
        let s = shared.lock().unwrap();
        (rate(&s.rates), s.paced.clone())
    };
    tokio::select! {
        _ = sleep_until(last + Duration::from_millis(wait.into())) => (),
        _ = paced.notified() => (),
    }
}
async fn collect(shared: Shared, mut monitor: metrics::Monitor) {
    let mut turn = 0u64;
    let mut last = Instant::now();
    // Whole seconds of the clock, whatever the rate: history and the idle check go by these.
    let begun = Instant::now();
    let (mut saved, mut checked) = (None, None);
    if !shared.lock().unwrap().demo {
        tokio::spawn(processes(shared.clone()));
    }
    loop {
        if turn > 0 {
            pace(&shared, last, |r| r.stats).await;
        }
        last = Instant::now();
        turn += 1;
        let seconds = begun.elapsed().as_secs();
        let store = saved != Some(seconds / 30);
        if !store && shared.lock().unwrap().connections.is_empty() {
            continue;
        }
        let (demo, auto) = {
            let s = shared.lock().unwrap();
            (s.demo, !s.headless && s.mode == proto::Mode::Auto)
        };
        if auto && checked != Some(seconds / 5) {
            checked = Some(seconds / 5);
            let target = shared.clone();
            tokio::spawn(async move {
                let idle = agents::away().await;
                let mut s = target.lock().unwrap();
                if idle != s.idle {
                    s.idle = idle;
                    s.expire();
                    s.emit(Event::All(s.away()))
                }
            });
        }
        // Some sensors take seconds to answer. Nobody else should have to wait for them.
        let fresh = if demo {
            None
        } else {
            let Ok((next, stats)) = tokio::task::spawn_blocking(move || {
                let stats = monitor.sample("/proc".as_ref(), "/sys".as_ref());
                (monitor, stats)
            })
            .await
            else {
                return;
            };
            monitor = next;
            Some(stats)
        };
        {
            let mut s = shared.lock().unwrap();
            match fresh {
                Some(stats) => s.stats = stats,
                None => crate::demo::update(&mut s, turn - 1),
            }
            s.emit(Event::Stats);
            if store {
                saved = Some(seconds / 30);
                let stats = s.stats.clone();
                s.history.sample(&stats);
                let dir = s.dir.clone();
                if !demo && s.history.store(&dir).is_err() {
                    eprintln!("Could not save history")
                }
            }
        }
    }
}

// PSS collection can take longer than the stats interval on a busy host.
async fn processes(shared: Shared) {
    let mut last = Instant::now();
    let mut table = process::Table::default();
    loop {
        pace(&shared, last, |r| r.procs).await;
        last = Instant::now();
        if shared.lock().unwrap().watchers == 0 {
            continue;
        }
        let Ok((next, procs)) = tokio::task::spawn_blocking(move || {
            let list = table.sample("/proc".as_ref());
            (table, json!(list))
        })
        .await
        else {
            return;
        };
        table = next;
        let mut s = shared.lock().unwrap();
        s.procs = procs;
        s.emit(Event::Procs);
    }
}
struct Registration(Shared, u64);
impl Drop for Registration {
    fn drop(&mut self) {
        let mut s = self.0.lock().unwrap();
        if s.network.leave(self.1) {
            s.emit(Event::Desktop(
                json!({"type":"network","data":{"event":"changed"}}),
            ));
        }
        s.link.routes.remove(&self.1);
        s.link.pending.retain(|_, (_, dest, _, _)| *dest != self.1);
        s.expire_routes();
    }
}
