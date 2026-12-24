// Where everything is at every frame. Pure numbers, so a frame always looks the same.
import {DP} from './models'

export const FPS = 60
/** The opening, before frame 0. Every other time in this file counts from the end of it. */
export const LEAD = 70
export const LENGTH = LEAD + 2432
/** The phone's take begins on this frame, and then runs at its own speed to its end. */
export const PHONE_FROM = 245
export const DESK_FROM = 1908
export const FINALE = 2208

export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x))
/** Starts and stops with no jolt: speed and its change are both zero at the ends. */
export const ease = (x: number) => ((x = clamp(x)), x * x * x * (x * (x * 6 - 15) + 10))
export const over = (f: number, from: number, to: number) => ease((f - from) / (to - from))
export const mix = (a: number, b: number, k: number) => a + (b - a) * k
/** Quick at first and then a long settling, like something thrown. */
const thrown = (x: number) => 1 - Math.pow(1 - clamp(x), 3.4)

/** What the camera looks at in centimetres, how far off it is, and how far round it has gone. */
export type Pose = {x: number; y: number; z: number; far: number; yaw: number; pitch: number; roll: number}
type Shot = {at: number; take: number; from: Partial<Pose>; to: Partial<Pose>}
const zero: Pose = {x: 0, y: 0, z: 0, far: 30, yaw: 0, pitch: 0, roll: 0}
const dp = (y: number) => (390 - y) * DP

// Each shot drifts slowly by itself, and takes over from the one before while both are moving. So the camera never stops dead.
const shots: Shot[] = [
	{at: -LEAD, take: 0, from: {x: -6.8, y: 4.1, far: 12.5, yaw: 0.5, pitch: -0.05, roll: 0.03}, to: {x: -6.5, y: 3.7, far: 8.4, yaw: 0.62, pitch: 0.08}},
	{at: 66, take: 46, from: {x: 7.4, y: 3.6, far: 9.6, yaw: 1.12, pitch: -0.12, roll: -0.08}, to: {x: 6.6, y: 0.6, far: 11, yaw: 0.72, pitch: 0}},
	{at: 128, take: 74, from: {far: 36, yaw: -0.34, pitch: 0.1}, to: {far: 32, yaw: 0.02, pitch: 0.03}},
	{at: 212, take: 60, from: {far: 31.5, yaw: 0, pitch: 0.03}, to: {far: 30.6, yaw: -0.05, pitch: 0}},
	{at: 300, take: 66, from: {y: dp(196), far: 8, yaw: 0.2, pitch: -0.14}, to: {y: dp(196), far: 7.1, yaw: -0.16, pitch: -0.06}},
	{at: 522, take: 56, from: {x: -2.1, y: dp(340), far: 12, yaw: -0.5, pitch: -0.12}, to: {x: -2.3, y: dp(360), far: 11, yaw: -0.2, pitch: 0.02}},
	{at: 800, take: 60, from: {x: 0, far: 30, yaw: 0.05, pitch: 0.02}, to: {x: 0, far: 29, yaw: 0.34, pitch: 0.04}},
	{at: 858, take: 56, from: {x: 2.3, y: dp(276), far: 12, yaw: 0.52, pitch: 0.05}, to: {x: 2.3, y: dp(284), far: 10.8, yaw: 0.24, pitch: -0.03}},
	{at: 944, take: 52, from: {x: -3.6, y: dp(360), far: 19, yaw: -0.2, pitch: 0}, to: {x: -3.6, y: dp(330), far: 18, yaw: -0.36, pitch: 0.03}},
	{at: 1052, take: 60, from: {x: -2.6, y: dp(420), far: 14.6, yaw: -0.4, pitch: -0.05}, to: {x: -2.3, y: dp(440), far: 12, yaw: -0.18, pitch: 0}},
	{at: 1186, take: 50, from: {x: -2.6, y: dp(250), far: 14, yaw: -0.2, pitch: 0.05}, to: {x: -2.6, y: dp(250), far: 13, yaw: 0.02, pitch: 0.02}},
	{at: 1274, take: 60, from: {x: 2.4, y: dp(400), far: 21, yaw: 0.5, pitch: 0.02}, to: {x: 2.4, y: dp(470), far: 18, yaw: 0.46, pitch: 0}},
	{at: 1340, take: 60, from: {x: 2, y: dp(520), far: 12.6, yaw: 0.54, pitch: -0.1}, to: {x: 2.2, y: dp(500), far: 11.4, yaw: 0.12, pitch: 0}},
	{at: 1572, take: 64, from: {x: -2.2, y: dp(330), far: 16.5, yaw: -0.46, pitch: 0.12}, to: {x: -2.4, y: dp(300), far: 13.2, yaw: -0.1, pitch: -0.02}},
	{at: 1850, take: 110, from: {x: -10.2, y: 0.6, z: -8, far: 54, yaw: -0.24, pitch: 0.1}, to: {x: -10.2, y: 0.4, z: -8, far: 47, yaw: 0.12, pitch: 0.07}},
]
export function camera(f: number): Pose {
	const drift = (s: Shot, i: number) => {
		const end = i + 1 < shots.length ? shots[i + 1].at + shots[i + 1].take : FINALE + 60,
			k = clamp((f - s.at) / (end - s.at)),
			pose = {...zero}
		for (const n in pose) {
			const key = n as keyof Pose
			pose[key] = mix(s.from[key] ?? 0, s.to[key] ?? 0, k)
		}
		return pose
	}
	let now = drift(shots[0], 0)
	shots.slice(1).forEach((s, i) => {
		const k = over(f, s.at, s.at + s.take)
		if (!k) return
		const next = drift(s, i + 1)
		for (const n in now) now[n as keyof Pose] = mix(now[n as keyof Pose], next[n as keyof Pose], k)
	})
	return now
}

