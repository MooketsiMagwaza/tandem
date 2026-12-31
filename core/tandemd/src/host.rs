use serde_json::{Value, json};
pub fn executable(name: &str) -> bool {
    std::env::split_paths(&std::env::var_os("PATH").unwrap_or_default())
        .any(|p| p.join(name).is_file())
}
pub fn caps(dir: &std::path::Path, demo: bool, headless: bool) -> Value {
    let feature = |name: &str, available: fn() -> bool| {
        if headless && name != "files" {
            "unsupported"
        } else if demo || dir.join(format!("{name}.off")).exists() {
            "off"
        } else if available() {
            "on"
        } else {
            "unsupported"
        }
    };
    json!({"type":"capabilities","features":{
        "clipboard":feature("clipboard",|| executable("wl-copy") && executable("wl-paste") && std::env::var_os("WAYLAND_DISPLAY").is_some()),
        "lock":feature("lock",|| executable("loginctl")),
        "media":feature("media",|| std::env::var_os("DBUS_SESSION_BUS_ADDRESS").is_some()),
        "volume":feature("volume",|| executable("wpctl")),
        "files":feature("files",|| true)
    }})
}
pub fn bar(phone: &Value) -> Value {
    let level = phone["phone"]["battery"]["level"]
        .as_f64()
        .map(|v| format!("{v:.0}%"))
        .unwrap_or_else(|| "—".into());
    let online = phone["online"] == true;
    let status = if online { "Connected" } else { "Disconnected" };
    json!({"text":if online{level.as_str()}else{"—"},"tooltip":format!("{status} · {level} · {}",phone["phone"]["network"].as_str().unwrap_or("—")),"class":if online{"online"}else{"offline"},"charging":phone["phone"]["battery"]["charging"],"network":phone["phone"]["network"],"online":online})
}
