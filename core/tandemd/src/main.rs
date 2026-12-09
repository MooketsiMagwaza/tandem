mod agents;
mod approval;
mod auth;
mod cli;
mod demo;
mod history;
mod hooks;
mod metrics;
mod process;
mod server;
mod state;
mod transcript;

fn now() -> i64 {
    chrono::Utc::now().timestamp_millis()
}
#[tokio::main(worker_threads = 2)]
async fn main() -> anyhow::Result<()> {
    cli::run().await
}
