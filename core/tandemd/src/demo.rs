use crate::{
    now,
    state::{Event, State},
};
use proto::{Agent, Battery, Stats};
use serde_json::json;
pub fn update(s: &mut State, tick: u64) {
    if tick == 0 {
        let mut image = std::io::Cursor::new(Vec::new());
        let pixels = image::RgbImage::from_fn(96, 96, |x, y| {
            image::Rgb([239, (x * 2) as u8, (y * 2) as u8])
        });
        if pixels.write_to(&mut image, image::ImageFormat::Png).is_ok() {
            use sha2::{Digest, Sha256};
            let data = image.into_inner();
            let key = Sha256::digest(&data)
                .iter()
                .map(|x| format!("{x:02x}"))
                .collect::<String>();
            let blob = json!({"hash":key,"size":data.len(),"mime":"image/png"});
            if s.link
                .blobs
                .put(key, data.into(), "image/png".into())
                .is_ok()
            {
                let p = s.phones.entry("demo".into()).or_default();
                p.seen = Some(now());
                p.phone=serde_json::from_value(json!({"at":now(),"name":"Demo phone","model":"Demo","battery":{"level":87,"charging":true,"temp":28,"minutes":24},"network":"wifi","mem_used":3000000000u64,"mem_total":8000000000u64,"disk_used":54000000000u64,"disk_total":128000000000u64})).ok();
                if let Ok(n) = serde_json::from_value(
                    json!({"id":"day","app":"Messages","package":"demo","title":"Rae","text":"See you at the park","at":now(),"app_icon":blob,"picture":blob,"actions":[{"id":"r","label":"Reply","reply":true}]}),
                ) {
                    p.notes.insert("day".into(), n);
                }
                let said = s.link.events.entry("demo".into()).or_default();
                said.insert("media".into(),json!({"type":"media","source":"phone","media":{"title":"Morning trail","artist":"Rae","app":"Demo","art":blob,"playing":true,"position_ms":1200,"duration_ms":180000,"at":now()}}));
                said.insert("call".into(),json!({"type":"call","call":{"name":"Rae","number":null,"state":"ringing","photo":blob,"since":now()}}));
            }
        }
    }
    let phase = tick as f64 / 10.;
    let cpu = 28. + 18. * phase.sin();
    s.stats = Stats {
        at: now(),
        cpu: Some(cpu),
        cores: (0..16)
            .map(|i| Some(30. + 25. * (phase + i as f64).sin()))
            .collect(),
        mem_used: Some(12600000000),
        mem_total: Some(15000000000),
        temp: Some(50. + cpu / 3.),
        disk_used: Some(348000000000),
        disk_total: Some(464000000000),
        net_down: Some((3200000. + phase.cos() * 1000000.) as u64),
        net_up: Some(400000),
        battery: Some(Battery {
            level: Some(87.),
            state: Some("charging".into()),
            watts: Some(18.),
            minutes: Some(21),
        }),
        ..Default::default()
    };
    s.laptop = json!({"name":"Demo laptop","os":"Linux","kernel":null,"cpu":null,"threads":16,"mem_total":s.stats.mem_total,"disk_total":s.stats.disk_total});
    if tick.is_multiple_of(2) {
        s.procs = json!([{"name":"Claude","detail":"2 sessions","count":2,"cpu":cpu*0.4,"mem":2100000000u64},{"name":"Chromium","detail":"31 processes","count":31,"cpu":cpu*0.2,"mem":3400000000u64}]);
        s.emit(Event::Procs)
    }
    if tick.is_multiple_of(30) {
        let list = vec![Agent {
            id: "demo".into(),
            title: Some("Write API tests".into()),
            project: Some("web-shop".into()),
            tool: "claude".into(),
            state: Some(
                if tick.is_multiple_of(60) {
                    "work"
                } else {
                    "idle"
                }
                .into(),
            ),
            context: Some(84_000),
            mem: Some(620_000_000),
            cpu: Some(9.),
            ..Default::default()
        }];
        s.history.observe(&list, now());
        s.agents = Some(list);
        s.limits = [
            ("claude", "5 hours", 48., 80),
            ("claude", "Week", 27., 5000),
            ("codex", "5 hours", 32., 190),
            ("codex", "Week", 61., 6000),
        ]
        .map(|(tool, name, used, minutes)| proto::Limit {
            tool: tool.into(),
            name: name.into(),
            used: Some(used),
            tokens: None,
            resets_at: Some(now() + minutes * 60_000),
            at: Some(now()),
            account: None,
            plan: None,
        })
        .into();
        s.tools = json!({"claude":{"installed":true},"codex":{"installed":true}});
        s.emit(Event::Agents)
    }
}
pub fn thread(id: &str) -> serde_json::Value {
    let at = now();
    json!({"type":"thread","id":id,"reset":true,"more":false,"items":[
        {"at":at - 90_000,"who":"you","text":"Write tests for the sign-in route","note":null},
        {"at":at - 60_000,"who":"tool","text":"Running tests","note":"npm test"},
        {"at":at - 5_000,"who":"agent","text":"All twelve tests pass.","note":null},
    ]})
}
