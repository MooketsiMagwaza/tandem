use crate::{agents::project, auth::secret, now};
use proto::{Agent, Approval, Decision};
use serde_json::Value;
use std::collections::HashMap;
use tokio::{
    sync::oneshot,
    time::{Duration, Instant},
};

pub struct Pending {
    pub agent: Agent,
    until: Instant,
    reply: oneshot::Sender<&'static str>,
}
#[derive(Default)]
pub struct Requests(pub HashMap<String, Pending>);

impl Requests {
    pub fn begin(
        &mut self,
        input: &Value,
        away: bool,
        approvers: usize,
    ) -> Option<(String, oneshot::Receiver<&'static str>)> {
        if !away || approvers == 0 {
            return None;
        }
        let session = input["session_id"].as_str()?;
        let tool = input["tool_name"].as_str()?;
        let args = input["tool_input"].as_object()?;
        let raw = if matches!(tool, "Bash" | "PowerShell") {
            args.get("command")?.as_str()?.to_owned()
        } else {
            serde_json::to_string(args).ok()?
        };
        if raw.is_empty() || session.is_empty() || self.0.values().any(|p| p.agent.id == session) {
            return None;
        }
        let id = secret();
        let approval = Approval {
            id: id.clone(),
            tool: tool.into(),
            summary: format!("Wants to use {tool}"),
            command: raw.chars().take(4000).collect(),
            truncated: raw.chars().nth(4000).is_some(),
            expires_at: now() + 120000,
        };
        let agent = Agent {
            id: session.into(),
            tool: "claude".into(),
            project: input["cwd"].as_str().and_then(project),
            state: Some("needs".into()),
            approval: Some(approval),
            ..Default::default()
        };
        let (reply, rx) = oneshot::channel();
        self.0.insert(
            id.clone(),
            Pending {
                agent,
                until: Instant::now() + Duration::from_secs(120),
                reply,
            },
        );
        Some((id, rx))
    }
    pub fn finish(&mut self, id: &str, decision: Option<Decision>) -> Option<&'static str> {
        let pending = self.0.get(id)?;
        let result = match decision {
            None => "expired",
            Some(_) if pending.until <= Instant::now() || pending.reply.is_closed() => "expired",
            Some(Decision::Allow) if pending.agent.approval.as_ref()?.truncated => return None,
            Some(Decision::Allow) => "allow",
            Some(Decision::Deny) => "deny",
        };
        let pending = self.0.remove(id)?;
        if pending.reply.send(result).is_err() {
            return Some("expired");
        }
        Some(result)
    }
    pub fn expired(&self, hold: bool) -> Vec<String> {
        self.0
            .iter()
            .filter(|(_, p)| !hold || p.until <= Instant::now() || p.reply.is_closed())
            .map(|(id, _)| id.clone())
            .collect()
    }
    pub fn overlay(&self, agents: &[Agent]) -> Vec<Agent> {
        let mut list = agents.to_vec();
        for p in self.0.values() {
            if let Some(a) = list.iter_mut().find(|a| a.id == p.agent.id) {
                a.state = Some("needs".into());
                a.approval = p.agent.approval.clone()
            } else {
                list.push(p.agent.clone())
            }
        }
        list
    }
}
#[tokio::test(start_paused = true)]
async fn hold() {
    use serde_json::json;
    let mut r = Requests::default();
    let input = json!({"session_id":"abc","tool_name":"Bash","tool_input":{"command":"x"}});
    assert!(r.begin(&input, false, 1).is_none());
    assert!(r.begin(&input, true, 0).is_none());
    let (id, rx) = r.begin(&input, true, 1).unwrap();
    assert!(r.finish("other", Some(Decision::Allow)).is_none());
    assert_eq!(r.finish(&id, Some(Decision::Allow)), Some("allow"));
    assert_eq!(rx.await.unwrap(), "allow");
    assert!(r.finish(&id, Some(Decision::Deny)).is_none());
    let (id, rx) = r.begin(&input, true, 1).unwrap();
    assert_eq!(r.expired(false), std::slice::from_ref(&id));
    tokio::time::advance(Duration::from_secs(120)).await;
    assert_eq!(r.finish(&id, Some(Decision::Allow)), Some("expired"));
    assert_eq!(rx.await.unwrap(), "expired");
    let mut long = input;
    long["tool_input"]["command"] = json!("🦀".repeat(4001));
    let (id, _rx) = r.begin(&long, true, 1).unwrap();
    assert!(r.finish(&id, Some(Decision::Allow)).is_none());
    assert_eq!(r.finish(&id, Some(Decision::Deny)), Some("deny"))
}
