# 9. The Line, one list of what you send

**Accepted for 0.4 on 31 December 2026.** The current release candidate still clears conversations on disconnect. This decision describes future behavior.

## What changes

The Line will let you keep and deliver items between your own devices, even when one is away. Version 0.4 starts with text and links. File metadata follows in 0.5. File bytes still require both devices to be online.

- **Memory only by default.** Pairing or updating Tandem never enables history. A live message in this mode disappears on disconnect and cannot be queued.
- **Choose on each device.** The service, sender and intended recipients must opt in before Tandem can save or queue an item. If anyone uses memory only, offer live delivery and explain why offline delivery is unavailable.
- **Choose how long.** Enabling history starts at seven days. Each device can choose one day, seven days, thirty days or until deletion. Use the shortest participating limit for the shared item. Shortening a limit applies to existing items too. Extending it cannot restore deleted content.
- **Keep only what you send.** Clipboard contents, notifications, SMS and agent conversations never enter the Line automatically.
- **Protect local storage.** Android encrypts history with a Keystore-backed key. Linux restricts files to the service user and offers encryption at rest, including on headless hosts. If encryption is enabled and the key is unavailable, keep storage locked.
- **Delete everywhere.** Delete the item on the service and on connected devices. Offline copies disappear on the next sync or local expiry. Files already saved to Downloads remain there.

The service coordinates delivery and can read the content. End-to-end encryption between participating devices is a separate future milestone. Anyone with access to an unlocked device could read its retained history.

See the [storage limits](../SECURITY.md#planned-history-for-04) and [protocol design](../../protocol/PROTOCOL.md#the-line-planned-for-04).
