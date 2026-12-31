# Changelog

## 0.3.0-rc.1 Cadence, a candidate (unreleased)

Tandem pairs a Linux laptop with an Android phone over Tailscale. Scan the QR code on the laptop to connect.

This is the first public version. It holds what was planned as 0.1, 0.1.1 and 0.2, which were [never published by themselves](docs/decisions/10-first-release-is-0.3.md).

### Linux servers

- Enroll and link devices in `tandemd setup`, check the VPN listener with `tandemd doctor`, and print a wide QR with `tandemd pair --ascii`.
- Run `tandemd run --headless` without a desktop, or build without the desktop dependencies. Set approval routing and agent access from SSH.
- Wait for tmux to register a new session before telling the phone it is open.
- Handle a file receipt that arrives before the offer acknowledgement, including empty files. Android now checks that the download was published before reporting success.

### Between devices

- Show locked tabs with permission instructions in Connect. The open view updates when Android grants or withdraws access. Photos identifies a limited selection.
- Invite a messages-only phone from Connect or with `tandemd pair --network-only`. Link each pair of peers at the host. Existing devices also need explicit links after upgrading.
- Open Connect for notifications, SMS, calls, photos, messages and files. Pair another PC or join two phones to a [device network](docs/guide/network.md) for live links and notes.
- Clear file rows on a phone change, close the pairing code after adding a second phone and release the browser camera when preview fails.
- Open the conversation beside the terminal shortcut. Send text without changing either clipboard. Tap + for files, pictures and checklists. Messages clear when you disconnect.
- Retry a delayed connection using the saved pairing, however often the network is slow. Only removing the phone on the laptop ends a pairing. If the laptop turns the phone down for another reason, the phone says so instead of “offline”, keeps trying, and Stay connected stays on.

### On the phone

- Keep Android notifications when Linux popups close. Clearing them from Connect requires permission on the phone. Preserve completion alerts across repeated agent updates.
- Silence Tandem alerts by default. Make completion, disconnect, Now Bar and touch vibration opt-in. Even with sound enabled, alerts stay silent while the app is visible and can make sound at most once a minute.
- Scan inside a square preview on the pairing screen. Check the phone’s VPN status and open Tailscale from the app.
- Check laptop CPU, memory, temperature and battery. The Day page shows the last six hours, day or week. When you reopen the app, it shows the last readings and their age while it reconnects.
- Follow Claude Code and Codex conversations, reply and check usage limits for each account. Review Claude approval requests and confirm with a fingerprint or screen lock.
- Once the laptop allows terminal access, start a shell, Claude or Codex in a folder. Close the app and tap the running session to pick up where you left off.
- Type `/voice` and press Enter in the Android terminal, or send `/voice` in an agent conversation. Review the transcript before you insert or send it.
- A wide Playing widget shows the cover of the song beside its name, no longer only faintly behind it.
- Choose widgets for Home, rearrange them and undo layout changes. While editing, a short hold picks any widget up, one corner resizes it, and every size it can have is a tap away. A new widget is selected and brought into view.

### On the laptop

- The menu stands at the side, by name, with your phone and laptop as headings. Notifications, texts, calls and photos are one click away, and the phone's controls stay beside them. Half a screen gets the same menu in icons. Small windows keep the bar at the bottom.
- Your phone comes first on Home, in the bright display, with the laptop beside it. In a narrow window they stand below each other. An agent that waits for you is above both.
- Day shows the last hours or week of your phone too: battery, memory, storage and temperature. The laptop's readings and agents are one click away.
- Drag a widget to move it, pull its corner to make it wide or tall, or drag a new one in from the row above.
- Messages is one conversation, as on the phone: texts and files in the order they came, and one box to write in with one Send. Drop a file anywhere in the window. A dot on the tab says that something arrived. The Phone page no longer repeats those buttons.
- Read phone notifications, reply to messages, check calls, browse photos, control media playback and ring the phone.
- Send files in either direction. Interrupted uploads resume at the last byte the laptop confirmed. A large file may take hours, as long as it keeps moving.
- A long file name keeps its ending, and an empty file can be sent like any other. Dropping a folder points to the button that sends what is in it.
- A file sent to the phone says “Saved on your phone” only when it is. If the phone is full, both sides say so at once. `tandemd send` waits for the answer.
- Check laptop readings and agent activity in the desktop window. The service keeps running when you close it. A slow sensor no longer holds up terminals and messages. Restarting the service leaves nothing behind.
- Install the service and desktop window together with the Debian package. Removing it stops the service.
- Install on Arch with the `PKGBUILD` in `packaging/arch`.
- `desktop/uninstall.sh` also removes the service's unit and Tandem's own Claude hooks. Pairings stay until you delete them.
- Day also shows network and power, for up to 7 days. Readings saved earlier are kept.
- With two phones paired, a ring or a copied text only goes to the phone it was meant for, and Files says which phone a file came from or went to.
- Look says when each phone was last up to date, also after the laptop crashed or lost power.
- See the version on both sides under Look. If they differ, it says which one to update. `tandemd --version` prints the laptop's.

### Privacy and controls

- Status-only sharing hides session titles, commands and approval requests. Handle approvals on the laptop in this mode.
- Clipboard sharing requires opt-in. The phone previews multiline terminal pastes and strips control characters except tabs and line breaks.
- The laptop keeps up to a week of its own and your phone's readings. Removing the phone deletes the phone's. It excludes commands and session titles from the history file.
- The desktop targets replies to the selected phone. Forgetting a phone clears its shared state on the laptop. Forgetting the laptop clears pending messages on the phone.

### Requirements

Linux and Android 12 or later on 64-bit ARM. See the [roadmap](ROADMAP.md) for outstanding device tests and the [dev log](docs/DEVLOG.md) for implementation details.
