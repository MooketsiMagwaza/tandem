// Draws one frame of the film. It is given the frame number and the pictures for it, and keeps nothing from the frame before.
import * as THREE from 'three'
import {camera, desk, FINALE, lamps, mix, over, phones, screens, studioLevel, LIGHTS_ON} from './direction'
import {DP, LAPTOP, laptop, phone, studio} from './models'

export type Pictures = {phone?: ImageBitmap; second?: ImageBitmap; desk?: ImageBitmap; close?: {image: ImageBitmap; y: number; h: number}}
export type Finger = {x: number; y: number; k: number} | null

const picture = () => {
	const t = new THREE.Texture()
	t.colorSpace = THREE.SRGBColorSpace
	t.anisotropy = 16
	t.minFilter = THREE.LinearMipmapLinearFilter
	t.flipY = false
	return t
}
const triangle = new THREE.BufferGeometry()
triangle.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3))
const vertexShader = 'varying vec2 at; void main(){ at=position.xy*.5+.5; gl_Position=vec4(position.xy,0.,1.); }'

export class Stage {
	private scene = new THREE.Scene()
	private lens = new THREE.PerspectiveCamera(30, 16 / 9, 0.3, 400)
	private renderer: THREE.WebGLRenderer
	private one
	private two
	private laptop = laptop()
	private touch = new THREE.Group()
	private maps = {phone: picture(), second: picture(), desk: picture(), close: picture()}
	private raw: THREE.WebGLRenderTarget
	private sum: THREE.WebGLRenderTarget
	private flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
	private adder: THREE.ShaderMaterial
	private finish: THREE.ShaderMaterial
	private quad = new THREE.Mesh(triangle)
	private sheetScene = new THREE.Scene()

