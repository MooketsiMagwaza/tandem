# Send files, messages and the clipboard

## Files

On the laptop, drop them anywhere in the window and press **Send**. On the phone, open the speech bubble and press **+**. On the laptop they arrive in `Downloads/Tandem`, on the phone in `Download/Tandem`. Nothing is overwritten.

A broken connection costs a moment, not the file: it goes on from the last piece that arrived. One file can be up to 4 GB.

"Saved on your phone" appears once the phone really has it. From a terminal, `tandemd send report.pdf` waits for the same answer.

## Messages

Open the speech bubble next to **>_** on the phone, or **Connect → Messages** on the laptop. Texts, checklists and files stand in one conversation. On the laptop Enter sends, and Shift+Enter starts a new line. Messages are gone when the devices disconnect.

## Clipboard

On the laptop, **+** and then **Clipboard** in Messages sends what you copied. To send everything you copy by itself, turn on **Send what I copy** under **Look → Phone**. It is off at first, because a copied text can be a password.

## The phone from the laptop

Open **Connect** for notifications, SMS, calls, photos, music and volume. Open **Devices** there to [message another PC or phone](network.md). What the phone shares is chosen on the phone, under **Look → What this phone shares**.

### A locked tab in Connect

Open the tab to see why access is unavailable. A lock marks a sharing or permission problem. You can still read the instructions.

- **Permission needed on Android** means Android has withheld access. On the phone, go to **Tandem → Look → What this phone shares** and tap **Allow** under the named feature. For notifications, allow notification access. Permission to post alerts is separate. If Android no longer prompts for SMS, calls or photos, check **Settings → Apps → Tandem → Permissions**.
- **Off on your phone** means the sharing switch in Tandem is off. **Off in Look** refers to **Look → Phone** on this PC.
- **Selected photos only** means Android shares only the pictures you picked. Change that selection in Android’s app permissions.
- **Unsupported** means the phone lacks the feature. A messages-only enrollment can use **Devices** and cannot grant these permissions.

Return to Tandem on the phone. The laptop refreshes the open tab automatically when the phone reports the change.

### Keep Android notifications on the phone

Closing a Linux popup leaves the original on Android. To let the desktop clear a notification, turn on **Look → Allow dismissal from Connect** in the Android app. This is off by default. Clearing all requires confirmation. Replying or using another app’s own notification buttons can still change what that app shows.

### Make Tandem quieter

Open **Look → Alerts** on the phone. **Agent and laptop alerts** controls the whole list. **Alert sound and vibration** is off by default. Even when enabled, alerts stay silent while Tandem is open and sound at most once per minute. Android controls the final channel behavior. Turn on **Agent finished** or **Laptop unreachable** if you want those updates. Quiet hours suppress alerts during the chosen hours.

**Show agents in the Now Bar** and **Vibrate on touch** are separate options and start off. A silent connection indicator remains while **Stay connected** runs. The explicit **Ring phone** command still rings.
