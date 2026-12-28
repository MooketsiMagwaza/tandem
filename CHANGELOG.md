# Changelog

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

Each version has a name as well as a number. [Versions](docs/VERSIONS.md) explains both, and the [dev log](docs/DEVLOG.md) tells how it was made.

## 0.1.0 Axle, not published yet

The first release: the part everything else turns on.

### Added
- Laptop readings on the phone and the desktop, on a dot display that moves under a finger.
- Claude Code and Codex sessions: state, command, conversation and replies. Claude's requests can be approved with a hold and a fingerprint or screen lock.
- The phone on the laptop: notifications, messages, calls, photos, music, files and finding it.
- Pairing by QR code, over Tailscale only. A terminal that each phone has to be allowed to open.
- Terminal sessions that go on after the app is closed. Start Claude, Codex or a shell in a folder, see what is still running, and go back to it.
- Speak to an agent or into the terminal. You read and change the words before they are used.
- A Debian package.
- Swipe between pages on the phone. The bar at the bottom follows the finger.
- A widget gallery on both devices, with undo and reset. Files, clipboard and locking the laptop are widgets too.
- Claude and Codex as two cards with their own marks, both windows, reset times, and each account by itself.
- Day shows CPU, memory, temperature or battery over 6 hours, a day or a week, with every agent that worked.
- Filters for agents, and the tool's name on every one.
- The last numbers seen are on screen at once when the phone app opens, with how old they are.
- An interrupted file goes on from where the laptop says it was.

### Good to know
- The laptop side is Linux only. The phone needs Android 12 or newer, and a 64-bit ARM chip.
- An earlier build was tried on one real phone, a Galaxy S23. [What is not proven yet](ROADMAP.md) has an empty box on the roadmap.

### Security
- With sharing set to status only, a phone does not see titles or requests either. Requests are answered on the laptop.
- With two phones connected, the desktop shows one of them until it leaves, and a reply never goes to the other.
- Forgetting a phone clears what it last said from the laptop. Forgetting the laptop clears unsent messages from the phone.
- Titles and commands are never written to the history file, and readings older than a week leave the disk.
- Text of more than one line is shown in full before it is pasted into the terminal. Control characters other than tabs are dropped.
- Copied text goes to the phone only if you turn that on.
- Email addresses in usage records are dropped where they are read.
