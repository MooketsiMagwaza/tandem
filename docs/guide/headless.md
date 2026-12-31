# Tandem Headless

Watch Linux servers and review coding agent requests from Android 12 or newer. The service runs as your regular Linux user, with that user's files and permissions. Use the same account that runs your coding tools. Never run it as root.

## Install

Connect both devices to your Tailscale network. The server needs a normal `tailscale0` interface. The service listens on loopback and the Tailscale addresses only. Leave port 8737 closed to the public internet.

If you already have Tandem, use `tandemd run --headless` instead of the usual service. Only one instance can own the same state. If you have the server archive, extract it, then run these commands from its directory.

```sh
mkdir -p "$HOME/.local/bin"
install -m755 tandemd "$HOME/.local/bin/tandemd"
export PATH="$HOME/.local/bin:$PATH"
tandemd run --headless
```

For a source build you need stable Rust and a C toolchain. In the repository root run the following instead. Install tmux for sessions that survive a disconnect. GTK, WebKit, a display and a D-Bus session are unnecessary.

```sh
cargo build --manifest-path core/Cargo.toml --release --locked --no-default-features
mkdir -p "$HOME/.local/bin"
install -m755 core/target/release/tandemd "$HOME/.local/bin/tandemd"
export PATH="$HOME/.local/bin:$PATH"
tandemd run --headless
```

The server build defaults to headless mode even with plain `tandemd run`. A desktop build needs the flag. The same Android app works with both. The app calls the host the laptop.

## Set up over SSH

In a second session run `tandemd setup`. The menu shows the listening address status, enrollment scope and links for each device. Press **m** for a messages-only phone, **p** for a full pairing or **i** for a guest PC. Keep the terminal private until the code is used or cancelled. Press Enter to refresh. Press **l** and choose two device numbers to let them see each other. Use **u** to unlink or **x** to revoke an enrollment. Press **q** to leave the service running.

Use `tandemd doctor` for a one-time summary without codes or tokens. Set `NO_COLOR=1` for plain output. A listening VPN interface only describes this host. Check the other device separately.

## Pair from a second SSH session

```sh
export PATH="$HOME/.local/bin:$PATH"
tandemd status
tandemd pair
```

Check that `welcome.headless` is true. Scan the QR with the Android app, or enter the Tailscale address, port and one-use code. If no Tailscale address is available, connect Tailscale and generate another code. Keep the QR private. It expires in ten minutes. Check `tandemd devices` and revoke a device with `tandemd forget DEVICE_ID`.

For a phone that only needs the device network, run `tandemd pair --network-only`. Add `--ascii` for a wide QR made of spaces and # characters on a light background. Widen the terminal if it wraps, or type the manual code. Use `tandemd cancel-pair` to invalidate a phone code. PC invitations have their own `tandemd network cancel` command.

## Choose what a fully paired phone can do

- Use `tandemd sharing off` to hide agent conversations and approvals. The initial setting is `read`. Choose `reply` only if the phone should send input to your agents.
- Review `tandemd hooks print` before using `tandemd hooks install` for Claude Code. Put the binary on the agent's PATH. Run `tandemd away on` to forward requests even when you are logged in over SSH. Auto keeps prompts local on a headless machine. Use `tandemd away off` to stop forwarding. Explicit choices survive restarts.
- Open Terminal on the phone, run `tandemd terminal list` and compare the code. Only then run `tandemd terminal allow CODE`. This grants shell access as your user. Revoke it with `tandemd terminal off DEVICE_ID`.
- Use `tandemd send FILE` to send a file. Keep it in place until the transfer finishes. Incoming files go to `~/Downloads/Tandem`. The desktop conversation needs a running window. The tray, desktop notifications, clipboard, lock and audio controls are unavailable here.

## Keep it running

Stop the foreground process with Ctrl+C first. For a systemd user service, check for an existing unit before writing a new one.

```sh
mkdir -p ~/.config/systemd/user
tandemd service print --headless > ~/.config/systemd/user/tandemd.service
systemctl --user daemon-reload
systemctl --user enable --now tandemd
tandemd status
```

To run after logout or before login, an administrator can enable lingering for this account with `loginctl enable-linger USERNAME`. Without systemd, run the same foreground command under your process supervisor. Set a private home directory, a 0077 umask and an explicit PATH that includes your agent tools.

## Remove

Remove any hooks with `tandemd hooks remove` while the binary is still installed. Disable the unit with `systemctl --user disable --now tandemd`. Remove the unit and the binary installed above and run `systemctl --user daemon-reload`. Stop any remaining tmux sessions you no longer need. Pairings and readings in `~/.local/state/tandem`, files in `~/Downloads/Tandem` and any lingering setting remain.

## Host a device network

Pair each phone separately. Run `tandemd network invite` for each PC. Run `tandemd network settings` for enrollment IDs and `tandemd network link ID PEER_ID` to allow two devices to communicate. Replace `link` with `unlink` to withdraw access. Use `tandemd network forget ID` to revoke a messages-only guest. The Linux service can relay targeted messages and links without a desktop session. Follow the [device network guide](network.md) to join and remove guests.
