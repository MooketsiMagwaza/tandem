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

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![local, accent, hooks, quit])
        .run(tauri::generate_context!())
        .expect("Cannot open Tandem");
}
