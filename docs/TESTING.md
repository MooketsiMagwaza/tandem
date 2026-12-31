# Testing

| Part | Command | Covers |
|---|---|---|
| Service | `cd core && cargo test --locked` | Parsers, history, approvals, files, and the real binary over real sockets with fake `claude`, `codex`, D-Bus and shell |
| Service | `cargo clippy --locked --all-targets -- -D warnings` | Lints |
| Desktop | `cd desktop && node --test` | Protocol, figures, layouts, transfers, conversation, terminal banner |
| Desktop | `node tools/resize-check.mjs` | 12 pages at 15 window sizes, and each frame of a resize. GitHub runs it too and keeps the pictures when it fails |
| Phone | `cd android && ./gradlew :app:testDebugUnitTest` | Logic, motion maths, and pictures of the main screens, working, waiting and offline |
| Phone | `./gradlew :app:lintDebug` | Android lint |
| Phone | `tools/open-release.sh app-release.apk seen` | On an emulator: the shrunken release build opens, tries to pair, and shows four pages of the demo. GitHub does this on every push |
| Both | `tools/old-client.sh adb52a68b` | The last published client, built from its own source, against this service |
| Private network | `tools/lab/run` | Three Linux VMs, PC links, simulated phone clients, transfer resume, VPN outages, restart, revocation and Wireshark analysis |
| Android network | `tools/lab/run --phones 2` | Adds two fresh Android 16 emulators, app pairing, PC delivery, two-way phone messages and leave/rejoin |
| Website | `cd site && npm ci && npm run build && npm run check` | Types, widths from 320 px, links, no other hosts, the hold to approve, the three tasks, and two pages that pair through their codes |

The phone's screens are drawn to `android/app/build/screens`: working, connecting, offline, connected but empty, and every widget size. Look at them after any
change you can see.

## Private VM suite

Follow the [lab setup and build instructions](../tools/lab/README.md) before running these tests. Start with the Linux suite, then run the two-phone suite with a universal APK. Save the successful run's `evidence.zip` with your local release notes. It includes build hashes, checks, three overlapping packet captures and a filtered health exchange. The lab guide also covers optional HTTP review with a local Burp Proxy.

The lab uses a private WireGuard network with one Linux gateway per Android emulator. Run the checks below for Tailscale behavior, graphical desktop integration and physical phone features.

## Before a release

Some things only a device shows. A debug build does not have them all: shrinking the release once removed a constructor that a library
needed, and the app closed as it opened. So:

- [ ] Install the **release** build on a real phone and open it. GitHub has already opened it on an emulator
- [ ] Swipe through all five pages, both ways, and quickly
- [ ] Turn the laptop's service off and on, and watch what each page says
- [ ] Hold a widget, move it, pull its corner, add one, undo. On the phone and in the window
- [ ] Hold to approve, and let go early. Let a request expire while the fingerprint prompt is open
- [ ] Forget the phone on the laptop, and see it lose the link
- [ ] Send a file each way and cut the connection halfway
- [ ] Open a terminal, then end it from the laptop
- [ ] Look at the log: no commands, titles, messages or tokens

## Phone and laptop checks

Record the commit, device, Android version, Linux distribution and result in the [work orders](WORK_ORDERS.md).

- Start an agent in a new terminal. Type `/voice` and press Enter. Speak, watch the microphone indicator, then cancel. Confirm the agent received nothing. Repeat with Insert, edit the draft and send it. Run a shell command containing `/voice` as an argument and verify that it reaches the shell unchanged.
- Open the conversation next to the terminal shortcut. Send messages in both directions with clipboard sync off. Send two tasks, check one, then transfer a photo and a document. Disconnect. Verify that the conversation is empty when you reconnect and that the previous phone’s draft cannot reach another device.

## Server and device checks

- From the repository root, build the [server](guide/headless.md) and run `node tools/check-server.mjs core/target/release/tandemd 64` with Node 24 or newer. It uses an isolated home and local sockets, restarts the daemon, resumes two paced 64 MiB transfers at the midpoint, compares SHA-256 digests and tests revocation. Omit 64 for a short smoke test. The peer simulates Android.
- On a real phone, repeat with a large test file using a slow connection. Break the link at halfway, restore it and compare hashes of the saved files. Record size, elapsed time including the interruption, average speed and build. Send a zero-byte file each way too. Confirm the saved length, filename and final receipt.
- With the S23 on adaptive refresh, install the candidate and warm it up in demo mode. Run `node tools/phone-frames.mjs Home` from the repository with ADB available. Repeat with `Swipe`, `Widget` and `Day`. Keep Home animating, swipe continuously, drag a widget and scroll Day, respectively. Run three times each and report the median FPS and worst p95 in the changelog, along with build and Android version.
- The tool resets the app's graphics statistics, samples for three seconds and reports the retained Android frame window. FPS uses distinct intended vsync timestamps. The 95th percentile measures completion time from intended vsync. A frame over 8.33 ms misses the 120 Hz budget. This measures app rendering, not the panel's refresh rate. Exclude captures interrupted by a system dialog and note any power saving.
- For browser pairing, check the public demo and install links on both devices. Pair with cameras on the same Wi-Fi in Chrome, repeat with Firefox on one side and then try separate networks. Record browser versions, camera permission and the reason displayed on failure.


## Connect and device network

1. Build the daemon and run `node tools/check-network.mjs core/target/debug/tandemd` from the repository root. This starts two isolated loopback services, pairs two simulated phones and checks targeted messages, code reuse, grant isolation, restart, saved reconnect and live removal.
2. Run `cd desktop && node tools/resize-check.mjs` and inspect the Connect switcher at 280 × 260 and 1240 × 780. Check Messages, SMS, Calls, Devices and keyboard navigation. Switching recipients must clear the draft.
3. Run the Android tests and `cd site && npm run shots && npm run build && npm run check`. The screenshot tool uses the Android test renders and the freshly copied desktop UI. Check that the Devices header is readable, the Demo badge clears the tabs, and call audio is labeled as staying on the phone.
4. On two physical phones and two Linux PCs, follow the [network guide](guide/network.md). Try identical device names, a changed address, an expired code, a reconnect after sleep, turning off Tailscale and removing a PC mid-session. On Android, tap SMS and Calls and verify that they open the system apps without sending or placing a call.

### UI audit findings

| What interrupted the task | Change | Regression check |
|---|---|---|
| Messages and phone tools used different navigation on wide and narrow windows | Connect keeps one switcher across six views | Site test cycles the views and checks the active tab |
| An incoming roster change could make a draft ambiguous | Explicit recipient selection, short ids and a cleared draft when changing peers | Browser and Android tests cover removal, same-name peers and selection |
| Opening phone tools could hide Look content | Only valid settings names select a settings page | Site checks one visible Look page |
| Adding a second phone could leave a used code on screen | Match a new phone id before closing the code | Browser test checks unchanged and expanded lists |
| The previous phone’s file rows stayed in Messages after changing targets | Clear visible transfers on target change and filter progress by device | Browser test switches phones after a transfer |
| The demo badge covered controls and the Devices title lacked contrast | Added header space and applied the theme foreground and background together | Compare the refreshed desktop and Android captures |
| The switcher extended past the smallest tiled window | Compact three-column layout | Resize test covers 280 × 260 and 14 other sizes |
| Browser preview failure left a camera stream running | Release all tracks before enabling paste | Browser test simulates playback rejection |
