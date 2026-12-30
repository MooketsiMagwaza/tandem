use crate::{hooks, server};
use anyhow::{Context, Result, bail, ensure};
use clap::{Parser, Subcommand, ValueEnum};
use futures_util::{SinkExt, StreamExt};
use serde_json::{Value, json};
use std::{
    env,
    path::{Path, PathBuf},
    time::Duration,
};
use tokio::{io::AsyncReadExt, net::TcpStream, time::timeout};
use tokio_tungstenite::{connect_async, tungstenite::Message};
#[derive(Parser)]
#[command(version)]
struct Args {
    #[arg(long,global=true,env="TANDEM_PORT",default_value_t=proto::PORT)]
    port: u16,
    #[arg(long, global = true, env = "TANDEM_STATE_DIR")]
    state_dir: Option<PathBuf>,
    #[command(subcommand)]
    cmd: Command,
}
#[derive(Subcommand)]
enum Command {
    /// Starts the service. The desktop app does this for you.
    Run {
        /// Invented data only, for a look around.
        #[arg(long)]
        demo: bool,
        /// Never listens on Tailscale, so no phone can connect.
        #[arg(long)]
        loopback_only: bool,
    },
    /// One line for a status bar such as Waybar, updated as things change.
    Bar {
        #[arg(long, required = true)]
        json: bool,
    },
    /// Sends a file to the paired phone.
    Send { file: PathBuf },
    /// Shows a code for pairing a phone.
    Pair,
    /// Lists paired phones.
    Devices,
    /// Removes a paired phone.
    Forget { device_id: String },
    /// Who may open a terminal on this laptop. `allow` takes the code shown on the phone.
    Terminal {
        #[arg(value_parser=["list","allow","off"])]
        action: String,
        code_or_device: Option<String>,
    },
    /// Says whether the service is running.
    Status,
    /// Used by Claude Code hooks, not by people.
    #[command(hide = true)]
    Hook { event: String },
    /// A status line for Claude Code. It shows how much of your plan is used and tells Tandem too.
    Statusline,
    /// Prints, installs or removes the Claude Code hooks for approvals from the phone.
    Hooks { action: Action },
    /// Prints a systemd unit for starting at login.
    Service {
        #[arg(value_parser=["print"])]
        action: String,
    },
}
#[derive(ValueEnum, Clone, Copy)]
enum Action {
    Print,
    Install,
    Remove,
}
fn state_dir(custom: Option<PathBuf>) -> Result<PathBuf> {
    if let Some(dir) = custom {
        return Ok(dir);
    }
    let root = if let Some(p) = env::var_os("XDG_STATE_HOME").filter(|v| !v.is_empty()) {
        PathBuf::from(p)
    } else {
        PathBuf::from(env::var_os("HOME").context("Home unavailable")?).join(".local/state")
    };
    Ok(root.join("tandem"))
}
async fn hook(event: &str, dir: &Path, port: u16) -> Result<()> {
    let mut input = Vec::new();
    tokio::io::stdin()
        .take((proto::LIMIT + 1) as u64)
        .read_to_end(&mut input)
        .await?;
    ensure!(input.len() <= proto::LIMIT);
    let mut payload: Value = serde_json::from_slice(&input)?;
    ensure!(payload.is_object());
    payload["hook_event_name"] = json!(event);
    let body = serde_json::to_vec(&payload)?;
    let socket = TcpStream::connect(("127.0.0.1", port)).await?;
    let token = std::fs::read_to_string(dir.join("local.token"))?;
    use http_body_util::{BodyExt, Full, Limited};
    use hyper::body::Bytes;
    let (mut sender, connection) =
        hyper::client::conn::http1::handshake(hyper_util::rt::TokioIo::new(socket)).await?;
    tokio::spawn(connection);
    let req = hyper::Request::post("/internal/hook")
        .header("host", format!("127.0.0.1:{port}"))
        .header("authorization", format!("Bearer {}", token.trim()))
        .header("content-type", "application/json")
        .body(Full::new(Bytes::from(body)))?;
    // Only a service which has acknowledged a held request gets the longer deadline.
    let response = timeout(Duration::from_secs(2), sender.send_request(req)).await??;
    if response.status().is_success() {
        let pending = response.headers().contains_key("x-tandem-held");
        let bytes = timeout(
            Duration::from_secs(if pending { 120 } else { 1 }),
            Limited::new(response.into_body(), 8192).collect(),
        )
        .await?
        .map_err(|_| anyhow::anyhow!("Missing decision"))?
        .to_bytes();
        let value: Value = serde_json::from_slice(&bytes)?;
        if let Some(result @ ("allow" | "deny")) =
            value["hookSpecificOutput"]["decision"]["behavior"].as_str()
        {
            println!("{}", hooks::response(result))
        }
    }
    Ok(())
}
async fn query(dir: &Path, port: u16, cmd: Command) -> Result<()> {
    let token = std::fs::read_to_string(dir.join("local.token")).context("Start tandemd run")?;
    let (mut socket, _) = connect_async(format!("ws://127.0.0.1:{port}/v1/ws"))
        .await
        .context("Start tandemd run")?;
    let hello = json!({"type":"hello","protocol":1,"client":"desktop","token":token.trim()});
    socket.send(Message::Text(hello.to_string().into())).await?;
    let mut pick = None;
    let (request, expected) = match cmd {
        Command::Bar { .. } => (Value::Null, "phone"),
        Command::Send { file } => {
            let path = file.canonicalize()?;
            ensure!(path.is_file(), "Choose a regular file");
            let size = path.metadata()?.len();
            ensure!(size <= 4u64 << 30, "File exceeds 4 GiB");
            (
                json!({"type":"phone_do","req":crate::auth::secret(),"action":"offer_file","transfer_id":crate::auth::secret(),"size":size,"name":path.file_name().and_then(|n|n.to_str()),"mime":"application/octet-stream","_local_file":path}),
                "result",
            )
        }
        Command::Pair => (json!({"type":"pair_start"}), "pairing"),
        Command::Devices => (json!({"type":"devices"}), "devices"),
        Command::Forget { device_id } => {
            (json!({"type":"forget","device_id":device_id}), "devices")
        }
        Command::Terminal {
            action,
            code_or_device,
        } => {
            pick = Some((action, code_or_device.unwrap_or_default()));
            (json!({"type":"devices"}), "devices")
        }
        Command::Status => (Value::Null, "welcome"),
        _ => unreachable!(),
    };
    if !request.is_null() {
        socket
            .send(Message::Text(request.to_string().into()))
            .await?
    }
    while let Some(frame) = socket.next().await {
        let Message::Text(t) = frame? else { continue };
        let v: Value = serde_json::from_str(&t)?;
        if v["type"] == "error" {
            bail!("Service rejected request ({})", v["code"])
        }
        if v["type"] != expected {
            continue;
        }
        if let Some((action, key)) = pick.take() {
            let list = v["devices"].as_array().context("No phones")?;
            if action == "list" {
                for d in list {
                    println!(
                        "{}  {}  {}  {}",
                        d["id"].as_str().unwrap_or_default(),
                        d["name"].as_str().unwrap_or_default(),
                        d["terminal"].as_str().unwrap_or_default(),
                        d["check"].as_str().unwrap_or_default()
                    );
                }
                return Ok(());
            }
            let on = action == "allow";
            let field = if on { "check" } else { "id" };
            let device = list
                .iter()
                .find(|d| !key.is_empty() && d[field] == key.as_str())
                .context(if on {
                    "No phone is asking with that code. Open Terminal on the phone to see it"
                } else {
                    "No such phone. See tandemd terminal list"
                })?;
            let msg = json!({"type":"terminal_set","device_id":device["id"],"on":on,"check":device["check"]});
            socket.send(Message::Text(msg.to_string().into())).await?;
            continue;
        }
        match expected {
            "phone" => println!("{}", crate::system::bar(&v)),
            "result" => {
                ensure!(v["ok"] == true, "File offer rejected");
                if v["data"]["receipt"] != true {
                    println!("Phone accepted the offer")
                } else {
                    let id = request["transfer_id"].as_str().unwrap_or_default();
                    saved(&mut socket, id).await?;
                    println!("Saved on the phone")
                }
            }
            "pairing" => {
                let qr = qrcode::QrCode::new(v["uri"].as_str().context("No pairing URI")?)?;
                println!(
                    "{}\n{}  {}:{}\nExpires in 10 minutes",
                    qr.render::<qrcode::render::unicode::Dense1x2>()
                        .dark_color(qrcode::render::unicode::Dense1x2::Light)
                        .light_color(qrcode::render::unicode::Dense1x2::Dark)
                        .build(),
                    v["code"].as_str().unwrap_or_default(),
                    v["host"].as_str().unwrap_or_default(),
                    port
                );
            }
            "welcome" => println!(
                "{}",
                json!({"welcome":v,"hooks_installed":hooks::installed(),"install":"tandemd hooks install"})
            ),
            _ => println!("{v}"),
        }
        return Ok(());
    }
    bail!("Connection closed")
}
/// Waits until the phone says how it went. A big file may take hours, but not without anything moving.
async fn saved(
    socket: &mut (impl StreamExt<Item = Result<Message, tokio_tungstenite::tungstenite::Error>> + Unpin),
    id: &str,
) -> Result<()> {
    let mut last = tokio::time::Instant::now();
    loop {
        let wait = last + Duration::from_secs(660);
        let frame = tokio::time::timeout_at(wait, socket.next())
            .await
            .context("The phone stopped answering")?
            .context("Connection closed")??;
        let Message::Text(t) = frame else { continue };
        let v: Value = serde_json::from_str(&t)?;
        if v["id"] != id {
            continue;
        }
        last = tokio::time::Instant::now();
        match (v["type"].as_str(), v["state"].as_str()) {
            (Some("transfer_cancel"), _) => bail!("Cancelled on the phone"),
            (Some("transfer"), Some("done")) => return Ok(()),
            (Some("transfer"), Some("failed")) if v["code"] == "storage" => {
                bail!("The phone could not save it. Is it full?")
            }
            (Some("transfer"), Some("failed")) => bail!("It did not arrive"),
            _ => (),
        }
    }
}
pub async fn run() -> Result<()> {
    let args = Args::parse();
    let dir = state_dir(args.state_dir);
    if let Command::Hook { event } = args.cmd {
        if let Ok(dir) = dir {
            let seconds = if event == "PermissionRequest" { 122 } else { 2 };
            let _ = timeout(Duration::from_secs(seconds), hook(&event, &dir, args.port)).await;
        }
        return Ok(());
    }
    if let Command::Statusline = args.cmd {
        let mut input = String::new();
        tokio::io::stdin()
            .take(1 << 20)
            .read_to_string(&mut input)
            .await?;
        let account = env::var_os("CLAUDE_CONFIG_DIR")
            .and_then(|p| {
                Path::new(&p)
                    .file_name()
                    .map(|n| n.to_string_lossy().into_owned())
            })
            .unwrap_or_else(|| ".claude".into());
        println!("{}", crate::usage::statusline(&input, &dir?, &account));
        return Ok(());
    }
    match args.cmd {
        Command::Run {
            demo,
            loopback_only,
        } => server::run(dir?, args.port, demo, loopback_only).await?,
        Command::Hooks { action } => match action {
            Action::Print => println!("{}", serde_json::to_string_pretty(&hooks::print())?),
            _ => hooks::update(&hooks::settings()?, matches!(action, Action::Install))?,
        },
        Command::Service { .. } => println!(
            // The unit starts this very program, wherever it was installed. systemd reads % as its own.
            "[Unit]
Description=Tandem laptop service
After=network.target

[Service]
Environment=PATH=%h/.local/bin:%h/.cargo/bin:/usr/local/bin:/usr/bin:/bin
ExecStart=\"{}\" run --port {}
# Terminals run in tmux, which must survive a restart of this service.
KillMode=process
Restart=on-failure
RestartSec=5
UMask=0077

[Install]
WantedBy=default.target",
            env::current_exe()?.display().to_string().replace('%', "%%"),
            args.port
        ),
        cmd @ Command::Send { .. } => query(&dir?, args.port, cmd).await?,
        cmd => timeout(Duration::from_secs(18), query(&dir?, args.port, cmd))
            .await
            .context("Service timed out")??,
    }
    Ok(())
}
