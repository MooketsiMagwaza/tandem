<p align="center"><img src="desktop/src-tauri/icons/tandem.svg" width="112" alt="The Tandem mark: dots on orange"></p>
<h1 align="center">Tandem</h1>
<p align="center"><b>Your laptop and your phone, each able to see the other.</b><br>
Follow your coding agents from Android. Bring your phone to your Linux desktop.</p>
<p align="center">
  <img src="https://img.shields.io/badge/version-0.1.0_Axle-ff4b2b?style=flat-square&labelColor=12100e" alt="Version 0.1.0 Axle">
  <img src="https://img.shields.io/badge/laptop-Linux-f5efe7?style=flat-square&labelColor=12100e" alt="Linux on the laptop">
  <img src="https://img.shields.io/badge/phone-Android_12+-f5efe7?style=flat-square&labelColor=12100e" alt="Android 12 or newer on the phone">
  <a href="LICENSE"><img src="https://img.shields.io/badge/licence-MIT-f5efe7?style=flat-square&labelColor=12100e" alt="MIT licence"></a>
</p>

<p align="center"><img src="docs/images/reveal.webp" width="100%" alt="The name Tandem comes apart into dots that become a phone's battery display. An agent is approved, its orb becomes a chart, the colours change, and the phone stretches into a laptop"></p>
<p align="center"><sub>Filmed from the real apps in their demo, one frame at a time. <a href="docs/DEMO_VIDEO.md">How it was made</a></sub></p>

<p align="center">
  <a href="#try-it">Try it</a> ·
  <a href="#install">Install</a> ·
  <a href="docs/ARCHITECTURE.md">Architecture</a> ·
  <a href="docs/SECURITY.md">Security</a> ·
  <a href="ROADMAP.md">Roadmap</a> ·
  <a href="CHANGELOG.md">Changelog</a> ·
  <a href="docs/DEVLOG.md">Dev log</a>
</p>

I leave coding agents running on my laptop and walk away. Tandem started as a way to see from my phone whether they were
still working, and to answer when one asked for permission. It grew into a link between the two machines that goes both ways.

There is no account, no server of mine and no cloud push. Both devices meet on your own [Tailscale](https://tailscale.com) network, encrypted between the two.

## What it does

| On the phone | On the laptop |
|---|---|
| <img src="docs/images/phone-home.png" width="250" alt="Home on the phone"> | <img src="docs/images/desktop-phone.png" width="620" alt="The phone on the laptop: battery, music, volume and notifications"> |

- **See the laptop while you are out.** Battery, CPU, memory, temperature, network and disk on a dot-matrix display you can push around with a finger.
- **Watch your agents.** Your recent Claude Code and Codex sessions: what each is doing, the command it runs, and the conversation.
- **Answer them.** Hold to approve what Claude wants to run, then confirm with a fingerprint or your screen lock. Reply to Claude in tmux, or to Codex.
- **Know how much of your plans is used.** Claude and Codex side by side: five hours, the week, and when each starts again.
- **Look back.** Battery, CPU, memory or temperature over 6 hours, a day or a week, with a line for every agent that was at work.
- **Use the phone from the laptop.** Notifications you can answer and dismiss, messages, calls, music, volume, photos, find my phone.
- **Move things across.** Files both ways with speed and time left, and the clipboard, by itself only if you turn that on.
- **Open a real terminal** on the laptop from the phone, once you allow that phone on the laptop itself.
- **Make it yours.** Widgets to add, move and resize, six colours, three dot shapes, and motion from still to lively.

| Day | Agents | Widgets |
|---|---|---|
| ![CPU over 24 hours as dots, with memory, temperature and battery beside it](docs/images/phone-day.png) | ![Plan usage and sessions on the phone](docs/images/phone-agents.png) | ![The widget gallery](docs/images/phone-widgets.png) |

![The laptop window: its own battery on the left, the phone's on the right](docs/images/desktop-home.png)

Every picture shows the built-in demo. Nothing in them is real data.

## How it fits together

```mermaid
flowchart LR
  subgraph Laptop
    D[Desktop app<br>Tauri, plain HTML and JS] <-->|WebSocket on loopback| S[tandemd<br>Rust service]
    C[Claude Code] -->|hooks, transcripts| S
    X[Codex] <-->|session files, queue| S
    P["/proc, /sys, D-Bus"] --> S
  end
  subgraph Phone
    A[Android app<br>Kotlin, Compose]
  end
  S <-->|WebSocket and HTTP over Tailscale| A
```

`tandemd` does the work and keeps running with the window closed. The desktop app and the phone are both ordinary clients of it
and speak [one small protocol](protocol/PROTOCOL.md). [Architecture](docs/ARCHITECTURE.md) has the details.

## Try it

The demo runs in a browser. It needs Node.js 22.15 or newer, and no phone, service or account:

```sh
node desktop/tools/mock-server.mjs     # then open http://127.0.0.1:8788/?demo
```

On the phone, choose **Try the demo** on the first screen.

## Install

You need Linux with systemd, stable Rust, the development packages of GTK 3 and WebKitGTK 4.1, and Tailscale on both devices. The phone needs Android 12 or
newer, and building its app needs JDK 21 and the Android SDK with platform 37.2 and build tools 37.0.0. It is built for 64-bit ARM phones. Add `-Puniversal` to the last
line for the emulator.

```sh
(cd core && cargo build --release --locked)
(cd desktop/src-tauri && cargo build --release --locked)
desktop/install.sh                       # both programs, into ~/.local/bin

mkdir -p ~/.config/systemd/user
~/.local/bin/tandemd service print > ~/.config/systemd/user/tandemd.service
systemctl --user enable --now tandemd

(cd android && ./gradlew :app:assembleRelease)
```

Install `android/app/build/outputs/apk/release/app-release.apk` on the phone and scan the code from **Look → Phone → Pair a phone**. An app you build yourself is signed
with your own debug key, so moving to a published one later means installing it afresh. On Debian and Ubuntu, `packaging/deb.sh` packs what you built.

Approving Claude's commands from the phone needs its hooks: `tandemd hooks print` shows them, `tandemd hooks install` adds them and keeps a copy of your settings, and
`tandemd hooks remove` takes them out again. Read [Security](docs/SECURITY.md) first: a paired phone sees a lot.

## The code

| Folder | What | Built with |
|---|---|---|
| [`core/`](core) | The service: readings, agents, pairing, files, terminal | Rust, tokio, axum |
| [`desktop/`](desktop) | The laptop window | Tauri 2, HTML, CSS and JavaScript with no bundler or packages |
| [`android/`](android) | The phone app | Kotlin, Jetpack Compose |
| [`protocol/`](protocol) | What they say to each other | JSON over a WebSocket |
| [`video/`](video) | The film at the top | Remotion, three.js |

## Honest limits

- Linux only on the laptop side. The service reads `/proc` and D-Bus, and the window uses GTK's libraries, so neither builds for Windows or macOS yet.
- Android does not let an app read the phone's total CPU load, so the phone shows battery, memory, storage and temperature.
- A Claude session in a plain terminal window can be read but not written to. Start it inside tmux to reply.
- The six most recent Codex sessions are listed, not all of them.
- Exact plan percentages for Claude come from [Omarchy](https://omarchy.org)'s usage records or Claude's status line. Without either you see token counts.
- Tested on one phone, a Galaxy S23, plus an emulator.

## Licence

[MIT](LICENSE). Fonts, libraries and marks that belong to others are listed in [THIRD_PARTY.md](THIRD_PARTY.md).
Tandem is not made by, or connected to, Anthropic, OpenAI or Tailscale.
