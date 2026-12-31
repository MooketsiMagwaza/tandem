mod agents;
mod approval;
mod auth;
mod cli;
mod codex;
mod demo;
mod files;
mod history;
mod hooks;
mod host;
mod link;
mod metrics;
mod network;
#[cfg(feature = "desktop")]
mod popup;
mod process;
mod server;
mod setup;
mod state;
#[cfg(feature = "desktop")]
mod system;
mod talk;
mod terminal;
mod thread;
mod transcript;
mod usage;

fn now() -> i64 {
    chrono::Utc::now().timestamp_millis()
}
#[tokio::main(worker_threads = 2)]
async fn main() -> anyhow::Result<()> {
    cli::run().await
}
