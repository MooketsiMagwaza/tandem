import React, {useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react'
import {AbsoluteFill, Audio, Img, cancelRender, continueRender, delayRender, staticFile, useCurrentFrame, useVideoConfig} from 'remotion'
import {captions, clamp, closeups, DESK_FROM, ease, FINALE, LEAD, mix, over, PHONE_FROM} from './direction'
import {Stage, type Finger, type Pictures} from './stage'

type Take = {marks: Record<string, number>; finger: [number, number | null, number | null][]; frames: number; second: number; desk: number}
type Setting = {take: Take; dots: [number, number, number][]}

const load = async (path: string) => {
	const r = await fetch(staticFile(path))
	if (!r.ok) throw new Error(path + ' is missing. Run npm run capture first.')
	return createImageBitmap(await r.blob(), {imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none'})
}
const name = (folder: string, n: number) => `film/${folder}/${String(n).padStart(4, '0')}.jpg`
const fonts = ['Inter', 'Doto'].map((family) => new FontFace(family, `url(${staticFile(`fonts/${family.toLowerCase()}.woff2`)})`, {weight: '100 900'}))

async function pictures(f: number, take: Take): Promise<Pictures> {
	const p = f - PHONE_FROM,
		out: Pictures = {},
		jobs: Promise<unknown>[] = []
	const get = (key: 'phone' | 'second' | 'desk', path: string) => jobs.push(load(path).then((i) => (out[key] = i)))
	if (p >= 0) get('phone', name('phone', Math.min(p, take.frames - 1)))
	if (p >= 0 && f < 375) get('second', name('second', Math.min(p, take.second - 1)))
	if (f >= DESK_FROM - 40) get('desk', name('desktop', Math.min(Math.max(0, f - DESK_FROM), take.desk - 1)))
	for (const [folder, c] of Object.entries(closeups)) {
		const from = take.marks[c.from]
		if (p >= from && p < take.marks[c.to]) jobs.push(load(name(folder, p - from)).then((image) => (out.close = {image, y: c.y, h: c.h})))
	}
	await Promise.all(jobs)
	return out
}
/** Where the lit dots of the first chart on Day are, in dp, for the agent's orb to land on. */
async function chart(take: Take) {
	const image = await load(name('day', 72)),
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
	for (let i = 0; i < 60000 && found.length < 900; i++) {
		const px = Math.floor(((i * 0.7548776662) % 1) * c.width),
			py = Math.floor((348 + ((i * 0.5698402909) % 1) * 200) * scale),
			at = (py * c.width + px) * 4
		if (data[at] > 200 && data[at + 1] < 150 && data[at + 2] < 130) found.push([px / scale, py / scale + closeups.day.y])
	}
	if (!take.frames || found.length < 100) throw new Error('No chart in the pictures of Day')
	return found
}
/** The finger, fading in as it lands and out as it leaves. */
function finger(p: number, take: Take): Finger {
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
const Title: React.FC<{f: number; titles: [number, string][]}> = ({f, titles}) => {
	const n = titles.findLastIndex(([at]) => f >= at),
		k = n ? clamp((f - titles[n][0]) / 30) : 1,
		one = (part: number): React.CSSProperties => ({position: 'absolute', left: 0, top: 0, whiteSpace: 'nowrap', opacity: Math.pow(part, 0.4), filter: part < 1 ? `blur(${Math.min(60, 7 / Math.max(part, 0.01) - 7)}px)` : undefined})
	return (
		<div style={{position: 'relative', height: 92, fontSize: 88, fontWeight: 600, letterSpacing: '-0.04em', lineHeight: '92px', filter: k < 1 ? 'url(#melt)' : undefined}}>
			{k < 1 && <div style={one(1 - ease(k))}>{titles[n - 1][1]}</div>}
			<div style={one(ease(k))}>{titles[n][1]}</div>
		</div>
	)
}
const Words: React.FC<{f: number; w: number}> = ({f, w}) => (
	<>
		<svg width={0} height={0} style={{position: 'absolute'}}>
			<filter id="melt" x="-20%" y="-60%" width="180%" height="220%">
				<feColorMatrix values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 26 -10" />
			</filter>
		</svg>
		{captions.map((c) => {
			if (f < c.from || f > c.to) return null
			const line = (late: number): React.CSSProperties => {
				const k = over(f, c.from + late, c.from + late + 24),
					gone = over(f, c.to - 16, c.to)
				return {opacity: k * (1 - gone), transform: `translateY(${(1 - k) * 34 - gone * 16}px)`, filter: k < 1 || gone ? `blur(${(1 - k) * 8 + gone * 6}px)` : undefined}
			}
			return (
				<div key={c.from} style={{position: 'absolute', top: 0, bottom: 0, width: w * 0.29, [c.side]: w * 0.065, display: 'flex', flexDirection: 'column', justifyContent: 'center', color: '#f5efe7'}}>
					<div style={line(0)}><Title f={f} titles={c.titles} /></div>
					<div style={{fontSize: 33, fontWeight: 400, letterSpacing: '-0.012em', lineHeight: 1.4, marginTop: 20, color: '#aca298', ...line(9)}}>{c.line}</div>
				</div>
			)
		})}
	</>
)

/** The laptop's lit dots let go of the glass and settle as the name. */
const Ending: React.FC<{f: number; stage: Stage | null; w: number; h: number; ready: boolean}> = ({f, stage, w, h, ready}) => {
	const ref = useRef<HTMLCanvasElement>(null)
	const dots = useMemo(() => {
		if (!ready || !stage || f < FINALE - 4) return null
		const c = document.createElement('canvas'),
			step = 7.4,
			cols = 150,
			rows = 34
		c.width = cols
		c.height = rows
		const x = c.getContext('2d', {willReadFrequently: true})!
		x.font = '700 32px Inter'
		x.letterSpacing = '-0.6px'
		x.textAlign = 'center'
		x.fillText('Tandem', cols / 2, 27)
		const alpha = x.getImageData(0, 0, cols, rows).data,
			out: {x: number; y: number; r: number; fx: number; fy: number; late: number; bend: number}[] = []
		const lit: [number, number, number][] = []
		for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
			const a = alpha[(j * cols + i) * 4 + 3] / 255
			if (a > 0.3) lit.push([i, j, a])
		}
		const noise = (n: number) => ((Math.sin(n * 127.1) * 43758.5453) % 1 + 1) % 1
		// Every dot starts on the chart that is on the laptop, column for column, so none of them has to cross another.
		lit.sort((a, b) => a[0] - b[0] || a[1] - b[1])
		lit.forEach(([i, j, a], n) => {
			const u = n / lit.length,
				[fx, fy] = stage.fromDesk(FINALE, 0.34 + Math.floor(u * 48) / 48 * 0.62, 0.86 - noise(n + 1) * (0.25 + 0.4 * noise(Math.floor(u * 48) + 9)))
			out.push({x: w / 2 + (i - cols / 2) * step, y: h * 0.53 + (j - rows / 2) * step, r: step * 0.46 * (0.55 + 0.45 * a), fx, fy, late: u * 26 + noise(n + 5) * 22, bend: (noise(n + 11) - 0.5) * 150})
		})
		return out
	}, [ready, stage, f >= FINALE - 4, w, h])
	useLayoutEffect(() => {
		const x = ref.current?.getContext('2d')
		if (!x) return
		x.clearRect(0, 0, w, h)
		if (!dots) return
		x.fillStyle = '#ff4b2b'
		x.beginPath()
		for (const d of dots) {
			const t = f - FINALE - d.late,
				k = ease(t / 78),
				born = clamp(t / 10 + 0.4),
				lift = Math.sin(k * Math.PI)
			// Once they are home a slow swell runs through them, the way it does in the app.
			const calm = over(f, FINALE + 90, FINALE + 130),
				px = mix(d.fx, d.x, k) + lift * d.bend * 0.6 + Math.sin(f * 0.035 + d.y * 0.03) * 1.1 * calm,
				py = mix(d.fy, d.y, k) - lift * (90 + d.bend) + Math.sin(f * 0.028 + d.x * 0.012) * 1.6 * calm,
				r = mix(3, d.r, k) * born
			x.moveTo(px + r, py)
			x.arc(px, py, r, 0, 7)
		}
		x.fill()
	}, [dots, f, w, h])
	const k = over(f, FINALE + 92, FINALE + 132),
		k2 = over(f, FINALE + 104, FINALE + 146)
	return (
		<>
			<canvas ref={ref} width={w} height={h} style={{position: 'absolute', opacity: over(f, FINALE - 4, FINALE + 6)}} />
			<Img src={staticFile('tandem.svg')} style={{position: 'absolute', left: w / 2 - 66, top: h * 0.2, width: 132, opacity: k, transform: `scale(${mix(0.86, 1, k)})`}} />
			<div style={{position: 'absolute', top: h * 0.71, width: '100%', textAlign: 'center', fontSize: 34, letterSpacing: '-0.012em', color: '#f5efe7', opacity: k2, transform: `translateY(${(1 - k2) * 18}px)`}}>
				Your laptop and your phone, each able to see the other.
			</div>
			<div style={{position: 'absolute', bottom: 44, width: '100%', textAlign: 'center', fontSize: 19, color: '#8a8178', opacity: k2}}>Filmed from the app’s own demo. Sample data throughout.</div>
		</>
	)
}

export const Film: React.FC<{sound?: boolean}> = ({sound}) => {
	const f = useCurrentFrame() - LEAD,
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
			stage.current = new Stage(canvas.current!, width, height, dots, await chart(take))
			set({take, dots})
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
				if (!stale) stage.current!.draw(f, p, f >= PHONE_FROM ? finger(f - PHONE_FROM, setting.take) : null)
				for (const i of [p.phone, p.second, p.desk, p.close?.image]) i?.close()
				continueRender(wait)
			})
			.catch(cancelRender)
		return () => {
			stale = true
		}
	}, [f, setting])
	return (
		<AbsoluteFill style={{background: '#0a0807', fontFamily: 'Inter'}}>
			<canvas ref={canvas} width={width} height={height} />
			<Words f={f} w={width} />
			{f >= FINALE - 4 && <Ending f={f} stage={stage.current} w={width} h={height} ready={!!setting} />}
			{sound && <Audio src={staticFile('film/sound.wav')} />}
		</AbsoluteFill>
	)
}
