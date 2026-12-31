# Tandem desktop

Run the following commands from `desktop/`. The native app uses Tauri 2, Rust, GTK 3 and WebKitGTK 4.1. A current stable Rust toolchain, the Linux Tauri development libraries and a C toolchain are required. Cargo embeds the contents of `ui/`, including fonts. Rebuild after UI edits. There is no frontend build step.

```sh
cd src-tauri
cargo build
./target/debug/tandem-desktop
```

The desktop connects to `tandemd run` over loopback. The shell reads
`$XDG_STATE_HOME/tandem/local.token` (fallback `~/.local/state/tandem/local.token`) again on each attempt.
The window offers an independent demo if the service is down. Closing the window leaves the service running.
Use **Look → Return to live** to leave the in-window simulation.

## Using the app

- Select a tile and it trades places with the big display, so nothing is shown twice. Hold or press **E** to edit. Drag or use the arrow keys to move a focused widget. Remove and resize buttons appear while editing, and the widgets that are left are offered underneath, with Undo and Reset. Each device remembers its own layout.
- From 760 px, Home shows both devices. In a narrow window, scroll Home to see the second display. Use **Pair a phone** to request a QR and a ten-minute code. The code and QR come from the service. The phone must enable mirroring to deliver notifications.
- The Away buttons send Auto, On or Off to the service. The active status reflects its reply. Look also shows the local Claude hook configuration and the install command. The native check reads hook entries in `~/.claude/settings.json`. It detects direct hook commands, including the permission event. It cannot verify hook execution or detect shell wrappers. The theme option reads the Omarchy accent on enable and on window focus. It starts off.
- Use **Connect** for notifications, SMS, calls, photos, messages and [device links](../docs/guide/network.md). Use **1–7** for the page shortcuts (**3** opens Connect and **4** opens Messages), **Esc** to go back, **?** to see the shortcuts and **Q** to quit. Tab to an approval button and hold Space or Enter for the full approval interval. Releasing early cancels. A cut-off command can only be approved at the laptop.
- Day shows CPU, memory, temperature and battery for 6 hours, 24 hours or 7 days. Left and Right move through it. Gaps mean the laptop was off or asleep. Lines under the chart are agents at work.

The client uses protocol v1. Reconnect delay starts at 500 ms and doubles to 30 seconds. A welcome resets it. Disconnects dim the displays, retain recent readings and disable decisions. A card on every page says when the service is not running and offers to start it. Look and widget layouts use local storage. Device credentials, commands, log strings and notifications stay in memory. The native content security policy limits socket connections to the loopback service.

## Browser checks

Use Node 22.15+ with its built-in WebSocket. The mock and screenshot tools use only Node built-ins and the local UI modules.

```sh
node --test
node tools/mock-server.mjs
```

Open [the mock desktop](http://127.0.0.1:8788/dev) in Chromium. The redirect passes a per-run developer token in the URL fragment. The page removes it before connecting. Reopen the link for a fresh session. Use [the standalone demo](http://127.0.0.1:8788/?demo) for the prototype controls or [the root URL](http://127.0.0.1:8788/) for offline mode.
The mock labels its data as demo, accepts only its own loopback browser origin, and serves the app and WebSocket on one port. The real service only accepts the origins listed in the protocol. Browser mode does not have native theme, hook, local credential or quit access.

Use `node tools/mock-server.mjs --unpaired` for the pairing flow, or remove the phone in Look. The mock implements local pairing, devices, history, away mode and decisions. A paired protocol test client can receive a ring. A simulated phone without a connected phone client returns an offline error. The mock QR points to loopback. Mock decisions update the fixture only.

```sh
node tools/shots.mjs
```

The script starts its own mock and Chromium using a temporary profile and the DevTools pipe. It captures 390×844 and 1180×800 PNGs in `build/shots/`. Pass a directory as the first argument to override that path. The run covers local demo, mock WebSocket, offline, pairing, edit, both sorts, display modes, settings and detail. It checks that a short keyboard hold is rejected and a full one receives a decision. It emulates reduced motion to capture settled states. The output contains mock data only.

## Release

```sh
cd src-tauri
cargo build --release --locked
```

The custom protocol feature is on by default. From `desktop/`, `./install.sh` installs the window, and the service if it is built, in `~/.local/bin`, with the menu entry and icons under the user data directory. It starts nothing.

## Source and licenses

The markup, styles, animation math and simulation originate in `../design/prototype.html`. The companion frame and widget gallery in the reference belong to the design presentation. The native window uses the desktop layout in SPEC. The small demo badge stays visible on every demo screen.

- `ui/prototype.css` and `ui/desktop.css` hold the original component styles and desktop rules. The two panel instances share `panel.mjs`. Drawing and transition helpers are in `common.mjs`. Simulation data lives in `demo.mjs`.
- `ui/figures.mjs` decides what the pages say and how Home is laid out. `plans.mjs` and `day.mjs` draw the plan cards and the Day page.
- `ui/store.mjs` handles wire data, metrics, decisions and retry math. `socket.mjs` manages the connection. `settings.mjs` handles phone pairing and settings. `network.mjs` manages the live roster, PC invitations and targeted messages in Connect. `app.mjs` binds the screens and keyboard events.
- Doto and Inter Latin variable fonts are bundled with their OFL texts in `ui/fonts/`. The QR encoder is Kazuhiko Arase’s qrcode-generator 2.0.4, bundled under MIT in `ui/qrcode.mjs` with `ui/qr-MIT.txt`.
