// Where everything is at every frame. Pure numbers, so a frame always looks the same.
import {DP} from './models'

export const FPS = 60
export const LENGTH = 2070
/** The phone's take begins on this frame of the film, and then runs at its own speed to its end. */
export const PHONE_FROM = 245
export const DESK_FROM = 1600
export const FINALE = 1846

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
	{at: 0, take: 0, from: {x: -6.9, y: 4.7, far: 8.4, yaw: 0.95, pitch: 0.16, roll: 0.06}, to: {x: -6.4, y: 3.4, far: 9.4, yaw: 0.5, pitch: 0.05}},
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
	{at: 1546, take: 96, from: {x: -10.2, y: 0.6, z: -8, far: 53, yaw: -0.2, pitch: 0.1}, to: {x: -10.2, y: 0.4, z: -8, far: 48, yaw: 0.1, pitch: 0.07}},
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
/** The studio, which comes up from black and goes down again for the ending. */
export const studioLevel = (f: number) => mix(0.05, 1, over(f, 0, 70)) * (1 - over(f, FINALE, FINALE + 44))
/** The lamps go round slowly, and quicker during the flick, so that light runs along the edges. */
export const lamps = (f: number) => -1.5 + f * 0.0052 + over(f, 0, 130) * 1.3 + over(f, 200, 300) * 1.2
export function desk(f: number) {
	return {seen: f > 1500, y: mix(-34, -9.4, over(f, 1520, 1636)), open: over(f, 1556, 1666), level: over(f, 1622, 1662) * (1 - over(f, FINALE, FINALE + 34))}
}

export type Caption = {from: number; to: number; side: 'left' | 'right'; title: string; line: string}
export const captions: Caption[] = [
	{from: 560, to: 790, side: 'left', title: 'Make it yours.', line: 'Hold to move. Pull to resize.'},
	{from: 884, to: 948, side: 'right', title: 'Claude and Codex.', line: 'What is left, and when it resets.'},
	{from: 976, to: 1050, side: 'left', title: 'Every agent.', line: 'What it is doing, as it happens.'},
	{from: 1090, to: 1270, side: 'left', title: 'Hold to approve.', line: 'Then confirm with a fingerprint.'},
	{from: 1374, to: 1536, side: 'right', title: 'The whole day.', line: 'And when your agents worked.'},
]

/** Parts of the screen that were also filmed much larger: where they are in dp, and between which marks. */
export const closeups = {
	hero: {y: 34, h: 324, from: 'hero', to: 'tiles'},
	tiles: {y: 200, h: 360, from: 'tiles', to: 'swipe'},
	plans: {y: 100, h: 360, from: 'plans', to: 'scroll'},
	approve: {y: 34, h: 640, from: 'hold', to: 'back'},
	day: {y: 100, h: 560, from: 'day', to: 'home'},
} as const
