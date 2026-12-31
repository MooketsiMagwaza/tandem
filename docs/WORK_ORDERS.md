# Axle work orders

These are local checks for the first public build. A completed build alone does not close a device test. [Contributing](../CONTRIBUTING.md) says how an order becomes a change.

| ID | Work | Acceptance check | Status |
|---|---|---|---|
| 01 | Recover a saved pairing | Reopen on the Galaxy, retry a delayed handshake and confirm that a removed phone stays blocked | Late handshake and removal pass a controlled test against the real service. On the Galaxy: [#31](https://github.com/MooketsiMagwaza/tandem/issues/31) |
| 02 | Keep two terminal sessions | Run the service suite with tmux installed and an isolated configuration | 53 service tests passed, including all five terminal tests |
| 03 | Voice in the app | Try `/voice` with Codex and Claude, check visible microphone feedback, edit the transcript and cancel without sending. Check that btop and ordinary shell input still work | Android unit test passed. Live speech: [#32](https://github.com/MooketsiMagwaza/tandem/issues/32) |
| 04 | Phone and laptop conversation | Send text both ways. Attach files and photos from +, try a checklist and confirm that disconnecting clears private text. Keep SMS separate | Two-way WebSocket, browser send, checklist and 12 desktop layouts passed. Two real devices: [#33](https://github.com/MooketsiMagwaza/tandem/issues/33) |
| 05 | First visit | Find the logo, demo and install instructions without scrolling. Follow the setup guide on a clean machine | GitHub follows the README on a clean Ubuntu 24.04 and builds the package on a clean Arch, then removes both, whenever something about installing changes and once a week. The [clean install checks](https://github.com/MooketsiMagwaza/tandem/issues/19) passed. A physical phone on a clean install remains a separate check. |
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

## Headless verification, 31 December 2026

Local candidate 0.3.0-rc.1, based on `f34e35a` with the headless changes. The test host runs x86-64 Linux. ADB reported no connected device. No Android version, overnight run, hardware frame rate or camera result is inferred from a browser viewport or a simulated peer. The [test procedure](TESTING.md#server-and-device-checks) separates these runs.

| Issue | Evidence from this pass | Remaining check |
|---|---|---|
| [#15](https://github.com/MooketsiMagwaza/tandem/issues/15) | Both ARM64 and universal APKs were signed locally with the existing key. `apksigner verify --print-certs` reported CN=Tandem on both and SHA-256 matched the GitHub release fingerprint. Both passed `zipalign`. | Verify a separate recoverable, off-machine backup. Keep it somewhere recoverable outside GitHub and this computer. |
| [#17](https://github.com/MooketsiMagwaza/tandem/issues/17) | Added a tested ADB frame timing collector for Home, Swipe, Widget and Day. | Run on the S23 and add the actual figures to the changelog. |
| [#18](https://github.com/MooketsiMagwaza/tandem/issues/18) | `tools/check-server.mjs` paced 64 MiB over loopback each way, closing the upload connection and cancelling the download at 32 MiB. Both resumed and SHA-256 matched. The packaged release reached 3.78 MiB/s to the server and 4.00 MiB/s to the simulated phone. | Repeat between real devices across a slow network. |
| [#19](https://github.com/MooketsiMagwaza/tandem/issues/19) | Both Android variants built from source. The headless guide covers user installation, pairing and what remains after removal. | Clean install with a real phone, including the update and removal steps. |
| [#23](https://github.com/MooketsiMagwaza/tandem/issues/23) | A zero-byte upload lands without a PUT. The VM lab also checks for its desktop completion event. The CLI now accepts a receipt before the offer acknowledgement. Android checks publication of the download before sending a success receipt. | Verify an empty file in the actual phone's Downloads folder. |
| [#29](https://github.com/MooketsiMagwaza/tandem/issues/29) | [Decision 9](decisions/09-the-line.md) approved opt-in history for 0.4. | Test memory-only defaults, consent, encryption, expiry and removal when implemented. Current conversation storage is unchanged. |
| [#31](https://github.com/MooketsiMagwaza/tandem/issues/31) | A delayed hello gets 4408. The saved token worked after restarting the service. A revoked token got 4401. | Overnight disconnect, reconnect and revoke on the Galaxy. Record its Android version. |
| [#32](https://github.com/MooketsiMagwaza/tandem/issues/32) | Robolectric API 35 simulated partial results, microphone level, cancellation, late callbacks, completion and a network error. Shortcut tests cover ordinary input and btop. | Live Claude and Codex dictation, offline and online, edits, cancel and log inspection. |
| [#33](https://github.com/MooketsiMagwaza/tandem/issues/33) | WebSocket conversation tests send text both ways without clipboard operations. Browser tests cover checklist input, attachments and separation on disconnect. | Confirm photo and document arrival and clearing on the real pair. |
| [#34](https://github.com/MooketsiMagwaza/tandem/issues/34) | The hosted homepage, demo and install URLs all returned HTTP 200. The local build opened the install guide and interactive demo in Chromium at 1280 × 720 and Firefox at 390 × 844. | Open the published site and both links on a physical phone. |
| [#38](https://github.com/MooketsiMagwaza/tandem/issues/38) | Chromium 158 and Firefox 162 on this host exchanged codes and sent text both ways. Two Chromium pages paired through a simulated camera. The unreachable-peer test displayed the Wi-Fi explanation. | Pair on a real router with phone cameras, including a second browser, and try separate networks. |

### Automated results

The desktop-enabled service passed 57 tests and the headless build passed 53. Two tests from the older client passed. Both builds passed Clippy with warnings denied. The extracted server archive passed the loopback check and its generated unit passed `systemd-analyze --user verify` without installation.

Android passed 68 tests with four optional film captures skipped. Lint reported 61 warnings and zero errors. Desktop passed 48 tests and the site passed 18. Astro and the video TypeScript check passed.

The server and desktop archives and both signed APKs are in `dist/candidate/`. Verify all four there with `sha256sum -c SHA256SUMS`. The release certificate differs from a debug certificate. Android cannot install the release candidate over a debug-signed installation with the same package name.


### Private network verification, 31 December 2026

The [VM lab](../tools/lab/README.md) passed 55 checks with the signed universal APK on two Android 16 emulators and three Linux VMs. These included joining, two-way phone messaging, leaving and rejoining, grant revocation, a restarted server, a VPN outage and a resumed 512 KiB transfer with protocol clients. The Linux-only run passed its 33 checks. The three shared Ethernet captures showed WireGuard, ARP and ICMPv6. These runs used a separate Linux WireGuard gateway for each phone. The Android 16 emulator displayed a 432 × 432 scanner inside a 540 × 1320 screen. A denied photo request reached the desktop as a missing permission. After granting notification access, we tried both a legacy dismissal request and an explicit one with dismissal disabled. Both failed and the original reminder remained in the notification shade. Live Tailscale and the overnight Galaxy check remain open.


### Galaxy and release candidate, 31 December 2026

The Galaxy S23 (SM-S911B, Android 17) accepted an in-place update to 0.3.0-rc.1 (30001) built from `2a33cb7`. The optimized APK used the same local development key as the existing install. The installed APK matched the build byte for byte. The app launched and both the link service and notification listener ran. The paired phone came back online over Tailscale after the Linux service upgrade and restart. We did not remove the pairing, change Android permissions or run a foreground performance test. The notification regression ran in the isolated lab. We have no on-device reproduction of the reported disappearing notifications.

The [clean-machine jobs](https://github.com/MooketsiMagwaza/tandem/actions/runs/52986790627) passed on Ubuntu and Arch. The [candidate checks](https://github.com/MooketsiMagwaza/tandem/actions/runs/52989080480) passed before the merge to `main`. The Android source is unchanged between the installed build and that merge.
