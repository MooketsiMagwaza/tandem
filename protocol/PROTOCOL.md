# Tandem protocol, version 1

Port 8737. WebSocket `GET /v1/ws`, JSON text frames, each `{"type": ..., ...}`. Unknown types and fields are ignored.
Times are Unix ms. Percentages are 0-100 numbers. Bytes are integers. Anything unavailable is `null`. Max frame 256 KiB.

## Pairing
QR text: `tandem://pair?host=<ip-or-name>&port=8737&code=<code>&name=<laptop name>`, URL-encoded.
Code: 12 characters from `ABCDEFGHJKMNPQRSTVWXYZ23456789`, shown as `XXXX-XXXX-XXXX`, one use, 10 minutes, voided after 5 wrong tries.
`POST /v1/pair` `{"code","name","kind":"phone"}` → 200 `{"device_id","token","laptop_name"}`; 403 wrong or expired; 429 too many tries.
Local `pair_guest` reserves a messages-only phone code. The `pairing` event and successful POST response carry `network_only: true`. The host chooses the scope from the one-use code. This token works only at `/v1/network` and its hash is in `network.json`. A fresh `pair_start` or `pair_guest` replaces the previous phone code. `pair_cancel` returns `pair_cancelled`.
Full phone tokens are 256-bit random, base64url. The service stores only SHA-256 hashes, in `$XDG_STATE_HOME/tandem/devices.json` (0600).
The desktop uses `$XDG_STATE_HOME/tandem/local.token` (0600), valid over loopback only.
`GET /v1/health` → `{"ok":true,"protocol":1}`, nothing more.

## Security
A browser page can reach loopback, so: reject a WebSocket whose `Origin` is present and not `tauri://localhost`,
`http://tauri.localhost` or `https://tauri.localhost`. First client frame must be `hello` with a valid token within 5 s. A wrong token closes with 4401, no `hello` in time with 4408.
After 4408 the token is still good, so try again. Early builds said 4401 for both, so a client treats a single 4401 as late. After more in a row it says that it was refused and asks less often, but keeps the token. Only 4403, a removal, ends a pairing. Compare hashes in constant time.
A removed device is disconnected at once with 4403.
Admin messages (marked *local*) work only on the local token.

## Client → service
- `{"type":"hello","token","protocol":1,"client":"phone|desktop","can_approve":true}`
- `{"type":"subscribe","topics":["stats","procs","agents","phone"]}` replaces the previous set. Agents are always sent.
- `{"type":"phone_stats","phone":Phone}` from phones, as often as `rates.phone` says and never faster than every 4 s
- `{"type":"phone_notification","notification":Notification}` and `{"type":"phone_notification_removed","id"}`; after `hello` a phone sends `{"type":"phone_notifications","notifications":[...]}` with everything current
- `{"type":"decide","approval_id","decision":"allow|deny"}`
- `{"type":"get_history","hours":24,"device_id"}`. Without `device_id` it is the laptop's. A phone's history is *local*, and comes as `history` with that `device_id`, with `mem`, `temp`, `battery` and `disk` in percent and degrees, and no runs
- *local* `{"type":"ring_phone","device_id"}`, `{"type":"pair_start"}`, `{"type":"pair_cancel"}`, `{"type":"devices"}`, `{"type":"forget","device_id"}`, `{"type":"set_away","mode":"auto|on|off"}`
- *local* `{"type":"set_rates","rates":Rates}` and `{"type":"set_sharing","agents":"off|read|reply"}`; both are kept
- `{"type":"subscribe","topics":["stats","procs"]}` also sends the latest reading at once
- `{"type":"set_clipboard","auto":bool}` (laptop only) sends what is copied to the phone by itself; answered with `{"type":"clipboard","auto"}`. Off at first
- `{"type":"thread_open","id"}` follows one agent's conversation and replaces the one before; `{"type":"thread_close"}` stops
- `{"type":"agent_say","id","text"}`, at most 8000 characters
- `{"type":"ping"}` → `{"type":"pong"}`; both sides treat 45 s of silence as a dead link

