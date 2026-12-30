//! A week of readings, and when agents were at work. On disk there are numbers, times and the name of the tool.
//! Titles can hold the first words of a prompt, so they stay in memory.
use proto::{Agent, Stats};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{collections::VecDeque, io::Write, path::Path};
const WEEK: i64 = 604800000;
/// A pause shorter than this is one stretch of work, not two.
const PAUSE: i64 = 300_000;
/// Readings in a day, one every 30 seconds.
const DAY: usize = 2880;
/// Later ones go at the end. A file from before they were kept has shorter lines.
const SERIES: usize = 6;
const FIRST: usize = 4;
const SAMPLES: &str = "samples.csv";
const RUNS: &str = "runs.json";
#[derive(Default)]
pub struct History {
    samples: VecDeque<Point>,
    runs: Vec<Run>,
    changed: bool,
    /// Lines in the file, which keeps growing between the times it is rewritten.
    lines: usize,
}
struct Point {
    at: i64,
    /// Processor, memory, temperature, battery, network and power.
    values: [Option<f64>; SERIES],
}
#[derive(Serialize, Deserialize, Clone)]
struct Run {
    /// Tells sessions apart without naming one.
    key: String,
    tool: String,
    #[serde(skip)]
    title: Option<String>,
    start: i64,
    end: Option<i64>,
}
impl Point {
    fn line(&self) -> String {
        let mut s = self.at.to_string();
        for v in self.values {
            s.push(',');
            if let Some(n) = v {
                s += &format!("{n:.1}")
            }
        }
        s + "\n"
    }
    /// A line cut short by a power loss is left out, and the rest still counts.
    fn read(line: &str) -> Option<Self> {
        let mut parts = line.split(',');
        let at = parts.next()?.parse().ok()?;
        let mut values = [None; SERIES];
        for (i, v) in values.iter_mut().enumerate() {
            let t = match parts.next() {
                Some(t) => t,
                None if i == FIRST => break,
                None => return None,
            };
            if !t.is_empty() {
                *v = Some(t.parse().ok().filter(|n: &f64| n.is_finite())?)
            }
        }
        parts.next().is_none().then_some(Self { at, values })
    }
}
fn key(id: &str) -> String {
    crate::auth::hash(id)[..6]
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}
impl History {
    /// Never fails: without its history the service still shows everything that is live.
    pub fn load(dir: &Path, now: i64) -> Self {
        let mut h = Self::default();
        let old = dir.join("history.json");
        if let Ok(bytes) = std::fs::read(&old) {
            // Earlier versions kept titles and session ids. Only the numbers are carried over.
            let v: Value = serde_json::from_slice(&bytes).unwrap_or_default();
            for p in v["samples"].as_array().into_iter().flatten() {
                if let Some(at) = p["at"].as_i64() {
                    let values = std::array::from_fn(|i| p["values"][i].as_f64());
                    h.samples.push_back(Point { at, values })
                }
            }
        }
        for line in std::fs::read_to_string(dir.join(SAMPLES))
            .unwrap_or_default()
            .lines()
        {
            h.samples.extend(Point::read(line))
        }
        h.runs = std::fs::read(dir.join(RUNS))
            .ok()
            .and_then(|b| serde_json::from_slice(&b).ok())
            .unwrap_or_default();
        // Nobody saw how these ended, so they end with the last reading.
        let last = h.samples.iter().map(|p| p.at).max().unwrap_or(now);
        for r in h.runs.iter_mut().filter(|r| r.end.is_none()) {
            r.end = Some(last.max(r.start))
        }
        h.trim(now);
        h.samples.make_contiguous().sort_by_key(|p| p.at);
        if h.rewrite(dir).is_ok() && h.keep(dir) {
            let _ = std::fs::remove_file(old);
        }
        h
    }
    fn rewrite(&mut self, dir: &Path) -> std::io::Result<()> {
        let all: String = self.samples.iter().map(Point::line).collect();
        crate::auth::save(&dir.join(SAMPLES), all.as_bytes()).map_err(std::io::Error::other)?;
        self.lines = self.samples.len();
        Ok(())
    }
    fn trim(&mut self, now: i64) {
        self.samples.retain(|p| p.at > now - WEEK && p.at <= now);
        self.runs.retain(|r| r.end.is_none_or(|e| e > now - WEEK));
        let extra = self.runs.len().saturating_sub(4000);
        self.runs.drain(..extra);
    }
    fn keep(&self, dir: &Path) -> bool {
        serde_json::to_vec(&self.runs).is_ok_and(|v| crate::auth::save(&dir.join(RUNS), &v).is_ok())
    }
    /// Adds the newest reading to the file. Writing the whole week every time would wear the disk, so what is older
    /// than a week is dropped about once a day.
    pub fn store(&mut self, dir: &Path) -> std::io::Result<()> {
        if self.lines > self.samples.len() + DAY {
            self.rewrite(dir)?
        } else if let Some(p) = self.samples.back() {
            use std::os::unix::fs::OpenOptionsExt;
            std::fs::OpenOptions::new()
                .create(true)
                .append(true)
                .mode(0o600)
                .open(dir.join(SAMPLES))?
                .write_all(p.line().as_bytes())?;
            self.lines += 1;
        }
        if self.changed {
            self.changed = !self.keep(dir);
        }
        Ok(())
    }
    pub fn sample(&mut self, s: &Stats) {
        self.trim(s.at);
        self.samples.retain(|p| p.at < s.at);
        self.samples.push_back(Point {
            at: s.at,
            values: [
                s.cpu,
                s.mem_used
                    .zip(s.mem_total)
                    .and_then(|(a, b)| crate::metrics::share(a, b)),
                s.temp,
                s.battery.as_ref().and_then(|v| v.level),
                s.net_down.zip(s.net_up).map(|(a, b)| a as f64 + b as f64),
                s.battery.as_ref().and_then(|v| v.watts),
            ],
        });
    }
    /// Only time spent working counts. A session left open and idle is not work.
    pub fn observe(&mut self, list: &[Agent], at: i64) {
        let busy: Vec<_> = list
            .iter()
            .filter(|a| matches!(a.state.as_deref(), Some("work" | "needs")))
            .map(|a| (key(&a.id), a))
            .collect();
        for r in self.runs.iter_mut().filter(|r| r.end.is_none()) {
            if !busy.iter().any(|(k, _)| *k == r.key) {
                r.end = Some(at);
                self.changed = true
            }
        }
        for (k, a) in busy {
            let title = a.title.clone();
            match self.runs.iter_mut().rev().find(|r| r.key == k) {
                Some(r) if r.end.is_none_or(|e| at - e < PAUSE) => {
                    self.changed |= r.end.take().is_some();
                    r.title = title
                }
                _ => {
                    self.changed = true;
                    self.runs.push(Run {
                        key: k,
                        tool: a.tool.clone(),
                        title,
                        start: at,
                        end: None,
                    })
                }
            }
        }
    }
    /// Titles only for those who may read conversations: some are the start of one.
    pub fn view(&self, hours: u32, at: i64, titles: bool) -> Value {
        let step = i64::from(hours.clamp(1, 168)) * 75000;
        let start = at / step * step - 47 * step;
        let mut sums = [[(0., 0u32); 48]; SERIES];
        let mut seen = 0;
        for p in self.samples.iter().filter(|p| p.at >= start && p.at <= at) {
            seen += 1;
            for (series, v) in sums.iter_mut().zip(p.values) {
                if let Some(n) = v {
                    let cell = &mut series[((p.at - start) / step) as usize];
                    cell.0 += n;
                    cell.1 += 1
                }
            }
        }
        let [cpu, mem, temp, battery, net, power] =
            sums.map(|series| series.map(|(total, n)| (n > 0).then(|| total / f64::from(n))));
        let runs: Vec<_> = self
            .runs
            .iter()
            .filter(|r| r.start <= at && r.end.is_none_or(|e| e >= start))
            .map(|r| json!({"tool":r.tool,"title":r.title.as_ref().filter(|_| titles),"start":r.start,"end":r.end}))
            .collect();
        json!({"type":"history","hours":hours,"step_ms":step,"start":start,"samples":seen,"cpu":cpu.as_slice(),"mem":mem.as_slice(),"temp":temp.as_slice(),"battery":battery.as_slice(),"net":net.as_slice(),"power":power.as_slice(),"runs":runs})
    }
}
#[test]
fn gaps() {
    let mut h = History::default();
    for at in [0, 3600000] {
        h.sample(&Stats {
            at,
            cpu: Some(12.),
            ..Default::default()
        })
    }
    let j = h.view(24, 3600000, true);
    assert_eq!(j["cpu"][45], 12.);
    assert!(j["cpu"][46].is_null());
    assert!(j["mem"][47].is_null());
    h.sample(&Stats {
        at: WEEK + 1,
        ..Default::default()
    });
    assert_eq!(h.samples.len(), 2);
}
#[test]
fn a_file_from_before_network_and_power_still_loads() {
    let dir = tempfile::tempdir().unwrap();
    let now = 2 * WEEK;
    let lines = format!("{},5.0,,40.0,80.0\n{},6.0,1.0\n", now - 2, now - 1);
    std::fs::write(dir.path().join(SAMPLES), lines).unwrap();
    let mut h = History::load(dir.path(), now);
    // The second line was cut short.
    assert_eq!(h.samples.len(), 1);
    let old = [Some(5.), None, Some(40.), Some(80.), None, None];
    assert_eq!(h.samples[0].values, old);
    h.sample(&Stats {
        at: now,
        net_down: Some(3_000_000),
        net_up: Some(500_000),
        battery: Some(proto::Battery {
            level: None,
            state: None,
            watts: Some(18.),
            minutes: None,
        }),
        ..Default::default()
    });
    h.store(dir.path()).unwrap();
    let h = History::load(dir.path(), now);
    assert_eq!(h.samples[0].values, old);
    let j = h.view(24, now, true);
    assert_eq!(
        (&j["net"][47], &j["power"][47]),
        (&json!(3_500_000.), &json!(18.))
    );
}
#[test]
fn stretches_of_work() {
    let agent = |state: &str| Agent {
        id: "session".into(),
        tool: "codex".into(),
        title: Some("secret prompt".into()),
        state: Some(state.into()),
        ..Default::default()
    };
    let mut h = History::default();
    h.observe(&[agent("idle")], 1000);
    assert!(h.runs.is_empty());
    h.observe(&[agent("work")], 2000);
    h.observe(&[agent("idle")], 3000);
    // A short pause belongs to the same stretch, a long one starts another.
    h.observe(&[agent("needs")], 4000);
    assert_eq!((h.runs.len(), h.runs[0].end), (1, None));
    h.observe(&[], 5000);
    h.observe(&[agent("work")], 5000 + PAUSE);
    assert_eq!(h.runs.len(), 2);
    assert_eq!(h.runs[0].end, Some(5000));
}
#[test]
fn old_readings_leave_the_disk() {
    let dir = tempfile::tempdir().unwrap();
    let mut h = History::load(dir.path(), 0);
    let mut most = 0;
    // Nine days without a restart, at one reading every 30 seconds.
    for n in 0..9 * DAY as i64 {
        h.sample(&Stats {
            at: n * 30_000,
            cpu: Some(1.),
            ..Default::default()
        });
        h.store(dir.path()).unwrap();
        most = most.max(h.lines);
    }
    let text = std::fs::read_to_string(dir.path().join(SAMPLES)).unwrap();
    assert_eq!(text.lines().count(), h.lines);
    assert!(most <= 8 * DAY + 1);
}
#[test]
fn nothing_private_on_disk() {
    let dir = tempfile::tempdir().unwrap();
    let now = 2 * WEEK;
    std::fs::write(
        dir.path().join("history.json"),
        json!({"samples":[{"at":now-1000,"values":[5.0,null,40.0,80.0]}],"runs":{"raw-id":{"title":"secret prompt","start":1,"end":null}}}).to_string(),
    )
    .unwrap();
    let mut h = History::load(dir.path(), now);
    assert_eq!(h.samples.len(), 1);
    h.observe(
        &[Agent {
            id: "raw-id".into(),
            tool: "claude".into(),
            title: Some("secret prompt".into()),
            state: Some("work".into()),
            ..Default::default()
        }],
        now,
    );
    h.sample(&Stats {
        at: now + 1,
        cpu: Some(7.),
        ..Default::default()
    });
    h.store(dir.path()).unwrap();
    assert!(!dir.path().join("history.json").exists());
    for f in [SAMPLES, RUNS] {
        let text = std::fs::read_to_string(dir.path().join(f)).unwrap();
        assert!(!text.contains("secret") && !text.contains("raw-id"));
    }
    // A cut line and a broken file cost only themselves.
    let path = dir.path().join(SAMPLES);
    let text = std::fs::read_to_string(&path).unwrap();
    std::fs::write(&path, text + "12345,1").unwrap();
    std::fs::write(dir.path().join(RUNS), "{").unwrap();
    let h = History::load(dir.path(), now + 2);
    assert_eq!((h.samples.len(), h.runs.len()), (2, 0));
    assert_eq!(h.samples[1].values[0], Some(7.));
}
#[test]
fn titles_stay_home() {
    let h = History {
        runs: vec![Run {
            key: "a".into(),
            tool: "codex".into(),
            title: Some("Something private".into()),
            start: 0,
            end: None,
        }],
        ..Default::default()
    };
    assert_eq!(h.view(1, 1, true)["runs"][0]["title"], "Something private");
    assert!(h.view(1, 1, false)["runs"][0]["title"].is_null());
}
