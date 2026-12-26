# 2. Tailscale and nothing else

**Decided:** the phone reaches the laptop over Tailscale. Tandem has no relay, account or push service of its own.

A relay would have to be run, paid for and trusted with notifications and commands. Local discovery stops working when you leave the house, which is the moment
Tandem is for. Tailscale already solves both, with encryption between the two devices.

**The price:** both devices need Tailscale. And without a push service the phone has to hold a connection open to hear about anything while it is locked, so it
shows an ongoing notification. That can be switched off, and then Tandem is live only while it is open.
