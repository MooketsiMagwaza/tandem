// The phone and the laptop, built from shapes. One unit is a centimetre. No maker's mark on either.
import * as THREE from 'three'

/** The phone's screen is 360 by 780 dp. This turns dp into centimetres. */
export const DP = 6.62 / 360
export const PHONE = {w: 7.02, h: 14.72, d: 0.76, r: 1.02}
export const LAPTOP = {w: 30.4, h: 19, screenY: 0}

export const rounded = (w: number, h: number, r: number) => {
	const s = new THREE.Shape(),
		x = w / 2,
		y = h / 2
	s.moveTo(-x + r, -y)
	s.lineTo(x - r, -y)
	s.absarc(x - r, -y + r, r, -Math.PI / 2, 0, false)
	s.lineTo(x, y - r)
	s.absarc(x - r, y - r, r, 0, Math.PI / 2, false)
	s.lineTo(-x + r, y)
	s.absarc(-x + r, y - r, r, Math.PI / 2, Math.PI, false)
	s.lineTo(-x, -y + r)
	s.absarc(-x + r, -y + r, r, Math.PI, Math.PI * 1.5, false)
	return s
}
/** A rounded sheet whose picture runs from 0 to 1 across it. */
export const sheet = (w: number, h: number, r: number) => {
	const g = new THREE.ShapeGeometry(rounded(w, h, r), 24),
		p = g.attributes.position,
		uv = g.attributes.uv
	for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / w + 0.5, p.getY(i) / h + 0.5)
	return g
}
export const slab = (w: number, h: number, r: number, d: number, bevel: number, soft = 10) => {
	const g = new THREE.ExtrudeGeometry(rounded(w - bevel * 2, h - bevel * 2, r - bevel), {
		depth: d - bevel * 2,
		bevelEnabled: true,
		bevelThickness: bevel,
		bevelSize: bevel,
		bevelSegments: soft,
		curveSegments: 28,
	})
	g.translate(0, 0, -d / 2 + bevel)
	return g
}
export const metal = (color: number, roughness = 0.27) => new THREE.MeshPhysicalMaterial({color, metalness: 1, roughness})
const add = (to: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => {
	const mesh = new THREE.Mesh(g, m)
	mesh.position.set(x, y, z)
	to.add(mesh)
	return mesh
}

/** A screen gives its own light, so it is not lit. */
export const lit = () => new THREE.MeshBasicMaterial({color: 0xffffff, toneMapped: false})

export type Phone = ReturnType<typeof phone>
export function phone(tint: {frame: number; back: number}, dots: [number, number, number][]) {
	const group = new THREE.Group(),
		{w, h, d, r} = PHONE
	add(group, slab(w, h, r, d, 0.24), metal(tint.frame))
	// Front: black glass almost to the edge, the screen just inside it, and a clear layer that only reflects.
	const glass = new THREE.MeshPhysicalMaterial({color: 0x020202, roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.02})
	add(group, slab(w - 0.12, h - 0.12, r - 0.06, 0.06, 0.028, 5), glass, 0, 0, d / 2 - 0.005)
	const z = d / 2 + 0.027
	const screen = lit()
	add(group, sheet(360 * DP, 780 * DP, 0.8), screen, 0, 0, z)
	const close = lit()
	close.transparent = true
	const patch = add(group, new THREE.PlaneGeometry(1, 1), close, 0, 0, z + 0.002)
	const shine = new THREE.MeshPhysicalMaterial({
		color: 0,
		roughness: 0.3,
		metalness: 0,
		specularIntensity: 0.1,
		transparent: true,
		blending: THREE.AdditiveBlending,
		depthWrite: false,
	})
	add(group, sheet(w - 0.2, h - 0.2, r - 0.1), shine, 0, 0, z + 0.006)
	const black = new THREE.MeshBasicMaterial({color: 0x000000})
	const eye = 780 * DP * 0.5 - 17 * DP
	add(group, new THREE.CircleGeometry(0.185, 40), black, 0, eye, z + 0.004)
	add(group, new THREE.CircleGeometry(0.07, 30), new THREE.MeshPhysicalMaterial({color: 0x0a1020, roughness: 0.05, clearcoat: 1}), 0, eye, z + 0.0045)

	// Back: satin glass, with the mark set into it as slightly raised dots.
	const back = new THREE.Group()
	back.rotation.y = Math.PI
	back.position.z = -d / 2
	group.add(back)
	const satin = new THREE.MeshPhysicalMaterial({color: tint.back, roughness: 0.5, metalness: 0.35, clearcoat: 0.35, clearcoatRoughness: 0.35})
	add(back, slab(w - 0.12, h - 0.12, r - 0.06, 0.06, 0.028, 5), satin, 0, 0, 0.006)
	const mark = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 0.012, 20).rotateX(Math.PI / 2), metal(tint.frame, 0.18), dots.length)
	const m = new THREE.Matrix4()
	dots.forEach(([x, y, s], i) => mark.setMatrixAt(i, m.makeScale(s * 0.0078, s * 0.0078, 1).setPosition((x - 128) * 0.0078, (128 - y) * 0.0078 - 0.6, 0.04)))
	back.add(mark)
	for (const [i, y] of [5.9, 4.02, 2.14].entries()) {
		const lens = new THREE.Group()
		lens.position.set(-w / 2 + 1.42, y, 0.03)
		back.add(lens)
		// Seen from behind the lenses are on the left.
		const ring = add(lens, new THREE.CylinderGeometry(0.72, 0.75, 0.2, 72, 1, true).rotateX(Math.PI / 2), metal(tint.frame, 0.16), 0, 0, 0.09)
		ring.material.side = THREE.DoubleSide
		add(lens, new THREE.TorusGeometry(0.69, 0.036, 16, 80), metal(tint.frame, 0.12), 0, 0, 0.19)
		add(lens, new THREE.CircleGeometry(0.69, 72), new THREE.MeshPhysicalMaterial({color: 0x030304, roughness: 0.03, clearcoat: 1, clearcoatRoughness: 0.01}), 0, 0, 0.17)
		add(lens, new THREE.RingGeometry(0.33, 0.4, 60), metal(0x3a3a40, 0.3), 0, 0, 0.173)
		add(
			lens,
			new THREE.SphereGeometry(i === 1 ? 0.3 : 0.26, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2).scale(1, 1, 0.22),
			new THREE.MeshPhysicalMaterial({color: 0x0a1022, roughness: 0.02, clearcoat: 1, iridescence: 1, iridescenceIOR: 1.7}),
			0,
			0,
			0.172,
		)
	}
	add(back, new THREE.CircleGeometry(0.2, 40), new THREE.MeshPhysicalMaterial({color: 0xfff3dd, roughness: 0.35, clearcoat: 1}), -w / 2 + 2.75, 5.35, 0.038)

	// Sides: buttons, the aerial's plastic lines and the port.
	const button = (len: number) => new THREE.CapsuleGeometry(0.105, len, 8, 20).scale(0.6, 1, 1)
	add(group, button(1.9), metal(tint.frame, 0.2), w / 2 + 0.01, 3.3)
	add(group, button(0.95), metal(tint.frame, 0.2), w / 2 + 0.01, 1.05)
	const plastic = new THREE.MeshStandardMaterial({color: 0x141312, roughness: 0.6})
	for (const s of [-1, 1]) for (const y of [5.55, -5.55]) add(group, new THREE.BoxGeometry(0.02, 0.075, d * 0.72), plastic, s * (w / 2 - 0.006), y)
	add(group, new THREE.CapsuleGeometry(0.13, 0.62, 8, 20).rotateZ(Math.PI / 2), new THREE.MeshBasicMaterial({color: 0x050505}), 0, -h / 2 + 0.115)
	return {group, screen, close, patch, shine}
}

