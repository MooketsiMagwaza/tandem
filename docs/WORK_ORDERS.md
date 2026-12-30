# Axle work orders

These are local checks for the first public build. A completed build alone does not close a device test. [Contributing](../CONTRIBUTING.md) says how an order becomes a change.

| ID | Work | Acceptance check | Status |
|---|---|---|---|
| 01 | Recover a saved pairing | Reopen on the Galaxy, retry a delayed handshake and confirm that a removed phone stays blocked | Late handshake and removal pass a controlled test against the real service. On the Galaxy: [#31](https://github.com/MooketsiMagwaza/tandem/issues/31) |
| 02 | Keep two terminal sessions | Run the service suite with tmux installed and an isolated configuration | 53 service tests passed, including all five terminal tests |
| 03 | Voice in the app | Try `/voice` with Codex and Claude, check visible microphone feedback, edit the transcript and cancel without sending. Check that btop and ordinary shell input still work | Android unit test passed. Live speech: [#32](https://github.com/MooketsiMagwaza/tandem/issues/32) |
| 04 | Phone and laptop conversation | Send text both ways. Attach files and photos from +, try a checklist and confirm that disconnecting clears private text. Keep SMS separate | Two-way WebSocket, browser send, checklist and 12 desktop layouts passed. Two real devices: [#33](https://github.com/MooketsiMagwaza/tandem/issues/33) |
| 05 | First visit | Find the logo, demo and install instructions without scrolling. Follow the setup guide on a clean machine | GitHub follows the README on a clean Ubuntu 24.04 and builds the package on a clean Arch, then removes both, whenever something about installing changes and once a week. Pairing a real phone there is still open: [#19](https://github.com/MooketsiMagwaza/tandem/issues/19) |
| 06 | Downloads | Build and verify the signed ARM64 and universal APKs, Debian package and checksums. Test the candidate-to-final update | Package passed on a clean Debian 13, see below, and GitHub installs and removes it on every push. Release key: [#15](https://github.com/MooketsiMagwaza/tandem/issues/15). Linux and Android only |
| 07 | Git and documentation review | Review commit subjects, release order, changelog, dev log and contribution instructions. Check both branches before publication | Independent review complete. Original dates are in the local backup |
| 08 | Product page | Review a standalone product page with the demo, supported devices and install links | Now an [Astro site](../site). GitHub publishes it from `main`: [#34](https://github.com/MooketsiMagwaza/tandem/issues/34) |
| 09 | Device checks | Reopen a session, interrupt a large transfer in each direction and measure frame rates on the Galaxy | Waits for the phone: [#17](https://github.com/MooketsiMagwaza/tandem/issues/17), [#18](https://github.com/MooketsiMagwaza/tandem/issues/18) |
| 10 | First push | Confirm the GitHub destination, pass CI, enable private reporting and open milestones and issues | Done on 29 December. Private reporting is on. Milestones and issues are open |

## Independent review

The reviewer found no downloadable build on the repository’s front page. CI only uploaded screenshots. The Android build can fall back to a debug key and the release guide needs to distinguish that build from a public download. The edited dates and vague commit subjects stood out. The reviewer also wanted a record of the candidate, device and results for manual checks.

See [Testing](TESTING.md), [Releasing](RELEASING.md) and the [roadmap](../ROADMAP.md).


## Local verification

The Android unit suite passed 58 tests and skipped three optional video captures. Lint and the release build passed. The desktop passed 38 tests. Its Files page passed twelve layout checks. The service passed 53 tests. The video passed its TypeScript check.

The earlier pairing update was installed on a Galaxy with the development signing key. The new conversation and voice controls require a fresh device test before release.


## Additional requests

| ID | Request | How to verify |
|---|---|---|
| 11 | Windows installer | The service reads Linux process data and uses D-Bus, GTK and WebKitGTK. Port those parts and test Windows before offering an MSI. |
| 12 | GitHub issues | Done. Every open order has an issue, linked above. The outcome of a test is written in the issue and here. |
| 13 | Terminal input | Try btop, Codex and Claude on the paired laptop. Cancel dictation before sending. Ensure no audio or transcript lands in logs. |
| 14 | Project page | Check the demo and setup link on desktop and mobile. Replace the build button with verified downloads after publication. |
| 16 | Website | An Astro landing page, the real window with three tasks, and two browsers that pair by QR code. Nine checks pass in Chromium on every push. A real phone and camera: [#38](https://github.com/MooketsiMagwaza/tandem/issues/38). Hosting: [#34](https://github.com/MooketsiMagwaza/tandem/issues/34) |
| 15 | Films that are easier to follow | A viewer could not tell whether to look at the words or the screen. Light one thing, dim the rest and put the words beside it. Stop either film anywhere and the subject is clear at a glance. |


## Local artifacts

Both Linux binaries compiled in release mode. The 0.1.0 amd64 package built offline in a Debian container. Its two executables resolved all linked libraries, the service opened its help screen and the user unit points to the packaged service. 

On 29 December the package from `aae9f14` was installed on a fresh Debian 13 machine, without the recommended packages. The service started, a stand-in phone paired over loopback and was let in, and after `tandemd forget` it was refused. The window opened on a virtual screen and stayed open. The service came back after a restart, and its log held no token. A real phone over Tailscale was not part of this.

Removing the package took its files away but left the service running until the next login, and its link in `~/.config/systemd/user` stayed. Since [#20](https://github.com/MooketsiMagwaza/tandem/issues/20) the package stops the service first, and GitHub checks that on every push. The link stays, because a package can't change a home folder. Pairings and readings in `~/.local/state/tandem` stay on purpose.

The ARM64 APK passed signature verification with the development certificate. The checksums in `dist/SHA256SUMS` cover the local APK and Debian package. The public signing key and GitHub jobs still need verification. Update the laptop service, desktop and phone together to try device messages.
