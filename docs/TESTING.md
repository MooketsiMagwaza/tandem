# Testing

| Part | Command | Covers |
|---|---|---|
| Service | `cd core && cargo test --locked` | Parsers, history, approvals, files, and the real binary over real sockets with fake `claude`, `codex`, D-Bus and shell |
| Service | `cargo clippy --locked --all-targets -- -D warnings` | Lints |
| Desktop | `cd desktop && node --test` | Protocol, figures, layouts, transfers, conversation, terminal banner |
| Desktop | `node tools/resize-check.mjs` | 11 pages at 12 window sizes, and each frame of a resize |
| Phone | `cd android && ./gradlew :app:testDebugUnitTest` | Logic, motion maths, and pictures of the main screens, working, waiting and offline |
| Phone | `./gradlew :app:lintDebug` | Android lint |

The phone's screens are drawn to `android/app/build/screens`: working, connecting, offline, connected but empty, and every widget size. Look at them after any
change you can see.

## Before a release

Some things only a device shows. A debug build does not have them all: shrinking the release once removed a constructor that a library
needed, and the app closed as it opened. So:

- [ ] Install the **release** build on an emulator and open it
- [ ] Swipe through all five pages, both ways, and quickly
- [ ] Turn the laptop's service off and on, and watch what each page says
- [ ] Hold a widget, move it, resize it, undo
- [ ] Hold to approve, and let go early. Let a request expire while the fingerprint prompt is open
- [ ] Forget the phone on the laptop, and see it lose the link
- [ ] Send a file each way and cut the connection halfway
- [ ] Open a terminal, then end it from the laptop
- [ ] Look at the log: no commands, titles, messages or tokens
