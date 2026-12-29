# 8. Two browsers, no server

**Decided:** the website can connect a visitor's own laptop and phone, with a QR code each way and nothing in between. The app stays with [Tailscale](02-tailscale-only.md).

Trying Tandem means building two apps, which is a lot to ask of somebody who is only curious. Two browsers can talk to each other directly over WebRTC, but each has to know the other's address and key
first. Usually a server passes those on. That would be the relay decision 2 turned down, so here the codes carry them: the laptop shows one, the phone scans it and shows one back.

The laptop's page plays the part of the service, in small, with the message names of the [protocol](../../protocol/PROTOCOL.md). It cannot see agents, files or notifications, because a page can't. The command it asks
about is an example and never runs.

**The price:** both devices have to be on the same network, and the laptop needs a camera, or somebody who pastes the code. The demo has its own small implementation of a few messages, so a change to
one of those has to be made twice.