const turn = Math.PI
/** The two phones. The first starts with its back to us and ends as the one we go into. */
export function phones(f: number) {
	const flick = (late: number) => thrown((f - 206 - late) / 100) * over(f, 206 + late - 14, 206 + late + 26)
	const a = flick(0),
		b = flick(7),
		centre = over(f, 296, 366),
		away = over(f, 292, 372)
	return {
		first: {x: mix(-4.7, 0, centre), y: Math.sin(f / 70) * 0.12 * (1 - centre), z: 0, yaw: turn + 0.22 * (1 - over(f, 60, 220)) + a * turn * 3, tilt: 0.03 * (1 - centre)},
		second: {x: mix(4.7, 19, away), y: Math.sin(f / 70 + 1.4) * 0.12, z: away * 2, yaw: -0.2 * (1 - over(f, 60, 220)) + b * turn * 2 + away * 0.9, tilt: -0.03},
	}
}
export const LIGHTS_ON = 244
/** How bright the phones' screens are. */
export const screens = (f: number) => over(f, LIGHTS_ON, LIGHTS_ON + 34) * (1 - over(f, FINALE, FINALE + 34))
/** The studio, which comes up from black and goes down again for the ending. It dips a little before every move, so each shot is lit afresh. */
export const studioLevel = (f: number) => {
	let dip = 0
	for (const s of shots) if (s.at > 300) dip = Math.max(dip, over(f, s.at - 12, s.at + s.take * 0.35) * (1 - over(f, s.at + s.take * 0.35, s.at + s.take + 20)))
	return mix(0.015, 1, over(f, 0, 76)) * (1 - 0.55 * dip) * (1 - over(f, FINALE, FINALE + 44))
}
/** The lamps go round slowly, and quicker during the flick, so that light runs along the edges. */
export const lamps = (f: number) => -1.5 + f * 0.0052 + over(f, 0, 130) * 1.3 + over(f, 200, 300) * 1.2
/** A narrow lamp that passes by with every new shot, to the left and to the right in turn. In radians round the phone. */
export function sweep(f: number) {
	let angle = -1.9
	shots.forEach((s, i) => (angle += (i % 2 ? 1 : -1) * -3.8 * (i ? over(f, s.at - 6, s.at + s.take + 34) : 0)))
	return angle
}

