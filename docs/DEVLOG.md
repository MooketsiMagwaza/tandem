# Dev log

How Tandem was made, with the wrong turns. The [changelog](../CHANGELOG.md) says what you get. This says what it took.

The first version came together in two days, 28 and 29 December 2026, in large pieces of work rather than small ones. Before it was published the history was put in
order: large commits were split by subject, branches that led nowhere were left out, and messages were made clearer. Each commit kept the date its work was first committed.
The split parts were built again one by one, but they were not written in those small steps.

## 28 December 2026

**The protocol came first.** Before any app, one page said what the two sides send each other. The service, the window and the phone app were then written against the same
page, each on its own branch, and met at the end. Most of what did not fit was found on paper.

**The look came from a prototype.** One HTML page ([`design/prototype.html`](../design/prototype.html)) held the dot display, the colours and the movement. Everything after
that was measured against it.

## 29 December 2026

**A window can be any shape.** A tiling window manager gives an app whatever is left over. The window now has a check that opens 11 pages at 12 sizes and follows each frame of a resize.
It has caught more than the tests have, including a missing import that left the Look page empty.

**Dragging a widget jittered.** Tiles were given a new place on every movement of the finger, and each of those started a new animation. Now the held tile follows the
finger with no animation at all, and the others move once per cell. It feels like the launcher because it works like the launcher.

**The music page changed the phone's volume and track while it scrolled.** The sliders took the same drag as the page. A slider now has to be meant.

**A waiting page said "Looking for sessions" for ever.** When Claude was not installed the service sent nothing, and the window could not tell nothing from not yet. Every page
now knows the difference between connecting, waiting, empty and offline, and the service sends an empty list when there is nothing.

**The release build crashed and the debug build did not.** Shrinking the app removed a constructor that a library calls by name. Release builds are opened on an emulator
before they go anywhere near a phone.

**The Codex mark was drawn wrong.** A tool had squeezed the numbers in the path together, and Android read them differently from a browser. A test now looks for that.

**A quick swipe opened a tile.** It ended before the pages had claimed it, so it looked like a tap. A tap now has to end where it started.

**Windows was a claim, not a fact.** The documentation said the window would build there. Trying it showed that it does not, because its connection and file sending use GTK's
libraries. The documentation now says Linux.

**The film showed what screenshots had not.** Filming the phone app one frame at a time put a cross on top of a widget's name, large on the screen. The film also could not
use the phone's clock: everything that waits had to be made to follow the camera. [How it was made](DEMO_VIDEO.md).

**"Status only" gave away too much.** The switch says a phone will not see what is run. A request waiting for approval showed its command all the same. A review of the code
against its own promises found that, along with a history file that was only trimmed at start, a service file that pointed to the wrong place in the Debian package, and
several sentences in these documents that claimed more than was true.

**A second phone could get an answer meant for the first.** With two phones connected, the window showed whichever had spoken last, which changed every few seconds. It now stays
with one until that one leaves, and every reply names the phone it is for. The same look at the code found session titles still reaching a phone when sharing was off.

**A forgotten phone left its last words behind.** Its music and calls stayed in the service after it was removed. Nothing a phone said now outlives its connection.

**The film was made four times.** One had music that did not fit, one was only shapes, and one followed a cursor and never showed the product. What worked was the plain thing: the real
apps, filmed one frame at a time, with tiles being moved by hand. The other films are gone from the project.

**The dots moved too far.** In the film a finger on the display pushed the number apart until nobody could read it. That was true in the apps as well, and both are fixed.

**One terminal was not enough.** It survived closing the app, but there was only one, with no name and no way to see it was still there. Now there is a list of what is running,
and Claude or Codex starts in a folder with one tap. They run through the login shell, because the service does not know where such tools are installed and the shell does.

## Still open

See the empty boxes on the [roadmap](../ROADMAP.md). The largest are frame rates measured on the S23, and a file sent both ways over a slow network.
