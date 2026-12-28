# Roadmap

Ticked means built, and covered by the automatic checks where they can reach. What still has to be tried on real devices has a box of its own.

## When

Dates are targets for one person with a few evenings a week. If one slips, the milestone moves and the [dev log](docs/DEVLOG.md) says why.

| Target | Milestone | It is done when |
|---|---|---|
| 3 January 2027 | First push | Every check is green on GitHub |
| 10 January | 0.1.0-rc.1 | A build signed with the real key runs on a Galaxy S23 |
| 24 January | **0.1 Axle** | The boxes below are ticked, and anyone can download it |
| 7 February | 0.1.1 | The small faults listed below are gone, and pairing survives the update |
| 28 February | **0.2 Bell** | "Saved" appears only once the other side has saved the file |
| 28 March | **0.3 Cadence** | Network and power have a history, and nothing is slower than in 0.1 |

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

## 0.1.1

Only fixes, all found by reading the code again.

- [ ] Uninstalling also removes the service's unit and Tandem's own hooks
- [ ] A long file name keeps its ending
- [ ] A transfer may take longer than an hour, as long as it moves
- [ ] An empty file is treated the same in every direction

## 0.2 Bell

A bell tells the other side something.

- [ ] A receipt when the other side has really saved a file, and a reason when it has not
- [ ] The version of both sides on screen, with a note when they differ
- [ ] The window-size check runs on GitHub too

## 0.3 Cadence

Cadence is how steadily you pedal.

- [ ] Network and power over time
- [ ] Frame rates measured again and compared with 0.1
- [ ] An Arch package

## 0.4 Drivetrain, no date yet

- [ ] Choose which laptop, when there are two
- [ ] Choose which phone gets a file, when there are two

## Some day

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
