# Command line

`tandemd` is the service, and also a small tool for scripts.

| Command | What it does |
|---|---|
| `tandemd run --headless` | [Run on a Linux server](headless.md) without desktop services |
| `tandemd service print --headless` | Print a headless systemd user unit |
| `tandemd away on` | Forward approval requests. Use `off` to keep them local or `auto` for graphical session detection |
| `tandemd sharing read` | Show agents. Use `off` to hide or `reply` to allow replies |
| `tandemd status` | Says whether the service is running |
| `tandemd setup` | Open the interactive enrollment, links, approval and agent settings menu |
| `tandemd doctor` | Show local VPN, enrollment and link status |
| `tandemd pair` | Full phone pairing. Add `--ascii` for a wide QR in a light terminal |
| `tandemd pair --network-only` | Enroll a messages-only phone. Also accepts `--ascii` |
| `tandemd cancel-pair` | Cancel the current phone code |
| `tandemd network invite` | Create a one-time [PC invitation](network.md) |
| `tandemd network cancel` | Cancel the active PC code |
| `tandemd network settings` | List full phones, guest grants, links and the saved host |
| `tandemd network link <id> <peer>` | Allow two enrolled devices to see each other and exchange text |
| `tandemd network unlink <id> <peer>` | Revoke this link without removing either enrollment |
| `tandemd network forget <id>` | Disconnect and remove a guest PC or messages-only phone |
| `tandemd devices` | Lists paired phones |
| `tandemd forget <id>` | Removes a paired phone |
| `tandemd send <file>` | Sends a file and waits until the phone has saved it |
| `tandemd terminal list` | Which phones may open a terminal |
| `tandemd terminal allow <code>` | Allows the phone that shows this code |
| `tandemd terminal off <id>` | Takes it away again |
| `tandemd hooks print` | Shows Claude's hooks. `install` adds them, `remove` takes them out |
| `tandemd statusline` | A status line for Claude Code with your plan use |
| `tandemd bar --json` | One line for a status bar such as Waybar |
| `tandemd service print` | A systemd unit for starting at login |
| `tandemd run` | Starts the service by hand. `--demo` uses made-up data |

`--port` or `TANDEM_PORT` changes the port, which is 8737. `--state-dir` or `TANDEM_STATE_DIR` changes where pairings and readings are kept.

## In Waybar

```json
"custom/tandem": { "exec": "tandemd bar --json", "return-type": "json" }
```
