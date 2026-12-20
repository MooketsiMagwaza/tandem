# Tandem, as first planned

This is the plan the first version was built from, kept for the record. Where it and the program differ, the program is right:
see [Architecture](docs/ARCHITECTURE.md), the [protocol](protocol/PROTOCOL.md) and the [decisions](docs/decisions).

Three programs, one private network (Tailscale).

| Folder | What | Stack |
|---|---|---|
| `core/` | `tandemd`, the laptop service: collects stats, talks to Claude Code, relays phone state | Rust, tokio, axum |
| `desktop/` | Laptop window: this laptop **and** the phone | Tauri 2; UI is plain HTML/CSS/JS taken from the prototype, no bundler |
| `android/` | Phone app: the laptop, its agents, and what the phone shares back | Kotlin, Jetpack Compose |

`tandemd` runs on its own (systemd user unit) so the phone works with the window closed. The desktop app and the
phone are both ordinary clients of it.

## Look: copy the prototype exactly
`design/prototype.html` is the source of truth for layout, sizes, radii, colours, copy, fonts (Doto 900 figures,
Inter text), easing, durations, stagger, dot maths (`field()`, `hero()`, `orb()`, `spark()`), the six themes, and
every interaction. Port the actual formulas and constants; do not approximate or "improve" them.
`design/screens/` shows settled states. Where real data makes sample text untrue, keep the layout and swap the words.

Required, all from the prototype: morphing dot display with six modes and touch ripples; rolling digits; tiles that
select the display; hold to edit, then drag, resize, hide, add; agent orbs with four states; card-to-full-screen
expansion and its reverse; hold to approve (900 ms) and Deny; live re-ranking process list, CPU or memory; 24-hour
chart with scrubbing and agent ribbons; Look screen (theme, background, dot shape, dot size, motion); floating nav
with a sliding pill; the growing pill toast at the top; haptics on the phone. Layout and look persist.
"Make something happen" buttons exist only in demo mode.

Animations stop completely when their screen is not visible or the motion setting is Still / the system asks for
reduced motion.

## Phone app (`android/`)
- Package `dev.tandem.app`, minSdk 31, compileSdk 37.1 or newer, targetSdk 36, Gradle Kotlin DSL with a version catalog and wrapper.
- First run: pair by QR (or by typing host and code), or "Try the demo". Token stored encrypted with a Keystore key.
- Tabs as in the prototype: Home, Agents, Running, Day, Look. Look also holds a "Connection" group: laptop name,
  status, stay connected, what this phone shares, alerts, quiet hours, forget laptop.
- Laptop offline: keep the last values, dim the field, and say "Last seen 12 min ago" in place of "Laptop, live".
- **Stay connected** (on by default after pairing, explained first): a `connectedDevice` foreground service keeps the
  socket open, sends phone stats and raises alerts. Off: data flows only while the app is open.
- Phone stats sent: battery level, charging, battery temperature, memory, storage, network type, model, Android version.
  Android does not let an ordinary app read total CPU load, so send null.
- Notification mirroring to the laptop is **on by default**; see "Working in tandem".
- Alerts: agent needs you, agent finished, battery low (20%), hot (90°), memory low (<5% available), disk nearly full (>95%),
  laptop unreachable (10 min). Each can be switched off; quiet hours. No duplicates: one per episode with hysteresis.
- Approving always needs the 900 ms hold **and** then BiometricPrompt (device credential allowed). Deny needs neither.
- Glance widgets matching the prototype's two squares and the pill; a Quick Settings tile showing battery and agent count;
  a promoted ongoing notification (Live Update) for one agent the user pins, on Android 16+.
- Launcher icon: adaptive and monochrome, the dotted orb on vermilion.
- 120 Hz target: draw the dots in one Canvas with reused buffers, no per-frame allocation, no recomposition per frame.
- Cleartext `ws://` is allowed only because Tailscale encrypts the link; the code must refuse any host outside
  100.64.0.0/10, fd7a:115c:a1e0::/48, `*.ts.net` and loopback.

## Desktop app (`desktop/`)
- Tauri 2, id `dev.tandem.desktop`, window 1180×800, min 380×640. Below 760 px wide it is exactly the prototype's phone
  layout, edge to edge.
- At 760 px and up: the same components, arranged for a desk. A vertical floating nav pill on the left with the sliding
  highlight. **Home** shows two dot displays side by side, Laptop and Phone, each with its own caption pill and
  tiles beneath; the Phone one uses the theme's ink and field swapped so they read as a pair. Agents: cards in columns, detail expands
  over the page. Running and Day use the width. Look adds desktop settings.
- **Phone** display modes and tiles: battery, memory, storage (mode `disk`), temperature. Caption shows model, network and last seen.
  Under it: "Ring phone", and mirrored notifications when enabled. With no phone paired this side is the pairing screen: QR, the typed code,
  expiry countdown.
- Desktop settings: pair a phone, paired devices with Remove, "Away mode" (Auto / On / Off), hook status with the exact
  command to install, follow the Omarchy theme accent (reads `~/.local/state/omarchy/current/theme/colors.toml`, off by default).