	constructor(canvas: HTMLCanvasElement, private width: number, private height: number, dots: [number, number, number][]) {
		this.renderer = new THREE.WebGLRenderer({canvas, antialias: false, alpha: false, preserveDrawingBuffer: true, powerPreference: 'high-performance'})
		this.renderer.setSize(width, height, false)
		this.renderer.setClearColor(0, 0)
		this.renderer.autoClear = false
		this.one = phone({frame: 0x55504b, back: 0x1c1917}, dots)
		this.two = phone({frame: 0xa84a34, back: 0xb02c14}, dots)
		this.scene.environment = studio(this.renderer)
		this.scene.add(this.one.group, this.two.group, this.laptop.group)
		const tip = new THREE.Mesh(new THREE.CircleGeometry(0.36, 48), new THREE.MeshBasicMaterial({color: 0xffffff, transparent: true, opacity: 0.3, depthWrite: false}))
		const rim = new THREE.Mesh(new THREE.RingGeometry(0.33, 0.37, 64), new THREE.MeshBasicMaterial({color: 0xffffff, transparent: true, opacity: 0.75, depthWrite: false}))
		this.touch.add(tip, rim)
		this.one.group.add(this.touch)
		this.lens.aspect = width / height
		const full = {type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter}
		this.raw = new THREE.WebGLRenderTarget(width, height, {...full, samples: 4})
		this.sum = new THREE.WebGLRenderTarget(width, height, {...full, depthBuffer: false})
		this.adder = new THREE.ShaderMaterial({
			uniforms: {map: {value: this.raw.texture}, part: {value: 1}},
			vertexShader,
			fragmentShader: 'uniform sampler2D map; uniform float part; varying vec2 at; void main(){ vec4 c=texture2D(map,at); gl_FragColor=vec4(min(c.rgb,vec3(4.)),min(c.a,1.))*part; }',
			blending: THREE.CustomBlending,
			blendSrc: THREE.OneFactor,
			blendDst: THREE.OneFactor,
			depthTest: false,
			depthWrite: false,
		})
		this.finish = new THREE.ShaderMaterial({
			uniforms: {map: {value: this.sum.texture}, glow: {value: 0}, middle: {value: new THREE.Vector2(0.5, 0.5)}, wide: {value: 1}, aspect: {value: width / height}, seed: {value: 0}, keep: {value: 1}},
			vertexShader,
			// The room behind: nearly black, warmer behind a lit screen. A little noise keeps the dark parts free of bands.
			fragmentShader: `uniform sampler2D map; uniform float glow,wide,aspect,seed,keep; uniform vec2 middle; varying vec2 at;
				float noise(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233))+seed)*43758.5453); }
				void main(){
					vec4 c=texture2D(map,at)*keep;
					vec2 d=(at-middle)*vec2(aspect,1.)/wide;
					vec3 room=vec3(.0035,.003,.0027)+vec3(.075,.0125,.005)*glow*exp(-dot(d,d)*4.2)+vec3(.007,.006,.0055)*exp(-dot(at-.5,at-.5)*5.);
					vec3 v=c.rgb+room*(1.-clamp(c.a,0.,1.));
					v=mix(v,1.-exp(-v*1.9),smoothstep(.98,1.6,max(v.r,max(v.g,v.b))));
					v=mix(v*12.92,1.055*pow(max(v,vec3(1e-5)),vec3(1./2.4))-.055,step(.0031308,v));
					gl_FragColor=vec4(v+(noise(at*917.)+noise(at*531.+3.)-1.)/255.,1.);
				}`,
			depthTest: false,
			depthWrite: false,
		})
		this.sheetScene.add(this.quad)
	}
	private show(map: THREE.Texture, image: ImageBitmap | undefined, material: THREE.MeshBasicMaterial) {
		if (!image) return
		if (map.image && (map.image as ImageBitmap).width !== image.width) map.dispose()
		map.image = image
		map.needsUpdate = true
		if (material.map !== map) {
			material.map = map
			material.needsUpdate = true
		}
	}
	private pose(f: number) {
		const p = phones(f),
			c = camera(f),
			d = desk(f)
		for (const [model, at] of [
			[this.one, p.first],
			[this.two, p.second],
		] as const) {
			model.group.position.set(at.x, at.y, at.z)
			model.group.rotation.set(0, at.yaw, at.tilt)
		}
		this.two.group.visible = f < 372
		this.two.patch.visible = false
		this.laptop.group.visible = d.seen
		this.laptop.group.position.set(-14.5, d.y, -15)
		this.laptop.group.rotation.y = 0.16
		this.laptop.lid.rotation.x = mix(Math.PI / 2, -0.26, d.open)
		this.laptop.screen.color.setScalar(d.level)
		// The studio lamps turn while the phones and the camera do their own thing.
		this.scene.environmentRotation.y = lamps(f)
		this.scene.environmentIntensity = studioLevel(f)
		this.lens.position.set(c.x + Math.sin(c.yaw) * Math.cos(c.pitch) * c.far, c.y + Math.sin(c.pitch) * c.far, c.z + Math.cos(c.yaw) * Math.cos(c.pitch) * c.far)
		this.lens.up.set(Math.sin(c.roll), Math.cos(c.roll), 0)
		this.lens.lookAt(c.x, c.y, c.z)
		this.lens.updateMatrixWorld()
		this.scene.updateMatrixWorld()
	}
	/** Where some corners land on the picture, to see how far things move in one frame. */
	private corners() {
		const out: THREE.Vector3[] = []
		for (const g of [this.one.group, this.two.group]) if (g.visible) for (const [x, y] of [[-3.4, 7], [3.4, 7], [-3.4, -7], [3.4, -7], [0, 0]]) out.push(new THREE.Vector3(x, y, 0.4).applyMatrix4(g.matrixWorld).project(this.lens))
		return out
	}
	draw(f: number, pictures: Pictures, finger: Finger) {
		this.show(this.maps.phone, pictures.phone, this.one.screen)
		this.show(this.maps.second, pictures.second, this.two.screen)
		this.show(this.maps.desk, pictures.desk, this.laptop.screen)
		const level = screens(f)
		this.one.screen.color.setScalar(pictures.phone ? level : 0)
		this.two.screen.color.setScalar(level)
		this.one.patch.visible = !!pictures.close
		if (pictures.close) {
			const {image, y, h} = pictures.close
			this.show(this.maps.close, image, this.one.close)
			this.one.close.color.setScalar(level)
			this.one.patch.scale.set(360 * DP, h * DP, 1)
			this.one.patch.position.y = (390 - y - h / 2) * DP
		}
		this.touch.visible = !!finger && finger.k > 0
		if (finger) {
			this.touch.position.set((finger.x - 180) * DP, (390 - finger.y) * DP, 0.42)
			this.touch.scale.setScalar(1.35 - 0.35 * finger.k)
			for (const [i, m] of this.touch.children.entries()) ((m as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = finger.k * (i ? 0.7 : 0.26)
		}
		// Blur the way a shutter does: several moments of the same frame, added together. More of them the faster it goes.
		this.pose(f - 0.25)
		const a = this.corners()
		this.pose(f + 0.25)
		let far = 0
		this.corners().forEach((v, i) => a[i] && Math.abs(v.x) < 2 && (far = Math.max(far, Math.hypot((v.x - a[i].x) * this.width, (v.y - a[i].y) * this.height) / 2)))
		const times = Math.min(40, Math.max(1, Math.ceil(far / 2.5)))
		this.renderer.setRenderTarget(this.sum)
		this.renderer.clear()
		for (let i = 0; i < times; i++) {
			this.pose(f + ((i + 0.5) / times - 0.5) * 0.5)
			this.renderer.setRenderTarget(this.raw)
			this.renderer.clear()
			this.renderer.render(this.scene, this.lens)
			this.adder.uniforms.part.value = 1 / times
			this.quad.material = this.adder
			this.renderer.setRenderTarget(this.sum)
			this.renderer.render(this.sheetScene, this.flat)
		}
		this.pose(f)
		const m = new THREE.Vector3(0, f > 296 ? 1 : 0, 0).applyMatrix4(this.one.group.matrixWorld).project(this.lens),
			u = this.finish.uniforms
		const both = 1 - over(f, 296, 366)
		u.middle.value.set(mix(m.x * 0.5 + 0.5, 0.5, both), mix(m.y * 0.5 + 0.5, 0.5, both))
		u.wide.value = mix(0.75, 1.15, both)
		u.glow.value = level * (f < LIGHTS_ON + 60 ? 1 : 0.8)
		u.keep.value = 1 - over(f, FINALE + 6, FINALE + 56)
		u.seed.value = (f % 97) * 0.13
		this.quad.material = this.finish
		this.renderer.setRenderTarget(null)
		this.renderer.render(this.sheetScene, this.flat)
		this.renderer.getContext().finish()
		return times
	}
	/** Where a point on the laptop's screen (from its top left, 0 to 1) is in the picture. The ending's dots start there. */
	fromDesk(f: number, x: number, y: number): [number, number] {
		this.pose(f)
		const v = new THREE.Vector3((x - 0.5) * LAPTOP.w, 10.45 + (0.5 - y) * LAPTOP.h, 0.05).applyMatrix4(this.laptop.lid.matrixWorld).project(this.lens)
		return [(v.x * 0.5 + 0.5) * this.width, (0.5 - v.y * 0.5) * this.height]
	}
}
