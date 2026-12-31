// A wall of phones, every one of them somebody's own. Each frame is drawn from its number alone.
import * as THREE from 'three'
import cut from './wall.json'
import {clamp, ease, mix, over, settle} from './direction'
import {DP, metal, PHONE, sheet, slab, lit, studio} from './models'

export const COLS = 7,
	ROWS = 6
const WIDE = PHONE.w + 1.5,
	TALL = PHONE.h + 1.5
/** The song: beats a minute, when the first beat is, in seconds, and the beat its kick comes in on. */
export type Tempo = {bpm: number; first: number; drop: number; two?: boolean}
/** Which cut it is, the beat of the drop, and the beat that the ending counts from. In the first cut they are the same. */
export type Cut = {two: boolean; drop: number; late: number}
export const cutOf = ({drop, two = false}: Tempo): Cut => ({two, drop, late: drop + (two ? cut.two.later : 0)})
export const HERO = {c: 3, r: 3}
/** The phone that stays at the end. After its last step it stands nearest to the camera. */
export const stays = (at: Cut) => ({c: 3, r: at.two ? 2 : 0})
/** The rows that stand side by side after the approval, one pair after the other, in the column of [HERO] and the next one. */
const PAIRS = [[4, 5, 0], [2, 1, 0]]
/** Which of the pairs' phones this is, if any: 0 to 2 on the left, and the same on the right. */
export const paired = (c: number, r: number) => (c === HERO.c || c === HERO.c + 1 ? ([PAIRS[c - HERO.c].indexOf(r), c - HERO.c] as const) : ([-1, 0] as const))

/** On the drop the ground changes, and again every second beat. */
export const floods = ({two, drop, late}: Cut): [number, string][] => [
	[-9, '#000000'],
	[drop, two ? cut.two.approved : '#ff4b2b'],
	...(two ? (cut.two.ground as [number, string][]).map(([at, colour]): [number, string] => [drop + at, colour])
		: ['#2f4bff', '#c9f03a', '#ff9fc8', '#000000', '#ff4b2b'].map((colour, i): [number, string] => [drop + cut.drop.colours[i], colour])),
	[late + cut.drop.ground, '#f5efe7'],
]
const step = (x: number) => Math.floor(x) + ease((x - Math.floor(x)) * 1.7)

/** How far a column has slid. Neighbours go opposite ways. It goes on every second beat, rests while one phone is looked at, and for two beats more once that is approved. Then it moves on every beat.
 *  In the second cut it stops after five of those steps, because then neighbours are level, and goes on by whole phones, so they stay level. */
