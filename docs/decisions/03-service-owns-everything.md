# 3. One service, two clients

**Decided:** `tandemd` collects everything and decides everything. The window and the phone are both clients of it, with the same protocol.

The phone has to work with the window closed, so the work could not live in the window. Once that was true, giving the window its own shortcuts would have meant two
versions of each rule. That did happen once: the window watched the clipboard as well as the service, each with its own switch, and turning one off did not turn
off the other. The window's version was removed.

**The price:** the window can do nothing without the service, so it has to say clearly when the service is not running, and offer to start it.
