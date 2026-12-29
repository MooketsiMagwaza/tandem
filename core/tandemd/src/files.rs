use crate::{auth, state::Shared};
use axum::{
    body::{Body, Bytes},
    extract::{Path, State},
    http::{HeaderMap, Method, StatusCode as Code},
    response::{IntoResponse, Response},
};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{collections::HashMap, io::SeekFrom, path::PathBuf, time::Instant};
const MAX: u64 = 4 << 30;
pub struct Item {
    gate: std::sync::Arc<tokio::sync::Mutex<()>>,
    pub peer: String,
    name: String,
    size: u64,
    sent: u64,
    file: Option<tempfile::NamedTempFile>,
    path: Option<PathBuf>,
    incoming: bool,
    /// When a piece last moved, or the offer was made.
    moved: Instant,
}
impl Item {
    /// An hour without a single byte. How long the whole file takes does not matter.
    fn over(&self) -> bool {
        self.moved.elapsed().as_secs() >= 3600
    }
}
#[derive(Default)]
pub struct Store {
    pub items: HashMap<String, Item>,
}
fn clean(s: &str) -> String {
    let name: String = s
        .split(['/', '\\'])
        .next_back()
        .unwrap_or("")
        .chars()
        .filter(|c| !c.is_control())
        .collect();
    match shorten(name.trim_matches([' ', '.'])) {
        v if v.is_empty() => "download".into(),
        v => v,
    }
}
/// At most 56 characters. The ending stays, because it says what opens the file.
fn shorten(name: &str) -> String {
    let long = name.chars().count();
    if long <= 56 {
        return name.into();
    }
    let ending = name
        .rfind('.')
        .map(|i| &name[i..])
        .filter(|e| (2..=12).contains(&e.chars().count()) && !e.contains(' '))
        .unwrap_or("");
    let start: String = name.chars().take(56 - ending.chars().count()).collect();
    start.trim_end_matches([' ', '.']).to_string() + ending
}
/// Gives a finished file its name, next to where it was written. A name that is taken gets a number in front.
fn place(tmp: &std::path::Path, name: &str) -> Option<PathBuf> {
    let folder = tmp.parent()?;
    for i in 0..10000 {
        let to = folder.join(if i == 0 {
            name.into()
        } else {
            format!("{i}-{name}")
        });
        match std::fs::hard_link(tmp, &to) {
            Ok(()) => return Some(to),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(_) => return None,
        }
    }
    None
}
impl Store {
    pub fn clean(&mut self) {
        self.items.retain(|_, v| !v.over())
    }
    /// What a phone says about a file it was sent. The name and size are the ones that were offered, whatever it says.
    pub fn receipt(&mut self, id: &str, v: &Value) -> Option<Value> {
        let t = self.items.get_mut(id).filter(|t| !t.incoming)?;
        t.moved = Instant::now();
        let saved = match v["state"].as_str()? {
            "done" => true,
            "failed" => false,
            _ => return None,
        };
        let code = (!saved).then(|| match v["code"].as_str() {
            Some("storage") => "storage",
            _ => "lost",
        });
        Some(
            json!({"type":"transfer","id":id,"name":t.name,"size":t.size,"sent":if saved { t.size } else { 0 },"direction":"outgoing","state":v["state"],"saved":saved,"code":code}),
        )
    }
    /// A file's name, and the phone it belongs to.
    pub fn name(&self, id: &str) -> Option<(&str, &str)> {
        self.items
            .get(id)
            .map(|t| (t.name.as_str(), t.peer.as_str()))
    }
    pub fn allowed(&self, id: &str, user: &str) -> bool {
        self.items
            .get(id)
            .is_some_and(|v| v.peer == user || user == "local")
    }
    pub fn offer(
        &mut self,
        peer: &str,
        v: &Value,
        incoming: bool,
        path: Option<PathBuf>,
    ) -> Result<Value, &'static str> {
        let bad = "bad_request";
        let id = v["transfer_id"].as_str().ok_or(bad)?;
        if id.len() < 12
            || id.len() > 128
            || !id
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || b"-_".contains(&c))
        {
            return Err(bad);
        }
        let size = v["size"].as_u64().ok_or(bad)?;
        if size > MAX {
            return Err("too_large");
        }
        if self.items.len() >= 256 {
            return Err("too_large");
        }
        let name = clean(v["name"].as_str().ok_or(bad)?);
        if let Some(item) = self.items.get(id) {
            if item.peer == peer
                && item.size == size
                && item.name == name
                && item.incoming == incoming
            {
                return Ok(json!({"offset":item.sent}));
            }
            return Err(bad);
        }
        let mut file = None;
        let mut item = Item {
            gate: Default::default(),
            peer: peer.into(),
            size,
            name,
            sent: 0,
            incoming,
            file: None,
            path,
            moved: Instant::now(),
        };
        if let Some(p) = &item.path {
            let meta = p.metadata().map_err(|_| bad)?;
            if !p.is_absolute() || !meta.is_file() || meta.len() != size {
                return Err(bad);
            }
        }
        if item.path.is_none() {
            let folder = if incoming {
                PathBuf::from(std::env::var_os("HOME").ok_or("offline")?).join("Downloads/Tandem")
            } else {
                // Not the system temp folder: that is often memory, and files can be large.
                std::env::var_os("XDG_CACHE_HOME")
                    .map(PathBuf::from)
                    .filter(|p| p.is_absolute())
                    .or_else(|| Some(PathBuf::from(std::env::var_os("HOME")?).join(".cache")))
                    .ok_or("offline")?
                    .join("tandem")
            };
            std::fs::create_dir_all(&folder).map_err(|_| "offline")?;
            file = Some(tempfile::NamedTempFile::new_in(folder).map_err(|_| "offline")?)
        } else {
            item.sent = size
        }
        if incoming && size == 0 {
            let tmp = file.take().ok_or(bad)?;
            item.path = Some(place(tmp.path(), &item.name).ok_or("offline")?);
        }
        item.file = file;
        self.items.insert(id.into(), item);
        Ok(json!({"offset":0}))
    }
}
pub fn user(s: &crate::state::State, h: &HeaderMap, local: bool) -> Result<String, Code> {
    let token = h
        .get("authorization")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "))
        .ok_or(Code::UNAUTHORIZED)?;
    auth::identify(&s.local, &s.devices, token, local, "desktop")
        .or_else(|| auth::identify(&s.local, &s.devices, token, false, "phone"))
        .ok_or(Code::UNAUTHORIZED)
}
#[derive(Default)]
pub struct Images(HashMap<String, (Bytes, String, Instant)>);
impl Images {
    pub fn clean(&mut self) {
        self.0.retain(|_, v| v.2.elapsed().as_secs() < 3600)
    }
    pub fn get(&mut self, k: &str) -> Option<(Bytes, String)> {
        self.clean();
        let v = self.0.get_mut(k)?;
        v.2 = Instant::now();
        Some((v.0.clone(), v.1.clone()))
    }
    pub fn put(&mut self, k: String, b: Bytes, m: String) -> Result<(), Code> {
        if b.is_empty() {
            return Err(Code::BAD_REQUEST);
        }
        if b.len() > 20 << 20 {
            return Err(Code::PAYLOAD_TOO_LARGE);
        }
        if !matches!(
            m.as_str(),
            "image/png" | "image/jpeg" | "image/webp" | "image/gif" | "image/avif"
        ) {
            return Err(Code::UNSUPPORTED_MEDIA_TYPE);
        }
        if image::guess_format(&b)
            .map(|v| v.to_mime_type() != m)
            .unwrap_or(true)
        {
            return Err(Code::UNSUPPORTED_MEDIA_TYPE);
        }
        if Sha256::digest(&b)
            .iter()
            .map(|x| format!("{x:02x}"))
            .collect::<String>()
            != k
        {
            return Err(Code::BAD_REQUEST);
        }
        self.0.insert(k, (b, m, Instant::now()));
        while self.0.values().map(|v| v.0.len()).sum::<usize>() > 128 << 20 {
            let key = self.0.iter().min_by_key(|(_, v)| v.2).unwrap().0.clone();
            self.0.remove(&key);
        }
        Ok(())
    }
}
type Peer = axum::extract::ConnectInfo<std::net::SocketAddr>;
pub async fn blob(
    State(shared): State<Shared>,
    peer: Peer,
    Path(k): Path<String>,
    method: Method,
    h: HeaderMap,
    body: Body,
) -> Result<Response, Code> {
    {
        user(&shared.lock().unwrap(), &h, peer.ip().is_loopback())?;
    }
    if method == Method::PUT {
        let mime = h
            .get("content-type")
            .and_then(|v| v.to_str().ok())
            .ok_or(Code::BAD_REQUEST)?
            .to_owned();
        let b = axum::body::to_bytes(body, 20 << 20)
            .await
            .map_err(|_| Code::PAYLOAD_TOO_LARGE)?;
        shared.lock().unwrap().link.blobs.put(k, b, mime)?;
        return Ok(Code::OK.into_response());
    }
    let (bytes, mime) = shared
        .lock()
        .unwrap()
        .link
        .blobs
        .get(&k)
        .ok_or(Code::NOT_FOUND)?;
    Ok((
        [("content-type", mime), ("cache-control", "no-store".into())],
        bytes,
    )
        .into_response())
}
pub async fn file(
    State(shared): State<Shared>,
    peer: Peer,
    Path(k): Path<String>,
    method: Method,
    h: HeaderMap,
    body: Body,
) -> Result<Response, Code> {
    use tokio::io::{AsyncReadExt, AsyncSeekExt, AsyncWriteExt};
    let bad = Code::RANGE_NOT_SATISFIABLE;
    // The phone says so when it will tell how saving went. An early one does not, and then reading it all has to do.
    let receipt = h.contains_key("tandem-receipt");
    let (mut fd, size, offset, write, _guard) = {
        let s = shared.lock().unwrap();
        let id = user(&s, &h, peer.ip().is_loopback())?;
        let t = s.link.files.items.get(&k).ok_or(Code::NOT_FOUND)?;
        if !s.link.files.allowed(&k, &id) || t.over() {
            return Err(Code::FORBIDDEN);
        }
        let write = method == Method::PUT;
        if (id == "local") == t.incoming && write {
            return Err(Code::FORBIDDEN);
        }
        // Sent again because the answer got lost. It is all here.
        if write && t.path.is_some() {
            return Ok(axum::Json(json!({"offset":t.size})).into_response());
        }
        let fd = if let Some(p) = &t.path {
            std::fs::File::open(p)
        } else {
            t.file.as_ref().ok_or(bad)?.reopen()
        }
        .map_err(|_| bad)?;
        (
            tokio::fs::File::from_std(fd),
            t.size,
            t.sent,
            write,
            t.gate
                .clone()
                .try_lock_owned()
                .map_err(|_| Code::CONFLICT)?,
        )
    };
    if !write {
        let mut start = 0;
        let mut end = size.saturating_sub(1);
        let mut status = Code::OK;
        let mut response = Response::builder();
        if let Some(r) = h.get("range") {
            let (a, b) = r
                .to_str()
                .ok()
                .and_then(|v| v.strip_prefix("bytes="))
                .and_then(|v| v.split_once('-'))
                .ok_or(bad)?;
            start = a.parse().map_err(|_| bad)?;
            if !b.is_empty() {
                end = b.parse().map_err(|_| bad)?
            }
            if end >= size || start > end {
                return Err(bad);
            }
            status = Code::PARTIAL_CONTENT;
            response = response.header("content-range", format!("bytes {start}-{end}/{size}"))
        }
        if fd.metadata().await.map_err(|_| bad)?.len() != size {
            return Err(Code::CONFLICT);
        }
        if size > offset {
            return Err(Code::CONFLICT);
        }
        fd.seek(SeekFrom::Start(start)).await.map_err(|_| bad)?;
        let len = if size == 0 { 0 } else { end - start + 1 };
        let stream = futures_util::stream::try_unfold(
            (fd.take(len), start, shared, k),
            move |(mut file, mut pos, service, tid)| async move {
                let mut buf = vec![0u8; 65536];
                if file.limit() == 0 {
                    return Ok::<_, std::io::Error>(None);
                }
                let n = file.read(&mut buf).await?;
                if n == 0 {
                    return Err(std::io::ErrorKind::UnexpectedEof.into());
                }
                buf.truncate(n);
                pos += n as u64;
                {
                    let mut s = service.lock().unwrap();
                    let t = s
                        .link
                        .files
                        .items
                        .get_mut(&tid)
                        .ok_or(std::io::ErrorKind::Interrupted)?;
                    if t.over() {
                        return Err(std::io::ErrorKind::TimedOut.into());
                    }
                    t.moved = Instant::now();
                    let news = (!t.incoming && (pos == size || pos % (1 << 20) < n as u64)).then(|| json!({"type":"transfer","device_id":t.peer,"id":tid,"name":t.name,"size":size,"sent":pos,"direction":"outgoing","state":if pos==size&&!receipt{"done"}else{"active"}}));
                    if let Some(news) = news {
                        s.emit(crate::state::Event::Desktop(news))
                    }
                }
                Ok(Some((buf, (file, pos, service, tid))))
            },
        );
        return response
            .status(status)
            .header("content-length", len)
            .header("accept-ranges", "bytes")
            .body(Body::from_stream(stream))
            .map_err(|_| bad);
    }
    let r = h
        .get("content-range")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("bytes "))
        .ok_or(bad)?;
    let (span, total) = r.split_once('/').ok_or(bad)?;
    let (begin, last) = span.split_once('-').ok_or(bad)?;
    let stop = last
        .parse::<u64>()
        .ok()
        .and_then(|x| x.checked_add(1))
        .ok_or(bad)?;
    if total.parse() != Ok(size) || stop > size {
        return Err(bad);
    }
    // The other side lost count. Say where to go on from.
    if begin.parse() != Ok(offset) || stop <= offset {
        return Ok((Code::CONFLICT, axum::Json(json!({"offset":offset}))).into_response());
    }
    use futures_util::StreamExt;
    let mut stream = body.into_data_stream();
    let mut pos = offset;
    fd.seek(SeekFrom::Start(pos)).await.map_err(|_| bad)?;
    while let Some(block) = stream.next().await {
        let bytes = block.map_err(|_| bad)?;
        pos += bytes.len() as u64;
        match shared.lock().unwrap().link.files.items.get_mut(&k) {
            Some(t) => t.moved = Instant::now(),
            None => return Err(Code::GONE),
        }
        if pos > stop {
            return Err(bad);
        }
        fd.write_all(&bytes).await.map_err(|_| bad)?;
    }
    fd.flush().await.map_err(|_| bad)?;
    if pos != stop {
        return Err(bad);
    }
    let mut s = shared.lock().unwrap();
    let t = s.link.files.items.get_mut(&k).ok_or(Code::NOT_FOUND)?;
    if t.sent != offset {
        return Err(Code::CONFLICT);
    }
    if pos == size && t.incoming {
        let tmp = t.file.as_ref().ok_or(bad)?;
        if tmp.as_file().metadata().map_err(|_| bad)?.len() != size {
            return Err(bad);
        }
        t.path = Some(place(tmp.path(), &t.name).ok_or(bad)?);
        t.file = None;
    }
    t.sent = pos;
    let peer = t.peer.clone();
    let msg = json!({"type":"transfer","device_id":peer,"id":k,"name":t.name,"size":size,"sent":pos,"direction":if t.incoming{"incoming"}else{"outgoing"},"state":if pos==size&&t.incoming{"done"}else{"active"}});
    for (&dest, user) in &s.link.routes {
        if user == "local" || user == &peer {
            s.direct(dest, msg.clone())
        }
    }
    Ok(axum::Json(json!({"offset":pos})).into_response())
}
#[test]
fn a_taken_name_is_kept() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(dir.path().join("a.txt"), "mine").unwrap();
    for want in ["1-a.txt", "2-a.txt"] {
        // Empty on purpose: those used to be refused.
        let new = tempfile::NamedTempFile::new_in(dir.path()).unwrap();
        assert_eq!(place(new.path(), "a.txt"), Some(dir.path().join(want)));
    }
    assert_eq!(std::fs::read(dir.path().join("a.txt")).unwrap(), b"mine");
}
#[test]
fn names() {
    assert_eq!(clean("../../file"), "file");
    assert_eq!(clean(".."), "download");
    assert_eq!(clean(&("é".repeat(80) + ".pdf")), "é".repeat(52) + ".pdf");
    // Not an ending, only a sentence with a full stop in it.
    let said = "a".repeat(50) + ". And then it went on for a while";
    assert_eq!(clean(&said), "a".repeat(50) + ". And");
    assert_eq!(clean(&"b".repeat(90)), "b".repeat(56))
}
#[test]
fn blob_checks() {
    let mut cache = Images::default();
    let b = Bytes::from_static(b"\xff\xd8\xfffixture");
    let k = Sha256::digest(&b)
        .iter()
        .map(|x| format!("{x:02x}"))
        .collect::<String>();
    assert!(
        cache
            .put(k.clone(), b.clone(), "text/plain".into())
            .is_err()
    );
    assert!(
        cache
            .put("wrong".into(), b.clone(), "image/jpeg".into())
            .is_err()
    );
    cache
        .put(k.clone(), b.clone(), "image/jpeg".into())
        .unwrap();
    assert_eq!(cache.get(&k).unwrap().0, b);
    cache.0.get_mut(&k).unwrap().2 -= std::time::Duration::from_secs(3601);
    assert!(cache.get(&k).is_none())
}
#[test]
fn a_slow_transfer_goes_on_and_a_quiet_one_ends() {
    let mut s = Store::default();
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("fixture");
    std::fs::write(&path, b"1").unwrap();
    let hour = std::time::Duration::from_secs(3601);
    for id in ["slow-transfer", "quiet-transfer"] {
        let v = json!({"transfer_id":id,"name":"abc","size":1});
        s.offer("p", &v, false, Some(path.clone())).unwrap();
        s.items.get_mut(id).unwrap().moved -= hour;
    }
    s.items.get_mut("slow-transfer").unwrap().moved = Instant::now();
    s.clean();
    assert!(s.allowed("slow-transfer", "p"));
    assert!(!s.allowed("quiet-transfer", "p"))
}
#[test]
fn only_the_phone_that_got_a_file_can_say_it_is_saved() {
    let mut s = Store::default();
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("fixture");
    std::fs::write(&path, b"1").unwrap();
    let v = json!({"transfer_id":"outgoing-file","name":"abc","size":1});
    s.offer("p", &v, false, Some(path)).unwrap();
    let said = |s: &mut Store, v: Value| s.receipt("outgoing-file", &v);
    let done = said(&mut s, json!({"state":"done","name":"<other>","size":9})).unwrap();
    assert_eq!((&done["name"], &done["size"]), (&json!("abc"), &json!(1)));
    assert_eq!(done["saved"], true);
    let full = said(&mut s, json!({"state":"failed","code":"storage"})).unwrap();
    assert_eq!(
        (&full["saved"], &full["code"]),
        (&json!(false), &json!("storage"))
    );
    assert_eq!(
        said(&mut s, json!({"state":"failed","code":"else"})).unwrap()["code"],
        "lost"
    );
    assert!(said(&mut s, json!({"state":"active"})).is_none());
    assert!(!s.allowed("outgoing-file", "another"))
}
#[test]
fn offers() {
    let mut s = Store::default();
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("fixture");
    std::fs::write(&path, b"1").unwrap();
    let v = json!({"transfer_id":"abcdefghijklmnop","name":"abc","size":1});
    s.offer("p", &v, false, Some(path)).unwrap();
    assert!(s.allowed("abcdefghijklmnop", "p"));
    assert!(!s.allowed("abcdefghijklmnop", "q"));
    assert!(s.offer("q", &v, false, None).is_err());
    let mut large = v;
    large["size"] = json!(MAX + 1);
    assert_eq!(s.offer("p", &large, false, None), Err("too_large"))
}
