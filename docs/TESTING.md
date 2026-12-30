# Testing

| Part | Command | Covers |
|---|---|---|
| Service | `cd core && cargo test --locked` | Parsers, history, approvals, files, and the real binary over real sockets with fake `claude`, `codex`, D-Bus and shell |
| Service | `cargo clippy --locked --all-targets -- -D warnings` | Lints |
| Desktop | `cd desktop && node --test` | Protocol, figures, layouts, transfers, conversation, terminal banner |
| Desktop | `node tools/resize-check.mjs` | 11 pages at 15 window sizes, and each frame of a resize. GitHub runs it too and keeps the pictures when it fails |
| Phone | `cd android && ./gradlew :app:testDebugUnitTest` | Logic, motion maths, and pictures of the main screens, working, waiting and offline |
| Phone | `./gradlew :app:lintDebug` | Android lint |
| Phone | `tools/open-release.sh app-release.apk seen` | On an emulator: the shrunken release build opens, tries to pair, and shows four pages of the demo. GitHub does this on every push |
| Both | `tools/old-client.sh adb52a68b` | The last published client, built from its own source, against this service |
| Website | `cd site && npm ci && npm run build && npm run check` | Types, widths from 320 px, links, no other hosts, the hold to approve, the three tasks, and two pages that pair through their codes |

The phone's screens are drawn to `android/app/build/screens`: working, connecting, offline, connected but empty, and every widget size. Look at them after any
change you can see.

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
