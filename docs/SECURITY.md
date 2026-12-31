# Security

Tandem can read notifications, approve commands and open a shell. This page says what protects that, and what does not.

## Who is trusted

| Who | Can |
|---|---|
| You, logged in on the laptop | Everything |
| A fully paired phone | See readings and sessions, send files and use the features you left on. Reading conversations is on, replying is off, and both are set on the laptop |
| A paired phone allowed a terminal | Anything your laptop user can do |
| A guest PC or messages-only phone | See the participating host and linked device names and send targeted messages and links while connected |
| Others on your Tailscale network | Reach the port and ask whether it is alive. Anything more needs a token |
| Everyone else | Not reach it. The service listens on loopback and Tailscale addresses only |

## How

- **The network.** The phone app refuses any host outside Tailscale's ranges, `*.ts.net` and loopback. Tailscale encrypts the link, which is why the
  protocol itself uses `ws://`. Without Tailscale there is no other transport.
- **Pairing.** A code works once, for ten minutes, for at most five attempts. The phone keeps its token encrypted with a Keystore key. The laptop keeps only
  a hash of it, with the phone's name, and compares in constant time.
- **The local token** is a file only you can read. Programs running as you can read it too, and could do as much without Tandem.
- **Browsers.** Requests with a web origin are turned away unless they come from the app itself, so a page you visit cannot reach the service.
- **Approvals** are for one request, once, and expire. A command that was cut short cannot be approved from a client. The phone app asks for a 900 ms hold and then a
  fingerprint or screen lock. The laptop takes the paired phone's word for that: only the terminal has a signature it can check.
- **The terminal** is off. A phone makes a key that needs a fingerprint or the screen lock for each signature, and you compare a code and allow it *on the laptop*. Every session
  signs a fresh challenge. An open terminal is announced on every page of the desktop app, with a button that ends it.
  With tmux installed that closes the phone's view. What was started inside goes on running.
- **Terminal sessions** made from a phone go on after it leaves. A phone that may open terminals can see their names, tools and folders, and end them, without a new
  fingerprint. Sessions Tandem did not make are never shown to it.
- **Speaking** is turned into text by the phone's own recogniser, without the internet where the phone can do that. Otherwise the screen says that the phone's speech service
  may send the sound to its maker. Tandem never records or keeps sound, and nothing spoken is used before you have read it.
- **Pasting into the terminal** shows the whole text first when it has more than one line, and drops control characters other than tabs.
- **Files** arrive in one folder, without overwriting, with paths stripped from names, and are never opened.
- **The desktop window** has a strict content policy and loads nothing from the internet. Text from the service goes in as text, never as HTML.

## Messages between devices

The conversation uses the Files permission. Text goes directly to the paired device through the laptop service. It never enters the SMS inbox or the clipboard. Each side keeps up to 60 messages in memory and clears them on disconnect. A checklist is text with a box at the start of each line. Ticking a box changes it on that screen only. Attached files follow the usual download rules.

## Device network permissions

A [guest invitation](guide/network.md) for a PC or a messages-only phone cannot authorize phone controls, file access, approvals or a terminal. A fully paired phone can separately opt in to the network. A messages-only phone joins when opened unless it has left. The host sees all enrollments. Guests and phones see the participating host and only the peers the host explicitly links to them. The host checks both the roster and each delivery. Unlinking prevents further sends and leaves already received text in memory until disconnect.

Each connection to the host is protected by Tailscale. **The host can read relayed messages.** Messages stay in memory, with up to 40 displayed per client. The service stores guest names, IDs, links, credential hashes and one optional outbound host address and token in private `network.json`. Protect that file like `local.token`. Removing the guest at the host revokes the grant even if the guest kept a copy.

## The connection on the website

The website can connect two browsers to show the idea. It has nothing to do with the app, its service or its pairing.

- Each code carries a one-time key, the fingerprint of that browser's encryption key, and its address on the local network. Whoever photographs both codes learns that address. The link itself is encrypted, and each side checks the other's fingerprint.
- No server takes part, and none is asked for an address. The site only delivers the page. The laptop's code sits after the `#` of a link, which browsers do not send to a server.
- The camera is read on the page and switched off once connected. Messages stay in memory and are cleared on disconnect. What arrives is checked, and shown as text.

## What is kept

| Kept | Where | How long |
|---|---|---|
| CPU, memory, temperature, battery level, network speed and battery power every 30 s | Laptop, `samples.csv` | 7 days, give or take one |
| Each phone's battery level, memory, storage and temperature every 30 s while it is connected | Laptop, `phone-….csv`, named after no phone | 7 days, give or take one, or until you remove the phone |
| When an agent worked, and with which tool | Laptop, `runs.json`, with a hashed id | 7 days |
| The last picture of the laptop: its name, readings, plan use and chart | Phone, private storage | Replaced by the next one. Not shown after 24 hours |
| Claude's reported limits, if its status line is used | Laptop, `claude-limits.json` | Replaced by the next one |
| Pictures copied on the laptop | Phone, private cache | Until Android clears it |
| Commands you save for the terminal yourself | Phone, private storage | Until you remove them |

Session titles, commands, conversations, notifications, messages and clipboard contents are kept in memory only and are never logged. Email addresses in
usage records are dropped where they are read.

## Planned history for 0.4

The current build has no Line history. [Decision 9](decisions/09-the-line.md) keeps memory-only messaging as the default on new and upgraded devices. Persistent messages and offline delivery require explicit consent from the host, sender and recipients.

| Record | Storage after opt-in | Limit |
|---|---|---|
| Sent text, links, device ids, timestamps and receipts | Service state directory with user-only permissions and optional encryption, Android storage encrypted with a Keystore-backed key | Shortest participating limit, initially seven days. Evict the oldest first at 1,000 items or 5 MB of text |
| Deletion ids and sync sequence numbers | Service state directory, without message content | 30 days |
| Outgoing queue | Same protections as history | Until accepted, deleted or expired, at most 30 days |

Switching back to memory only clears local history and pending sends and requests deletion of shared copies at the next connection. Offline devices apply deletions on sync and enforce their own expiry while away. A saved download remains on disk.

The Linux encryption option includes headless servers. When a key is unavailable, storage stays locked and writes stop. The service can read messages during delivery. End-to-end encryption is future work. Clipboard contents, notifications, SMS and agent conversations stay outside automatic history. Message content never belongs in logs.

## Known limits

- Somebody holding your unlocked phone can see what Tandem shows. Approving and the terminal still need your fingerprint or screen lock. Sending a message to an agent does
  not, which is why replying starts switched off and is turned on from the laptop.
- A process running as you on the laptop is not kept out. It has your permissions already.
- A build made without the release key is signed with a debug key. That is for your own phone, never for a download.
- With notification access, the phone forwards notifications from every app unless you switch some off. Android hides some sensitive text by itself. Tandem
  does not guess what else is private, so go through the list of apps. Notification mirroring alone cannot clear the original on Android. **Allow dismissal from Connect** is off by default. With it enabled, a trusted desktop can clear mirrored notifications. A notification’s own reply, archive or mark-read actions can still change it.
- No outside review has been done.

## Reporting a problem

Please use GitHub's private vulnerability reporting on this repository instead of a public issue. Say what you did and what happened.
