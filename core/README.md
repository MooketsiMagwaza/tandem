# Tandem laptop service

This Linux workspace contains the v1 wire types in **proto** and the service and CLI in **tandemd**. See the [protocol](../protocol/PROTOCOL.md) for the JSON contract.

## Build and verify

Use stable Rust and run these commands sequentially from core/.

```sh
export CARGO_BUILD_JOBS=3
cargo fmt --all --check
cargo clippy --locked --workspace --all-targets -- -D warnings
cargo test --locked --workspace
cargo build --release --locked
target/release/tandemd run
```

The integration suite launches the binary on an ephemeral loopback port with temporary state. It drives real WebSockets, HTTP pairing and a command hook.

## Configuration

The default listener port is 8737. The service binds loopback and discovers Tailscale addresses every five seconds. For a private temporary run use

```sh
export XDG_STATE_HOME="$(mktemp -d)"
target/release/tandemd run --loopback-only --port 0
```

Use the printed port and same state environment for subsequent CLI calls. Global options --port and --state-dir also accept TANDEM_PORT and TANDEM_STATE_DIR. The explicit directory is the exact service directory. The default is $XDG_STATE_HOME/tandem, falling back to ~/.local/state/tandem. Choose a dedicated directory because the service sets mode 0700.

Use run --demo with separate state to serve simulated readings, processes and agents. The welcome frame marks demo mode, sample history stays in memory and hook requests fall back to the laptop.

## Connect

Run these commands with tandemd on PATH.

- `tandemd status` shows laptop metadata, away mode and hook status. GET /v1/health is the liveness check.
- `tandemd pair` prints a terminal QR and a one-use code. Start pairing with Tailscale connected to advertise its address. The code expires in ten minutes or after five wrong attempts.
- `tandemd devices` lists phones. `tandemd forget DEVICE_ID` revokes a phone and closes its sockets.
- Desktop clients read local.token over the local filesystem and authenticate on loopback. Paired phone credentials are stored as hashes in devices.json. Send hello within five seconds, subscribe to topics and send ping regularly. Agents arrive automatically.

## Claude Code

Make claude and loginctl available on the service PATH. The agent poller waits five seconds between starts with clients and thirty seconds otherwise. Hooks wake it immediately. Polls run serially with a fifteen-second CLI timeout. The transcript module reads a bounded tail, uses fixed activity labels and returns null for unsupported data.

- `tandemd hooks print` prints the settings fragment.
- `tandemd hooks install` merges into Claude settings. `tandemd hooks remove` removes matching Tandem groups. Edits back up existing settings beside the original file. CLAUDE_CONFIG_DIR selects the directory, defaulting to ~/.claude.
- `tandemd hook PermissionRequest` reads JSON on stdin. Claude needs tandemd on PATH and the same service port and state environment. The normal prompt appears if the service is unavailable, nobody can approve or the user is present.

Auto uses logind locked or idle hints. If logind is unavailable Auto keeps the prompt local. On and Off override detection. Holds expire after 120 seconds, on return or when the last approving client disconnects. A decision consumes its approval ID. The server refuses to allow truncated commands. Clients enforce the approval gesture and phone authentication.

## Data and deployment

CPU and network rates need two observations. Process CPU is a share of the entire machine. Memory uses PSS where readable and RSS otherwise. The battery collector uses the first present battery. History stores 30-second samples for seven days, with run titles and times. History queries return 48 aligned buckets with null gaps. At 24 hours each bucket spans 30 minutes.

Keep the state directory private. Notifications, approval commands and transcript-derived details stay in memory. The local credential is the protocol-required 0600 file.

`tandemd service print` prints a systemd user unit expecting the binary at ~/.local/bin/tandemd. Ensure the unit PATH includes Claude Code. Printing the unit leaves installation to the operator.
