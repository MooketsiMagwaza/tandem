# Versions

A tandem is a bicycle for two, so every release is named after something from cycling, in alphabetical order. The number says what changed. The name is easier to remember.

| Number | Name | |
|---|---|---|
| **0.1** | **Axle** | The part everything turns on. The first release |
| 0.2 | Bell | Files that say they arrived |
| 0.3 | Cadence | Two phones, and nothing to the wrong one |
| 0.4 | Drivetrain | The Line: text and links between your devices |
| 0.5 | Eyelet | Photos, videos and files in the Line |
| 0.6 | Fork | To-do lists |
| 0.7 | Gear | Calendar |
| 0.8 | Hub | No new features, only made ready for 1.0 |

After that: Inner tube, Jockey wheel, Kickstand, Lamp, Mudguard, Nut, Outer cable, Pedal, Quick release, Rim, Saddle, Tyre, Upright, Valve, Wheel.

## The number

`major.minor.patch`, as in [Semantic Versioning](https://semver.org).

- **Patch**, 0.1.1: only fixes. It keeps the name.
- **Minor**, 0.2.0: something new. It takes the next name. Before 1.0 this can also break pairing or stored data, and the changelog says so.
- **Major**, 1.0.0: from here on, a new major version means an older phone or laptop can no longer talk to it.
- **Candidates** are `0.2.0-rc.1`, for trying on real devices first.

The phone app, the desktop app and the service always carry the same number, so "are both on 0.2?" is all anyone has to ask. A test fails when they differ.
The protocol counts by itself (`v1`), because it changes far less often.

Android also wants a whole number that only goes up: major × 1000000 + minor × 10000 + patch × 100, plus the candidate's number, or 99 for the
release itself. So 0.1.0-rc.1 is 10001 and 0.1.0 is 10099.
