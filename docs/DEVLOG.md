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

The first viewers liked the look of the films and got lost in them. Their eyes went back and forth between the words and a screen full of lit numbers. One thing is lit at a time now, and the words stand next to it.

## Keeping replies private

Status-only sharing still exposed commands through approval requests. A separate path leaked session titles. The service now filters both, and the phone clears the conversation when sharing stops.

With two phones connected, the desktop switched to whichever phone sent the latest update. A draft could end up in the wrong conversation. The window now keeps one phone selected until it disconnects and identifies the recipient on each reply.

## Returning to a session

The first terminal survived closing the phone app, but there was no way to tell what was running. The phone now lists named sessions. Picking a folder starts Claude or Codex through the login shell so the tools can use the search path configured there.

A full battery sometimes left the last column of `samples.csv` blank. The service now handles missing percentages when the battery reports full and caps readings above 100%. Three consecutive samples recorded `100.0` after the fix. The original cause is still uncertain.

## Pairing, dictation and device messages

A delayed handshake could leave the phone showing “Access lost” after the connection recovered. The app now retries with the saved pairing. The laptop can still revoke access when you remove a phone.

That was half of it. The laptop closed a late connection and a refused one with the same code, so a phone that had already failed once took a slow network for a removal. The two
have codes of their own now, and the phone wants to hear a refusal twice from an older laptop before it believes it. One test connects, says nothing until it is cut off and gets in
with the same pairing. Then it removes the phone and sees it stay out.

Typing `/voice` in a remote terminal sent the command to the laptop, where the microphone was out of reach. Tandem now opens dictation on Android so you can review the words before sending them.

The old Text button replaced the other device’s clipboard. The conversation now sends text directly between the two devices. Each side confirms receipt before the sender clears the draft.

## The first push

The first run on GitHub was red with every test green: the account had no room left for the pictures the phone job keeps. Keeping them is a help and not a check, so it can no longer fail the job.

The Debian package had only ever been built, not lived with. On an empty machine it installed, paired and forgot a phone without trouble. Removing it was the surprise: the files were
gone and the service was still running from memory. GitHub now installs and removes the package on every push.

Later the terminal test missed its one-second limit twice on GitHub and never here. It looked like a busy machine, but both runs took the same time to a hundredth of a second. The service read every sensor while holding
the lock that terminals, pairing and messages wait for, so one slow sensor stopped all of them. Making a sensor slow on purpose here failed the same line. The sensors are now read first and the lock is taken after.

## Two browsers without a server

The website should let somebody try Tandem with their own phone. The first worry was time: a browser looking for the other side gives up after a while, and holding up a phone takes a while. In Chromium the
laptop could still answer 50 seconds late. The second was size. A full session description makes a code too dense for a laptop camera, but only a key, a password, a fingerprint and an address differ each time.
The rest is written again on the other side, which left 120 to 200 characters.

## Device checks still open

On the Galaxy S23, reopen a running Claude conversation after closing the app, check dictation online and offline, and interrupt a large file transfer in each direction. Frame rates still need measuring. See the [roadmap](../ROADMAP.md) for release criteria.

## A number that stood still

Three versions of the roadmap were built, and every build still called itself 0.1.0. Nobody had decided that. The number was written in twelve places, and changing it was a chore for the day of a release that kept moving. One command changes them all now, and the number moves with the first new feature.

## Offline, with everything on

Now and then the phone said the laptop was offline while Tailscale was up and a ping went through. The connection had not expired. The phone had stopped trying. A phone that wakes on a slow network can be late with its first message, and the service answered “wrong token” when it meant “too late”. The app took that for a removal, dropped the link for good and switched off Stay connected. The service now tells the two apart, and the app only gives up when somebody removes it on the laptop.

## Widgets that fought back

Moving a widget took a long hold, then a handle of 16 dp that sat under a thumb, and on the laptop two tiles kept trading places under a hand that was not quite still. On both devices a tile now lifts almost at once while editing, trades places once, and has one large corner that settles on the nearest size it can have. Drawing the phone's screen after a real drag showed what no unit test could: the bar with the sizes covered the corner it was about. The page now moves the selected widget clear of it.

The laptop window also showed mostly the laptop. The phone is for looking at the laptop, so the laptop is for looking at the phone, and the service now remembers a week of what the phone says about itself.
