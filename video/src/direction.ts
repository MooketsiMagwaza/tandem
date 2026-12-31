// Where everything is at every frame. Pure numbers, so a frame always looks the same.
import {DP} from './models'

export const FPS = 60
/** The film is cut to 120 beats a minute. Things happen on a beat, and in between they hold still. */
export const BEAT = 30
export const FINALE = 60 * BEAT
export const LENGTH = 67 * BEAT

export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x))
/** Starts and stops with no jolt: speed and its change are both zero at the ends. */
export const ease = (x: number) => ((x = clamp(x)), x * x * x * (x * (x * 6 - 15) + 10))
/** Leaves softly, is quickest early on, and takes its time to arrive. */
export const settle = (x: number) => ease(clamp(x) ** 0.7)
export const over = (f: number, from: number, to: number) => ease((f - from) / (to - from))
export const mix = (a: number, b: number, k: number) => a + (b - a) * k
/** Quick at first and then a long settling, like something thrown. */
const thrown = (x: number) => 1 - Math.pow(1 - clamp(x), 3.4)


/** Which moment of the phone's take is on its screen. From each frame on, the take runs from the moment beside it, at the speed
 *  that follows. It waits for the name to land, and then the finger is a little quicker than it was. */
const cuts: [number, number, number?][] = [
	[0, 30],
	[50, 80, 0], // until 480 the other take is on, in which home is rearranged
	[480, 620], // both plans, then the list
	[660, 795], // one asks: held from 750, approved at 810
	[1012, 1151], // Day: memory
	[1057, 1204], // heat
	[1102, 1257], // battery
	[1170, 1372], // Look
	[1245, 1454],
	[1290, 1506],
	[1335, 1558],
	[1380, 1625], // Home again
	[1413, 80, 0], // from the top, while its back is to us
]
const LAST = FINALE + 16
export function takeAt(f: number) {
	// For the ending the phone is back where the film began.
	if (f >= LAST) return 80
	const [at, from, speed = 1] = cuts.findLast((c) => f >= c[0] - 0.5) ?? cuts[0]
	return Math.max(0, from + (f - at) * speed)
}
/** Home being rearranged is a take of its own. It begins on the picture the first one waits on. */
export const HOME = {from: 134, to: 480, speed: 1.09}
export const homeAt = (f: number) => (f >= HOME.from && f < HOME.to - 0.5 ? (f - HOME.from) * HOME.speed : null)
/** The laptop's take, without the part where nothing moves. */
export const DESK_FROM = 1500
export const deskAt = (f: number) => (f < DESK_FROM + 130 ? f - DESK_FROM : f - DESK_FROM + 45)

/** What the camera looks at in centimetres, how far off it is, and how far round it has gone. */
export type Pose = {x: number; y: number; z: number; far: number; yaw: number; pitch: number; roll: number}
/** [take] is how long it needs to get there. None is a cut. */
type Shot = {at: number; take?: number; pose: Partial<Pose>}
const zero: Pose = {x: 0, y: 0, z: 0, far: 30, yaw: 0, pitch: 0, roll: 0}
const dp = (y: number) => (390 - y) * DP
/** The name on the left, the phone on the right. The film starts and ends on it. */
const COVER = {x: -7.2, far: 30.5}

// Straight on, and still. The camera leaves that once, for the turn that makes a laptop out of the phone.
const shots: Shot[] = [
	{at: 0, pose: COVER},
	{at: 96, take: 40, pose: {x: -5, y: dp(405), far: 20.5}},
	{at: 480, pose: {x: 3.7, y: dp(262), far: 15}},
	{at: 566, take: 22, pose: {x: -4.7, y: dp(372), far: 19.5}},
	{at: 672, take: 24, pose: {x: -3.7, y: dp(400), far: 15.5}},
	{at: 750, take: 60, pose: {x: -3.3, y: dp(425), far: 13.6}},
	{at: 810, take: 18, pose: {x: -4.1, y: dp(262), far: 17}},
	{at: 900, take: 30, pose: {x: 4.9, y: 0, far: 30}},
	{at: 960, take: 28, pose: {x: 3.4, y: dp(488), far: 14}},
	{at: 1170, pose: {x: -4.1, y: dp(368), far: 18}},
	{at: 1376, take: 34, pose: {far: 34, yaw: -0.42, pitch: 0.12}},
	{at: 1452, take: 96, pose: {x: -8.6, y: -0.7, z: -8, far: 68, pitch: 0.24}},
	{at: FINALE, take: 44, pose: COVER},
]
export function camera(f: number): Pose {
	const now = {...zero}
	for (const s of shots) {
		const k = s.take ? over(f, s.at, s.at + s.take) : +(f >= s.at - 0.5)
		if (k) for (const n in now) now[n as keyof Pose] = mix(now[n as keyof Pose], s.pose[n as keyof Pose] ?? zero[n as keyof Pose], k)
	}
	return now
}

