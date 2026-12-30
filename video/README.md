# The film

Makes the video at the top of the main README. [How it works, and how to make it again](../docs/DEMO_VIDEO.md).

| | |
|---|---|
| `tools/capture.sh` | Films both apps' demos, frame by frame |
| `tools/sound.mjs` | Lays the recordings in `foley/` against the picture |
| `tools/loop.mjs` | Cuts the README's silent loop out of the film |
| `src/Wall.tsx`, `src/wallstage.ts` | The tall film: its words, and its phones and camera |
| `src/wall.json` | Its one timeline: words, the approval and the ending. Picture and sound both read it |
| `tools/render-wall.mjs`, `tools/finish-wall.mjs` | Draws it in pieces, on one computer or two, then joins them, sets the loudness and writes the file to post |
| `cover.html`, `tools/cover.sh` | The still picture for the GitHub profile: both screens leaning together |
| `tools/wall-sound.mjs`, `tools/mixer.mjs` | Its sound, and what lays recordings on a stretch of silence |
| `src/direction.ts` | Camera, light, timing and words |
| `src/models.ts` | The phone, the laptop, the shape between them, and the loose dots |
| `src/stage.ts` | Draws a frame: lamps, glow and motion blur |
| `src/Film.tsx` | Puts pictures, words and the ending together |
