mod clipboard;
mod startup;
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

static HAS_TRAY: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

#[tauri::command]
fn service_tray(window: tauri::WebviewWindow, available: bool) {
    if HAS_TRAY.swap(available, std::sync::atomic::Ordering::SeqCst) && !available {
        let _ = window.show();
    }
}

/// Shows where files from the phone land. The place is fixed, so a page cannot open anything else.
#[tauri::command]
fn open_folder() -> Result<(), String> {
    let dir = std::path::PathBuf::from(std::env::var_os("HOME").ok_or("No home folder")?).join("Downloads/Tandem");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let mut child = std::process::Command::new("xdg-open")
        .arg(&dir)
        .spawn()
        .map_err(|_| "No file manager found")?;
    std::thread::spawn(move || child.wait());
    Ok(())
}
#[tauri::command]
fn quit(app: tauri::AppHandle) {
    app.exit(0);
}

fn service(path: String, body: Option<(String, Vec<u8>)>) -> Result<Vec<u8>, String> {
    let (_, token) = local().ok_or("Service offline")?;
    let url = format!("http://127.0.0.1:8737/v1/{path}");
    exchange(&url, &token, body, 15)
}

fn exchange(
    url: &str,
    token: &str,
    body: Option<(String, Vec<u8>)>,
    timeout: u32,
) -> Result<Vec<u8>, String> {
    use soup::prelude::*;
    let client = soup::Session::new();
    client.set_timeout(timeout);
    client.set_proxy_resolver(None::<&soup::gio::ProxyResolver>);
    let msg = soup::Message::new(if body.is_some() { "PUT" } else { "GET" }, url)
        .map_err(|_| "Bad endpoint")?;
    msg.set_flags(soup::MessageFlags::NO_REDIRECT);
    let sending = body.is_some();
    let headers = msg.request_headers().ok_or("Headers unavailable")?;
    headers.append("Authorization", &format!("Bearer {token}"));
    if let Some((header, bytes)) = body {
        let (key, value) = header.split_once(": ").ok_or("Invalid header")?;
        msg.set_request_body_from_bytes(
            Some("application/octet-stream"),
            Some(&soup::glib::Bytes::from_owned(bytes)),
        );
        headers.replace(key, value);
    }
    let bytes = client
        .send_and_read(&msg, None::<&soup::gio::Cancellable>)
        .map_err(|_| "Service unavailable")?;
    // A piece that does not follow on is answered with where to go on from.
    if !(sending && msg.status() == soup::Status::Conflict) && !matches!(
        msg.status(),
        soup::Status::Ok
            | soup::Status::Created
            | soup::Status::NoContent
            | soup::Status::PartialContent
    ) {
        return Err("Service rejected transfer".into());
    }
    if bytes.len() > 20 * 1024 * 1024 {
        return Err("Image too large".into());
    }
    Ok(bytes.to_vec())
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
async fn upload(id: String, start: u64, size: u64, bytes: Vec<u8>) -> Result<Option<u64>, String> {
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
        .map(|answer| serde_json::from_slice::<serde_json::Value>(&answer).ok()?["offset"].as_u64())
    })
    .await
    .map_err(|_| "Upload failed")?
}
#[tauri::command]
fn rate(fps: f64, info: Vec<u32>) {
    if std::env::var_os("TANDEM_MEASURE").is_some() {
        println!("WebKitGTK {fps:.2} fps · layout, dot widths, viewport {info:?}")
    }
}
fn win_size(app: &tauri::App) -> tauri::Result<()> {
    use tauri::Manager;
    let main = app.get_webview_window("main").unwrap();
    use gtk::prelude::WidgetExt;
    main.gtk_window()?.set_size_request(1180, 800);
    main.set_min_size(Some(tauri::LogicalSize::new(1180, 800)))?;
    main.set_max_size(Some(tauri::LogicalSize::new(1180, 800)))?;
    main.set_resizable(false)?;
    main.set_size(tauri::LogicalSize::new(1180, 800))?;
    Ok(())
}
fn main() {
    use gtk::gio::{self, prelude::*};
    gtk::glib::set_prgname(Some("dev.tandem.desktop"));
    let instance =
        gio::Application::new(Some("dev.tandem.desktop"), gio::ApplicationFlags::empty());
    if instance.register(None::<&gio::Cancellable>).is_ok() && instance.is_remote() {
        instance.activate();
        return;
    }
    // Setup runs on this same thread, but Tauri asks for a closure that could be sent elsewhere.
    let instance = gtk::glib::thread_guard::ThreadGuard::new(instance);
    tauri::Builder::default()
        .setup(move |app| {
            let instance = instance.into_inner();
            use tauri::Manager;
            let win = app.get_webview_window("main").unwrap();
            let existing = win.clone();
            instance.connect_activate(move |_| {
                let _ = existing.show();
                let _ = existing.unminimize();
                let _ = existing.set_focus();
            });
            // The application owns the session bus name throughout the GTK loop.
            std::mem::forget(instance);
            if env::var_os("TANDEM_MEASURE").is_some() {
                win_size(app)?;
                app.get_webview_window("main")
                    .unwrap()
                    .eval("location.replace('/?demo#measure')")?;
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if HAS_TRAY.load(std::sync::atomic::Ordering::SeqCst) && window.hide().is_ok() {
                    api.prevent_close();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            export_png,
            clipboard::clipboard,
            startup::start_service,
            local,
            rate,
            blob,
            upload,
            accent,
            hooks,
            service_tray,
            open_folder,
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
        let bytes = soup::glib::base64_decode(&png);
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

#[cfg(test)]
mod tests {
    use super::exchange;
    use std::io::{BufRead, BufReader, Write};
    use std::net::TcpListener;
    use std::time::{Duration, Instant};

    fn fetch(response: &'static [u8], delay: Duration) -> Result<Vec<u8>, String> {
        let server = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/image", server.local_addr().unwrap());
        std::thread::spawn(move || {
            let (mut conn, _) = server.accept().unwrap();
            for line in BufReader::new(&conn).lines() {
                if line.unwrap().is_empty() {
                    break;
                }
            }
            std::thread::sleep(delay);
            let _ = conn.write_all(response);
        });
        exchange(&url, "fixture", None, 1)
    }

    #[test]
    fn decodes_chunked_images() {
        let response =
            b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n2\r\nab\r\n1\r\nc\r\n0\r\n\r\n";
        assert_eq!(fetch(response, Duration::ZERO).unwrap(), b"abc");
    }

    #[test]
    fn stalled_read_times_out() {
        let start = Instant::now();
        assert!(fetch(b"HTTP/1.1 204 No Content\r\n\r\n", Duration::from_secs(5)).is_err());
        assert!(start.elapsed() < Duration::from_secs(5));
    }
}
