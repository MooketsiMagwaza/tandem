# Pair your phone

You need Tandem on both devices, and [Tailscale](https://tailscale.com/download) signed in to the same network on both.

1. On the laptop, open Tandem and go to **Look → Phone → Pair a phone**. It shows a QR code and a 12-character code. Both work once, for ten minutes.
2. On the phone, open Tandem and scan the QR code. You can also type the laptop's Tailscale address and the code.
3. The phone shows your laptop, and the laptop shows your phone.

Without the window, `tandemd pair` prints the same code in a terminal.

## If it does not connect

- **"Turn on Tailscale first"** means that Tailscale is not running on the laptop.
- Check that the phone can reach the laptop: Tailscale's own app lists the laptop as connected.
- `tandemd status` says whether the service answers. To start it, run `systemctl --user start tandemd`.
- After five wrong tries a code stops working. Ask for a new one.

## Remove a phone

On the laptop, go to **Look → Phone** and press **Remove** next to it. Its pairing stops working at once, also when the phone is away. `tandemd devices` lists the phones, and `tandemd forget` with an id removes one.

A second phone pairs in the same way. The laptop shows one at a time, and what you send goes to that one.

## Add another device

Repeat **Pair a phone** for each trusted phone. To exchange links between phones, join the [device network](network.md) on both. For another Linux PC, use **Connect → Devices → Invite a PC**. Phone pairing codes and PC invitations are separate.
