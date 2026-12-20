# Demo video

About 50 seconds, made with [Remotion](https://www.remotion.dev). 1920×1080 at 60 frames, and a 1080×1920 cut. Only demo data.

**The idea:** one dot carries the whole film. It is never cut away from; each scene is made out of the one before.

| | Seconds | What happens | How it becomes the next |
|---|---|---|---|
| 1 | 0–5 | A dot falls on a dark field. Ripples run out and leave a grid, which settles into **87%** | |
| 2 | 5–9 | A finger presses the figure and drags. The dots part and flow back | The camera pulls away |
| 3 | 9–14 | The display is one tile in the laptop window. The others spring in around it | One tile grows |
| 4 | 14–19 | It becomes the phone's screen. A sideways swipe turns the pages | The two devices move apart |
| 5 | 19–23 | A line of dots runs between them: *your own network, no server* | The line curls up |
| 6 | 23–30 | It is an agent's orb. It turns orange: **Needs you**. A thumb holds, a ring fills | The ring closes |
| 7 | 30–34 | The ring becomes a tick, and the tick falls into a stack of notifications | A card opens |
| 8 | 34–39 | It is a terminal. The cursor is the dot, and types one command | The cursor multiplies |
| 9 | 39–45 | Windows retile in five other colours, each showing another page | Every dot lets go |
| 10 | 45–50 | They gather into the word **Tandem** | |

**Rules**

- Changes take about 465 ms on `cubic-bezier(.2,.74,.22,1)`. Nothing swings past its place.
- One thing moves at a time. The rest is still, or drifting slowly.
- At most five words on screen, in Inter 600. Figures are in Doto.
- Motion blur only on the camera moves in 2, 4 and 9.
- Draw the dots with the app's own maths (`fluid.mjs`, the display's fields) and drive them from the frame number, so every render is the same.
- No music that needs a licence. Sound: soft ticks for dots, one low note for the approval.

**To do**

- [ ] `video/` project with one `Dot` component that all scenes share
- [ ] Scenes 1 to 3, reviewed before the rest is made
- [ ] Scenes 4 to 10
- [ ] Vertical cut: the devices are stacked instead of side by side
- [ ] A 12-second loop of scenes 1 to 4 for the top of the README