const slid = (c: number, b: number, at: Cut) => {
	const {two, drop} = at,
		last = c === stays(at).c
	const rest = drop - 15,
		before = (step(clamp((b - rest) / 2, (8 - rest) / 2, 0)) * TALL) / 2 + (Math.min(b, 8) - 8) * 0.7
	// The column of the phone that stays comes to rest.
	const on = Math.max(0, b - drop - 2),
		{from, every} = cut.two.pairs,
		third = drop + from + every * 3,
		steps = !two ? step(last ? Math.min(on, 12) : on)
			: step(Math.min(on, 5)) + 4 * [1, 2].reduce((sum, k) => sum + over(b, drop + from + every * k - 0.1, drop + from + every * k + 1.6), 0) + step(clamp(b - third, 0, last ? 7 : 99)),
		after = (steps * TALL) / 4
	return (c % 2 ? 1 : -1) * (before + after)
}
export function spot(c: number, r: number, b: number, at: Cut) {
	const high = ROWS * TALL,
		y = (HERO.r - r) * TALL + slid(c, b, at) + (c % 2 ? 0 : TALL / 2) * (c === HERO.c ? 0 : 1)
	return {x: (c - HERO.c) * WIDE, y: ((((y + high / 2) % high) + high) % high) - high / 2}
}
type View = {x: number; y: number; far: number; back: number; roll: number; yaw: number}
export function view(b: number, cutAt: Cut): View {
	const {two, drop, late} = cutAt,
		one = stays(cutAt),
		end = spot(one.c, one.r, late + 14, cutAt),
		// Between the two that stand side by side.
		level = spot(HERO.c, PAIRS[0][0], drop + 8, cutAt).y + 2.6,
		wide = {x: 0, y: 0, far: 80, back: 0.6, roll: -0.36, yaw: 0}
	const shots: [number, number, View][] = [
		[0, 0, {x: 1, y: 3, far: 58, back: 0.62, roll: 0.4, yaw: 0}],
		[0, 11, {x: -1, y: 1, far: 74, back: 0.72, roll: 0.46, yaw: 0}],
		[7.5, 6, {x: 2, y: 0, far: 60, back: 0.5, roll: 0.3, yaw: 0.1}],
		[14.6, 4, {x: -1, y: 1, far: 56, back: 0.56, roll: -0.4, yaw: -0.08}],
		[drop - 17, 4, {x: 0, y: 3, far: 38, back: 0.05, roll: 0.03, yaw: -0.1}],
		[drop - 12, 12, {x: 0, y: 2.85, far: 34.5, back: 0, roll: 0, yaw: 0.05}],
		[drop - 0.1, cut.drop.camera, wide],
		...(two ? ([
			[drop + 5.2, 3.4, {x: WIDE / 2, y: level, far: 60, back: 0, roll: 0, yaw: -0.05}],
			[drop + 8.6, 11, {x: WIDE / 2, y: level, far: 55, back: 0, roll: 0, yaw: 0.05}],
			[drop + 18.8, 4, wide],
		] as [number, number, View][]) : []),
		[late + (two ? 10 : 4), 12, {x: -2, y: 2, far: 70, back: 0.5, roll: -0.5, yaw: -0.1}],
		// Square on to the one that stays, under its name.
		[late + 13.6, 4, {x: end.x, y: end.y - 0.65, far: 62.5, back: 0, roll: 0, yaw: 0}],
	]
	const now = {...shots[0][2]}
	for (const [at, take, to] of shots) {
		const x = take ? clamp((b - at) / take) : 1,
			k = take === cut.drop.camera ? settle(x) : ease(x)
		for (const n in now) now[n as keyof View] = mix(now[n as keyof View], to[n as keyof View], k)
	}
	return now
}
const noise = (n: number) => ((Math.sin(n * 127.1) * 43758.5453) % 1 + 1) % 1
/** When each phone lights up: the one in the middle first, then outwards. */
const wakes = (c: number, r: number) => {
	const far = Math.hypot((c - HERO.c) * 0.8, r - HERO.r + (c % 2 ? 0 : 0.5))
	return -3.2 + far * 1.7 + noise(c * 9 + r) * 1.4
}
export const waking = Array.from({length: COLS * ROWS}, (_, i) => wakes(Math.floor(i / ROWS), i % ROWS)).sort((a, b) => a - b)

const shadow = () => {
	const c = document.createElement('canvas')
	c.width = 128
	c.height = 224
	const g = c.getContext('2d')!
	g.filter = 'blur(11px)'
	g.beginPath()
	g.roundRect(30, 30, 68, 164, 14)
	g.fill()
	return new THREE.CanvasTexture(c)
}
const triangle = new THREE.BufferGeometry()
triangle.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3))
const vertexShader = 'varying vec2 at; void main(){ at=position.xy*.5+.5; gl_Position=vec4(position.xy,0.,1.); }'

export class WallStage {
	private scene = new THREE.Scene()
	private lens = new THREE.PerspectiveCamera(30, 1, 1, 400)
	private renderer: THREE.WebGLRenderer
	private phones: {group: THREE.Group; screen: THREE.MeshBasicMaterial; dark: THREE.MeshBasicMaterial; under: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>; c: number; r: number}[] = []
	private maps = new Map<string, THREE.Texture>()
	private touch = new THREE.Group()
	private raw: THREE.WebGLRenderTarget
	private sum: THREE.WebGLRenderTarget
	private quad = new THREE.Mesh(triangle)
	private flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
	private sheetScene = new THREE.Scene()
	private adder: THREE.ShaderMaterial
	private finish: THREE.ShaderMaterial

