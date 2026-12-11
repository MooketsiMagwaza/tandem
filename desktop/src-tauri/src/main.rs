mod tray;
use std::{env, fs, path::PathBuf};

fn home() -> Option<PathBuf> {
    env::var_os("HOME").map(PathBuf::from)
}

#[tauri::command]
fn local() -> Option<(String, String)> {
    let state = env::var_os("XDG_STATE_HOME")
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
        .or_else(|| Some(home()?.join(".local/state")))?;
    let token = fs::read_to_string(state.join("tandem/local.token")).ok()?;
    Some(("ws://127.0.0.1:8737/v1/ws".into(), token.trim().into()))
}

#[tauri::command]
fn accent() -> Option<String> {
    let path = home()?.join(".local/state/omarchy/current/theme/colors.toml");
    let theme = fs::read_to_string(path).ok()?.parse::<toml::Table>().ok()?;
    Some(theme.get("accent")?.as_str()?.into())
}

// Only expose the result. Claude settings may contain secrets.
#[tauri::command]
fn hooks() -> Option<&'static str> {
    let path = home()?.join(".claude/settings.json");
    let source = fs::read_to_string(path).ok()?;
    let settings: serde_json::Value = serde_json::from_str(&source).ok()?;
    let Some(events) = settings.get("hooks") else {
        return Some("No hooks configured");
    };
    let mut found = false;
    for (event, groups) in events.as_object()? {
        for group in groups.as_array()? {
            for hook in group.get("hooks")?.as_array()? {
                let Some(line) = hook.get("command").and_then(|v| v.as_str()) else {
                    continue;
                };
                let mut words = line.split_whitespace();
                let program = words.next().unwrap_or("").trim_matches(['"', '\'']);
                if program.rsplit('/').next() == Some("tandemd")
                    && words.next() == Some("hook")
                    && words.next() == Some(event.as_str())
                {
                    if event == "PermissionRequest" {
                        return Some("Permission hook configured");
                    }
                    found = true;
                }
            }
        }
    }
    Some(if found {
        "Partial setup"
    } else {
        "Tandem hooks missing"
    })
}

#[tauri::command]
fn quit(app: tauri::AppHandle) {
    app.exit(0);
}

fn service(path: String, body: Option<(String, Vec<u8>)>) -> Result<Vec<u8>, String> {
    use std::io::Write;
    let (_, token) = local().ok_or("Service offline")?;
    if !token
        .bytes()
        .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    {
        return Err("Invalid token".into());
    }
    use std::io::Read;
    use std::net::TcpStream;
    let mut socket = TcpStream::connect("127.0.0.1:8737").map_err(|_| "Offline")?;
    socket
        .set_read_timeout(Some(std::time::Duration::from_secs(30)))
        .map_err(|_| "Timeout")?;
    let (method, extra, data) = match body {
        Some((h, d)) => ("PUT", format!("{h}\r\n"), d),
        None => ("GET", String::new(), vec![]),
    };
    write!(socket,"{method} /v1/{path} HTTP/1.1\r\nHost: 127.0.0.1:8737\r\nConnection: close\r\nAuthorization: Bearer {token}\r\n{extra}Content-Length: {}\r\n\r\n",data.len()).map_err(|_|"Offline")?;
    socket.write_all(&data).map_err(|_| "Upload failed")?;
    let mut bytes = Vec::new();
    socket
        .take(21 * 1024 * 1024)
        .read_to_end(&mut bytes)
        .map_err(|_| "Read failed")?;
    let offset = bytes
        .windows(4)
        .position(|w| w == b"\r\n\r\n")
        .ok_or("Invalid response")?;
    if !bytes.starts_with(b"HTTP/1.1 2") {
        return Err("Unavailable".into());
    }
    Ok(bytes.split_off(offset + 4))
}

#[tauri::command]
async fn blob(hash: String) -> Result<tauri::ipc::Response, String> {
    if hash.len() != 64 || !hash.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("Invalid image".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        service(format!("blob/{hash}"), None).map(tauri::ipc::Response::new)
    })
    .await
    .map_err(|_| "Image unavailable")?
}
#[tauri::command]
async fn upload(id: String, start: u64, size: u64, bytes: Vec<u8>) -> Result<(), String> {
    if id.len() != 36
        || !id.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-')
        || bytes.is_empty()
        || start > size
        || size > 4294967296
        || start + bytes.len() as u64 > size
    {
        return Err("Invalid range".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        service(
            format!("file/{id}"),
            Some((
                format!(
                    "Content-Range: bytes {start}-{}/{size}",
                    start + bytes.len() as u64 - 1
                ),
                bytes,
            )),
        )
        .map(|_| ())
    })
    .await
    .map_err(|_| "Upload failed")?
}
#[tauri::command]
fn rate(fps: f64) {
    if std::env::var_os("TANDEM_MEASURE").is_some() {
        println!("WebKitGTK {fps:.2} fps")
    }
}
fn main() {
    tauri::Builder::default()
        .on_window_event(|window, event| {
            use tauri::Manager;
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if window.app_handle().try_state::<tray::Phone>().is_some() {
                    api.prevent_close();
                    let _ = window.hide();
                    let _ = window
                        .get_webview_window("main")
                        .map(|w| w.eval("window.dispatchEvent(new Event('background'))"));
                }
            }
        })
        .setup(|app| {
            use tauri::Manager;
            if env::var_os("TANDEM_MEASURE").is_none() {
                tray::install(app)?;
            }
            if env::var_os("TANDEM_MEASURE").is_some() {
                app.get_webview_window("main")
                    .unwrap()
                    .eval("location.replace('/?demo#measure')")?;
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            tray::status,
            export_png,
            tray::clipboard,
            tray::popup,
            local,
            rate,
            blob,
            upload,
            accent,
            hooks,
            quit
        ])
        .run(tauri::generate_context!())
        .expect("Cannot open Tandem");
}

#[tauri::command]
async fn export_png(app: tauri::AppHandle, png: String, copy: bool) -> Result<String, String> {
    use std::io::Write;
    use tauri::Manager;
    tauri::async_runtime::spawn_blocking(move || {
        let bytes = gio::glib::base64_decode(&png);
        if !bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
            return Err("Invalid PNG".to_string());
        }
        if copy {
            use std::process::{Command, Stdio};
            let mut clip = Command::new("wl-copy")
                .args(["--type", "image/png"])
                .stdin(Stdio::piped())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .spawn()
                .map_err(|_| "Cannot copy")?;
            clip.stdin
                .take()
                .ok_or("Cannot copy")?
                .write_all(&bytes)
                .map_err(|_| "Cannot copy")?;
            if !clip.wait().is_ok_and(|s| s.success()) {
                return Err("Cannot copy".into());
            }
            return Ok("Copied".to_string());
        }
        let folder = app
            .path()
            .download_dir()
            .map_err(|_| "Downloads unavailable")?
            .join("Tandem");
        fs::create_dir_all(&folder).map_err(|_| "Downloads unavailable")?;
        for i in 1..=10000 {
            let name = format!("Tandem-{i}.png");
            let path = folder.join(&name);
            let mut f = match fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(&path)
            {
                Ok(f) => f,
                Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
                _ => return Err("Cannot save".into()),
            };
            if f.write_all(&bytes).is_err() {
                let _ = fs::remove_file(path);
                return Err("Cannot finish saving".into());
            }
            return Ok(format!("Saved to Downloads/Tandem/{name}"));
        }
        Err("Choose a different filename".into())
    })
    .await
    .map_err(|_| "Photo unavailable")?
}