- Keyboard: 1-5 tabs, E edit, Esc back, ? shortcut sheet, Q quit. Everything reachable by keyboard.
- Fonts bundled locally (Doto, Inter, with their OFL texts). No remote requests of any kind; strict CSP. Text from
  the socket is inserted as text, never HTML.
- Rust side stays thin: read the local token, hand over the endpoint, read the theme file. Service not running: say so
  with the command to start it, and offer the demo.

## Service (`core/`)
- Collect from `/proc`, `/sys`: CPU total and per thread, memory, swap, battery (level, status, watts, minutes left or to
  full, only when they can be computed), CPU package temperature, network rates over physical interfaces, root disk,
  uptime. Processes: CPU share of the whole machine and PSS-or-RSS memory, grouped by app; Claude, Codex and
  Node-hosted tools get their real names from the command line, but arguments never leave the service.
- Agents: `claude agents --json --all` is the supported interface; run it every 5 s while a client watches (30 s
  otherwise), never overlapping, 15 s timeout. Hooks trigger an immediate refresh. Extra detail (activity, tokens, subagents) may be read
  from transcript tails; that format is unstable, so isolate it in one module that yields nulls on anything unexpected.
- History: one sample per 30 s kept in memory and saved to a small file, 7 days; agent runs with start and end.
- `tandemd hook <Event>`: command hook. Reads the event on stdin, posts to the service, prints the decision JSON if any.
  If the service is down or slow it exits 0 with no output, so it can never block Claude.
- **PermissionRequest**: held for a remote decision only when away (Auto = session locked or idle, from logind) and an approving client is
  connected; otherwise returned immediately with no output so the normal prompt appears. Held at most 120 s, then
  the same. Decisions are single-use, bound to one approval id.
- Commands: `run`, `run --demo`, `pair` (prints QR and code in the terminal), `devices`, `forget`, `status`, `hook`, `hooks print` (JSON to
  merge), `hooks install` / `hooks remove` (back up settings, merge, keep every existing hook), `service print`.
- Listens on loopback and the Tailscale address only, never 0.0.0.0. Picks up Tailscale appearing later.

## Working in tandem (Phone Link features)
The owner asked for this to match Phone Link. Everything here is on by default once Android grants the permission it needs.
Setup walks through the permissions one at a time, each with one plain sentence saying what it enables and a "Not now".
A refused permission turns off only its own feature, and the laptop says which one is missing. Every feature has a switch.

**Notifications.** Same details as on the phone: app icon and name, sender and conversation title, title, full expanded text,
message history for chats, large icon or picture, time, every action button, inline reply, progress. All apps on; the
phone lists them with a switch each. Dismissing on one side dismisses on the other. Updates replace in place.
Ongoing ones are skipped, except calls and media, which have their own cards; group summaries are skipped when children exist.
Android itself hides some sensitive text, such as one-time codes, from apps like this: show what arrives and never work around it.
The laptop shows them in the window **and** as normal desktop pop-ups while the window is closed, with icon, picture and
actions, marked with the app's name and the phone's. While the laptop is locked, pop-ups show the app name only.
Apps muted on the phone stay silent here. Nothing is written to disk or logs.

**Phone at a glance.** Phone battery, charging state, network and connection are visible from the laptop without opening the
window: a tray item with the percentage and a menu (open, ring phone, send clipboard), and `tandemd bar --json`
for a status bar. Desktop alerts: phone battery low (20%), phone full, phone disconnected for 10 min (off by default).

**Messages.** SMS threads with contact names and photos, history on demand, send from the laptop, sent and failed state.
**Calls.** Incoming, ongoing and missed, with name and number: answer, decline, mute ringer, hang up, and call back from
the laptop. The audio stays on the phone, and the UI says so.
**Photos.** The most recent 200 as a grid, open full size, save, copy, drag out. Fetched when looked at, never bulk-copied.
**Clipboard.** Laptop to phone: on copy when auto-sync is on, or by a button. Phone to laptop: Android allows clipboard reads only
while Tandem is open, so also offer the share sheet and a Quick Settings tile. Skip clips flagged sensitive and password-manager hints. Text and images.
**Files and links.** Drop on the desktop window or `tandemd send <file>`; Android share sheet "Send to laptop". Progress, cancel, resume.
Saved to `~/Downloads/Tandem` and `Download/Tandem`, names cleaned, never overwriting and never opened automatically.
**Media.** Now playing with artwork, play/pause, skip, seek, both directions: phone media on the laptop, laptop media (MPRIS) on the phone.
**Controls.** From the laptop: ring, volume, Do Not Disturb. From the phone: lock the laptop, volume, media. Never unlock.

**Desktop layout.** Phone becomes its own tab beside Home, in the prototype's language: the phone's dot display on the left, and
Notifications, Messages, Calls, Photos as pill-switched panels on the right, with a now-playing card and quick controls
under the display. Keys 1-6. Home keeps the two displays side by side with the three newest notifications under the phone.
**Phone layout.** The five tabs stay. Home gains one row of quick actions under the tiles (send clipboard, send file, lock laptop) and a
laptop now-playing card when something plays, all as tiles that can be moved or hidden. Sharing switches live in Look, "Connection".

Demo mode covers all of it with invented people and pictures drawn in code.
