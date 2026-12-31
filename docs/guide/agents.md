# Answer your agents

Tandem finds Claude Code and Codex sessions by itself. To be asked on the phone when Claude wants to run something, Claude has to tell Tandem. That takes its hooks:

```sh
tandemd hooks print      # shows what would be added
tandemd hooks install    # adds it, and keeps a copy of your settings
```

`tandemd hooks remove` takes them out again.

## When you are asked

Choose it on the laptop, under **Look → Agents → Approve from your phone**.

- **When away**: only while you are not at the laptop.
- **Always**: also while you are.
- **Never**: Claude asks at the laptop, as it does without Tandem.

On the phone you see the whole command. Hold the button for a moment, then confirm with your fingerprint or screen lock. Nobody answers within two minutes? Then Claude asks at the laptop as usual.

A command that is too long to be sent in full can't be approved from the phone.

## Read and write back

Tap a session to read its conversation. What the phone may do is set on the laptop, in the same place as above. Reading is on and replying is off until you change it.

You can write to Codex, and to Claude when it runs inside tmux. A Claude session in a plain terminal window can be read, not written to. Start it from the phone and it always works.

## How much is left

Both plans are shown over five hours and over the week. For Claude's exact percentages, let Tandem write its status line: set `tandemd statusline` as the status line command in Claude's settings.