## Service → client
- `{"type":"welcome","protocol":1,"laptop":{"name","version","os","kernel","cpu","threads","mem_total","disk_total"},"away":{"mode","active"},"demo":false,"headless":false}`
  The optional `headless` flag defaults to false. When true, desktop clipboard, lock, media and volume are unsupported. Auto keeps requests local. File offers, terminals and pairing keep the same protocol.
- `{"type":"stats","stats":Stats}` every `rates.stats` while subscribed
- `{"type":"procs","procs":[{"name","detail","count","cpu","mem"}]}` every `rates.procs` while subscribed, top 20 by CPU joined with top 20 by memory
- `{"type":"agents","agents":[Agent],"limits":[{"tool","name","used","tokens","resets_at","at","account","plan"}],"tools":{"claude":{"installed","note"},"codex":{..}}}` on connect and on change. `limits` has one entry per window (`5 hours`, `Week`) and account. `used` is a percentage, or null when nobody has said what it is; `tokens` is a count for when that is all there is. `at` says when the tool reported it. On Omarchy the figures come from its own usage records, elsewhere from what each tool writes down. Email addresses are never sent.
- `{"type":"rates","rates":Rates}` and `{"type":"sharing","agents"}` on connect and on change
- `{"type":"delay","device_id","ms"}` to desktops: how long a phone took to answer the last ping
- `{"type":"thread","id","reset","more","items":[{"at","who":"you|agent|tool","text","note"}]}`: first with `reset` and up to 120 recent items (`more` if there were earlier ones), then what is added. Claude and Codex write a reply down when it is finished, so it arrives whole, not word by word. `note` is the command of a tool. `gone` means there is no conversation to read.
- `{"type":"said","id","ok","code"}` answers `agent_say`: `no_way_in`, `answer_first`, `gone`, `not_allowed`, `bad_request`, `failed`
- `{"type":"phone","device_id","online","seen_at","phone":Phone|null,"notifications":[...]}` to desktops
- `{"type":"history","step_ms","start","cpu":[..],"mem":[..],"temp":[..],"battery":[..],"net":[..],"power":[..],"hours","samples","runs":[{"tool","title","start","end"}]}`, 48 points for the hours asked for (1 to 168), nulls for gaps, `net` in bytes a second both ways together, `power` in watts into or out of the battery (an early service sends neither), `end` null if still going. A run is time spent working, not time left open. `title` is known only until the service restarts: it is never written to disk
- `{"type":"decided","approval_id","decision":"allow|deny|expired","by"}`
- `{"type":"away","mode","active"}`
- `{"type":"ring"}` to phones
- `{"type":"pairing","code","host","port","uri","expires_at"}`, `{"type":"devices","devices":[{"id","name","kind","online","seen_at"}]}`
- `{"type":"error","code","message"}` with `code` one of `bad_request`, `not_allowed`, `gone`, `offline`

## Terminal
Whoever opens a terminal can do anything the laptop's user can, so it is off until turned on per phone, on the laptop only.
1. The phone makes a P-256 key in the Android Keystore that needs a fingerprint for every signature and sends `{"type":"terminal_ask","public_key":<base64 SPKI DER>}`.
   Both sides show the same `check` code, `XXXX-XXXX-XXXX`, made from the device id and the key. A new key always has to be allowed again.
2. *local* `{"type":"terminal_set","device_id","on":true,"check"}` allows exactly the key with that code; `"on":false` forgets the key and ends its terminals.
   The phone hears `{"type":"terminal","state":"off|asking|on","check","persistent"}` on connect and on change. `devices` entries carry `terminal` and `check`.
3. `GET /v1/term` is a WebSocket of its own. Any `Origin` header is refused. Phone: `{"type":"hello","token","protocol":1}`. Service:
   `{"type":"challenge","device_id","nonce","expires_at"}`, valid 30 s, for one try on this connection. Phone: `{"type":"open","signature","cols","rows"}`, an ECDSA SHA-256
   signature (base64 DER) of `tandem-terminal-open-v1\n<device_id>\n<nonce>`. Service: `{"type":"opened","persistent"}`.
