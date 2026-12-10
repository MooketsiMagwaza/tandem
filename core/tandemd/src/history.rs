use proto::{Agent, Stats};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    collections::{BTreeMap, VecDeque},
    path::Path,
};
const WEEK: i64 = 604800000;
#[derive(Default, Serialize, Deserialize)]
pub struct History {
    samples: VecDeque<Point>,
    runs: BTreeMap<String, Run>,
}
#[derive(Serialize, Deserialize)]
struct Point {
    at: i64,
    values: [Option<f64>; 4],
}
#[derive(Serialize, Deserialize)]
struct Run {
    title: Option<String>,
    start: i64,
    end: Option<i64>,
}
impl History {
    pub fn load(dir: &Path) -> anyhow::Result<Self> {
        let file = dir.join("history.json");
        if !file.exists() {
            return Ok(Self::default());
        }
        Ok(serde_json::from_reader(std::fs::File::open(file)?)?)
    }
    pub fn sample(&mut self, s: &Stats) {
        self.samples.retain(|p| p.at > s.at - WEEK && p.at < s.at);
        self.runs
            .retain(|_, r| r.end.is_none_or(|e| e > s.at - WEEK));
        self.samples.push_back(Point {
            at: s.at,
            values: [
                s.cpu,
                s.mem_used
                    .zip(s.mem_total)
                    .and_then(|(a, b)| crate::metrics::share(a, b)),
                s.temp,
                s.battery.as_ref().and_then(|v| v.level),
            ],
        });
    }
    pub fn observe(&mut self, list: &[Agent], at: i64) {
        for (id, r) in &mut self.runs {
            if r.end.is_none() && !list.iter().any(|a| a.id == *id) {
                r.end = Some(at)
            }
        }
        for a in list {
            let finished = matches!(a.state.as_deref(), Some("done" | "failed"));
            let Some(start) = a
                .started_at
                .or_else(|| self.runs.get(&a.id).map(|r| r.start))
                .or((!finished).then_some(at))
            else {
                continue;
            };
            let run = self.runs.entry(a.id.clone()).or_insert_with(|| Run {
                title: a.title.clone(),
                start,
                end: None,
            });
            if finished {
                run.end = run.end.or(a.updated_at).or(Some(at))
            } else {
                run.end = None
            }
        }
    }
    pub fn view(&self, hours: u32, at: i64) -> Value {
        let step = i64::from(hours.clamp(1, 168)) * 75000;
        let start = at / step * step - 47 * step;
        let mut sums = [[(0., 0u32); 48]; 4];
        for p in self.samples.iter().filter(|p| p.at >= start && p.at <= at) {
            for (series, v) in sums.iter_mut().zip(p.values) {
                if let Some(n) = v {
                    let cell = &mut series[((p.at - start) / step) as usize];
                    cell.0 += n;
                    cell.1 += 1
                }
            }
        }
        let [cpu, mem, temp, battery] =
            sums.map(|series| series.map(|(total, n)| (n > 0).then(|| total / f64::from(n))));
        let runs: Vec<_> = self
            .runs
            .values()
            .filter(|r| r.start <= at && r.end.is_none_or(|e| e >= start))
            .collect();
        json!({"type":"history","step_ms":step,"start":start,"cpu":cpu.as_slice(),"mem":mem.as_slice(),"temp":temp.as_slice(),"battery":battery.as_slice(),"runs":runs})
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
    let j = h.view(24, 3600000);
    assert_eq!(j["cpu"][45], 12.);
    assert!(j["cpu"][46].is_null());
    assert!(j["mem"][47].is_null());
    h.sample(&Stats {
        at: WEEK + 1,
        ..Default::default()
    });
    assert_eq!(h.samples.len(), 2);
}
