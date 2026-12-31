<p align="center"><img src="desktop/src-tauri/icons/tandem.svg" width="112" alt="The Tandem mark: dots on orange"></p>
<h1 align="center">Tandem</h1>
<p align="center"><b>Review coding agent requests from your phone.</b><br>
Check Claude Code and Codex from Android. Answer calls and send files from your Linux desktop.</p>
<p align="center">
  <img src="https://img.shields.io/badge/version-0.3.0--rc.1_Cadence-ff4b2b?style=flat-square&labelColor=12100e" alt="Version 0.3.0-rc.1 Cadence">
  <img src="https://img.shields.io/badge/laptop-Linux-f5efe7?style=flat-square&labelColor=12100e" alt="Linux on the laptop">
  <img src="https://img.shields.io/badge/phone-Android_12+-f5efe7?style=flat-square&labelColor=12100e" alt="Android 12 or newer on the phone">
  <a href="LICENSE"><img src="https://img.shields.io/badge/licence-MIT-f5efe7?style=flat-square&labelColor=12100e" alt="MIT licence"></a>
</p>

<p align="center"><a href="#install"><b>Build and install Tandem</b></a> · <a href="docs/WORK_ORDERS.md">Release checks</a></p>

<p align="center"><a href="docs/images/readme.mp4"><img src="docs/images/reveal.webp" width="100%" alt="The name Tandem comes apart into dots that fly into a phone. Tiles are swapped, stretched and pulled up on its home screen. An agent is approved, its orb becomes a chart, the colours change, and the phone stretches into a laptop"></a></p>
<p align="center"><sub><a href="docs/images/readme.mp4">Watch the demo with sound (MP4, 34 seconds, 23 MB)</a> · <a href="docs/DEMO_VIDEO.md">How it was made</a></sub></p>

<p align="center">
  <a href="#answer-your-agents">What it does</a> ·
  <a href="docs/ARCHITECTURE.md">Architecture</a> ·
  <a href="docs/SECURITY.md">Security</a> ·
  <a href="ROADMAP.md">Roadmap</a> ·
  <a href="CHANGELOG.md">Changelog</a> ·
  <a href="docs/DEVLOG.md">Dev log</a>
</p>

I leave coding agents running on my laptop and walk away. Then one stops to ask if it may run a command, and waits until I am back.
With Tandem the question comes to my phone. I read the command, hold to approve it, and the agent goes on.

That needed a link between the two machines, and a link goes both ways. So the phone also shows how the laptop is doing, and the laptop shows the phone's messages, calls and music.

