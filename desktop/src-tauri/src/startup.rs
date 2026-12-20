use soup::prelude::*;
use std::{env, path::PathBuf, process::Command, thread, time::Duration};

fn healthy() -> bool {
    let client = soup::Session::new();
    client.set_timeout(1);
    client.set_proxy_resolver(None::<&soup::gio::ProxyResolver>);
    let Ok(req) = soup::Message::new("GET", "http://127.0.0.1:8737/v1/health") else {
        return false;
    };
    req.set_flags(soup::MessageFlags::NO_REDIRECT);
    let Ok(data) = client.send_and_read(&req, None::<&soup::gio::Cancellable>) else {
        return false;
    };
    req.status() == soup::Status::Ok
        && serde_json::from_slice::<serde_json::Value>(&data)
            .is_ok_and(|v| v["ok"] == true && v["protocol"] == 1)
}

fn locate() -> Option<PathBuf> {
    let beside = env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(PathBuf::from));
    let installed = super::home().map(|p| p.join(".local/bin"));
    beside
        .into_iter()
        .chain(installed)
        .chain(env::split_paths(&env::var_os("PATH").unwrap_or_default()))
        .filter(|p| p.is_absolute())
        .map(|p| p.join("tandemd"))
        .find(|p| p.is_file())
}

fn start() -> Result<(), String> {
    if healthy() {
        return Ok(());
    }
    let exe = locate().ok_or("Cannot find tandemd")?;
    let out = Command::new("systemd-run")
        .args(["--user", "--unit=tandemd", "--collect", "--property=KillMode=process"])
        .arg(exe)
        .arg("run")
        .output()
        .map_err(|e| format!("systemd-run: {e}"))?;
    for _ in 0..24 {
        if healthy() {
            return Ok(());
        }
        thread::sleep(Duration::from_millis(140));
    }
    if !out.status.success() {
        return Err(String::from_utf8_lossy(&out.stderr).trim().to_owned());
    }
    let status = Command::new("systemctl")
        .args([
            "--user",
            "show",
            "tandemd",
            "--property=Result,ExecMainStatus",
        ])
        .output();
    Err(format!(
        "Health check timed out. {}",
        status
            .map(|s| String::from_utf8_lossy(&s.stdout).replace('\n', " "))
            .unwrap_or_default()
    ))
}

#[tauri::command]
pub async fn start_service() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(start)
        .await
        .map_err(|_| "Startup failed".to_string())?
}