export type Laptop = ReturnType<typeof laptop>
/** The keys as they are on a real one: how wide each is, and what is printed on it. */
const KEYS: [number, string][][] = [
	[[1.5, 'esc'], ...Array.from({length: 12}, (_, i) => [1, 'F' + (i + 1)] as [number, string]), [1, '']],
	[...[...'`1234567890-='].map((c) => [1, c] as [number, string]), [1.5, 'delete']],
	[[1.5, 'tab'], ...[...'QWERTYUIOP[]\\'].map((c) => [1, c] as [number, string])],
	[[1.75, 'caps'], ...[..."ASDFGHJKL;'"].map((c) => [1, c] as [number, string]), [1.75, 'return']],
	[[2.25, 'shift'], ...[...'ZXCVBNM,./'].map((c) => [1, c] as [number, string]), [2.25, 'shift']],
	[[1, 'fn'], [1, 'ctrl'], [1, 'alt'], [1.25, 'super'], [5, ''], [1.25, 'super'], [1, 'alt'], [1, '←'], [1, '↕'], [1, '→']],
]
const UNIT = 27 / 14.5,
	ROW = 1.84,
	FIRST_ROW = 2.75
/** What is drawn on the deck: the letters, lit from below, and the holes of the speakers. */
const print = (w: number, deep: number) => {
	const c = document.createElement('canvas'),
		k = 128
	c.width = w * k
	c.height = deep * k
	const g = c.getContext('2d')!
	g.textAlign = 'center'
	g.textBaseline = 'middle'
	g.fillStyle = '#fff'
	KEYS.forEach((row, r) => {
		let x = (w - 27) / 2
		for (const [wide, name] of row) {
			const small = name.length > 1
			g.font = `500 ${(small ? 0.34 : 0.62) * k}px Inter, sans-serif`
			g.fillText(name, (x + (wide * UNIT) / 2) * k, (FIRST_ROW + r * ROW) * k)
			x += wide * UNIT
		}
	})
	const t = new THREE.CanvasTexture(c)
	t.anisotropy = 16
	return t
}
const holes = (w: number, h: number) => {
	const c = document.createElement('canvas'),
		k = 90
	c.width = w * k
	c.height = h * k
	const g = c.getContext('2d')!
	for (let y = 0.1; y < h; y += 0.2) for (let x = 0.1; x < w; x += 0.2) g.beginPath(), g.arc(x * k, y * k, 0.055 * k, 0, 7), g.fill()
	const t = new THREE.CanvasTexture(c)
	t.anisotropy = 16
	return t
}
export const LID = {w: 31.2, h: 20.2, r: 1.05, d: 0.4, y: 10.1, screen: 10.24}
export function laptop() {
	const group = new THREE.Group(),
		lid = new THREE.Group(),
		deck = new THREE.Group(),
		{w, h} = LID,
		deep = 21.6,
		flat = (g: THREE.BufferGeometry) => g.rotateX(-Math.PI / 2),
		body = metal(0xb4b4b8, 0.44),
		black = new THREE.MeshStandardMaterial({color: 0x060505, roughness: 0.6}),
		cap = new THREE.MeshPhysicalMaterial({color: 0x0b0a0a, roughness: 0.48, clearcoat: 0.25, clearcoatRoughness: 0.5})
	const base = add(deck, flat(slab(w, deep, 1.05, 0.95, 0.2, 10)), body, 0, -0.475, deep / 2)
	base.name = 'base'
	// The keys stand in one dark well, each with a bowl's edge that catches the lamps.
	add(deck, flat(sheet(27.35, ROW * 6 + 0.3, 0.42)), black, 0, 0.006, FIRST_ROW + ROW * 2.5)
	const shapes = new Map<string, THREE.BufferGeometry>()
	const key = (wide: number, tall: number, x: number, z: number) => {
		const name = `${wide} ${tall}`
		if (!shapes.has(name)) shapes.set(name, flat(slab(wide * UNIT - 0.2, tall, 0.2, 0.16, 0.05, 4)))
		add(deck, shapes.get(name)!, cap, x, 0.08, z)
	}
	KEYS.forEach((row, r) => {
		let x = -13.5
		for (const [wide, name] of row) {
			const at = x + (wide * UNIT) / 2,
				z = FIRST_ROW + r * ROW
			if (name === '↕') key(wide, 0.76, at, z - 0.43), key(wide, 0.76, at, z + 0.43)
			else key(wide, ROW - 0.2, at, z)
			x += wide * UNIT
		}
	})
	const letters = new THREE.MeshBasicMaterial({map: print(w, deep), color: new THREE.Color(1.1, 1.02, 0.95), transparent: true, opacity: 0.85, depthWrite: false, toneMapped: false})
	add(deck, flat(sheet(w, deep, 1)), letters, 0, 0.172, deep / 2)
	const grille = new THREE.MeshBasicMaterial({map: holes(1.2, 10.6), color: 0x050404, transparent: true, depthWrite: false})
	for (const side of [-1, 1]) add(deck, flat(sheet(1.2, 10.6, 0.1)), grille, side * 14.6, 0.008, FIRST_ROW + ROW * 2.5)
	// The pad is the same metal, with a thin dark line around it.
	add(deck, flat(sheet(13.3, 7.1, 0.5)), new THREE.MeshBasicMaterial({color: 0x0a0908}), 0, 0.006, 17.35)
	add(deck, flat(sheet(13.2, 7, 0.46)), metal(0xbcbcc0, 0.46), 0, 0.012, 17.35)
	// Where a finger opens it.
	add(deck, flat(slab(4.4, 0.5, 0.24, 0.05, 0.02, 3)), black, 0, -0.01, deep - 0.12)
	group.add(deck)
	const hinge = add(group, new THREE.CylinderGeometry(0.27, 0.27, w - 3.6, 40).rotateZ(Math.PI / 2), metal(0x1a1817, 0.42), 0, 0.02, -0.12)
	group.add(lid)
	add(lid, slab(w, h, LID.r, LID.d, 0.13, 10), body, 0, LID.y, -0.2)
	// Black glass up to a hair's width of metal. It hardly reflects, so the picture keeps its black.
	add(lid, sheet(w - 0.2, h - 0.2, LID.r - 0.1), new THREE.MeshPhysicalMaterial({color: 0x010101, roughness: 0.25, specularIntensity: 0.12}), 0, LID.y, 0.012)
	const screen = lit()
	add(lid, sheet(LAPTOP.w, LAPTOP.h, 0.5), screen, 0, LID.screen, 0.02)
	add(lid, new THREE.CircleGeometry(0.075, 24), new THREE.MeshPhysicalMaterial({color: 0x0a0d14, roughness: 0.1}), 0, h - 0.2, 0.022)
	return {group, lid, deck, screen, hinge}
}