	constructor(canvas: HTMLCanvasElement, private width: number, private height: number) {
		this.renderer = new THREE.WebGLRenderer({canvas, alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true, powerPreference: 'high-performance'})
		this.renderer.setSize(width, height, false)
		this.renderer.setClearColor(0, 0)
		this.renderer.autoClear = false
		this.lens.aspect = width / height
		this.scene.environment = studio(this.renderer)
		const {w, h, d, r} = PHONE,
			body = slab(w, h, r, d, 0.24),
			front = slab(w - 0.12, h - 0.12, r - 0.06, 0.06, 0.028, 5),
			face = sheet(360 * DP, 780 * DP, 0.8),
			eye = new THREE.CircleGeometry(0.17, 32),
			side = new THREE.CapsuleGeometry(0.105, 1.9, 6, 16).scale(0.6, 1, 1),
			frame = metal(0x77726c, 0.3),
			glass = new THREE.MeshPhysicalMaterial({color: 0x020202, roughness: 0.1, clearcoat: 1}),
			black = new THREE.MeshBasicMaterial({color: 0}),
			shade = shadow()
		for (let c = 0; c < COLS; c++) for (let r2 = 0; r2 < ROWS; r2++) {
			const group = new THREE.Group(),
				screen = lit(),
				dark = new THREE.MeshBasicMaterial({color: 0, transparent: true})
			const put = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => {
				const mesh = new THREE.Mesh(g, m)
				mesh.position.set(x, y, z)
				group.add(mesh)
			}
			put(body, frame, 0, 0, 0)
			put(front, glass, 0, 0, d / 2 - 0.005)
			put(face, screen, 0, 0, d / 2 + 0.03)
			put(eye, black, 0, 780 * DP * 0.5 - 17 * DP, d / 2 + 0.05)
			put(face, dark, 0, 0, d / 2 + 0.06)
			put(side, frame, w / 2 + 0.01, 3.3, 0)
			const under = new THREE.Mesh(new THREE.PlaneGeometry(w * 1.88, h * 1.37), new THREE.MeshBasicMaterial({map: shade, color: 0, transparent: true, depthWrite: false}))
			under.renderOrder = -1
			this.scene.add(group, under)
			this.phones.push({group, screen, dark, under, c, r: r2})
		}
		const tip = new THREE.Mesh(new THREE.CircleGeometry(0.4, 48), new THREE.MeshBasicMaterial({color: 0xffffff, transparent: true, opacity: 0.35, depthWrite: false}))
		const rim = new THREE.Mesh(new THREE.RingGeometry(0.37, 0.42, 64), new THREE.MeshBasicMaterial({color: 0xffffff, transparent: true, opacity: 0.8, depthWrite: false}))
		this.touch.add(tip, rim)
		this.scene.add(this.touch)
		const full = {type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter}
		this.raw = new THREE.WebGLRenderTarget(width, height, full)
		this.sum = new THREE.WebGLRenderTarget(width, height, {...full, depthBuffer: false})
		const plain = {vertexShader, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, depthTest: false, depthWrite: false} as const
		this.adder = new THREE.ShaderMaterial({...plain, uniforms: {map: {value: this.raw.texture}, part: {value: 1}}, fragmentShader: 'uniform sampler2D map; uniform float part; varying vec2 at; void main(){ vec4 c=texture2D(map,at); gl_FragColor=vec4(min(c.rgb,vec3(1.2)),min(c.a,1.))*part; }'})
		// The page under it is in sRGB, so the picture is handed over in that, with its edges multiplied in.
		this.finish = new THREE.ShaderMaterial({
			...plain,
			uniforms: {map: {value: this.sum.texture}},
			fragmentShader: 'uniform sampler2D map; varying vec2 at; void main(){ vec4 c=texture2D(map,at); vec3 v=c.a>0.?clamp(c.rgb/c.a,0.,1.):vec3(0.); v=mix(v*12.92,1.055*pow(max(v,vec3(1e-5)),vec3(1./2.4))-.055,step(.0031308,v)); gl_FragColor=vec4(v*c.a,c.a); }',
		})
		this.sheetScene.add(this.quad)
	}
	private pose(b: number, at: Cut) {
		const {drop, late} = at,
			v = view(b, at),
			one = stays(at),
			all = floods(at)
		this.lens.position.set(v.x, v.y, 0).add(new THREE.Vector3(0, -Math.sin(v.back), Math.cos(v.back)).applyAxisAngle(new THREE.Vector3(0, 0, 1), v.roll).multiplyScalar(v.far))
		this.lens.position.x += Math.sin(v.yaw) * v.far
		this.lens.up.set(-Math.sin(v.roll), Math.cos(v.roll), 0)
		this.lens.lookAt(v.x, v.y, 0)
		this.lens.updateMatrixWorld()
		this.scene.environmentRotation.y = b * 0.045
		for (const p of this.phones) {
			const {x, y} = spot(p.c, p.r, b, at),
				far = Math.hypot(x, y)
			// Each new colour goes through them as a wave: they rise as it passes.
			let up = 0
			for (const [when] of all.slice(1)) {
				const k = (b - when - far * 0.016) * (when === drop ? 0.55 : 1.25)
				if (k > 0 && k < 1) up += Math.sin(k * Math.PI) ** 2 * (when === drop ? 3.4 : 2.6)
			}
			// At the end they turn away, one after the other, until only their edge is left. One goes on round:
			// on its edge its picture is changed for Home, and it comes back with that.
			const keeps = p.c === one.c && p.r === one.r,
				gone = keeps ? 0 : over(b, late + cut.drop.away + far * 0.022, late + cut.drop.away + 1.3 + far * 0.022),
				[from, to] = cut.drop.end.turn,
				half = keeps ? over(b, late + from, late + to) : 0,
				rest = b - late - to,
				turn = (half > 0.5 ? half - 1 : half) * Math.PI + (keeps && rest > 0 ? Math.sin(rest * 0.22) * 0.05 * ease(rest / 4) : 0)
			p.group.position.set(x, y, up + gone * 4 + Math.sin(half * Math.PI) * 3)
			p.group.rotation.set(0, gone * Math.PI * 0.5 + turn, 0)
			p.group.visible = p.under.visible = gone < 0.995
			p.under.position.set(x + 0.5 + up * 0.25, y - 0.7 - up * 0.3, -1.2)
			p.under.scale.set(Math.max(0.01, (1 - gone) * Math.abs(Math.cos(turn))), Math.max(0.01, 1 - gone), 1)
			// Fainter as they rise. Many soft shadows on top of each other would make mud of the colour.
			p.under.material.opacity = 0.34 / (1 + up * 1.2)
			const on = ease((b - wakes(p.c, p.r)) / 0.45)
			p.dark.opacity = 1 - on
		}
	}
	/** [pictures] is one image for each source. Phones that show the same one share it. */
	draw(b: number, blur: number, at: Cut, pictures: Map<string, ImageBitmap>, which: (c: number, r: number) => string, finger: {x: number; y: number; k: number} | null) {
		for (const [name, image] of pictures) {
			let t = this.maps.get(name)
			if (!t) {
				t = new THREE.Texture()
				t.colorSpace = THREE.SRGBColorSpace
				t.anisotropy = 16
				t.minFilter = THREE.LinearMipmapLinearFilter
				t.flipY = false
				this.maps.set(name, t)
			}
			t.image = image
			t.needsUpdate = true
		}
		for (const p of this.phones) {
			const t = this.maps.get(which(p.c, p.r))!
			if (p.screen.map !== t) {
				p.screen.map = t
				p.screen.needsUpdate = true
			}
		}
		this.touch.visible = !!finger && finger.k > 0
		if (finger) {
			const {x, y} = spot(HERO.c, HERO.r, b, at)
			this.touch.position.set(x + (finger.x - 180) * DP, y + (390 - finger.y) * DP, 0.6)
			this.touch.scale.setScalar(1.35 - 0.35 * finger.k)
			for (const [i, m] of this.touch.children.entries()) ((m as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = finger.k * (i ? 0.8 : 0.35)
		}
		const times = 20
		this.renderer.setRenderTarget(this.sum)
		this.renderer.clear()
		for (let i = 0; i < times; i++) {
			this.pose(b + ((i + 0.5) / times - 0.5) * blur, at)
			this.lens.setViewOffset(this.width, this.height, ((i * 0.7549) % 1) - 0.5, ((i * 0.5698) % 1) - 0.5, this.width, this.height)
			this.renderer.setRenderTarget(this.raw)
			this.renderer.clear()
			this.renderer.render(this.scene, this.lens)
			this.adder.uniforms.part.value = 1 / times
			this.quad.material = this.adder
			this.renderer.setRenderTarget(this.sum)
			this.renderer.render(this.sheetScene, this.flat)
		}
		this.lens.clearViewOffset()
		this.quad.material = this.finish
		this.renderer.setRenderTarget(null)
		this.renderer.clear()
		this.renderer.render(this.sheetScene, this.flat)
		this.renderer.getContext().finish()
	}
	/** Where the button of the phone in the middle is, in parts of the picture. The first colour comes out of it. */
	button(b: number, at: Cut): [number, number] {
		this.pose(b, at)
		const {x, y} = spot(HERO.c, HERO.r, b, at),
			v = new THREE.Vector3(x + (120 - 180) * DP, y + (390 - 520) * DP, 0.4).project(this.lens)
		return [clamp(v.x * 0.5 + 0.5), clamp(0.5 - v.y * 0.5)]
	}
}