/** The turn. It is wound up a little, let go, and runs out like a wheel. */
export const TURN = {from: 1396, to: 1486}
export const turned = (f: number) => thrown((f - TURN.from) / (TURN.to - TURN.from)) * over(f, TURN.from - 12, TURN.from + 12) * Math.PI * 2 - 0.16 * over(f, 1380, TURN.from) * (1 - over(f, TURN.from, TURN.from + 14))
/** Where the laptop stands, and the height of the floor under both. */
export const DESK: [number, number, number] = [-17.4, -9.4, -15]
export const FLOOR = DESK[1] - 0.96
/** Once the camera is back, the phone is set down on the same floor. */
export const place = (f: number) => {
	const down = over(f, 1488, 1572) * (1 - over(f, FINALE, FINALE + 40))
	return {x: 15 * (1 - thrown((f - 22) / 30)) + 6.6 * down, y: (FLOOR + 7.38) * down, z: 5 * down, yaw: turned(f) - 0.26 * down}
}

/** The phone's twin: it stretches into the laptop's lid, and then the rest unfolds from behind it. */
export const twin = (f: number) => ({seen: f > 1472 && f < 1552, k: over(f, 1474, 1550), picture: over(f, 1511, 1521), whole: f >= 1552, unfold: over(f, 1544, 1608), sink: over(f, FINALE, FINALE + 34)})
/** How much of the dark studio there is, instead of a plain ground. */
export const studioLevel = (f: number) => over(f, 1376, 1400) * (1 - over(f, FINALE, FINALE + 24))
/** The lamps go round quickest during the turn, so that light runs along the edges. */
export const lamps = (f: number) => -0.6 + over(f, 1380, 1500) * 3.4 + over(f, 1500, FINALE) * 1.3
/** A narrow lamp that passes the metal once, with the turn, and once more as the laptop opens. */
export const sweep = (f: number) => -1.9 + 3.8 * over(f, 1390, 1490) - 3.8 * over(f, 1530, 1680)

type Colour = [number, number, number]
// As light, not as sRGB.
const INK: Colour = [0.0006, 0.0006, 0.0006],
	BONE: Colour = [0.913, 0.863, 0.799],
	VERMILION: Colour = [1, 0.07, 0.024],
	COBALT: Colour = [0.028, 0.07, 1],
	LIME: Colour = [0.58, 0.87, 0.042],
	ROSE: Colour = [1, 0.35, 0.58]
export const colours = {BONE: '#f5efe7', INK: '#0c0b0a'}
/** The ground is one colour. The next one cuts in, fills up from the left, or bursts from where the finger is (in dp on the phone). */
type Ground = {at: number; take?: number; colour: Colour; from?: [number, number]}
export const grounds: Ground[] = [
	{at: 0, colour: BONE},
	{at: 217, take: 26, colour: VERMILION, from: [95, 320]}, // the first tile comes off the screen
	{at: 480, colour: BONE},
	{at: 660, colour: INK},
	{at: 750, take: 60, colour: VERMILION}, // with the button
	{at: 1200, take: 24, colour: COBALT, from: [180, 243]},
	{at: 1245, take: 24, colour: LIME, from: [292, 243]},
	{at: 1290, take: 24, colour: ROSE, from: [68, 355]},
	{at: 1335, take: 24, colour: VERMILION, from: [68, 243]},
	{at: 1376, take: 22, colour: INK, from: [180, 390]},
	{at: FINALE, take: 34, colour: BONE, from: [180, 390]},
]
export function ground(f: number) {
	const i = grounds.findLastIndex((g) => f >= g.at - 0.5),
		now = grounds[i]
	// The hold fills at an even speed, as the button does.
	const k = !now.take ? 1 : now.from ? ease((f - now.at) / now.take) : clamp((f - now.at) / now.take)
	return {before: grounds[Math.max(0, i - 1)].colour, now: now.colour, k, from: now.from}
}
/** The agent's orb leaves the glass and lands as the chart on Day. In moments of the take. */
export const LIFT = {seen: 991, off: 1017, go: 1036, land: 1121}

