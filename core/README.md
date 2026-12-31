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

## Linux servers

See [Headless](../docs/guide/headless.md). Use `cargo build --release --locked --no-default-features` to omit the tray and session bus libraries. Run the test suite with the same flag. The regular build also supports `run --headless`. Auto never queries logind in this mode and keeps approvals local until explicitly enabled.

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

CPU and network rates need two observations. Process CPU is a share of the entire machine. Memory uses PSS where readable and RSS otherwise. The battery collector uses the first present battery. History appends 30-second samples to `samples.csv` and drops what is older than seven days about once a day. `runs.json` keeps when an agent worked, with a hashed id. Titles are never written. History queries return 48 aligned buckets with null gaps. At 24 hours each bucket spans 30 minutes.

Keep the state directory private. Notifications, approval commands and transcript-derived details stay in memory. The local credential is the protocol-required 0600 file.

`tandemd service print` prints a systemd user unit that starts the program it was printed by. Ensure the unit PATH includes Claude Code. Printing the unit leaves installation to the operator.

## Phone Link

Run the service in the graphical user's session. It uses the session bus for freedesktop notifications, the StatusNotifierItem tray and MPRIS. The tray opens tandem-desktop from PATH. The desktop session needs a tray host, an active notification daemon, loginctl, wpctl and Wayland wl-clipboard. The loopback-only flag also suppresses tray startup, popup delivery, automatic clipboard observation and background media polling for isolated tests. An authenticated laptop request can still invoke a laptop control. The integration suite supplies fake executables, a private bus and a fake MPRIS player.

- `tandemd bar --json` prints one status object with text, tooltip, class, charging, network and online fields. Refresh it from a status bar timer.
- `tandemd send FILE` offers a regular file to the connected phone. Keep the source in place until the receiver finishes. Acceptance means the phone accepted the offer. It still needs to download the bytes.
- The tray menu opens the window, rings the phone or sends the clipboard. Sending what is copied without being asked is off until it is turned on in the window, which creates `clipboard.auto`. It needs an online phone advertising clipboard on and a compositor supporting wl-paste --watch. The watcher accepts data events and checks advertised types for sensitive and password manager hints. The service supports plain text and image blobs.
- The phone advertises current feature states. Desktop requests use phone_do. The router rewrites the request ID for transit, binds it to the target device, restores the original ID on return and expires unanswered requests after 15 seconds. The first connected phone in the connection map is the fallback target for requests without a device selector. Use one connected phone for unambiguous routing.
- The laptop accepts laptop_do from paired phones for lock, volume, MPRIS actions, clipboard and file offers. Volume uses the default audio sink. Seek uses the current MPRIS track ID. Local file artwork is cached as an image blob. The laptop sends null for unavailable readings.
- Empty marker files in the service state directory disable individual features. Names are clipboard.off, files.off, media.off, volume.off, lock.off, notifications.off and battery.off. Remove a marker to re-enable the feature. The disconnect.on marker enables the ten-minute disconnect alert. Low battery and full alerts trigger on crossings of 20% and 100%.
- Notification snapshots replace the set. Subsequent updates replace by ID and removals close the related popup. Silent notifications stay in the window. A locked or unknown logind session gets the app name alone. Inline reply needs inline-reply support in the notification daemon. The fallback opens the desktop window.

## Binary transport

Use an Authorization bearer header on the blob and file endpoints. A blob key is the lowercase SHA-256 digest. PUT requires the image Content-Type and matching bytes. HEAD checks availability. The memory cache allows 20 MiB per image and 128 MiB total. It evicts least recently used images and forgets entries after an hour of inactivity.

Offer a file before transferring bytes. Generate a fresh random transfer_id per offer. Repeating the same offer during the one-hour window returns the committed offset. Upload with Content-Range, starting at that offset. Download a completed upload with Range. The maximum is 4 GiB. Transfer records and resume offsets are scoped to the service process. Incoming files are published without overwriting in ~/Downloads/Tandem. The service strips paths and control characters, checks length and never opens the file.

## Sampling and privacy

With no clients, system sampling follows the 30-second history cadence. A procs subscription starts the two-second process sampler. It refreshes PSS at most once a minute and uses RSS for processes without an available PSS. Agent totals describe identifiable assistant messages in the bounded transcript tail. Generic activity labels keep transcript content out of logs and history. Notifications, call data, messages, clipboard data and pending requests stay in memory.

The integration tests need dbus-daemon. They scope the runtime directory, HOME, downloads, PATH, socket and settings to test locations. Run the suite with Cargo build jobs capped at three.

## Device network

Use [network commands](../docs/guide/commands.md) to invite and revoke Linux PCs. The [device network](../docs/guide/network.md) works in both desktop and headless builds. From this folder, run `cargo build --locked && node ../tools/check-network.mjs target/debug/tandemd` for a two-host integration test.
