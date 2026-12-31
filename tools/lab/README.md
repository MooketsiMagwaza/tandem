# Tandem private VM lab

Run from the repository root on an x86-64 Linux development machine. The lab boots three diskless Linux guests and optionally one or two Android 16 emulators. Everything runs locally. Each run has a new network, test identities, WireGuard keys and app data.

```sh
tools/lab/run              # Linux, two simulated phone clients and packet analysis
tools/lab/run --phones 1   # Also pair the Android app and check delivery from the PC
tools/lab/run --phones 2   # Also check both directions between Android apps and leave/rejoin
```

Wait for the last PASS line and open the printed `build/lab/run-…/index.html`. A failed run exits nonzero and may leave partial captures. A complete run also writes `evidence.zip`. No host service, VPN account, Android login or physical phone is needed.

## First run

Use a regular account with access to KVM and unprivileged user, network and PID namespaces. The runner refuses an existing network with other interfaces or a default route. The Linux guests each request one vCPU and 256 MiB. Allow several GiB extra per Android guest for the emulator and software graphics. The emulator can raise its RAM floor above the requested setting. Start with the Linux run on a busy machine.

- The tested host uses an Arch-style kernel layout. It needs a readable `/usr/lib/modules/$(uname -r)/vmlinuz` with matching modules for virtio networking and WireGuard, either uncompressed or zstd-compressed. Set `LAB_KERNEL` to a different image in its matching kernel release directory if needed.
- Install QEMU for x86-64 with KVM, socket networking and user networking, util-linux, kmod, binutils, glibc tools, iproute2, socat, cpio, zstd, Python 3.11+ and Node 24+. The guest image uses the local BusyBox (including sh and setuidgid), ip, socat and wg binaries.
- Supply `busybox`, `wg` and Wireshark's `tshark` on PATH. On Arch, `tools/lab/deps` can instead fetch packages using the local pacman database, verify the archive checksums and extract them under `build/lab/deps`. It needs curl and bsdtar. Run dependency setup and builds **before** starting the offline lab. Set `LAB_TOOLS` to a local prefix containing bin and lib to use a different extraction.
- For Android, use the SDK emulator, the Android 36 default x86_64 system image and platform-tools. The build SDK requirements are in the [project README](../../README.md). The runtime image is separate from the compile SDK. Set `LAB_SDK` to the emulator SDK and `LAB_ADB` to an adb executable if needed. Defaults check `.vms/android/sdk`, then ANDROID_SDK_ROOT or ANDROID_HOME, and look for adb on PATH, in the SDK or in `~/.local/share/android-sdk/platform-tools`.

Build both daemons in this order so the desktop build occupies the default Cargo output path. Use only trusted local builds. The runner collects their shared libraries with ldd.

```sh
(cd core && cargo build --release --locked --no-default-features)
install -Dm755 core/target/release/tandemd dist/server/tandemd
(cd core && cargo build --release --locked)
tools/lab/run
```

Use `--server PATH` and `--desktop PATH` for other build locations. For Android, pass a signed universal APK with x86_64 support. The default is `dist/candidate/tandem-<version>-universal.apk`, using the version checked by `node tools/version.mjs`.

```sh
(cd android && ./gradlew -Puniversal :app:assembleRelease)
LAB_APK="$PWD/android/app/build/outputs/apk/release/app-release.apk" tools/lab/run --phones 2
```

## Network and scope

| Linux VM | Private Ethernet | WireGuard | Tandem role |
|---|---|---|---|
| lab-1 | 192.0.2.1 | 100.64.18.1 | Headless server and device network host |
| lab-2 | 192.0.2.2 | 100.64.18.2 | Desktop-enabled daemon, PC guest and gateway for Android 1 |
| lab-3 | 192.0.2.3 | 100.64.18.3 | Second headless server and gateway for Android 2 |

