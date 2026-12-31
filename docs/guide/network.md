# Connect PCs and phones

Use **Connect** in the Linux window. One row takes you to notifications, SMS, calls, photos, Messages and Devices. On a narrow screen, the controls wrap onto a second row.

| You want to | Open |
|---|---|
| Answer a text or a call through your paired Android phone | **SMS** or **Calls**. Allow access on Android first. Audio stays on the phone and carrier charges may apply. |
| Send a file, checklist or message to the selected phone | **Messages**. Check the phone name before sending. |
| Send a link or note to another PC or phone | **Devices**. Choose a recipient by name and the four characters shown on their screen. |

## PC to PC

1. Run an updated Tandem service on each Linux PC. Connect both to your Tailscale network.
2. On the host, open **Connect → Devices → Invite a PC**. You can also get there through **Look → Phone → Device network**.
3. On the second PC, open **Connect → Devices → Join another PC**. Enter the first PC’s Tailscale address with its port, for example `100.64.0.8:8737`, and the one-time code. For IPv6, use brackets around the address. Select **Join network**.
4. On either PC, select the other device and send a message or link. Check the short identifier if two devices have the same name.

Each code works once, expires after ten minutes and allows five attempts. Cancel it if it was exposed. A new invite replaces the previous one. To connect again, use **Reconnect** on the guest PC. It remembers one host. Joining a different host replaces that saved connection.

## Phone to phone

[Pair each Android phone](pair.md) separately with the **same** Linux host. Only pair phones you trust with the usual phone permissions. On each phone, tap the speech bubble beside the terminal button, then **Devices → Join network**. You can also turn it on under **Look → Device network**.

The **SMS** and **Calls** shortcuts in Android Messages open your usual messaging app and dialer. They never send or dial automatically.

Select the other phone, write a message and tap **Send**. Touch and hold received text to copy it. Phones can also talk to PCs in the same list. Choose **Use this PC** to make a local desktop visible to your phones. The two phones can exchange messages while the desktop window is closed.

## Use a headless host

Start [the server](headless.md). Pair phones with `tandemd pair`. Run `tandemd network invite` once per guest PC, then enter the returned address and code on that PC. If the address is null, connect the host to Tailscale and try again. Two guests can talk through the host without a desktop session on it.

## Privacy and leaving

- Only devices that join appear in the live list. The host relays messages and can read them. Other participants see names and short identifiers. A PC invite grants access only to this list and targeted text.
- **Leave** hides this PC. **Leave network** on Android also turns off joining when the phone reconnects. Close the connection to clear the in-memory conversation. No offline mailbox is kept. A send confirmation means the host queued the message for the chosen connection. It does not confirm the recipient read it.
- On the host, **Remove PC** revokes a guest immediately. On the guest, **Forget host** deletes its saved connection. Leaving by itself keeps that pairing. Use **Look → Phone → Remove** to revoke an entire phone pairing.
- The limit is 32 simultaneous participants and 4,096 UTF-8 bytes per message. Links are displayed as text. Select a fresh recipient if a device reconnects. Devices joined to different hosts cannot see one another.
