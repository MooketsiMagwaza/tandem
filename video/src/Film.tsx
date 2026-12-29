import React, {useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react'
import {AbsoluteFill, Audio, cancelRender, continueRender, delayRender, staticFile, useCurrentFrame, useVideoConfig} from 'remotion'
import {captions, clamp, closeups, colours, DESK_FROM, deskAt, ease, FINALE, homeAt, light, mix, over, takeAt} from './direction'
import {Stage, type Finger, type Pictures} from './stage'

type Hand = [number, number | null, number | null][]
type Take = {marks: Record<string, number>; finger: Hand; frames: number; desk: number; home: {marks: Record<string, number>; finger: Hand; frames: number}}
type Setting = {take: Take; digits: [number, number][]}

const load = async (path: string) => {
	const r = await fetch(staticFile(path))
	if (!r.ok) throw new Error(path + ' is missing. Run npm run capture first.')
	return createImageBitmap(await r.blob(), {imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none'})
}
const name = (folder: string, n: number) => `film/${folder}/${String(n).padStart(4, '0')}.jpg`
const fonts = ['Inter', 'Doto'].map((family) => new FontFace(family, `url(${staticFile(`fonts/${family.toLowerCase()}.woff2`)})`, {weight: '100 900'}))

async function pictures(f: number, take: Take): Promise<Pictures> {
	const p = Math.min(Math.round(takeAt(f)), take.frames - 1),
		out: Pictures = {},
		jobs: Promise<unknown>[] = []
	const get = (key: 'phone' | 'desk', path: string) => jobs.push(load(path).then((i) => (out[key] = i)))
	const home = homeAt(f)
	get('phone', home === null ? name('phone', p) : name('home', Math.min(Math.round(home), take.home.frames - 1)))
	if (f >= DESK_FROM - 40) get('desk', name('desktop', clamp(deskAt(f), 0, take.desk - 1)))
	if (home === null) for (const [folder, c] of Object.entries(closeups)) {
		const from = take.marks[c.from]
		if (p >= from && p < take.marks[c.to]) jobs.push(load(name(folder, p - from)).then((image) => (out.close = {image, y: c.y, h: c.h})))
	}
	await Promise.all(jobs)
	return out
}
/** Places in dp where a close-up shows what [wanted] looks for, spread evenly. Loose dots land on them. */
async function spots(folder: keyof typeof closeups, n: number, [left, top, right, bottom]: number[], count: number, wanted: (r: number, g: number, b: number) => boolean) {
	const image = await load(name(folder, n)),
		c = new OffscreenCanvas(image.width, image.height),
		x = c.getContext('2d', {willReadFrequently: true})!,
		scale = image.width / 360,
		found: [number, number][] = []
	// Pictures are loaded upside down for the 3D side.
	x.translate(0, image.height)
	x.scale(1, -1)
	x.drawImage(image, 0, 0)
	image.close()
	const {data} = x.getImageData(0, 0, c.width, c.height)
	for (let i = 0; i < 90000 && found.length < count; i++) {
		const px = Math.floor((left + ((i * 0.7548776662) % 1) * (right - left)) * scale),
			py = Math.floor((top + ((i * 0.5698402909) % 1) * (bottom - top)) * scale),
			at = (py * c.width + px) * 4
		if (wanted(data[at], data[at + 1], data[at + 2])) found.push([px / scale, py / scale + closeups[folder].y])
	}
	if (found.length < 100) throw new Error(`Nothing to land on in the pictures of ${folder}`)
	return found
}
const chart = () => spots('day', 72, [0, 348, 360, 548], 900, (r, g, b) => r > 200 && g < 150 && b < 130)
const digits = () => spots('hero', 0, [20, 60, 340, 250], 1500, (r, g, b) => r < 110 && g < 50 && b < 50)
/** The finger, fading in as it lands and out as it leaves. */
function finger(p: number, take: {finger: Hand}): Finger {
	const until = take.finger.findLastIndex((t) => t[0] <= p)
	if (until < 0) return null
	const last = take.finger[until]
	if (last[1] === null) {
		const before = take.finger[until - 1]
		return {x: before[1]!, y: before[2]!, k: 1 - clamp((p - last[0]) / 14)}
	}
	let first = until
	while (first > 0 && take.finger[first - 1][1] !== null) first--
	return {x: last[1], y: last[2]!, k: clamp((p - take.finger[first][0] + 1) / 8)}
}

/** One title at a time. In between, the old and the new are blurred together and cut out again, so one melts into the other. */
const Title: React.FC<{f: number; titles: [number, string][]; side: 'left' | 'right' | 'top'}> = ({f, titles, side}) => {
	const n = titles.findLastIndex(([at]) => f >= at),
		k = n ? clamp((f - titles[n][0]) / 18) : 1,
		one = (part: number): React.CSSProperties => ({position: 'absolute', ...(side === 'top' ? {left: '50%', transform: 'translateX(-50%)'} : side === 'left' ? {right: 0} : {left: 0}), top: 0, whiteSpace: 'nowrap', opacity: Math.pow(part, 0.4), filter: part < 1 ? `blur(${Math.min(60, 7 / Math.max(part, 0.01) - 7)}px)` : undefined})
	return (
		<div style={{position: 'relative', width: '100%', height: 92, fontSize: 88, fontWeight: 600, letterSpacing: '-0.04em', lineHeight: '92px', filter: k < 1 ? 'url(#melt)' : undefined}}>
			{k < 1 && <div style={one(1 - ease(k))}>{titles[n - 1][1]}</div>}
			<div style={one(ease(k))}>{titles[n][1]}</div>
		</div>
	)
}
/** The words stand right beside the phone, level with what is lit on it, so that both can be seen in one look. */
const Words: React.FC<{f: number; w: number; h: number; stage: Stage}> = ({f, w, h, stage}) => (
	<>
		<svg width={0} height={0} style={{position: 'absolute'}}>
			<filter id="melt" x="-20%" y="-60%" width="180%" height="220%">
				<feColorMatrix values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 26 -10" />
			</filter>
		</svg>
		{captions.map((c) => {
			if (f < c.from || f > c.to) return null
			const {box} = light(f),
				[[edge, middle]] = stage.fromPhone(f, [[c.side === 'left' ? -8 : 368, box[1] + box[3] / 2]]),
				place: React.CSSProperties = c.side === 'left' ? {right: w - edge + 56, alignItems: 'flex-end'} : {left: edge + 56, alignItems: 'flex-start'}
			const line = (late: number): React.CSSProperties => {
				const k = over(f, c.from + late, c.from + late + 16),
					gone = over(f, c.to - 10, c.to)
				return {opacity: k * (1 - gone), transform: `translateY(${(1 - k) * 26 - gone * 12}px)`, filter: k < 1 || gone ? `blur(${(1 - k) * 8 + gone * 6}px)` : undefined}
			}
			return (
				<div key={c.from} style={{position: 'absolute', ...(c.side === 'top' ? {left: 0, top: 64, width: w, alignItems: 'center'} : {...place, top: clamp(middle, h * 0.24, h * 0.76) - (c.line ? 74 : 46)}), whiteSpace: 'nowrap', display: 'flex', flexDirection: 'column', color: (Array.isArray(c.dark) ? f >= c.dark[0] && f < c.dark[1] : c.dark) ? colours.INK : colours.BONE}}>
					<div style={line(0)}><Title f={f} titles={c.titles} side={c.side} /></div>
					<div style={{fontSize: 36, fontWeight: 400, letterSpacing: '-0.012em', lineHeight: 1.4, marginTop: 12, opacity: 0.85}}><div style={line(c.late ? c.late - c.from : 6)}>{c.line}</div></div>
				</div>
			)
		})}
	</>
)

const noise = (n: number) => ((Math.sin(n * 127.1) * 43758.5453) % 1 + 1) % 1
const LINE = 'Your laptop and your phone, each able to see the other.'
/** The name, in dots. They fly from here into the phone at the start, and come back from the laptop at the end. */
const Name: React.FC<{f: number; stage: Stage; digits: [number, number][]; w: number; h: number}> = ({f, stage, digits, w, h}) => {
	const ref = useRef<HTMLCanvasElement>(null)
	const late = f >= FINALE - 4,
		shown = f < 140 || late,
		left = w * 0.075
	const dots = useMemo(() => {
		const cols = 124,
			rows = 34,
			step = 6.9,
			c = document.createElement('canvas')
		c.width = cols
		c.height = rows
		const x = c.getContext('2d', {willReadFrequently: true})!
		x.font = '700 32px Inter'
		x.letterSpacing = '-0.6px'
		x.fillText('Tandem', 0, 27)
		const alpha = x.getImageData(0, 0, cols, rows).data,
			out: {x: number; y: number; r: number; u: number}[] = []
		// Column by column, so that none of them has to cross another.
		for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
			const a = alpha[(j * cols + i) * 4 + 3] / 255
			if (a > 0.3) out.push({x: left + i * step, y: h * 0.47 + (j - rows / 2) * step, r: step * 0.46 * (0.55 + 0.45 * a), u: i / cols})
		}
		return out
	}, [w, h])
	const marks = useMemo(() => [...digits].sort((a, b) => a[0] - b[0]), [digits])
	useLayoutEffect(() => {
		const x = ref.current?.getContext('2d')
		if (!x) return
		x.clearRect(0, 0, w, h)
		if (!shown) return
		const land = late ? [] : stage.fromPhone(f, dots.map((_, n) => marks[Math.floor((n / dots.length) * marks.length)]))
		const bars = late ? dots.map((d, n) => stage.fromDesk(FINALE, 0.34 + Math.floor(d.u * 48) / 48 * 0.62, 0.86 - noise(n + 1) * (0.25 + 0.4 * noise(Math.floor(d.u * 48) + 9)))) : []
		dots.forEach((d, n) => {
			let px = d.x,
				py = d.y,
				r = d.r
			if (late) {
				const k = ease((f - FINALE - d.u * 16 - noise(n + 5) * 12) / 52),
					lift = Math.sin(k * Math.PI)
				px = mix(bars[n][0], d.x, k) + lift * (noise(n + 11) - 0.5) * 90
				py = mix(bars[n][1], d.y, k) - lift * (90 + noise(n + 11) * 120)
				r = mix(3, d.r, k) * clamp((f - FINALE) / 6 + 0.4)
				x.fillStyle = `rgb(${mix(255, 18, k)},${mix(75, 16, k)},${mix(43, 14, k)})`
			} else {
				// In from the left, one column after the other, each a touch too big at first.
				const born = clamp((f + 6 - d.u * 26) / 9),
					k = ease((f - 88 - (1 - d.u) * 10 - noise(n + 5) * 8) / 26),
					lift = Math.sin(k * Math.PI)
				r *= born * (1 + 0.55 * Math.sin(born * Math.PI))
				px = mix(d.x, land[n][0], k)
				py = mix(d.y, land[n][1], k) - lift * (40 + noise(n + 11) * 90)
				r = mix(r, 8, k) * (1 - over(f, 124, 136))
				x.fillStyle = colours.INK
			}
			x.beginPath()
			x.arc(px, py, Math.max(0, r), 0, 7)
			x.fill()
		})
	}, [f, dots, marks, stage, w, h])
	const k = late ? over(f, FINALE + 62, FINALE + 80) : over(f, 44, 60) * (1 - over(f, 84, 96)),
		row = (size: number, top: number, opacity: number): React.CSSProperties => ({position: 'absolute', left, top, fontSize: size, letterSpacing: '-0.012em', color: colours.INK, opacity: opacity * k, transform: `translateY(${(1 - k) * 14}px)`})
	return (
		<>
			<canvas ref={ref} width={w} height={h} style={{position: 'absolute'}} />
			<div style={row(33, h * 0.61, 0.85)}>{LINE}</div>
			{late && <div style={row(22, h * 0.61 + 58, 0.6)}>Linux and Android. Filmed from the apps’ own demo, with sample data.</div>}
		</>
	)
}

export const Film: React.FC<{sound?: boolean}> = ({sound}) => {
	const f = useCurrentFrame(),
		{width, height} = useVideoConfig()
	const canvas = useRef<HTMLCanvasElement>(null),
		stage = useRef<Stage | null>(null)
	const [setting, set] = useState<Setting | null>(null)
	const [starting] = useState(() => delayRender('Setting up the studio'))
	useEffect(() => {
		const go = async () => {
			for (const font of fonts) document.fonts.add(await font.load())
			const [take, svg] = await Promise.all([fetch(staticFile('film/take.json')).then((r) => r.json()), fetch(staticFile('tandem.svg')).then((r) => r.text())])
			const dots = [...svg.matchAll(/cx="([\d.]+)" cy="([\d.]+)" r="([\d.]+)"/g)].map((m) => [+m[1], +m[2], +m[3]] as [number, number, number])
			stage.current = new Stage(canvas.current!, width, height, dots, await chart())
			set({take, digits: await digits()})
			continueRender(starting)
		}
		go().catch(cancelRender)
	}, [])
	useLayoutEffect(() => {
		if (!setting || !stage.current) return
		const wait = delayRender('Frame ' + f)
		let stale = false
		pictures(f, setting.take)
			.then((p) => {
				if (!stale) stage.current!.draw(f, p, finger(homeAt(f) ?? takeAt(f), homeAt(f) === null ? setting.take : setting.take.home))
				for (const i of [p.phone, p.desk, p.close?.image]) i?.close()
				continueRender(wait)
			})
			.catch(cancelRender)
		return () => {
			stale = true
		}
	}, [f, setting])
	return (
		<AbsoluteFill style={{background: colours.BONE, fontFamily: 'Inter'}}>
			<canvas ref={canvas} width={width} height={height} />
			{setting && stage.current && <Words f={f} w={width} h={height} stage={stage.current} />}
			{setting && stage.current && <Name f={f} stage={stage.current} digits={setting.digits} w={width} h={height} />}
			{sound && <Audio src={staticFile('film/sound.wav')} />}
		</AbsoluteFill>
	)
}
