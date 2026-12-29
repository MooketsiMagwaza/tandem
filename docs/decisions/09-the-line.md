# 9. The Line: one list of what you send

**Proposed, not built.** Accept or change this before work on 0.4 starts, because it keeps things Tandem has never kept.

Today a text you send is gone when the devices disconnect, and nothing can be sent to a device that is away. The Line is one list of the texts, links and files you sent between your own devices, the same on each.

- **The service holds the list**, as it does [everything else](03-service-owns-everything.md). Phones keep a copy. Two phones never have to agree with each other, only with the laptop.
- **The laptop has to be on.** What a phone sends while the laptop is away waits on that phone. A server in between would do better, and [decision 2](02-tailscale-only.md) says no to that.
- **Seven days**, unless you choose one day, thirty, or until you delete it. Deleting removes it everywhere, or as soon as a device is back.
- **Only what you send yourself.** Copied text, notifications, SMS and agents' conversations never join by themselves. A copied text can be a password.
- **On the phone it is encrypted** with a Keystore key. On the laptop it is a file only your user can read, not encrypted: a program running as you could read the key as well, so encrypting would only look safer.

The messages are in the [protocol](../../protocol/PROTOCOL.md#the-line-proposed).

**The price:** somebody with your unlocked phone or laptop can read up to seven days of what you sent, where today they find nothing once it is disconnected. Files themselves already stay in the download folder, and deleting an
item from the Line leaves them there.
