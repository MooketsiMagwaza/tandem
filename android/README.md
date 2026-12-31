# Tandem for Android

Tandem watches a paired laptop and shares phone status over Tailscale. The Android app requires Android 12 or later. The demo works without a laptop or a Google account.

## Build on Linux

Use JDK 21 with `java` and `javac` on PATH. The setup script also needs Bash, curl, unzip and GNU coreutils. Run these commands from this directory. The script installs the command-line tools and invokes Google's package manager interactively. Review its licence prompts yourself.

```sh
export ANDROID_HOME="$HOME/.local/share/android-sdk"
export PATH="$ANDROID_HOME/platform-tools:$PATH"
./scripts/setup-sdk.sh
./gradlew --no-parallel :app:testDebugUnitTest
./gradlew --no-parallel :app:assembleDebug
```

The APK is `app/build/outputs/apk/debug/app-debug.apk`. For a connected phone with USB debugging enabled, use `adb install -r app/build/outputs/apk/debug/app-debug.apk`. The Gradle wrapper downloads its pinned distribution on first use. The SDK root can also be supplied as `sdk.dir` in an untracked local.properties file.

Tool versions are in [the catalog](gradle/libs.versions.toml), [wrapper settings](gradle/wrapper/gradle-wrapper.properties) and [app configuration](app/build.gradle.kts). AGP uses built-in Kotlin with the Kotlin Gradle plugin dependency raised to the catalog version and a matching Compose compiler plugin. Gradle runs at most two workers with parallel project builds disabled.


| Component | Pin |
|---|---|
| Android Gradle Plugin | 9.5.3 |
| Gradle | 9.9.4 |
| Kotlin and Compose compiler | 2.5.0 |
| Compose BOM | 2026.12.00 |
| Compile SDK | 37.2 |
| Target SDK | 36 |
| Minimum SDK | 31 |

## First use

Connect both devices to the same tailnet. Start pairing from the laptop and scan its QR or enter the host and code. The scanner uses JourneyApps ZXing Android Embedded and decodes locally. The camera permission is for scanning. **Try the demo** loads an in-memory simulation. Look contains the three demo events and Exit demo. A demo approval still requires local authentication.

Stay connected defaults to on after pairing. The connected-device service starts from the visible app. It shows connection status, sends the phone's readings at the interval set in Look, 30 seconds at first, and watches for laptop alerts. Android 13 and later ask for notification permission. Denying it limits alerts and notification visibility. Open the app after reboot or a system stop. Android can interrupt the service. With Stay connected off, leaving the app closes the socket. No background connection is started by a widget, tile, boot receiver or notification listener.

Tap Edit or hold a widget to rearrange Home: drag to move, pull the corner to resize, add from the gallery, and undo. Look has the colour, background, dot shape, density and motion. Layout and display choices stay on the phone. While disconnected, the last readings stay on screen, dimmed.

Open an agent to see its request, activity and usage. A remote approval requires a continuous 900 ms hold followed by the system biometric or device-credential prompt. Tandem checks the request again when the prompt returns. A missing or cut command cannot be approved. Deny is immediate. A sent decision awaits a laptop response. Requests without a remote action must be handled on the laptop.

Look also holds what this phone shares, individual alerts and quiet hours. The app always shares battery, temperature, memory, storage, network type, model and Android version. Total CPU load is not available to apps and is sent as null. Notifications need Android's notification access. Once that is given, sharing is on for every app, so go through **Choose which apps**. Ongoing notifications are skipped, except calls and media. Android itself hides some sensitive text, and Tandem does not filter further. What has reached the laptop cannot be recalled while it is disconnected. Forgetting clears the pairing on this phone. Remove the device on the laptop as well.

Add the battery square, agent square or agent pill from the launcher widget picker. Add the Tandem tile from Quick Settings edit mode. These use the current app connection. On Android 16 or later, pin one agent from its detail screen to request a Live Update. The system and the user's notification settings determine promotion. Allow ordinary notifications first.

