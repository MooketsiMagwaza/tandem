use crate::{
    now,
    state::{Event, State},
};
use proto::{Agent, Battery, Stats};
use serde_json::json;
pub fn update(s: &mut State, tick: u64) {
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
            ..Default::default()
        }];
        s.history.observe(&list, now());
        s.agents = Some(list);
        s.emit(Event::Agents)
    }
}
