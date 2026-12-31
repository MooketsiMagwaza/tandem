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
| `cover/`, `tools/cover.sh` | The still picture for the GitHub profile: both screens leaning together |
| `tools/wall-sound.mjs`, `tools/mixer.mjs` | Its sound, and what lays recordings on a stretch of silence |
| `src/direction.ts` | Camera, light, timing and words |
| `src/models.ts` | The phone, the laptop, the shape between them, and the loose dots |
| `src/stage.ts` | Draws a frame: lamps, glow and motion blur |
| `src/Film.tsx` | Puts pictures, words and the ending together |

## Headless

After capturing the app demos, run `tools/headless.sh /absolute/path/to/tandem-wall-v2-ktmelodies.mp4` from here. This cut needs the 2282-frame Wall v2 edit at 126.9 BPM, a C++17 compiler, pkg-config, Cairo with FreeType and WOFF2 support, libjpeg-turbo, Node and FFmpeg. The script renders the hardware and phone scenes, keeps the original approval sequence and copies the supplied audio without re-encoding. A second export uses the click track alone.

The MP4s and cover go in `out/` and stay out of Git. The mini represents a Linux host. The terminal is typeset from the CLI, and the phone uses demo captures. Use `tools/headless.sh still 2140` for a preview. Use a fresh `out/server/` after recapturing the app to invalidate cached clips.