/** The one thing to look at: a part of the phone's screen in dp, left, top, width and height. The rest goes dim, and the words stand beside it.
 *  None means that everything is lit. */
export type Box = [number, number, number, number]
type Light = {at: number; take: number; box: Box | null}
const lights: Light[] = [
	{at: 168, take: 24, box: [10, 242, 340, 160]}, // the two tiles that change places
	{at: 262, take: 24, box: [180, 242, 170, 262]}, // the one that is stretched
	{at: 334, take: 24, box: [6, 242, 348, 384]}, // what is pulled up, and the way it goes
	{at: 440, take: 24, box: null},
	{at: 480, take: 0, box: [6, 120, 348, 296]}, // both plans
	{at: 566, take: 12, box: null}, // the list scrolls
	{at: 606, take: 20, box: [8, 120, 344, 140]}, // the agent that needs you
	{at: 660, take: 0, box: null}, // its page opens
	{at: 684, take: 20, box: [8, 378, 344, 116]}, // what it wants to run
	{at: 738, take: 16, box: [8, 486, 344, 76]}, // the button
	{at: 810, take: 18, box: [0, 34, 360, 330]}, // back at work
	{at: 896, take: 20, box: null},
	{at: 980, take: 20, box: [6, 390, 348, 318]}, // the chart
	{at: 1170, take: 0, box: [8, 120, 344, 214]}, // the colours
	{at: 1366, take: 14, box: null},
]
/** Where the light is and how strong. Between two subjects it slides, so the eye can go along. Without one it stays where it was. */
export function light(f: number): {box: Box; k: number} {
	let box = lights[0].box!,
		k = 0
	for (const l of lights) {
		const go = l.take ? over(f, l.at, l.at + l.take) : +(f >= l.at - 0.5)
		if (!go) break
		// Coming on, there is nothing to slide from.
		if (l.box) box = k < 0.01 ? l.box : (box.map((v, i) => mix(v, l.box![i], go)) as Box)
		k = mix(k, l.box ? 1 : 0, go)
	}
	return {box, k}
}
/** At the end the laptop is what matters, and the phone beside it goes dim. */
export const deskLight = (f: number) => over(f, 1600, 1630) * (1 - over(f, FINALE - 16, FINALE))

/** One thought for each scene. It is there before the finger moves and does not change while something else does. Only the approval has three steps. */
export type Caption = {from: number; to: number; side: 'left' | 'right' | 'top'; dark?: boolean | [number, number]; line: string; late?: number; titles: [number, string][]}
export const captions: Caption[] = [
	{from: 140, to: 478, side: 'left', dark: true, line: 'Every widget goes where you put it.', titles: [[0, 'Your home.']]},
	{from: 482, to: 566, side: 'right', dark: true, line: 'Used so far, and when it resets.', titles: [[0, 'Both plans.']]},
	{from: 584, to: 659, side: 'left', dark: true, line: '', titles: [[0, 'One needs you.']]},
	{from: 686, to: 898, side: 'left', line: 'After your fingerprint, it runs.', late: 828, titles: [[0, 'It asks.'], [750, 'You hold.'], [810, 'Approved.']]},
	{from: 984, to: 1168, side: 'right', line: 'What the laptop did, in dots.', titles: [[0, 'Your day.']]},
	{from: 1172, to: 1370, side: 'left', dark: [1257, 1347], line: 'Pick one. Everything follows.', titles: [[0, 'Your colour.']]},
	{from: 1622, to: 1796, side: 'top', line: '', titles: [[0, 'And the other way round.']]},
]

/** Parts of the screen that were also filmed much larger: where they are in dp, and between which marks. */
export const closeups = {
	hero: {y: 34, h: 324, from: 'hero', to: 'tiles'},
	plans: {y: 100, h: 360, from: 'plans', to: 'scroll'},
	approve: {y: 34, h: 640, from: 'hold', to: 'back'},
	day: {y: 100, h: 560, from: 'day', to: 'look'},
} as const
