mod agents;
mod approval;
mod auth;
mod cli;
mod demo;
mod files;
mod history;
mod hooks;
mod link;
mod metrics;
mod popup;
mod process;
mod server;
mod state;
mod system;
mod terminal;
mod transcript;

fn now() -> i64 {
    chrono::Utc::now().timestamp_millis()
}
#[tokio::main(worker_threads = 2)]
async fn main() -> anyhow::Result<()> {
    cli::run().await
}
