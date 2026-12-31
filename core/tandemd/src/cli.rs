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
    /// Starts the service in the foreground.
    Run {
        /// Invented data only, for a look around.
        #[arg(long)]
        demo: bool,
        /// Never listens on Tailscale, so no phone can connect.
        #[arg(long)]
        loopback_only: bool,
        /// Skip the graphical session and login detection. Keep Tailscale and pairing.
        #[arg(long, default_value_t = !cfg!(feature = "desktop"))]
        headless: bool,
    },
    /// One line for a status bar such as Waybar, updated as things change.
    Bar {
        #[arg(long, required = true)]
        json: bool,
    },
    /// Sends a file to the paired phone.
    Send { file: PathBuf },
    /// Open the interactive device and sharing menu.
    Setup,
    /// Show the host, VPN listener and enrolled devices without exposing credentials.
    Doctor,
    /// Print a one-use phone enrollment QR and a manual code.
    Pair {
        /// Only share device messages. No host readings, files or controls.
        #[arg(long)]
        network_only: bool,
        /// Draw a wide QR with ASCII characters for light terminals.
        #[arg(long)]
        ascii: bool,
    },
    /// Invalidate the outstanding phone code.
    CancelPair,
    /// Enroll guests and link two devices by their IDs from network settings.
    Network {
        #[arg(value_parser=["invite","settings","cancel","forget","link","unlink"])]
        action: String,
        // Base64url identifiers can start with a hyphen.
        #[arg(allow_hyphen_values = true)]
        device_id: Option<String>,
        #[arg(allow_hyphen_values = true)]
        peer_id: Option<String>,
    },
    /// Lists paired phones.
    Devices,
    /// Removes a paired phone.
    Forget {
        #[arg(allow_hyphen_values = true)]
        device_id: String,
    },
    /// Who may open a terminal on this laptop. `allow` takes the code shown on the phone.
    Terminal {
        #[arg(value_parser=["list","allow","off"])]
        action: String,
        #[arg(allow_hyphen_values = true)]
        code_or_device: Option<String>,
    },
    /// Route approvals to connected reviewers (on), keep them local (off) or use login detection.
    Away {
        #[arg(value_parser=["auto","on","off"])]
        mode: String,
    },
    /// Control agent access for paired phones.
    Sharing {
        #[arg(value_parser=["off","read","reply"])]
        agents: String,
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
        /// Start without graphical services.
        #[arg(long, default_value_t = !cfg!(feature = "desktop"))]
        headless: bool,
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
    let ascii = matches!(cmd, Command::Pair { ascii: true, .. });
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
        Command::Network {
            action,
            device_id,
            peer_id,
        } => {
            let link = matches!(action.as_str(), "link" | "unlink");
            ensure!(
                device_id.is_some() == (link || action == "forget") && peer_id.is_some() == link,
                "Use network settings for IDs. Link and unlink take two, forget takes one."
            );
            (
                json!({"type":"network","action":action,"id":device_id,"peer":peer_id}),
                "network",
            )
        }
        Command::Pair { network_only, .. } => (
            json!({"type":if network_only{"pair_guest"}else{"pair_start"}}),
            "pairing",
        ),
        Command::CancelPair => (json!({"type":"pair_cancel"}), "pair_cancelled"),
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
        Command::Away { mode } => (json!({"type":"set_away","mode":mode}), "away"),
        Command::Sharing { agents } => (json!({"type":"set_sharing","agents":agents}), "sharing"),
        Command::Status => (Value::Null, "welcome"),
        _ => unreachable!(),
    };
    if !request.is_null() {
        socket
            .send(Message::Text(request.to_string().into()))
            .await?
    }
    // An empty file can be saved before the answer to its offer reaches us.
    let mut early_receipt = None;
    // Every connection gets a sharing snapshot before the server processes our request.
    let mut snapshot = expected == "sharing";
    while let Some(frame) = socket.next().await {
        let Message::Text(t) = frame? else { continue };
        let v: Value = serde_json::from_str(&t)?;
        if v["type"] == "error" {
            bail!("Service rejected request ({})", v["code"])
        }
        if expected == "result" {
            if v["id"] == request["transfer_id"]
                && matches!(v["type"].as_str(), Some("transfer" | "transfer_cancel"))
            {
                early_receipt = Some(v);
                continue;
            }
            if v["req"] != request["req"] {
                continue;
            }
        }
        if v["type"] != expected {
            continue;
        }
        if expected == "network" && v["data"]["event"] == "failed" {
            bail!("Network request failed ({})", v["data"]["reason"]);
        }
        if expected == "network" && v["data"]["event"] == "changed" {
            continue;
        }
        if snapshot {
            snapshot = false;
            continue;
        }
        if let Some((action, key)) = pick.take() {
            let list = v["devices"].as_array().context("No phones")?;
            if action == "list" {
                for d in list {
                    println!(
                        "{}  {}  {}  {}",
                        d["id"].as_str().unwrap_or_default(),
                        d["name"]
                            .as_str()
                            .unwrap_or_default()
                            .replace(char::is_control, " "),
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
            "phone" => println!("{}", crate::host::bar(&v)),
            "result" => {
                ensure!(v["ok"] == true, "File offer rejected");
                if v["data"]["receipt"] != true {
                    println!("Phone accepted the offer")
                } else {
                    let id = request["transfer_id"].as_str().unwrap_or_default();
                    saved(&mut socket, id, early_receipt).await?;
                    println!("Saved on the phone")
                }
            }
            "pairing" => {
                if v["tailscale"] == false {
                    eprintln!(
                        "No Tailscale address found. Connect Tailscale and run tandemd pair again for a remote phone."
                    );
                }
                let qr = qrcode::QrCode::new(v["uri"].as_str().context("No pairing URI")?)?;
                let image = if ascii {
                    qr.render::<char>()
                        .dark_color('#')
                        .light_color(' ')
                        .module_dimensions(2, 1)
                        .build()
                } else {
                    qr.render::<qrcode::render::unicode::Dense1x2>()
                        .dark_color(qrcode::render::unicode::Dense1x2::Light)
                        .light_color(qrcode::render::unicode::Dense1x2::Dark)
                        .build()
                };
                println!(
                    "Tandem / {}\n{}\n{}  {}:{}\nExpires in 10 minutes. Cancel with tandemd cancel-pair.",
                    if v["network_only"] == true {
                        "Messages only"
                    } else {
                        "Full phone pairing"
                    },
                    image,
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
    mut early: Option<Value>,
) -> Result<()> {
    let mut last = tokio::time::Instant::now();
    loop {
        let v: Value = if let Some(first) = early.take() {
            first
        } else {
            let wait = last + Duration::from_secs(660);
            let frame = tokio::time::timeout_at(wait, socket.next())
                .await
                .context("The phone stopped answering")?
                .context("Connection closed")??;
            let Message::Text(t) = frame else { continue };
            serde_json::from_str(&t)?
        };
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
        Command::Setup => crate::setup::show(&dir?, args.port, true)?,
        Command::Doctor => crate::setup::show(&dir?, args.port, false)?,
        Command::Run {
            demo,
            loopback_only,
            headless,
        } => server::run(dir?, args.port, demo, loopback_only, headless).await?,
        Command::Hooks { action } => match action {
            Action::Print => println!("{}", serde_json::to_string_pretty(&hooks::print())?),
            _ => hooks::update(&hooks::settings()?, matches!(action, Action::Install))?,
        },
        Command::Service { headless, .. } => println!(
            // The unit starts this very program, wherever it was installed. systemd reads % as its own.
            "[Unit]
Description=Tandem {} service
After=network.target

[Service]
Environment=PATH=%h/.local/bin:%h/.cargo/bin:/usr/local/bin:/usr/bin:/bin
ExecStart=\"{}\" run{} --port {}
# Terminals run in tmux, which must survive a restart of this service.
KillMode=process
Restart=on-failure
RestartSec=5
UMask=0077

[Install]
WantedBy=default.target",
            if headless { "headless" } else { "laptop" },
            env::current_exe()?.display().to_string().replace('%', "%%"),
            if headless { " --headless" } else { "" },
            args.port
        ),
        cmd @ Command::Send { .. } => query(&dir?, args.port, cmd).await?,
        cmd => timeout(Duration::from_secs(18), query(&dir?, args.port, cmd))
            .await
            .context("Service timed out")??,
    }
    Ok(())
}