/** Something between a phone and a laptop's lid. Its shape is made again for every moment. */
export function between() {
	const group = new THREE.Group(),
		body = new THREE.Mesh(new THREE.BufferGeometry(), metal(0x808084, 0.32)),
		glass = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshPhysicalMaterial({color: 0x020202, roughness: 0.12, clearcoat: 1})),
		before = lit(),
		after = lit(),
		one = new THREE.Mesh(new THREE.BufferGeometry(), before),
		two = new THREE.Mesh(new THREE.BufferGeometry(), after)
	before.transparent = after.transparent = true
	group.add(body, glass, one, two)
	const shape = (k: number, picture: number) => {
		const at = (a: number, b: number) => a + (b - a) * k,
			w = at(PHONE.w, LID.w),
			h = at(PHONE.h, LID.h),
			d = at(PHONE.d, LID.d),
			r = at(PHONE.r, LID.r)
		for (const m of [body, glass, one, two]) m.geometry.dispose()
		body.geometry = slab(w, h, r, d, at(0.24, 0.12), 6)
		glass.geometry = slab(w - 0.14, h - 0.14, r - 0.07, 0.05, 0.02, 3)
		glass.position.z = d / 2
		one.geometry = two.geometry = sheet(at(360 * DP, LAPTOP.w), at(780 * DP, LAPTOP.h), at(0.8, 0.5))
		one.position.set(0, at(0, LID.screen - LID.y), d / 2 + 0.03)
		two.position.set(0, at(0, LID.screen - LID.y), d / 2 + 0.033)
		before.opacity = 1
		after.opacity = picture
	}
	return {group, before, after, shape}
}

