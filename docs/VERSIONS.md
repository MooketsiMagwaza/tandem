# Versions

A tandem is a bicycle for two, so every release is named after something from cycling, in alphabetical order. The number says what changed. The name is easier to remember.

| Number | Name | |
|---|---|---|
| 0.1 | Axle | The part everything turns on. Never published by itself |
| 0.2 | Bell | Files that say they arrived. Never published by itself |
| **0.3** | **Cadence** | Two phones, and nothing to the wrong one. The first release, with Axle and Bell in it |
| 0.4 | Drivetrain | The Line: text and links between your devices |
| 0.5 | Eyelet | Photos, videos and files in the Line |
| 0.6 | Fork | To-do lists |
| 0.7 | Gear | No new features, only made ready for 1.0 |

After that: Hub, Inner tube, Jockey wheel, Kickstand, Lamp, Mudguard, Nut, Outer cable, Pedal, Quick release, Rim, Saddle, Tyre, Upright, Valve, Wheel.

## The number

`major.minor.patch`, as in [Semantic Versioning](https://semver.org).

- **Patch**, 0.1.1: only fixes. It keeps the name.
- **Minor**, 0.2.0: something new. It takes the next name. Before 1.0 this can also break pairing or stored data, and the changelog says so.
- **Major**, 1.0.0: from here on, a new major version means an older phone or laptop can no longer talk to it.
- **Candidates** are `0.2.0-rc.1`, for trying on real devices first.

The phone app, the desktop app and the service always carry the same number, so "are both on 0.2?" is all anyone has to ask. A test fails when they differ.
The protocol counts by itself (`v1`), because it changes far less often.

Android also wants a whole number that only goes up: major × 1000000 + minor × 10000 + patch × 100, plus the candidate's number, or 99 for the
release itself. So 0.3.0-rc.1 is 30001 and 0.3.0 is 30099.

`node tools/version.mjs` says the number and checks every place that carries it. `node tools/version.mjs 0.4.0-rc.1` sets it.

The Arch package keeps the existing `_rc.1` suffix for a candidate and uses `_stable` for the final build. This makes pacman offer the upgrade even when both builds have the same major, minor and patch numbers. Debian uses `~rc.1` for candidates. The apps and release tags use the normal semantic version.

## When it moves

The number moves on `develop` as soon as the first new feature after a release is merged, not on the day of the next release. So a build always says what it is on the way to.
For 0.1 to 0.3 that was not done. [Decision 10](decisions/10-first-release-is-0.3.md) says why the first release is 0.3.
