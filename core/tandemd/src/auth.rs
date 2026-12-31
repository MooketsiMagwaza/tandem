use crate::{metrics::hostname, now};
use axum::http::{HeaderMap, StatusCode};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    io::Write,
    net::IpAddr,
    path::Path,
    time::{Duration, Instant},
};
use subtle::ConstantTimeEq;

pub fn save(path: &Path, data: &[u8]) -> anyhow::Result<()> {
    let mut tmp = tempfile::NamedTempFile::new_in(path.parent().unwrap())?;
    tmp.write_all(data)?;
    tmp.as_file().sync_all()?;
    tmp.persist(path)?;
    Ok(())
}
pub fn secret() -> String {
    URL_SAFE_NO_PAD.encode(rand::random::<[u8; 32]>())
}
pub fn hash(s: &str) -> [u8; 32] {
    Sha256::digest(s.as_bytes()).into()
}
pub fn local(dir: &Path) -> anyhow::Result<String> {
    let path = dir.join("local.token");
    if path.exists() {
        use std::os::unix::fs::PermissionsExt;
        anyhow::ensure!(
            !path.is_symlink() && path.is_file(),
            "Invalid local token file"
        );
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600))?;
    }
    match std::fs::read_to_string(&path) {
        Ok(s)
            if URL_SAFE_NO_PAD
                .decode(s.trim())
                .is_ok_and(|x| x.len() == 32) =>
        {
            Ok(s.trim().to_string())
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            let t = secret();
            save(&path, t.as_bytes())?;
            Ok(t)
        }
        _ => anyhow::bail!("Cannot read local credential"),
    }
}
#[derive(Serialize, Deserialize, Clone)]
pub struct Device {
    pub id: String,
    pub name: String,
    pub hash: [u8; 32],
    pub seen_at: Option<i64>,
    #[serde(default)]
    pub terminal: Option<crate::terminal::Key>,
}
pub fn identify(
    local: &[u8; 32],
    devices: &[Device],
    token: &str,
    loopback: bool,
    client: &str,
) -> Option<String> {
    let digest = hash(token);
    if bool::from(local.ct_eq(&digest)) && loopback && client == "desktop" {
        return Some("local".into());
    }
    let mut id = None;
    for d in devices {
        if bool::from(d.hash.ct_eq(&digest)) && client == "phone" {
            id = Some(d.id.clone())
        }
    }
    id
}
pub fn origin(h: &HeaderMap) -> bool {
    let mut origins = h.get_all("origin").iter();
    match origins.next() {
        None => true,
        Some(v) => {
            origins.next().is_none()
                && matches!(
                    v.to_str(),
                    Ok("tauri://localhost" | "http://tauri.localhost" | "https://tauri.localhost")
                )
        }
    }
}
pub fn tail_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v) => u32::from(v) >> 22 == 0x191,
        IpAddr::V6(v) => v.segments()[..3] == [0xfd7a, 0x115c, 0xa1e0],
    }
}
pub fn tails() -> Vec<IpAddr> {
    if_addrs::get_if_addrs()
        .unwrap_or_default()
        .into_iter()
        .filter(|i| i.name == "tailscale0" && i.is_oper_up())
        .map(|i| i.ip())
        .filter(|ip| tail_ip(*ip))
        .collect()
}
pub struct Code {
    pub network_only: bool,
    value: String,
    expires: Instant,
    tries: u8,
}
impl Code {
    pub fn start(port: u16) -> (Self, Value) {
        let alphabet = b"ABCDEFGHJKMNPQRSTVWXYZ23456789";
        let part = || {
            (0..4)
                .map(|_| alphabet[rand::random_range(0..alphabet.len())] as char)
                .collect::<String>()
        };
        let value = format!("{}-{}-{}", part(), part(), part());
        let addresses = tails();
        let tailscale = !addresses.is_empty();
        let host = addresses
            .into_iter()
            .min_by_key(|v| v.is_ipv6())
            .map(|ip| ip.to_string())
            .or_else(hostname)
            .unwrap_or_else(|| "localhost".to_owned());
        let mut uri = url::Url::parse("tandem://pair").unwrap();
        uri.query_pairs_mut()
            .append_pair("host", &host)
            .append_pair("port", &port.to_string())
            .append_pair("code", &value)
            .append_pair("name", &hostname().unwrap_or_default());
        let msg = json!({"type":"pairing","code":value,"host":host,"port":port,"uri":uri.as_str(),"expires_at":now()+600000,"tailscale":tailscale});
        (
            Self {
                value,
                network_only: false,
                expires: Instant::now() + Duration::from_secs(600),
                tries: 0,
            },
            msg,
        )
    }
    pub fn check(&mut self, code: &str) -> Result<(), StatusCode> {
        if self.tries >= 5 {
            return Err(StatusCode::TOO_MANY_REQUESTS);
        }
        if Instant::now() >= self.expires {
            return Err(StatusCode::FORBIDDEN);
        }
        if !bool::from(
            hash(&self.value.replace('-', ""))
                .ct_eq(&hash(&code.replace('-', "").to_ascii_uppercase())),
        ) {
            self.tries += 1;
            return Err(if self.tries >= 5 {
                StatusCode::TOO_MANY_REQUESTS
            } else {
                StatusCode::FORBIDDEN
            });
        }
        self.expires = Instant::now();
        Ok(())
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn attempts() {
        let (mut c, _) = Code::start(1);
        let right = c.value.clone();
        for _ in 0..4 {
            assert_eq!(c.check("wrong"), Err(StatusCode::FORBIDDEN))
        }
        assert_eq!(c.check("wrong"), Err(StatusCode::TOO_MANY_REQUESTS));
        assert!(c.check(&right).is_err());
        let (mut c, _) = Code::start(1);
        let right = c.value.clone();
        assert!(c.check(&right).is_ok());
        assert!(c.check(&right).is_err());
        let (mut c, _) = Code::start(1);
        c.expires = Instant::now();
        assert!(c.check(&c.value.clone()).is_err())
    }
    #[test]
    fn credentials() {
        let local = hash("local");
        let devices = [Device {
            id: "one".into(),
            name: "test".into(),
            hash: hash("phone"),
            seen_at: None,
            terminal: None,
        }];
        assert!(identify(&local, &devices, "local", false, "desktop").is_none());
        assert!(identify(&local, &devices, "local", true, "desktop").is_some());
        assert!(identify(&local, &devices, "phone", true, "desktop").is_none());
        assert!(identify(&local, &devices, "phone", false, "phone").is_some());
        assert!(identify(&local, &devices, "bad", true, "phone").is_none());
        let mut h = HeaderMap::new();
        assert!(origin(&h));
        for v in [
            "tauri://localhost",
            "http://tauri.localhost",
            "https://tauri.localhost",
        ] {
            h.insert("origin", v.parse().unwrap());
            assert!(origin(&h))
        }
        h.append("origin", "https://bad".parse().unwrap());
        assert!(!origin(&h));
    }
}
