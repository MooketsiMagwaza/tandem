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
