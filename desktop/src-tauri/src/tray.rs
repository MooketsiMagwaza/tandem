use tauri::{
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    App, Manager, State,
};
pub struct Phone(pub MenuItem<tauri::Wry>);

#[tauri::command]
pub fn status(phone: State<Phone>, label: String) -> Result<(), String> {
    phone
        .0
        .set_text(label)
        .map_err(|_| "Tray unavailable".into())
}

pub fn install(app: &App) -> tauri::Result<()> {
    let status = MenuItem::with_id(app, "status", "Phone offline", false, None::<&str>)?;
    let open = MenuItem::with_id(app, "open", "Open Tandem", true, None::<&str>)?;
    let ring = MenuItem::with_id(app, "ring", "Ring phone", true, None::<&str>)?;
    let copy = MenuItem::with_id(app, "copy", "Send clipboard", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&status, &open, &ring, &copy, &quit])?;
    let icon = app
        .default_window_icon()
        .ok_or(tauri::Error::AssetNotFound("icon".into()))?;
    TrayIconBuilder::with_id("phone")
        .icon(icon.clone())
        .menu(&menu)
        .on_menu_event(|app, event| {
            if let Some(win) = app.get_webview_window("main") {
                match event.id().as_ref() {
                    "open" => {
                        let _ = win.show();
                        let _ = win.eval("window.dispatchEvent(new Event('foreground'))");
                        let _ = win.set_focus();
                    }
                    "ring" => {
                        let _ = win.eval("document.querySelector('#ring').click()");
                    }
                    "copy" => {
                        let _ = win.eval("document.querySelector('#send-clip')?.click()");
                    }
                    "quit" => app.exit(0),
                    _ => {}
                }
            }
        })
        .build(app)?;
    app.manage(Phone(status));
    Ok(())
}

#[tauri::command]
pub async fn clipboard() -> Result<serde_json::Value, String> {
    use sha2::{Digest, Sha256};
    use std::process::{Command, Stdio};
    tauri::async_runtime::spawn_blocking(|| {
        let paste = |args: &[&str]| {
            let out = Command::new("wl-paste")
                .args(args)
                .stderr(Stdio::null())
                .output()
                .map_err(|_| "Clipboard unavailable")?;
            if !out.status.success() {
                return Err("Clipboard unavailable");
            }
            Ok(out.stdout)
        };
        let targets = String::from_utf8_lossy(&paste(&["--list-types"])?).to_ascii_lowercase();
        if [
            "sensitive",
            "password",
            "secret",
            "keepass",
            "x-kde-passwordmanagerhint",
            "bitwarden",
            "x-kde-force-image-copy",
            "1password",
        ]
        .iter()
        .any(|hint| targets.contains(hint))
        {
            return Err("Sensitive clipboard skipped".into());
        }
        if targets.lines().any(|line| line == "image/png") {
            let bytes = paste(&["--type", "image/png"])?;
            if bytes.len() > 20 * 1024 * 1024 {
                return Err("Image too large".into());
            }
            let hash = Sha256::digest(&bytes)
                .iter()
                .map(|b| format!("{b:02x}"))
                .collect::<String>();
            let size = bytes.len();
            super::service(
                format!("blob/{hash}"),
                Some(("Content-Type: image/png".into(), bytes)),
            )?;
            return Ok(serde_json::json!({"image":{"hash":hash,"mime":"image/png","size":size}}));
        }
        let text = String::from_utf8(paste(&["--no-newline", "--type", "text"])?)
            .map_err(|_| "Text unavailable")?;
        if text.is_empty() || text.len() > 16384 {
            return Err("Choose up to 16 KiB of text".into());
        }
        Ok(serde_json::json!({"text":text}))
    })
    .await
    .map_err(|_| "Clipboard unavailable")?
}

#[tauri::command]
pub async fn popup(app: String, title: String, body: String, silent: bool) -> Result<(), String> {
    use gio::glib::{variant::ToVariant, Variant};
    use std::collections::HashMap;
    tauri::async_runtime::spawn_blocking(move || {
        // Without an explicit unlocked signal, only identify the app.
        let open = std::process::Command::new("loginctl")
            .args(["show-session", "self", "--property=LockedHint", "--value"])
            .output()
            .is_ok_and(|o| o.status.success() && o.stdout == b"no\n");
        let bus = gio::bus_get_sync(gio::BusType::Session, gio::Cancellable::NONE)
            .map_err(|_| "Notifications unavailable")?;
        let hints = HashMap::<String, Variant>::from([
            ("transient".into(), true.to_variant()),
            ("suppress-sound".into(), silent.to_variant()),
        ]);
        let summary = if open {
            format!("{app} · {title}")
        } else {
            app
        };
        let text = if open {
            gio::glib::markup_escape_text(&body).to_string()
        } else {
            String::new()
        };
        let args = (
            "Tandem",
            0u32,
            "phone",
            summary,
            text,
            Vec::<String>::new(),
            hints,
            7000i32,
        )
            .to_variant();
        bus.call_sync(
            Some("org.freedesktop.Notifications"),
            "/org/freedesktop/Notifications",
            "org.freedesktop.Notifications",
            "Notify",
            Some(&args),
            None,
            gio::DBusCallFlags::NONE,
            3000,
            gio::Cancellable::NONE,
        )
        .map_err(|_| "Notifications unavailable")?;
        Ok(())
    })
    .await
    .map_err(|_| "Notifications unavailable")?
}