/** Loose dots that give their own light. */
export function cloud(count: number) {
	const mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), new THREE.MeshBasicMaterial({color: 0xffffff, toneMapped: false}), count)
	mesh.frustumCulled = false
	mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3)
	return mesh
}
/** Points spread evenly over a ball of radius 1. */
export const ball = (n: number) =>
	Array.from({length: n}, (_, i) => {
		const y = 1 - (2 * (i + 0.5)) / n,
			r = Math.sqrt(1 - y * y),
			a = i * Math.PI * (3 - Math.sqrt(5))
		return new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r)
	})

/** Softboxes in a dark room. The long ones are what slides along the metal. */
export function studio(renderer: THREE.WebGLRenderer) {
	const room = new THREE.Scene()
	const box = (x: number, y: number, z: number, w: number, h: number, power: number, color = 0xffffff) => {
		const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({color: new THREE.Color(color).multiplyScalar(power), side: THREE.DoubleSide}))
		m.position.set(x, y, z)
		m.lookAt(0, 0, 0)
		room.add(m)
	}
	box(-9, 3, 4, 1.6, 14, 9)
	box(9, 2, 3, 1.1, 13, 7)
	box(0, 10, 0, 12, 2.4, 5)
	box(4, 3, -10, 2, 12, 6)
	box(-5, -2, -10, 1.4, 12, 5)
	box(0, -9, 3, 10, 2, 0.8)
	const shell = new THREE.Mesh(new THREE.SphereGeometry(30, 32, 16), new THREE.MeshBasicMaterial({color: 0x0a0a0a, side: THREE.BackSide}))
	room.add(shell)
	const maker = new THREE.PMREMGenerator(renderer),
		map = maker.fromScene(room, 0.012, 0.1, 100).texture
	maker.dispose()
	return map
}
