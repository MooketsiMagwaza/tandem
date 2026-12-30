# The film

33 seconds, 1920×1080 at 60 frames a second. It is made by the project in [`video/`](../video) from the two apps themselves.

**Nothing in this one is drawn to look like the app.** The phone's screen is the real Android app, run by its own test setup, with real touches sent to it. The laptop's is the real
window's page, in Chromium. Both run their demo on a clock that only moves when a picture has been taken, so every one of the 60 frames in a second is there. The phone, the laptop and the light
are built from shapes in [`models.ts`](../video/src/models.ts).

| Seconds | What you see | What becomes what |
|---|---|---|
| 0–2 | The name on the left. The phone comes in on the right | |
| 2–3.5 | Home, from the top | The name's dots fly into the phone and become its battery |
| 3.5–8 | Tiles change places, one is stretched into a graph, another is pulled up to the top. The light goes along with each | The first tile's lift floods the background |
| 8–11 | How much of both plans is used, then the agent that needs you | The light slides from one to the other |
| 11–15 | An agent asks. First the command is lit, then the button. Hold, and it goes back to work | The hold fills the background along with the button, and the caption melts into the next |
| 15–19.5 | The day in dots: CPU, memory, heat, battery | The agent's orb comes apart and lands as the chart |
| 19.5–23 | Cobalt, lime, rose, and back | Each colour spreads from the finger over everything |
| 23–30 | The one turn on black, then both together on one floor | The phone stretches into the laptop, and a keyboard folds out |
| 30–33.5 | The name, where it began | The laptop's chart comes apart and spells it |

## The rules it follows

- The phone faces you, flat on a colour. It turns once, so that the turn means something.
- It moves on the beat, twice a second, and then holds still, so there is time to look.
- One thing at a time. When a finger moves, the camera does not.
- One thing is lit and the rest of the screen is dim. The light moves before the finger does, so you are already looking there.
- The words stand right beside the lit part and level with it. They are up before anything happens, and stay the same while it does. Only the approval has three steps.
- Things turn into each other where they can, dot by dot, instead of being cut.
- What happens on the screen changes the whole picture: the background takes the app's colour, and a hold fills it.
- Colour comes from the screens, never from the lamps. Black stays black and metal stays grey.
- Few words, never over the phone.
- Blur comes from adding up to 40 moments of one frame, as a shutter would, so only what is fast is blurred.
- It says that the data is made up.

## The sound

Tandem is a bicycle, so it sounds like one. There is no music, and nothing is synthesised.

- The clicks are a real rear wheel running out. It clicks as the name appears, as a finger drags, as the dots land, and every 12 degrees of the turn.
- An approval rings a real bicycle bell. The end rings it again, further away.
- The dots fly along real spokes. The heavier hits are old switches, a ratchet and a laptop. The phone knocks as it is set down.

[`sound.mjs`](../video/tools/sound.mjs) lays them against the picture. The recordings are in the public domain, and [`foley/`](../video/foley) says where each is from.

## The tall film

About half a minute, 1080×1920, for phones. A wall of them switches on, all of them lit and moving, and no two are the same: every one has its own layout, colour, battery and work. You are away
from your laptop, and you can still see every agent, every reading, all of it on your phone. Then one asks, and the camera goes to it. When it
is approved the colour spreads from the button, the camera pulls back, and the colours take over. At the end one phone stays, turns round once and stands under the name. These are the real app too, filmed
twelve times with different demo data.

There is a second cut, about six seconds longer, which shows more than the agents. After the approval the columns stop level with each other, so two phones stand side by side, and every fourth beat the next
two take their place: a message to an agent and a file on its way, widgets being moved and the next song, open terminals and what is running. Those five takes come from `pairs` in `FilmTest.kt`, and the times
are under `two` in [`wall.json`](../video/src/wall.json).

It sounds like a dial: every move of the wall is a notch, up to the approval. The agent knocks, a finger taps the glass, and the dial winds up while it holds the button. From the approval on there is only the song, until the last phone turns round. In the second cut the approval turns the wall green and lets the wheel spin until it stops; then the dial moves a notch for every new pair and colour, and each phone's own touch clicks on its side. Words and faces stay clear of the parts of the screen that the apps cover with their own buttons.

It is timed in beats. Give it a song's tempo, when its first beat is, and the beat its kick comes in on, and the approval lands there. The song itself is not in this repository.
[`wall.json`](../video/src/wall.json) has the words and all the times, [`Wall.tsx`](../video/src/Wall.tsx) draws the words and the colours, [`wallstage.ts`](../video/src/wallstage.ts) the phones and the camera.

## What the first viewers said

The first cut looked good and was hard to follow. The words were in one place, the action in another, and a whole screen of numbers was lit in between, so the eye went back and forth
looking for the point. It was worst in the tall film, where a dozen phones moved at once. The two rules about light and words come from that. The light is in `lights` in
[`direction.ts`](../video/src/direction.ts).

The tall film was dimmed the same way for a while, and it lost what people liked about it. It is there to catch the eye, so its wall is bright again, and it is made clear by short words in one place and a camera that goes to one phone when it matters.

To check a new cut, stop it anywhere and ask what it is about. If that takes more than a glance, too much is lit. For the tall film, that goes for the part with one phone.

## What is left out

One thing is left out of the first film: after the hold, a real phone also asks for a fingerprint. The caption says so.

## Making it again

You need what the phone app's tests need, Chromium, and about 2 GB free.

```sh
cd video
npm ci
npm run capture      # films both apps, about 3 minutes
npm run studio       # look through it
npm run render       # out/tandem.mp4, about 12 minutes
npm run render:tall  # out/pieces, about 13 minutes on a small laptop
npm run sound:tall   # out/wall.wav
npm run finish:tall  # out/wall.mp4, ready to post, and its cover
node tools/render-wall.mjs out/two --two 1; node tools/wall-sound.mjs 126.9 0.2 40 out/two.wav two  # the second cut, to be joined by finish-wall.mjs
npm run loop         # the silent loop at the top of the README
```

Pieces can come from two computers: give each its own `--from` and `--to`. For the first film, camera, light, timing and captions are all in [`direction.ts`](../video/src/direction.ts).
[Remotion](https://www.remotion.dev) turns the frames into a video. It is free for people and for companies of up to three.