No account, no server of mine, no cloud push. Both devices meet on your own [Tailscale](https://tailscale.com) network.

**[Try it in your browser](https://mooketsimagwaza.github.io/tandem/)**: use the laptop window, or connect your own laptop and phone.

**See it in a minute** from this folder, without a phone or an install. With Node.js 22.15 or newer:

```sh
node desktop/tools/mock-server.mjs     # then open http://127.0.0.1:8788/?demo
```

In the phone app, choose **Try the demo** on the first screen.

## Answer your agents

<img align="right" src="docs/images/phone-agents.png" width="250" alt="Plan usage and sessions on the phone">

- **Say yes or no from anywhere.** You see the exact command Claude wants to run. Hold for a moment, confirm with a fingerprint or your screen lock, and it runs. Or deny it.
- **See who is working.** Your recent Claude Code and Codex sessions: what each is doing, for how long, and the whole conversation.
- **Write back.** To Claude in tmux, or to Codex, once you have turned replies on.
- **Know what is left.** How much of both plans is used, over five hours and over the week, and when each starts again.

<br clear="both">

Open the speech bubble next to **>_** to send a message to your laptop. Tap **+** for a photo, a file or a checklist. The conversation lasts until you disconnect.

Type `/voice` and press Enter in a Tandem terminal to dictate on Android. Check the transcript, then insert it or send it. This uses your phone’s speech recognizer. Audio stays out of the terminal connection.

## Keep an eye on the laptop

<img align="right" src="docs/images/phone-day.png" width="250" alt="CPU over 24 hours as dots, with memory, temperature and battery beside it">

- **Is it still running?** Battery, processor, memory, temperature, network and disk, live, on a dot display you can push around with a finger.
- **What is making it hot?** Everything that runs, by processor or by memory.
- **What did it do all day?** The last 6 hours, day or week, with a line for every agent that was at work.
- **Get in.** Start Claude, Codex or a shell on the laptop from the phone. Close the app, come back later, and it is still going. You allow each phone once, on the laptop itself.

<br clear="both">

## Use the phone from the laptop

![The laptop window: the phone's battery and readings first, the laptop beside it](docs/images/desktop-home.png)

- **See how it is doing.** Battery, memory, storage and temperature, now and over the last week.
- **Answer without picking it up.** Notifications, messages and calls.
- **Move things across.** Files both ways, with speed and time left. The clipboard too, by itself only if you turn that on.
- **Control it.** Music, volume, photos, and find my phone.

## Connect PCs and phones

Open **Connect** for notifications, SMS, calls, photos, messages and files. Choose **Devices** to send a link or message to another Linux PC or Android phone. Invite a PC or phone with a one-time code. Choose **Messages only** for restricted phone access. Under **Device access**, link the devices that should see each other. Use `tandemd setup` over SSH for the same choices. A [headless server](docs/guide/headless.md) can host the network. [Set up device links](docs/guide/network.md).

| Connect on Linux | Devices on Android |
|---|---|
| <img src="docs/images/desktop-devices.png" width="700" alt="Choosing a phone or PC in Connect"> | <img src="docs/images/phone-devices.png" width="210" alt="Sending a link from one phone to another"> |

<details>
<summary>See enrollment, device access and Android permissions</summary>

| Choose which devices can exchange messages | Enroll a phone |
|---|---|
| <img src="docs/images/desktop-access.png" width="700" alt="Host settings linking a Pixel to a Galaxy phone"> | <img src="docs/images/phone-pairing.png" width="210" alt="Android enrollment with VPN status and Scan QR button"> |

When a tab is locked, open it to see which [permission or sharing setting](docs/guide/share.md) is missing.

<img src="docs/images/desktop-permissions.png" width="700" alt="The SMS tab shows where to allow access in Android settings">

</details>

<details>
<summary>See SMS, calls and file transfers</summary>

| SMS on Linux | Phone calls on Linux | Messages on Android |
|---|---|---|
| ![SMS conversation](docs/images/desktop-sms.png) | ![Call history and phone controls](docs/images/desktop-calls.png) | <img src="docs/images/phone-files.png" width="180" alt="Messages with device, SMS and call shortcuts"> |

</details>

## Set it out your way

| Phone | Moving widgets | Laptop |
|---|---|---|
| <img src="docs/images/phone-home.png" width="210" alt="Home on the phone"> | <img src="docs/images/phone-widgets.png" width="210" alt="Editing Home: a widget with its corner, and its sizes below"> | <img src="docs/images/desktop-phone.png" width="520" alt="Connect with music, volume and notifications"><br><br><img src="docs/images/desktop-day.png" width="520" alt="The phone's battery over 24 hours, on the laptop"> |

Widgets to add, move and resize, six colours, three dot shapes, and motion from still to lively. Every picture shows the built-in demo. Nothing in them is real data.

## How it fits together

```mermaid
flowchart LR
  subgraph Laptop
    D[Desktop app<br>Tauri, plain HTML and JS] <-->|WebSocket on loopback| S[tandemd<br>Rust service or headless server]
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

## Install

**Linux server over SSH** · [Install Tandem Headless](docs/guide/headless.md) for pairing, approvals, file transfers and terminals without a desktop. Build the service with `--no-default-features` or run the regular binary with `tandemd run --headless`.

The first public build is in testing. To try it now, build both apps from source. You need Linux with systemd, stable Rust, the development packages of GTK 3 and
WebKitGTK 4.1, and Tailscale on both devices.

**Arch and what is based on it.** Get [`PKGBUILD`](packaging/arch/PKGBUILD) and [`tandem.install`](packaging/arch/tandem.install) into an empty folder and run `makepkg -si` there. Then start the service with
`systemctl --user enable --now tandemd`.

**Ubuntu 24.04.** First what the build needs, with Rust from [rustup.rs](https://rustup.rs):

```sh
sudo apt install git curl build-essential pkg-config libssl-dev libgtk-3-dev libwebkit2gtk-4.1-dev librsvg2-dev libayatana-appindicator3-dev tmux
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y
. ~/.cargo/env
```

Then the laptop's two programs:

```sh
git clone https://github.com/MooketsiMagwaza/tandem.git
cd tandem
(cd core && cargo build --release --locked)
(cd desktop/src-tauri && cargo build --release --locked)
desktop/install.sh                       # both programs, into ~/.local/bin

mkdir -p ~/.config/systemd/user
~/.local/bin/tandemd service print > ~/.config/systemd/user/tandemd.service
systemctl --user enable --now tandemd
```

**The phone** needs Android 12 or newer. Building its app needs JDK 21 and the Android SDK with platform 37.2 and build tools 37.0.0, with `ANDROID_HOME` set to where the SDK is. It is built for 64-bit ARM phones. Add
`-Puniversal` for the emulator.

```sh
(cd android && ./gradlew :app:assembleRelease)
```

Install `android/app/build/outputs/apk/release/app-release.apk` on the phone and scan the code from **Look → Phone → Pair a phone**. An app you build yourself is signed
with your own debug key, so moving to a published one later means installing it afresh. On Debian and Ubuntu, `packaging/deb.sh` packs what you built.

To remove a build of your own, run `desktop/uninstall.sh`. It stops the service and takes its unit and Tandem's hooks along. Before removing a package, run `tandemd hooks remove` and
`systemctl --user disable tandemd` yourself: a package can't change the settings in your home folder. Pairings and readings stay in `~/.local/state/tandem`, and the window's own settings in `~/.local/share/dev.tandem.desktop`, until you delete them.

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
| [`site/`](site) | The website | Astro |
| [`tools/lab/`](tools/lab) | Private VM test network with three Linux guests and up to two Android emulators | QEMU/KVM, WireGuard, Wireshark |

## Known limitations

- Linux only on the laptop side. The service reads `/proc` and D-Bus, and the window uses GTK's libraries, so neither builds for Windows or macOS yet.
- Android does not let an app read the phone's total CPU load, so the phone shows battery, memory, storage and temperature.
- A Claude session in a plain terminal window can be read but not written to. Start it from the phone, or inside tmux, to reply.
- The six most recent Codex sessions are listed, not all of them.
- Exact plan percentages for Claude come from [Omarchy](https://omarchy.org)'s usage records or Claude's status line. Without either you see token counts.
- Physical phone testing has covered a Galaxy S23. The [VM suite](tools/lab/README.md) also checks two Android 16 emulators on separate VPN gateways.

## Contributing

Report bugs and suggest features in the Issues tab. For pull requests, see [Contributing](CONTRIBUTING.md). Report vulnerabilities [privately](SECURITY.md).

## Licence

[MIT](LICENSE). Fonts, libraries and marks that belong to others are listed in [THIRD_PARTY.md](THIRD_PARTY.md).
Tandem is not made by, or connected to, Anthropic, OpenAI or Tailscale.