4. Then binary frames are bytes, both ways. `{"type":"resize","cols","rows"}`, `{"type":"ping"}`. It ends with `{"type":"exit","code","reason":"exited|ended|idle|lost"}`.

`persistent` means it runs in tmux and survives a lost connection. Two can be on screen at once (`busy`), and 12 kept (`too_many`). 15 minutes without input detaches it.

**Sessions.** `open` may also say which one: `"session"` for one that is there (`no_session` if it has ended), or `"start":"shell|claude|codex"` with an optional
`"folder"` such as `~/shop` (`no_folder`) for a new one. With neither it is the session `tandem`. `opened` carries its `session`. New ones are `tandem-1`, `tandem-2` and so on, so
`tmux attach -t tandem-1` opens the same one on the laptop. A tool runs through the login shell, which stays when the tool ends.
A phone that may open terminals can ask `{"type":"terminal_sessions"}` and gets `{"type":"sessions","persistent","sessions":[{"id","kind","running","ended","folder","since","used","open"}],"folders":[..]}`,
the last used first. `running` is the program in front, `ended` is true once the tool has stopped and only its shell is left, `folders` are places agents have worked in. `{"type":"terminal_close","session"}` ends one with everything in it, and is
answered in the same way. Sessions that Tandem did not make are never listed or touched.

Desktops get `{"type":"terminals","open":[{"id","device_id","name","since"}]}`; *local* `{"type":"terminal_end","id"}` ends one within a second. Input and output are never logged.

`pairing` carries `tailscale`: false means no phone can reach the laptop yet, and clients say so.

## Conversations and phones
A phone can follow conversations when `sharing` is `read` (the default) or `reply`, and send messages only when it is `reply`. With `off` it also gets no titles or commands: `title` is the name of the tool, runs in `history` have none, `command` and `approval` are null, and a request waits for an answer on the laptop. Only the laptop can change this. Conversations are read when somebody looks, and never kept or logged.

`Agent.reach` says how a message gets in, or null when it cannot:
- `queue`: `codex queue`, for a Codex session the service has found
- `tmux`: typed into the pane the session runs in, never while it asks a question (`answer_first`)
- `resume`: a finished background session is picked up again with `claude --bg --resume`

A Claude session in a plain terminal window has no way in, so it is read only.

## Shapes
Rates, in milliseconds: `{"stats":500–10000,"procs":1000–30000,"agents":2000–60000,"phone":5000–300000,"link":5000–20000}`. Defaults 1000, 2000, 5000, 30000, 20000. `link` is the ping that finds a lost connection.
Stats: `{"at","cpu","cores":[..],"mem_used","mem_total","swap_used","swap_total","temp","net_down","net_up","disk_used","disk_total","uptime_s","battery":{"level","state":"charging|discharging|full|idle","watts","minutes"}|null}`; `net_*` in bytes per second; `minutes` is to full when charging, to empty when discharging.
Agent: `{"id","tool":"claude|codex","title","project","state":"needs|work|idle|done|failed","activity","doing":"read|search|edit|run|plan|other"|null,"started_at","updated_at","tokens","subagents","context","window","model","mem","cpu","command":{"text","note","since","others"}|null,"reach","log":[{"at","text"}],"approval":Approval|null}`. `project` is the last folder name only, never a full path. `tokens` counts new tokens (input, cache writes, output) and leaves out cache reads; null until the whole transcript is read. `subagents` are those running now. `context` is the size of the conversation in tokens and `window` how many fit, null when the tool does not say. `mem` (bytes) and `cpu` (percent of the whole processor) include everything the agent started, and are null when one process serves several sessions. `command` is what it runs now, cut at 400 characters; `others` counts more at the same time.
From the CLI: `blocked` or status `waiting` → needs; `working`/`busy` → work; `idle` → idle; `done`/`stopped` → done; `failed` → failed.
A `needs` agent without `approval` must be answered at the laptop; clients say so and show no buttons.
Approval: `{"id","tool","summary","command","expires_at"}`. `command` is what will run, up to 4000 characters, plus `"truncated":true` if cut; clients refuse remote approval of a truncated command.
Phone: `{"at","name","model","android","version","battery":{"level","charging","temp","minutes"},"mem_used","mem_total","disk_used","disk_total","network":"wifi|mobile|none|other","cpu":null}`
`version` is Tandem's own, on both sides. Without one it is a build from before versions were sent. A difference is worth a note, never a refusal: `protocol` decides that.
Notification: `{"id","package","app","app_icon":Blob|null,"title","text","conversation":string|null,"messages":[{"sender","text","at","image":Blob|null}],"large_icon":Blob|null,"picture":Blob|null,"at","category","silent","progress":{"value","max","indeterminate"}|null,"actions":[{"id","label","reply":bool}],"dismissable":bool}`