const themes = [
	[1, 0.07, 0.024], // vermilion, as light and not as paint
	[0.028, 0.07, 1],
	[0.58, 0.87, 0.042],
	[1, 0.35, 0.58],
]
const changes = [
	[1647, 1],
	[1699, 2],
	[1751, 3],
	[1803, 0],
]
/** The colour the app is set to. The room takes its light from it. */
export function tint(f: number): [number, number, number] {
	let now = themes[0]
	for (const [at, to] of changes) {
		const k = over(f, at + 3, at + 32)
		now = now.map((v, i) => mix(v, themes[to][i], k))
	}
	return now as [number, number, number]
}
/** A burst when something happens: the screens waking, a new colour, the approval, the laptop lighting up. */
export function burst(f: number) {
	let k = 0
	for (const [at, power] of [[262, 0.7], [1190, 1.5], ...changes.map((c) => [c[0] + 6, 0.8]), [1968, 0.8]]) if (f >= at) k += power * Math.min(1, (f - at) / 5) * Math.exp(-(f - at) / 22)
	return k
}

/** The dots of the opening: one, then a sphere, then the rims of three lenses. */
export const opening = (f: number) => ({grow: over(f, -LEAD + 4, -20), gone: over(f, 62, 96), spin: f * 0.03})
/** The agent's orb leaves the glass and lands as the chart on Day. */
export const LIFT = {seen: 1236, off: 1262, go: 1284, land: 1366}
/** The phone's twin: it stretches into the laptop's lid, and then the rest unfolds from behind it. */
export const twin = (f: number) => ({seen: f > 1872 && f < 1962, k: over(f, 1880, 1960), picture: over(f, 1900, 1944), whole: f >= 1962, unfold: over(f, 1954, 2018)})
export const deskLevel = (f: number) => 1 - over(f, FINALE, FINALE + 34)

/** The title melts from one word into the next, in time with what the finger does. */
export type Caption = {from: number; to: number; side: 'left' | 'right'; line: string; titles: [number, string][]}
export const captions: Caption[] = [
	{from: 556, to: 796, side: 'left', line: 'Every widget goes where you put it.', titles: [[0, 'Hold.'], [650, 'Move.'], [736, 'Stretch.']]},
	{from: 858, to: 964, side: 'right', line: 'Used so far, and when it resets.', titles: [[0, 'Both plans.']]},
	{from: 966, to: 1074, side: 'left', line: 'What each one is doing.', titles: [[0, 'Your agents.']]},
	{from: 1084, to: 1262, side: 'left', line: 'Then your fingerprint. Then it runs.', titles: [[0, 'It asks.'], [1130, 'You hold.'], [1192, 'Approved.']]},
	{from: 1376, to: 1576, side: 'right', line: 'All day, in dots.', titles: [[0, 'Your CPU.'], [1404, 'Memory.'], [1457, 'Heat.'], [1510, 'Battery.']]},
	{from: 1622, to: 1856, side: 'left', line: 'Pick a colour. Everything follows.', titles: [[0, 'Your light.'], [1649, 'Cobalt.'], [1701, 'Lime.'], [1753, 'Rose.'], [1805, 'Vermilion.']]},
]

/** Parts of the screen that were also filmed much larger: where they are in dp, and between which marks. */
export const closeups = {
	hero: {y: 34, h: 324, from: 'hero', to: 'tiles'},
	tiles: {y: 200, h: 360, from: 'tiles', to: 'swipe'},
	plans: {y: 100, h: 360, from: 'plans', to: 'scroll'},
	approve: {y: 34, h: 640, from: 'hold', to: 'back'},
	day: {y: 100, h: 560, from: 'day', to: 'look'},
} as const
