//! A line-oriented setup screen for a local terminal or SSH. The same CLI
//! commands remain available for automation. No shell or configuration editor.
use anyhow::{Context, Result, ensure};
use serde_json::Value;
use std::{
    env,
    io::{self, IsTerminal, Write},
    path::Path,
    process::Command,
};

struct Console<'a> {
    dir: &'a Path,
    port: u16,
}
impl Console<'_> {
    fn run(&self, args: &[&str]) -> Result<String> {
        let out = Command::new(env::current_exe()?)
            .arg("--state-dir")
            .arg(self.dir)
            .arg("--port")
            .arg(self.port.to_string())
            .args(args)
            .output()?;
        if !out.status.success() {
            anyhow::bail!("{}", String::from_utf8_lossy(&out.stderr).trim())
        }
        Ok(String::from_utf8(out.stdout)?)
    }
    fn json(&self, args: &[&str]) -> Result<Value> {
        Ok(serde_json::from_str(&self.run(args)?)?)
    }
}

fn prompt(label: &str) -> Result<String> {
    print!("  {label}  > ");
    io::stdout().flush()?;
    let mut line = String::new();
    io::stdin().read_line(&mut line)?;
    Ok(line.trim().to_string())
}
fn text(v: &Value) -> String {
    v.as_str()
        .unwrap_or("unknown")
        .chars()
        .filter(|c| !c.is_control() && !matches!(c,'\u{202a}'..='\u{202e}'|'\u{2066}'..='\u{2069}'))
        .take(40)
        .collect()
}
fn pick<'a>(devices: &[&'a Value], label: &str) -> Result<&'a str> {
    let i = prompt(label)?
        .parse::<usize>()
        .ok()
        .and_then(|n| n.checked_sub(1))
        .context("Enter a device number")?;
    devices
        .get(i)
        .and_then(|d| d["id"].as_str())
        .context("No such device")
}

pub fn show(dir: &Path, port: u16, interactive: bool) -> Result<()> {
    let cli = Console { dir, port };
    let color = io::stdout().is_terminal() && env::var_os("NO_COLOR").is_none();
    let (accent, end) = if color {
        ("\x1b[1;38;5;209m", "\x1b[0m")
    } else {
        ("", "")
    };
    loop {
        let state = cli
            .json(&["status"])
            .context("Start tandemd run --headless, then try again")?;
        let host = &state["welcome"];
        let data = cli.json(&["network", "settings"])?;
        let net = &data["data"];
        let vpn = match host["vpn"].as_str() {
            Some("listening") => "Listening on a Tailscale address",
            Some("local_only") => "Loopback only, remote access is off",
            Some("bind_failed") => "Address detected, listener failed. Check the port.",
            Some("missing") => "No active Tailscale address. Check tailscale status.",
            _ => "Checking or unavailable",
        };
        println!(
            "\n  {accent}TANDEM  /  {}{end}    v{}\n  {}   ·   port {}   ·   approvals {}\n  {}\n",
            text(&host["laptop"]["name"]),
            env!("CARGO_PKG_VERSION"),
            if host["headless"] == true {
                "Headless"
            } else {
                "Desktop"
            },
            port,
            text(&host["away"]["mode"]),
            vpn
        );
        let normal = net["phones"]
            .as_array()
            .context("Update the Tandem service to manage enrollment")?;
        let guests = net["pcs"].as_array().context("Missing guest list")?;
        let all: Vec<_> = normal.iter().chain(guests).collect();
        println!("  {accent}ENROLLED DEVICES{end}    {} total", all.len());
        for (index, d) in all.iter().enumerate() {
            let id = d["id"].as_str().unwrap_or_default();
            let mut peers = Vec::new();
            for link in net["links"].as_array().into_iter().flatten() {
                let other = if link[0] == id {
                    &link[1]
                } else if link[1] == id {
                    &link[0]
                } else {
                    continue;
                };
                if let Some(n) = all.iter().position(|d| d["id"] == *other) {
                    peers.push((n + 1).to_string())
                }
            }
            println!(
                "  {:>2}  {:<18}  {:<8}  {}  ·  {}\n      {}  ·  {}",
                index + 1,
                text(&d["name"]),
                text(&d["kind"]),
                if index < normal.len() {
                    "Full pairing"
                } else {
                    "Messages only"
                },
                if d["online"] == true {
                    "Joined"
                } else {
                    "Away from network"
                },
                id.get(..8).unwrap_or(id),
                if peers.is_empty() {
                    "Host only".to_owned()
                } else {
                    format!("Linked to {}", peers.join(", "))
                }
            );
        }
        if !interactive {
            return Ok(());
        }
        println!(
            "\n  {accent}ENROLL{end}    [p] Phone    [m] Messages only    [i] Invite PC\n  {accent}SHARE{end}     [l] Link     [u] Unlink           [x] Remove\n  {accent}HOST{end}      [a] Agents   [r] Approvals        [c] Cancel codes\n            [Enter] Refresh                   [q] Quit"
        );
        let mut input = String::new();
        print!("\n  Choose  > ");
        io::stdout().flush()?;
        if io::stdin().read_line(&mut input)? == 0 || input.trim() == "q" {
            return Ok(());
        }
        let result = (|| -> Result<()> {
            match input.trim() {
                "p" | "m" => {
                    let mut args = vec!["pair"];
                    if input.trim() == "m" {
                        args.push("--network-only")
                    }
                    if prompt("QR style [Enter] compact / [a] ASCII")? == "a" {
                        args.push("--ascii")
                    }
                    println!("{}", cli.run(&args)?);
                    prompt("Press Enter after scanning")?;
                }
                "i" => {
                    let invitation = cli.json(&["network", "invite"])?;
                    let v = &invitation["data"];
                    ensure!(
                        v["address"].is_string(),
                        "Connect Tailscale before inviting a PC"
                    );
                    println!(
                        "  {}   {}   ·   One use, 10 minutes",
                        text(&v["address"]),
                        text(&v["code"])
                    );
                    prompt("Press Enter after joining")?;
                }
                "l" | "u" => {
                    let a = pick(&all, "First device number")?;
                    let b = pick(&all, "Second device number")?;
                    ensure!(a != b, "Choose two different devices");
                    cli.run(&[
                        "network",
                        if input.trim() == "l" {
                            "link"
                        } else {
                            "unlink"
                        },
                        a,
                        b,
                    ])?;
                }
                "x" => {
                    let id = pick(&all, "Remove device number")?;
                    if prompt("Type remove to revoke access")? == "remove" {
                        if normal.iter().any(|d| d["id"] == id) {
                            cli.run(&["forget", id])?;
                        } else {
                            cli.run(&["network", "forget", id])?;
                        }
                    }
                }
                "a" => {
                    cli.run(&["sharing", &prompt("Agent access [off / read / reply]")?])?;
                }
                "r" => {
                    cli.run(&["away", &prompt("Approval routing [auto / on / off]")?])?;
                }
                "c" => {
                    cli.run(&["cancel-pair"])?;
                    cli.run(&["network", "cancel"])?;
                }
                "" => (),
                _ => println!("  Choose a letter from the menu."),
            }
            Ok(())
        })();
        if let Err(e) = result {
            println!("  {e}")
        }
    }
}