## Tandem features
The optional `photos_selected` flag is `on` when Android allows only selected images and `off` otherwise. In that case `photos` stays `on` so older clients can still open the selection. A denial returns `needs_permission` and an accessible empty list returns success. Clients discard the previous phone’s permissions on disconnect or device change.

The phone lists what it can do now, on connect and on change: `{"type":"capabilities","features":{"notifications":"on|off|needs_permission|unsupported","messages":..,"calls":..,"photos":..,"clipboard":..,"files":..,"media":..,"volume":..,"dnd":..}}`.
The service sends the phone the laptop's own in the same form (`clipboard`, `files`, `media`, `volume`, `lock`). Clients hide or explain anything not `on`.

Requests carry a client-made `req` id, and the answer is `{"type":"result","req","ok":true,"data"}` or `{"type":"result","req","ok":false,"code","message"}`;
codes add `needs_permission`, `not_found`, `timeout` (15 s), `too_large`. The service forwards *phone* requests to the phone and routes the
result back; only the local token may send them. With several phones connected, one is current until it leaves: only its events reach desktops, and only it gets
requests. A *phone* request and `ring_phone` may carry the `device_id` they were meant for, and are answered `gone` when another phone is current. Tandem's own window always sends it.
What desktops get from a phone carries its `device_id` too: `result`, `capabilities`, `message`, `call`, `media`, `controls`, `transfer` and `transfer_cancel`. The service puts it there from the connection, so a phone cannot claim to be another. *laptop* requests come from phones and are carried out by the service.

*phone* requests (desktop → phone), `{"type":"phone_do","req","action",...}`:
- `notification_action` `{"id","action_id","reply":string|null}`, `notification_dismiss` `{"id","explicit":true}`. The latter requires both `features.dismiss == "on"` and `notifications == "on"`. Default to off when missing. Only an explicit user action can request this. Closing or expiring a desktop popup never forwards a dismissal.
- `threads` `{"before","limit"}` → `[{"id","name","address","photo":Blob|null,"snippet","at","unread"}]`; `messages` `{"thread_id","before","limit"}` → `[{"id","from_me","text","at","status":"sent|sending|failed|received"}]`; `send_message` `{"address","text"}`
- `call_log` `{"before","limit"}` → `[{"name","number","kind":"in|out|missed","at","seconds"}]`; `call` `{"do":"answer|decline|silence|hang_up"}`; `dial` `{"number"}`
- `photos` `{"before","limit"}` → `[{"id","at","width","height","thumb":Blob}]`; `photo` `{"id"}` → `{"blob":Blob,"name"}`
- `media` `{"do":"play|pause|next|previous|seek","position_ms"}`; `volume` `{"stream":"media|ring","level":0-100}`; `dnd` `{"on"}`; `ring` `{"on"}`
- `clipboard` `{"text"|"image":Blob}`; `offer_file` `{"transfer_id","name","size","mime"}`

*laptop* requests (phone → service), `{"type":"laptop_do","req","action",...}`: `lock`, `media`, `volume` `{"level"}`, `clipboard`, `offer_file`, same fields.

