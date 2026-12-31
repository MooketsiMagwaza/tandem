# Roadmap

Ticked means built, and covered by the automatic checks where they can reach. What still has to be tried on real devices has a box of its own.

## When

Dates are targets for one person with a few evenings a week. If one slips, the milestone moves and the [dev log](docs/DEVLOG.md) says why.

| Target | Milestone | It is done when |
|---|---|---|
| 10 January 2027 | 0.3.0-rc.1 | A build signed with the real key runs on a Galaxy S23 |
| 24 January | **0.3 Cadence** | The boxes below are ticked, and anyone can download it. It holds what was planned as 0.1, 0.1.1 and 0.2 |
| 11 April | **0.4 Drivetrain** | A text or link sent while the other device is off arrives later, once |
| 2 May | **0.5 Eyelet** | A video survives a cut, a restart and a closed window |
| 23 May | **0.6 Fork** | A list changed on two phones without a connection ends up the same on both |
| 6 June | **0.7 Gear** | The protocol is frozen, and every update keeps its data |
| 11 July | **1.0** | A month of daily use without pairing again |

## 0.1 Axle

Published as part of 0.3, which is [the first release](docs/decisions/10-first-release-is-0.3.md). [How versions are named](docs/VERSIONS.md).

**See the laptop**
- [x] Battery, CPU, memory, temperature, network, disk, running programs
- [x] Four readings over 6 hours, a day or a week
- [x] Last numbers on screen at once after a cold start, with their age
- [x] Home screen widgets, quick settings tile, alerts

**Agents**
- [x] Claude Code and Codex: state, command, memory, context, conversation
- [x] Approve with a hold and a fingerprint or screen lock
- [x] Reply where the session can be reached
- [x] Plan usage for both, with reset times and more than one account

**Phone link**
- [x] Notifications, with reply, actions and dismissing
- [x] Messages, calls, photos, music, volume, do not disturb, ring
- [x] Files both ways, resuming after a cut
- [ ] Files between a real phone and laptop over a slow network, tried by hand
- [x] Terminal, allowed per phone on the laptop
- [x] Several terminal sessions that go on after the app is closed, with Claude or Codex started by one tap
- [x] Speaking instead of typing, in the terminal and to an agent
- [ ] Speaking and coming back to a session, tried by hand on the S23

**Feel**
- [x] Swipe between pages, one widget of each kind, a gallery, undo
- [x] Every waiting, empty and offline state says what is going on
- [x] Usable from a narrow strip to a full screen
- [ ] Measured frame rates on the S23, in the changelog

**Shipping**
- [x] Debian package
- [ ] Installed, paired and removed again on a clean machine
- [x] One version for all three parts, checked by a test
- [ ] A signing key and the first public download
- [x] CI seen green on GitHub

## 0.1.1

Only fixes, all found by reading the code again. Part of 0.3.

- [x] Uninstalling also removes the service's unit and Tandem's own hooks
- [x] A long file name keeps its ending
- [x] A transfer may take longer than an hour, as long as it moves
- [x] An empty file is treated the same in every direction

## 0.2 Bell

A bell tells the other side something. Part of 0.3.

- [x] A receipt when the other side has really saved a file, and a reason when it has not
- [x] The version of both sides on screen, with a note when they differ
- [x] The window-size check runs on GitHub too

## 0.3 Cadence

One Linux host can connect multiple PCs and phones.

- [x] One Connect panel for notifications, SMS, calls, photos, messages and devices
- [x] Live PC-to-PC and phone-to-phone notes and links through a shared host
- [ ] Verify the [device network](docs/guide/network.md) across two physical phones and two PCs on Tailscale

- [x] Everything sent names the phone it is for, and everything received says where it came from
- [x] When each phone was last up to date
- [x] Old and new versions tried against each other

## 0.4 Drivetrain: the Line

The part that carries what you put in. One list of everything you sent between your own devices.

- [ ] Text and links, sent on one device and there on the others
- [ ] Waiting, sent, delivered, saved or failed, for each device
- [ ] What is sent while a device is away waits, and arrives once
- [x] [Privacy design approved](docs/decisions/09-the-line.md)
- [ ] Keep memory-only messaging as the default. Require opt-in for history and queues
- [ ] Search, delete everywhere and apply per-device retention settings, initially 7 days after opt-in
- [ ] Encrypt history on Android and offer encrypted storage on Linux, including headless servers
- [ ] Copied text joins only when you send it yourself, because it can be a password

End-to-end encryption is a separate future milestone. The host can read relayed messages.

## 0.5 Eyelet: photos, videos and files

- [ ] All of them in the Line, in place of the Files page
- [ ] Transfers belong to the service, so closing the window does not stop them
- [ ] The size is shown before mobile data is used

## 0.6 Fork: to-do lists

- [ ] Lists on the laptop and both phones, usable without a connection
- [ ] Import and export as text and Markdown
- [ ] Turn a part of an agent's answer into a to-do, go back to its session, or send a to-do to an agent

## 0.7 Gear: hold still

- [ ] No new features. Updates, screen readers, keyboard and translations
- [x] Network and power over time
- [x] An Arch package

## 1.0

- [ ] Pairing and the protocol have been stable for two releases
- [ ] A real phone and laptop in daily use for a month, always finding each other again without pairing anew
- [ ] Ready for Android's developer verification

## After 1.0

- [ ] Voice notes, link cards with a picture, and video that plays while it arrives
- [ ] More than one laptop

## Later

- [ ] Windows and macOS: other sources of readings for the service, and a window that does not lean on GTK for its connection and files
- [ ] Tablets and foldables, with two pages side by side
- [ ] Wear OS: approve from the wrist
- [ ] More tools than Claude and Codex, behind one small interface
- [ ] Start a new agent session from the phone

## Not planned

- A calendar, or signing in to Google. The phone already has good apps for both.
- Sharing with other people. Pairing gives a device power over the laptop, so it is only for your own.
- A relay or an account. See [decision 2](docs/decisions/02-tailscale-only.md).
- Reading what is on the other device's screen.
