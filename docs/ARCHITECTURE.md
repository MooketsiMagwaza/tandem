# Architecture

Three programs and one protocol. The service collects, routes and decides who may do what. The other two show it, and look after what only their own device can do.

## The service, `core/tandemd`

One process, one shared `State` behind a lock that is never held across an await, and a set of small loops around it.

| Module | Job |
|---|---|
| `server`, `auth` | HTTP and WebSocket, who may do what, routing, slow clients |
| `state` | What is known now, who is connected, and what each of them has asked to hear |
| `metrics`, `process` | `/proc` and `/sys`. CPU and network need two samples, so the first answer has none |
| `agents`, `codex`, `transcript`, `thread` | Sessions, what they do, and their conversations |
| `usage` | How much of each plan is used, and how old that figure is |
| `approval`, `hooks` | Holding a permission request until somebody decides |
| `history` | A reading every 30 seconds, seven days, trimmed about once a day |
| `files`, `link`, `system` | Files, requests between phone and laptop, music, clipboard, lock |
| `network` | Opt-in roster, targeted messages and network-only PC grants. Guest sockets never enter the phone command dispatcher. [Network guide](guide/network.md) |
| `terminal` | A shell for a phone that was allowed one |

**On demand.** The process list costs something to build, so it is made only while a client is looking at it. The phone asks for one
reading a minute when it is out of sight.

**A slow client cannot hurt the others.** Events wait in one bounded queue. A client that falls behind it, or does not take a message within
four seconds, is closed. It connects again and starts from a fresh picture.

## The clients

Both keep one snapshot and apply each message to it in one place (`Feed.update` in Kotlin, `receive` in JavaScript). Everything on screen is worked out
from that snapshot, which is what makes the demo, the tests and the pictures possible: they feed it the same messages.

**What is missing is said in words.** Three stages cover the link: live, connecting, offline. The rules that turn a stage and an empty field into a
sentence are in one place on each side (`Status.kt`, `figures.mjs`). A dash is never the answer to "is it broken?".

**First paint.** The phone keeps the last numbers for a day, so a cold start has something to show. Readings, plan use and the laptop's name are kept: not program names,
titles, commands or notifications. There is a test for that.

**Widgets.** A layout is one big display and at most one of each widget. Showing a reading on the display trades places with its tile, so nothing is
ever there twice. Every change is a new value, which makes undo a list.

**Dots.** The display, the sparks, the chart and the meters are drawn, not laid out. On the phone one view draws all dots from reused buffers in a
single pass; on the desktop two `Path2D` objects per frame do the same. The fluid is a small velocity grid that falls asleep when nothing moves.

## A permission request, end to end

```mermaid
sequenceDiagram
  participant C as Claude Code
  participant S as tandemd
  participant P as Phone
  C->>S: PermissionRequest hook
  S->>S: Away? Can anyone connected approve?
  S->>P: Agent needs you, with the whole command
  P->>P: Hold 900 ms, then fingerprint or screen lock
  P->>S: decide(approval id, allow)
  S->>C: allow
  S->>P: decided
```

If nobody is away, nobody can approve, the service is down or 120 seconds pass, the hook returns nothing and Claude asks at the laptop as usual.
The phone never offers to approve a command it was not sent in full.

## Decisions

Why things are the way they are, one page each: [docs/decisions](decisions).