Events, relayed to the other side: `{"type":"call","call":{"state":"ringing|active|ended","name","number","photo":Blob|null,"since"}|null}`,
`{"type":"media","source":"phone|laptop","media":{"app","title","artist","art":Blob|null,"playing","position_ms","duration_ms","at"}|null}`,
`{"type":"message","thread_id","message":{...}}`, `{"type":"controls","source","volume_media","volume_ring","dnd"}`,
`{"type":"transfer","id","name","sent","size","state":"offered|active|done|failed|cancelled","direction"}`, `{"type":"transfer_cancel","id"}`.

**Saved, or not.** A file for the phone is `done` when the phone has saved it, not when the last byte has left. The phone answers `offer_file` with `{"receipt":true}`, sends the header `Tandem-Receipt: 1` when it fetches,
and at the end sends `transfer` with `done`, or `failed` and a `code`: `storage` when it could not write the file, `lost` when it did not all arrive. The service passes that on with `saved` true or false. The name and size stay those
of the offer. An early phone app does none of this. For that one the service says `done` once everything was read, without `saved`.

### Blobs and files
Blob: `{"hash":"<sha256 hex>","mime","size"}`. Bytes never travel in the WebSocket.
- `PUT /v1/blob/<hash>` and `GET /v1/blob/<hash>`, bearer token. Checked against the hash, 20 MiB each, held in memory only (128 MiB, least recently used out,
  gone after 1 h). `HEAD` lets a sender skip what is already there. Only image types are accepted. An evicted blob is 404 and the client asks again.
- `PUT /v1/file/<transfer_id>` with `Content-Range` (a piece that does not follow on gets 409 and `{"offset"}` to go on from), and `GET` with `Range`, bearer token, streamed, 4 GiB limit. A transfer id is random, belongs to one
  offer and one pair of devices, and expires after an hour in which nothing moved. An empty file is a file like any other, in every direction: it is saved when it is offered, and no piece follows. The size must match before the partial file is renamed into place.
Desktop pages load blobs through a Tauri command, so the token never enters a URL.

### The Line (planned for 0.4)
[Decision 9](../docs/decisions/09-the-line.md) is accepted for a future release. Current clients still clear conversations on disconnect. Text and links come first. File fields and receipts below are reserved for 0.5.

The `line` capability signals protocol support only. History starts off. The service must verify explicit opt-in by the host, sender and each recipient before accepting a persistent item. Missing or uncertain consent leaves only live messaging available. The client must explain when it cannot queue a send. Recheck consent before accepting queued items. Switching off clears local history and the queue, and requests deletion of shared copies on reconnect.

Apply the shortest retention period across participating devices. Options are 1, 7 or 30 days, or until deletion. The initial choice after opt-in is 7 days. Earlier expiry always wins, including after a settings change. Cap pending sends at 30 days.

An item has the shape `{"id","at","from","kind":"text|link|file","text","file":{"name","size","mime"}|null,"to":{"<device_id>":{"state","code"}}}`. The sender makes the `id`, 128 random bits. `from` and the keys of `to` are device ids, or `laptop`;
the service sets `from` from the connection, sets `at` in UTC milliseconds, and assigns the initial states. Text and link URLs are at most 16000 UTF-8 bytes. A file has null text. Other kinds have null file metadata.

