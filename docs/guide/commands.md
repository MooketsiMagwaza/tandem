# Command line

`tandemd` is the service, and also a small tool for scripts.

| Command | What it does |
|---|---|
| `tandemd status` | Says whether the service is running |
| `tandemd pair` | Shows a code for pairing a phone |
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