QEMU socket pairs carry Ethernet on a shared virtual segment. The guest WireGuard interface is called `tailscale0` so the service can use its normal VPN address selection. WireGuard is the only VPN used here. Tailscale coordination, DNS, NAT traversal, relay behavior and ACLs still need a separate integration test.

The controller runs in a fresh namespace with only loopback. Each Linux guest also has a restricted QEMU management NIC with no default route. The controller uses private forwards to the three local daemons. Each Android app pairs to 127.0.0.1 over its own ADB reverse connection to a different gateway. The gateway connects to the hub **over WireGuard**. Encryption starts at the Linux gateway. The phone-to-gateway bridge and management traffic are outside the Ethernet captures.

1. The runner checks health, drops one VPN link, checks that only the other route works and restores connectivity. An expected `Network is unreachable` line from socat can appear during the outage.
2. Node drives real daemon WebSockets, pairing, PC invitations, same-name phones, recipient selection, message size limits, permission boundaries, removal and reconnect after daemon restart. Two protocol clients exercise the phone API. One uploads a 512 KiB fixture in two connections, resumes at the advertised offset and verifies both download ranges byte for byte. It also offers an empty file and checks that the desktop receives a completion event without a PUT.
3. With Android enabled, a private ADB server installs the APK on fresh headless AVDs. UI Automator checks the inset square scanner using an emulated camera, closes it and enters the code manually. The first Android app uses a full pairing. After the hub restarts, the lab sends the empty file back to that app, checks its receipt and measures the file in Android Downloads. The second joins with a messages-only grant. The host explicitly links them. The test checks actual message text in the app and verifies that a missing Android permission reaches the laptop as a denial instead of an empty gallery. With two phones it also checks a departing recipient, rejoining and sending again. The first phone opens Messages through its shortcut. The lab grants notifications on both emulators and camera access on the first. No physical camera is used. Finally the first disposable emulator grants notification access. The lab posts a synthetic reminder and verifies that mirroring and denied remote dismissal leave it in the Android notification list.
4. TShark reads each virtual Ethernet capture offline. Checks require WireGuard handshake and data frames and the three expected endpoints. They reject TCP, unexpected protocols or UDP ports, and visible message markers or bearer headers. Each tap sees the same shared traffic. Do not sum the three frame counts.

Linux runs the service without a graphical session. Keep the [desktop resize, physical phone and release checks](../../docs/TESTING.md) for window behavior, background restrictions, cellular calls, SMS, hardware keys and large transfers.

## Review the evidence

The lightweight harness tests run in CI. Run `python3 -B tools/lab/test_lab.py -v` to check archive contents, report escaping, negative capture cases and the proxy request format without KVM. The full VM runs stay local.

Open any `node-*.pcap` in Wireshark. Use the display filter `wg` for the tunnel or `arp || icmpv6` for neighbor traffic. `wireshark.json` lists the analyzer version and per-tap counts. `result.json` records the checks, emulator count and SHA-256 values of the tested builds. The archive also includes the HTML report, the check list and a filtered HTTP health request and response. Keep partial results from failed runs private until reviewed.

The two `.http` files contain only an unauthenticated health probe. To see the same exchange in Burp Suite, run a local Burp Proxy listener on 127.0.0.1 with interception off and open Proxy → HTTP history. In a separate terminal run

```sh
python3 -B tools/lab/replay.py --proxy-port 8080
```

This sends one synthetic GET to a short-lived loopback fixture on a random port. It does not start a VM or access an existing Tandem instance. Omit the proxy option to test the fixture directly. No proxy certificate, VPN keys or paired sessions are required.

On a busy machine, Android may display a System UI timeout during startup. The runner logs and taps Wait at most twice per emulator for that specific dialog. A stalled Tandem app fails the test. If Android still cannot start, release some memory and try the one-phone run first.

On normal exit the runner stops its emulators, private ADB server and QEMU processes and removes temporary images. After an unclean host shutdown, treat any leftover `build/lab/.private-*` directories as sensitive. Never publish these or emulator logs.