## Implementation notes

- The pairing and socket clients use the protocol's fixed paths and port. Android permits cleartext at the app level for the HTTP upgrade. Both entry points validate the host before URL construction, disable proxies and redirects, and accept only tailnet addresses, MagicDNS names under ts.net and loopback. The tailnet supplies transport encryption. Pairing credentials use an Android Keystore AES-GCM key with the host as associated data. Backup is disabled.
- The six primary tiles follow the phone prototype. Network values use decimal MB/s and memory and disk use decimal GB. CPU bars follow the supplied core count. Missing samples leave gaps. Failed agents use the quiet orb with a failure label. Day shows one reading at a time, with the run intervals from the protocol. The device's system insets are added outside the phone layout.
- A new low-battery episode starts at 20% and rearms at 25%. Heat starts at 90 °C and rearms at 85 °C. Memory and disk alerts start above 95% used and rearm at or below 92%. An offline alert fires after ten minutes of monitoring and rearms on reconnection. Quiet hours suppress alerts at the time of the transition.
- Inter and Doto variable fonts come from [Google Fonts](https://github.com/google/fonts/tree/main/ofl). The OFL texts are under `app/src/main/assets/`. The adaptive launcher includes a monochrome layer. QR decoding, fonts and the demo work offline.
- Platform references include [connected devices](https://developer.android.com/develop/background-work/services/fgs/service-types#connected-device), [background start restrictions](https://developer.android.com/develop/background-work/services/fgs/restrictions-bg-start), [notification permission](https://developer.android.com/develop/ui/views/notifications/notification-permission), [notification access](https://developer.android.com/reference/android/service/notification/NotificationListenerService), [Live Updates](https://developer.android.com/develop/ui/views/notifications/live-update), [BiometricPrompt](https://developer.android.com/reference/android/hardware/biometrics/BiometricPrompt), [Keystore](https://developer.android.com/privacy-and-security/keystore), [Glance](https://developer.android.com/develop/ui/compose/glance/create-app-widget), [tiles](https://developer.android.com/reference/android/service/quicksettings/TileService), [predictive back](https://developer.android.com/develop/ui/compose/system/predictive-back) and [edge-to-edge](https://developer.android.com/develop/ui/compose/system/insets).

## Privacy and animation

Look → Privacy → Block screenshots defaults to on for paired data. The demo and blank pairing form allow capture. Entering a pairing code protects the window immediately. The pairing code stays protected even with the switch off.

The main display and agent orbs run on native view drawing callbacks. The display retains row paths, reuses its bitmap mask and skips geometry updates below 0.01 dp of accumulated radius change. Power saving schedules the next draw after 33 ms. Still motion disables timed redraws. Profiling requires a device trace to measure actual CPU time and missed deadlines.

## Verification

From this directory run one build at a time.

```sh
./gradlew -Djava.net.preferIPv4Stack=true --no-daemon --max-workers=2 -Pkotlin.compiler.execution.strategy=in-process :app:assembleDebug :app:testDebugUnitTest :app:lintDebug
```

The JVM suite covers logic, motion and native-graphics Robolectric renders. The screenshot tests use a 360 × 780 dp viewport at 480 dpi on simulated API 35 with motion stopped. They render the unpaired form and five tabs with a seeded demo, check screen content and the selected tab, and write 1080 × 2340 PNGs to `app/build/screens/`. Compare these against the settled phone references under `../design/screens/`. Demo values and the top label differ from the reference captures. System bars and hardware refresh timing require a phone.

The first run fetches the Robolectric framework into the Gradle user home. For live verification, check reconnect, approval expiry during authentication, device lock, revoked access, notification filtering and Live Update promotion. Check reduced motion, power saving and screenshot blocking separately.

## Device network

After pairing, open **Messages → Devices** to join the host's [device network](../docs/guide/network.md). This opt-in is also under **Look → Device network**. It needs no SMS, contacts or call permissions. The app clears the roster and conversation on disconnect and resets the preference when unpaired.
