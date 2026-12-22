# The film

34 seconds, 1920×1080 at 60 frames a second. It is made by the project in [`video/`](../video) from the two apps themselves.

**Nothing in it is drawn to look like the app.** The phone's screen is the real Android app, run by its own test setup, with real touches sent to it. The laptop's is the real
window. Both run their demo on a clock that only moves when a picture has been taken, so every one of the 60 frames in a second is there. The phones, the laptop and the light
are built from shapes in [`models.ts`](../video/src/models.ts).

| Seconds | What you see |
|---|---|
| 0–3.5 | Darkness. Light finds the lenses, then an edge, then two phones side by side |
| 3.5–5 | They flick round. The screens wake, and dots gather into the battery |
| 5–9 | Straight into the glass. A finger parts the dots, and they flow home |
| 9–13 | A widget is lifted, swapped and stretched |
| 13–17.5 | A swipe, what is left of both plans, then every agent |
| 17.5–21 | An agent asks. Hold, and it goes back to work |
| 21–25.5 | The whole day in dots |
| 25.5–31 | Back out of the phone. The laptop opens beside it, and shows the phone |
| 31–34.5 | The dots leave the laptop's chart and become the name |

## The rules it follows

- The camera never stops dead. Each shot drifts, and the next takes over while it is still moving.
- One thing at a time. When a finger moves, the camera is nearly still.
- Few words, and beside the phone, never over it.
- Blur comes from adding up to 40 moments of one frame, as a shutter would, so only what is fast is blurred.
- Every sound is made in [`sound.mjs`](../video/tools/sound.mjs). No music, no samples, no licences.
- It says that the data is made up.

One thing is left out: after the hold, a real phone also asks for a fingerprint. The caption says so.

## Making it again

You need what the phone app's tests need, Chromium, and about 2 GB free.

```sh
cd video
npm ci
npm run capture      # films both apps, about 3 minutes
npm run studio       # look through it
npm run render       # out/tandem.mp4
```

Camera, timing and captions are all in [`direction.ts`](../video/src/direction.ts).
[Remotion](https://www.remotion.dev) turns the frames into a video. It is free for people and for companies of up to three.
