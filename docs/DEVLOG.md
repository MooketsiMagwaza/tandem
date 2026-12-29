# Dev log

## Connecting the three apps

The [protocol](../protocol/PROTOCOL.md) defined what the laptop service, desktop window and Android app would send each other. The [HTML prototype](../design/prototype.html) set the layout and the way the dots moved.

## Opening a terminal and sending files

The first terminal let a paired phone open a shell on the laptop. The desktop could end that session. Once the phone could start more than one shell, the desktop needed a way to close just the one selected.

A file upload could stall if the laptop wrote a chunk but the phone missed the acknowledgement. When the phone retries, the service reports how many bytes it already has. The phone resumes from that offset.

## Testing the first build

One early bug showed up on laptops without Claude. The desktop kept saying “Looking for sessions” because the service never sent a result. Sending an empty list lets the window distinguish a completed search from a connection that’s still starting.

The Android release build crashed even though the debug build worked. The shrinker had removed a constructor that a library looked up by name. Opening the release build on an emulator caught the problem.

On a tiling desktop, resizing the window exposed a blank Look page caused by a missing import. The desktop check now opens 11 pages at 12 window sizes and inspects the frames during a resize.

## Filming the demo

Stepping through the [demo](DEMO_VIDEO.md) frame by frame exposed two layout bugs. The remove button covered a widget’s name, and dragging across the dot display pulled the digits too far apart to read. Both apps now limit how far the dots move.

## Keeping replies private

Status-only sharing still exposed commands through approval requests. A separate path leaked session titles. The service now filters both, and the phone clears the conversation when sharing stops.

With two phones connected, the desktop switched to whichever phone sent the latest update. A draft could end up in the wrong conversation. The window now keeps one phone selected until it disconnects and identifies the recipient on each reply.

## Returning to a session

The first terminal survived closing the phone app, but there was no way to tell what was running. The phone now lists named sessions. Picking a folder starts Claude or Codex through the login shell so the tools can use the search path configured there.

A full battery sometimes left the last column of `samples.csv` blank. The service now handles missing percentages when the battery reports full and caps readings above 100%. Three consecutive samples recorded `100.0` after the fix. The original cause is still uncertain.

## Pairing, dictation and device messages

A delayed handshake could leave the phone showing “Access lost” after the connection recovered. The app now retries with the saved pairing. The laptop can still revoke access when you remove a phone.

Typing `/voice` in a remote terminal sent the command to the laptop, where the microphone was out of reach. Tandem now opens dictation on Android so you can review the words before sending them.

The old Text button replaced the other device’s clipboard. The conversation now sends text directly between the two devices. Each side confirms receipt before the sender clears the draft.

## Device checks still open

On the Galaxy S23, reopen a running Claude conversation after closing the app, check dictation online and offline, and interrupt a large file transfer in each direction. Frame rates still need measuring. See the [roadmap](../ROADMAP.md) for release criteria.