| State, for each device | Means |
|---|---|
| `waiting` | The service has it. The device is away, or has not been sent it yet |
| `sent` | On its way |
| `delivered` | The device has stored it. The end for text and links |
| `saved` | A file is saved there. The end for files |
| `failed` | With a `code`, as for [files](#blobs-and-files). It can be tried again |

- `{"type":"line_put","item"}` → `{"type":"line_ok","id","seq"}`. A sender repeats it until it is answered. An `id` the service knows changes nothing and gets the same answer, so an item arrives once.
- `{"type":"line_since","seq"}` → `{"type":"line","items":[..],"deleted":[ids],"seq","more"}`. Every change gets the next `seq`, and a device keeps the last it has stored. It asks on connect, and gets the same message for each change after that.
  With `"reset":true` it drops its copy first: it was away for longer than deletions are remembered.
- `{"type":"line_got","ids"}`, once stored, moves text and links to `delivered`. File offers use a separate transfer id per recipient and carry the item id in `line_id`. A saved or failed receipt updates only that recipient. If the sender no longer has the file, the state becomes `failed` with code `lost`.
- `{"type":"line_delete","ids"}` from the sender or a recipient removes the content from the service at once. The id alone is remembered for 30 days, so a device that was away removes its copy too. Items that are too old go the same way, by the laptop's clock.

Keep at most 1,000 items and 5 MB of text. Evict the oldest first. A forgotten phone leaves every `to`. The Files permission covers the Line. A side that supports it lists `line` in its `capabilities`; with one that does not,
`chat_text` works as before and nothing is kept.

Only the sender and intended recipients can read or delete an item. Acknowledgements from other devices have no effect. A repeated id must match the original sender and content.
Deletion wins over retries. A phone offline for 30 days must discard stale pending sends before a full sync. A forgotten phone loses access immediately.
Its offline copy can only be erased when the app learns of revocation or its retention timer expires. File bytes follow the existing transfer rules and are never queued in the Line.
The desktop caches the list in memory only. Each page must fit the existing frame limit.

### Limits
Text fields 16 KiB, notification messages last 25, 200 live notifications. Strings are untrusted everywhere: shown as text, never markup, never put in a shell command.
Notification, message, call and clipboard contents are never logged or saved by the service.

## Listener status

`welcome.vpn` and subsequent local `vpn` events report `checking`, `local_only`, `missing`, `bind_failed` or `listening`. Listening means the host bound a socket on an active Tailscale address. Other devices can still be unreachable. A desktop opts in to unsolicited `vpn` and `network` events by sending a network request, usually `settings` after welcome.

## Device network

This optional v1 extension uses a `network` envelope on the authenticated WebSocket. Clients opt in by sending `{"type":"network","action":"open"}`. Leave with action `leave`. A response has `type: network` and a `data` object with an `event` field.

| Action | Fields and result |
|---|---|
| `open` | Join the local host. `roster` carries `me` and `peers`, each with a random connection `id`, a display `name` and `kind` of `pc` or `phone`. Roster updates replace the entire list. |
| `send` | `to` is the active recipient id. `text` must contain 1–4096 UTF-8 bytes and some non-whitespace. The host constructs `message` with authenticated `from` and `text`. `result.ok` confirms acceptance into the bounded queue. Send one at a time. |
| `leave` | Stop participation. Receive `left` and clear local messages. Disconnect has the same effect. |
| `settings` | Local desktop only. `settings` lists `phones` (full pairings), `pcs` (all guest grants, including messages-only phones), `links` (enrollment ID pairs) and optional `saved` address. Rows have `id`, `kind`, `name` and `online` (joined). A `changed` event prompts a refresh. |
| `link`, `unlink` | Local desktop only. Send distinct enrollment IDs `id` and `peer`. Both peers receive new rosters. The host checks the same bidirectional link on every delivery. Only the host is implicitly linked. Existing settings without links start empty. |
| `invite`, `cancel` | Local desktop only. Generate or invalidate a single-use PC code. `invite` includes `code`, `address` and `expires` in Unix milliseconds. |
| `join` | Local desktop only. Supply a numeric Tailscale `address` with port and a `code`, or omit both to reuse a saved grant. Replaces membership for this window. |
| `forget` | Local desktop only. Revoke the guest with grant `id`, or delete the outbound credential if omitted. |

A `failed` event reports a failed connection or operation. No fallback to the selected phone occurs. A host permits up to 32 participants. An opted-in phone keeps its existing phone permissions separate from this channel.

PC services and messages-only phones connect directly to `/v1/network` without a browser Origin. The first text frame within ten seconds carries either `name` and `code`, or a saved `token`. The host replies with `ok: true` and issues a random credential only at initial enrollment. A messages-only phone always uses its token. The host assigns the stored device kind. Invalid credentials close with 4401 and live removal with 4403. Later guest frames contain just `to` and `text`. The only return events are roster, message and result, without the local envelope. Neither endpoint forwards commands. The Tailscale transport protects each hop. Explicit loopback-only runs allow testing on two local ports.
