# Tandem protocol, version 1

Port 8737. WebSocket `GET /v1/ws`, JSON text frames, each `{"type": ..., ...}`. Unknown types and fields are ignored.
Times are Unix ms. Percentages are 0-100 numbers. Bytes are integers. Anything unavailable is `null`. Max frame 256 KiB.

## Pairing
QR text: `tandem://pair?host=<ip-or-name>&port=8737&code=<code>&name=<laptop name>`, URL-encoded.
Code: 12 characters from `ABCDEFGHJKMNPQRSTVWXYZ23456789`, shown as `XXXX-XXXX-XXXX`, one use, 10 minutes, voided after 5 wrong tries.
`POST /v1/pair` `{"code","name","kind":"phone"}` → 200 `{"device_id","token","laptop_name"}`; 403 wrong or expired; 429 too many tries.
Tokens: 256-bit random, base64url. The service stores only SHA-256 hashes, in `$XDG_STATE_HOME/tandem/devices.json` (0600).
The desktop uses `$XDG_STATE_HOME/tandem/local.token` (0600), valid over loopback only.
`GET /v1/health` → `{"ok":true,"protocol":1}`, nothing more.

## Security
A browser page can reach loopback, so: reject a WebSocket whose `Origin` is present and not `tauri://localhost`,
`http://tauri.localhost` or `https://tauri.localhost`. First client frame must be `hello` with a valid token within 5 s, else close 4401. Compare
hashes in constant time. A removed device is disconnected at once with 4403.
Admin messages (marked *local*) work only on the local token.

## Client → service
- `{"type":"hello","token","protocol":1,"client":"phone|desktop","can_approve":true}`
- `{"type":"subscribe","topics":["stats","procs","agents","phone"]}` replaces the previous set. Agents are always sent.
- `{"type":"phone_stats","phone":Phone}` from phones, at most every 5 s
- `{"type":"phone_notification","notification":{"id","app","title","text","at"}}` and `{"type":"phone_notification_removed","id"}`
- `{"type":"decide","approval_id","decision":"allow|deny"}`
- `{"type":"get_history","hours":24}`
- *local* `{"type":"ring_phone"}`, `{"type":"pair_start"}`, `{"type":"pair_cancel"}`, `{"type":"devices"}`, `{"type":"forget","device_id"}`, `{"type":"set_away","mode":"auto|on|off"}`
- `{"type":"ping"}` → `{"type":"pong"}`; both sides treat 45 s of silence as a dead link

## Service → client
- `{"type":"welcome","protocol":1,"laptop":{"name","os","kernel","cpu","threads","mem_total","disk_total"},"away":{"mode","active"},"demo":false}`
- `{"type":"stats","stats":Stats}` every 1 s while subscribed
- `{"type":"procs","procs":[{"name","detail","count","cpu","mem"}]}` every 2 s while subscribed, top 20 by CPU joined with top 20 by memory
- `{"type":"agents","agents":[Agent]}` on connect and on change
- `{"type":"phone","online","seen_at","phone":Phone|null,"notifications":[...]}` to desktops
- `{"type":"history","step_ms","start","cpu":[..],"mem":[..],"temp":[..],"battery":[..],"runs":[{"title","start","end"}]}`, 48 points for 24 h, nulls for gaps, `end` null if still going
- `{"type":"decided","approval_id","decision":"allow|deny|expired","by"}`
- `{"type":"away","mode","active"}`
- `{"type":"ring"}` to phones
- `{"type":"pairing","code","host","port","uri","expires_at"}`, `{"type":"devices","devices":[{"id","name","kind","online","seen_at"}]}`
- `{"type":"error","code","message"}` with `code` one of `bad_request`, `not_allowed`, `gone`, `offline`

## Shapes
Stats: `{"at","cpu","cores":[..],"mem_used","mem_total","swap_used","swap_total","temp","net_down","net_up","disk_used","disk_total","uptime_s","battery":{"level","state":"charging|discharging|full|idle","watts","minutes"}|null}`; `net_*` in bytes per second; `minutes` is to full when charging, to empty when discharging.
Agent: `{"id","tool":"claude","title","project","state":"needs|work|idle|done|failed","activity","started_at","updated_at","tokens","subagents","log":[{"at","text"}],"approval":Approval|null}`. `project` is the last folder name only, never a full path.
From the CLI: `blocked` or status `waiting` → needs; `working`/`busy` → work; `idle` → idle; `done`/`stopped` → done; `failed` → failed.
A `needs` agent without `approval` must be answered at the laptop; clients say so and show no buttons.
Approval: `{"id","tool","summary","command","expires_at"}`. `command` is what will run, up to 4000 characters, plus `"truncated":true` if cut; clients refuse remote approval of a truncated command.
Phone: `{"at","name","model","android","battery":{"level","charging","temp"},"mem_used","mem_total","disk_used","disk_total","network":"wifi|mobile|none|other","cpu":null}`
