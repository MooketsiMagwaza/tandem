# Axle work orders

These are local checks for the first public build. A completed build alone does not close a device test.

| ID | Work | Acceptance check | Status |
|---|---|---|---|
| 01 | Recover a saved pairing | Reopen on the Galaxy, retry a delayed handshake and confirm that a removed phone stays blocked | Update installed and online. Timeout and removal need a controlled test |
| 02 | Keep two terminal sessions | Run the service suite with tmux installed and an isolated configuration | 53 service tests passed, including all five terminal tests |
| 03 | Voice in the app | Try `/voice` with Codex and Claude, check visible microphone feedback, edit the transcript and cancel without sending. Check that btop and ordinary shell input still work | Android unit test passed. Live speech pending |
| 04 | Phone and laptop conversation | Send text both ways. Attach files and photos from +, try a checklist and confirm that disconnecting clears private text. Keep SMS separate | Two-way WebSocket, browser send, checklist and 12 desktop layouts passed. Device test pending |
| 05 | First visit | Find the logo, demo and install instructions without scrolling. Follow the setup guide on a clean machine | Clean install pending |
| 06 | Downloads | Build and verify the signed ARM64 and universal APKs, Debian package and checksums. Test the candidate-to-final update | Release key and clean Debian test pending. Linux and Android only |
| 07 | Git and documentation review | Review commit subjects, release order, changelog, dev log and contribution instructions. Check both branches before publication | Independent review complete. Original dates are in the local backup |
| 08 | Product page | Review a standalone product page with the demo, supported devices and install links | [Local HTML page](index.html) built. Hosting pending |
| 09 | Device checks | Reopen a session, interrupt a large transfer in each direction and measure frame rates on the Galaxy | Pending |
| 10 | First push | Confirm the GitHub destination, pass CI, enable private reporting and open milestones and issues | Pending publication approval |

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
| 12 | GitHub issues | Copy each open order into an issue once the repository exists. Include the build identifier and test outcome. |
| 13 | Terminal input | Try btop, Codex and Claude on the paired laptop. Cancel dictation before sending. Ensure no audio or transcript lands in logs. |
| 14 | Project page | Check the demo and setup link on desktop and mobile. Replace the build button with verified downloads after publication. |


## Local artifacts

Both Linux binaries compiled in release mode. The 0.1.0 amd64 package built offline in a Debian container. Its two executables resolved all linked libraries, the service opened its help screen and the user unit points to the packaged service. A fresh system install and uninstall are outstanding.

The ARM64 APK passed signature verification with the development certificate. The checksums in `dist/SHA256SUMS` cover the local APK and Debian package. The public signing key and GitHub jobs still need verification. Update the laptop service, desktop and phone together to try device messages.
