// The tall film: a wall of phones, no two of them the same. Time is counted in beats, so that it fits a song: it needs
// the tempo, and the beat on which the kick comes in. On that beat the agent in the middle is approved.
import React, {useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react'
import {AbsoluteFill, cancelRender, continueRender, delayRender, staticFile, useCurrentFrame, useVideoConfig} from 'remotion'
import cut from './wall.json'
import {clamp, ease, over} from './direction'
import {floods, HERO, part, type Tempo, WallStage} from './wallstage'

export const wallFrames = ({bpm, first, drop}: Tempo) => Math.round((first + ((drop + cut.tail) * 60) / bpm) * 60)
const INK = '#0c0b0a',
	BONE = '#f5efe7',
	SOURCES = ['cobalt', 'agents-rose', 'day', 'running-cobalt', 'lime', 'day-cobalt', 'ember', 'running-day', 'bone', 'day-lime', 'rose', 'agents-lime', 'home']
/** The heat stands where the camera passes on its way to the agent, and changes places with another. */
const which = (c: number, r: number) => (c === HERO.c && r === HERO.r ? 'phone' : c === 3 && r === 2 ? 'ember' : c === 2 && r === 3 ? 'bone' : SOURCES[(c * 5 + r * 3) % SOURCES.length])
const inkOn = (ground: string) => (ground === '#000000' || ground === '#2f4bff' ? BONE : INK)

type Take = {marks: Record<string, number>; finger: [number, number | null, number | null][]; frames: number; home: {frames: number}; wall: Record<string, number>}
/** None but the one in the middle is ever seen large, so the rest are made smaller to save memory. */
const load = async (path: string, large = false) => {
	const r = await fetch(staticFile(path))
	if (!r.ok) throw new Error(path + ' is missing. Run npm run capture first.')
	return createImageBitmap(await r.blob(), {imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none', ...(large ? {} : {resizeWidth: 720, resizeQuality: 'high'})})
}
/** The app itself goes from asking to working in one frame. Here the one melts into the other, along with the colour around it. */
const melt = (under: ImageBitmap, top: ImageBitmap, k: number) => {
	const c = new OffscreenCanvas(top.width, top.height),
		x = c.getContext('2d')!
	x.drawImage(under, 0, 0)
	x.globalAlpha = k
	x.drawImage(top, 0, 0)
	under.close()
	top.close()
	return c.transferToImageBitmap()
}
/** There and back again, so that nothing on a phone ever jumps. */
const sway = (n: number, count: number) => {
	const at = Math.round(n) % (2 * (count - 1))
	return at < count ? at : 2 * (count - 1) - at
}
/** These three show their big number while the camera is with them, and only scroll after. */
const START: Record<string, number> = {day: cut.hops[0], rose: cut.hops[1], ember: cut.hops[3]}
/** What the phone in the middle shows. The press ends exactly on the drop. */
const heroAt = (f: number, t: Tempo, take: Take) => clamp(take.marks.approved + f - (t.first + (t.drop * 60) / t.bpm) * 60, take.marks.plans + 46, take.marks.back - 4)
function finger(p: number, take: Take) {
	const n = take.finger.findLastIndex((t) => t[0] <= p)
	if (n < 1 || p <= take.marks.plans + 46) return null
	const [at, x, y] = take.finger[n]
	if (x === null) return {x: take.finger[n - 1][1]!, y: take.finger[n - 1][2]!, k: 1 - clamp((p - at) / 14)}
	let from = n
	while (from > 0 && take.finger[from - 1][1] !== null) from--
	return {x, y: y!, k: clamp((p - take.finger[from][0] + 1) / 8)}
}

const lines = (drop: number) => [...cut.words, ...cut.after.words.map(([a, b, text]) => [drop + (a as number), drop + (b as number), text])] as [number, number, string[]][]
/** Two lines, each rising out of nothing behind an edge, and leaving the same way. */
const Words: React.FC<{b: number; drop: number; ink: string}> = ({b, drop, ink}) => (
	<div style={{position: 'absolute', left: 76, top: 212, color: ink, fontSize: 106, fontWeight: 600, letterSpacing: '-0.05em', lineHeight: 1.06}}>
		{lines(drop).map(([from, to, text]) => {
			if (b < from || b > to) return null
			return text.map((line, i) => {
				// Up like something lifted by hand: quick to leave, slow to arrive.
				const k = 1 - (1 - clamp((b - from - i * 0.3) / 2.1)) ** 4,
					gone = ease((b - to + 1.1 - i * 0.12) / 0.95)
				return (
					<div key={line} style={{overflow: 'hidden', paddingBottom: 14, marginBottom: -14}}>
						<div style={{transform: `translateY(${(1 - k) * 112 - gone * 112}%)`, whiteSpace: 'nowrap'}}>{line}</div>
					</div>
				)
			})
		})}
	</div>
)

/** The name, a column of dots at a time. */
const End: React.FC<{b: number; w: number}> = ({b, w}) => {
	const ref = useRef<HTMLCanvasElement>(null)
	const dots = useMemo(() => {
		const c = document.createElement('canvas')
		c.width = 124
		c.height = 34
		const x = c.getContext('2d', {willReadFrequently: true})!
		x.font = '700 32px Inter'
		x.letterSpacing = '-0.6px'
		x.fillText('Tandem', 0, 27)
		const {data} = x.getImageData(0, 0, 124, 34),
			out: [number, number, number][] = []
		for (let i = 0; i < 124; i++) for (let j = 0; j < 34; j++) if (data[(j * 124 + i) * 4 + 3] > 76) out.push([i, j, data[(j * 124 + i) * 4 + 3] / 255])
		return out
	}, [])
	useLayoutEffect(() => {
		const x = ref.current!.getContext('2d')!,
			s = 6.3,
			left = (w - 124 * s) / 2 + 10
		x.clearRect(0, 0, w, 300)
		x.fillStyle = INK
		for (const [i, j, a] of dots) {
			const k = clamp((b - i * 0.017) / 0.55)
			x.beginPath()
			x.arc(left + i * s, 20 + j * s, Math.max(0, s * 0.46 * (0.55 + 0.45 * a) * k * (1 + 0.6 * Math.sin(k * Math.PI))), 0, 7)
			x.fill()
		}
	}, [b, dots, w])
	const row = (at: number): React.CSSProperties => ({opacity: over(b, at, at + 1.8), transform: `translateY(${(1 - over(b, at, at + 1.8)) * 20}px)`})
	const {name, line, more, note} = cut.after.end
	return (
		<AbsoluteFill style={{color: INK, textAlign: 'center'}}>
			<canvas ref={ref} width={w} height={300} style={{position: 'absolute', top: 244}} />
			<div style={{position: 'absolute', left: 0, right: 0, top: 1392, fontSize: 43, letterSpacing: '-0.025em', lineHeight: 1.3}}>
				<div style={row(line - name)}>Your laptop and your phone,<br />each able to see the other.</div>
				<div style={{...row(more - name), marginTop: 18, fontSize: 33, fontWeight: 600}}>Free and open source. Linux and Android.</div>
				<div style={{...row(note - name), marginTop: 10, fontSize: 22, letterSpacing: 0}}><span style={{opacity: 0.6}}>Filmed from the app’s own demo, with sample data.</span></div>
			</div>
		</AbsoluteFill>
	)
}

export const Wall: React.FC<Tempo> = (tempo) => {
	const f = useCurrentFrame(),
		{width: w, height: h} = useVideoConfig(),
		{bpm, first, drop} = tempo,
		b = (f / 60 - first) / (60 / bpm)
	const canvas = useRef<HTMLCanvasElement>(null),
		stage = useRef<WallStage | null>(null)
	const [take, set] = useState<Take | null>(null)
	const [starting] = useState(() => delayRender('Hanging the phones'))
	useEffect(() => {
		const go = async () => {
			document.fonts.add(await new FontFace('Inter', `url(${staticFile('fonts/inter.woff2')})`, {weight: '100 900'}).load())
			stage.current = new WallStage(canvas.current!, w, h)
			set(await fetch(staticFile('film/take.json')).then((r) => r.json()))
			continueRender(starting)
		}
		go().catch(cancelRender)
	}, [])
	useLayoutEffect(() => {
		if (!take || !stage.current) return
		const wait = delayRender('Frame ' + f)
		let stale = false
		// On its edge the middle phone changes to Home. That is the start of the take, before the finger comes.
		const {turn, name} = cut.after.end,
			home = b - drop > (turn[0] + turn[1]) / 2,
			p = home ? Math.round(Math.min(30 + ((b - drop - turn[0]) * 3600) / bpm, take.marks.tiles - 30)) : Math.round(heroAt(f, tempo, take)),
			path = (folder: string, n: number) => `film/${folder}/${String(n).padStart(4, '0')}.jpg`
		const go = async () => {
			const list = b > drop + name ? ['phone'] : ['phone', ...SOURCES]
			const images = await Promise.all(list.map(async (s, i) => [s, await load(s === 'phone' ? path(s, p) : s === 'home' ? path(s, sway(90 + f * 0.8, take.home.frames)) : path('wall/' + s, sway(s in START ? 4 * (take.wall[s] - 1) + (f - (first + (START[s] * 60) / bpm) * 60) * 0.6 : i * 23 + f * 0.6, take.wall[s])), s === 'phone')] as const))
			const {approved} = take.marks,
				k = ease((p - approved + 2) / 34)
			if (!home && p > approved - 3 && k < 1) images[0] = ['phone', melt(await load(path('phone', approved - 3), true), images[0][1], k)]
			// Half of the time of a frame, like a shutter.
			if (!stale) stage.current!.draw(b, (0.5 / 60 / 60) * bpm, drop, new Map(images), which, home ? null : finger(p, take), {...part(p, take.marks, b, drop), ...(home && {k: 0})})
			for (const [, i] of images) i.close()
			continueRender(wait)
		}
		go().catch(cancelRender)
		return () => {
			stale = true
		}
	}, [f, take])
	const all = floods(drop),
		n = all.findLastIndex(([at]) => b >= at),
		// The approval spreads at once and then takes its time, like a drop in water. The other colours only pass through.
		k = all[n][0] === drop ? 1 - (1 - clamp((b - drop) / cut.after.approve.flood)) ** 2.4 : ease((b - all[n][0]) / 1.1)
	const from = n === 1 && stage.current ? stage.current.button(drop, drop) : ([[0.5, 0.5], [0.5, 0.6], [0.1, 0.9], [0.95, 0.3], [0.3, 1], [0.5, 0.45]] as [number, number][])[n]
	const circle = k < 1 ? `circle(${k * 125}% at ${from[0] * 100}% ${from[1] * 100}%)` : undefined
	const near = over(b, drop - 17, drop - 13) * (1 - over(b, drop, drop + cut.after.approve.camera * 0.8)),
		// At the end nothing may lie over the phone that stays.
		fade = 1 - over(b, drop + cut.after.away - 0.4, drop + cut.after.away + 1.2)
	/** The colour behind the phones, and again in front of the furthest of them, where the words are. */
	const layer = (colour: string, front: boolean, clip?: string) => (
		<AbsoluteFill style={{clipPath: clip, background: front ? fade ? `linear-gradient(${colour} ${(19.5 + 4 * near) * fade}%, ${colour}00 ${(38 - 11 * near) * fade}%)` : undefined : colour}}>
			{front ? (colour !== '#000000' || b < drop) && <Words b={b} drop={drop} ink={inkOn(colour)} /> : <AbsoluteFill style={{opacity: 0.1, backgroundImage: `radial-gradient(circle, ${inkOn(colour)} 24%, transparent 30%)`, backgroundSize: '27px 27px'}} />}
		</AbsoluteFill>
	)
	const both = (front: boolean) => (
		<>
			{circle && layer(all[n - 1][1], front)}
			{layer(all[n][1], front, circle)}
		</>
	)
	return (
		<AbsoluteFill style={{background: '#000', fontFamily: 'Inter'}}>
			{both(false)}
			<canvas ref={canvas} width={w} height={h} style={{position: 'absolute'}} />
			{both(true)}
			{take && b > drop + cut.after.end.name && <End b={b - drop - cut.after.end.name} w={w} />}
		</AbsoluteFill>
	)
}
