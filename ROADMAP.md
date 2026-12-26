# Roadmap

Ticked means built, and covered by the automatic checks where they can reach. What still has to be tried on real devices has a box of its own.

## 0.1 Axle

The first release. [How versions are named](docs/VERSIONS.md).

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
- [ ] CI seen green on GitHub

## 0.2 Bell

A bell tells the other side something.

- [ ] A receipt when the other side has really saved a file

## Next, in no order

- [ ] Choose which laptop, when there are two
- [ ] Choose which phone gets a file, when there are two
- [ ] Network and power over time
- [ ] An Arch package
- [ ] Other languages. All text is still inside the code

## 1.0

- [ ] Pairing and the protocol have been stable for two releases
- [ ] A real phone and laptop in daily use for a month, always finding each other again without pairing anew

## Later

- [ ] Windows and macOS: other sources of readings for the service, and a window that does not lean on GTK for its connection and files
- [ ] Tablets and foldables, with two pages side by side
- [ ] Wear OS: approve from the wrist
- [ ] More tools than Claude and Codex, behind one small interface
- [ ] Start a new agent session from the phone

## Not planned

- A relay or an account. See [decision 2](docs/decisions/02-tailscale-only.md).
- Reading what is on the other device's screen.
