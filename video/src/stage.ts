// Draws one frame of the film. It is given the frame number and the pictures for it, and keeps nothing from the frame before.
import * as THREE from 'three'
import {RectAreaLightUniformsLib} from 'three/examples/jsm/lights/RectAreaLightUniformsLib.js'
import {burst, camera, clamp, deskLevel, ease, FINALE, lamps, LEAD, LIFT, LIGHTS_ON, mix, opening, over, phones, screens, studioLevel, sweep, tint, twin} from './direction'
import {ball, between, cloud, DP, LAPTOP, laptop, PHONE, phone, studio} from './models'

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
const UP = new THREE.Vector3(0, 1, 0)
const SPHERE = ball(420),
	CROWD = ball(900)
/** Where the opening's sphere hangs: behind the phone's back, in front of the middle lens. */
const HEART = new THREE.Vector3(PHONE.w / 2 - 1.42, 4.02, -2.4)
const at = (m: THREE.Matrix4, size: number) => m.makeScale(size, size, size)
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
	private middle = between()
	private first = cloud(420)
	private second = cloud(900)
	private passing = new THREE.RectAreaLight(0xffffff, 0, 1.6, 70)
	private colour = new THREE.RectAreaLight(0xffffff, 0, 9, 15)
	private near = new THREE.PointLight(0xffffff, 0, 60, 1.6)
	private touch = new THREE.Group()
	private maps = {phone: picture(), second: picture(), desk: picture(), close: picture()}
	private raw: THREE.WebGLRenderTarget
	private sum: THREE.WebGLRenderTarget
	private flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
	private adder: THREE.ShaderMaterial
	private finish: THREE.ShaderMaterial
	private quad = new THREE.Mesh(triangle)
	private sheetScene = new THREE.Scene()

	constructor(canvas: HTMLCanvasElement, private width: number, private height: number, dots: [number, number, number][], private chart: [number, number][]) {
		RectAreaLightUniformsLib.init()
		this.renderer = new THREE.WebGLRenderer({canvas, antialias: false, alpha: false, preserveDrawingBuffer: true, powerPreference: 'high-performance'})
		this.renderer.setSize(width, height, false)
		this.renderer.setClearColor(0, 0)
		this.renderer.autoClear = false
		this.one = phone({frame: 0x55504b, back: 0x1c1917}, dots)
		this.two = phone({frame: 0xa84a34, back: 0xb02c14}, dots)
		this.scene.environment = studio(this.renderer)
		this.scene.add(this.one.group, this.two.group, this.laptop.group, this.middle.group, this.first, this.second, this.passing, this.colour, this.near)
		const tip = new THREE.Mesh(new THREE.CircleGeometry(0.36, 48), new THREE.MeshBasicMaterial({color: 0xffffff, transparent: true, opacity: 0.3, depthWrite: false}))
		const rim = new THREE.Mesh(new THREE.RingGeometry(0.33, 0.37, 64), new THREE.MeshBasicMaterial({color: 0xffffff, transparent: true, opacity: 0.75, depthWrite: false}))
		this.touch.add(tip, rim)
		this.one.group.add(this.touch)
		this.lens.aspect = width / height
		const full = {type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter}
		this.raw = new THREE.WebGLRenderTarget(width, height, {...full, samples: 4})
		this.sum = new THREE.WebGLRenderTarget(width, height, {...full, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter})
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
			uniforms: {map: {value: this.sum.texture}, glow: {value: 0}, middle: {value: new THREE.Vector2(0.5, 0.5)}, wide: {value: 1}, aspect: {value: width / height}, seed: {value: 0}, keep: {value: 1}, turn: {value: 0}, shine: {value: 0}, tint: {value: new THREE.Vector3()}},
			vertexShader,
			// The room behind: nearly black, with slow beams, and coloured by whatever the screens show. Bright things glow.
			// A little noise keeps the dark parts free of bands.
			fragmentShader: `uniform sampler2D map; uniform float glow,wide,aspect,seed,keep,turn,shine; uniform vec2 middle; uniform vec3 tint; varying vec2 at;
				float noise(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233))+seed)*43758.5453); }
				vec3 soft(float level,float wide){
					vec3 s=vec3(0.);
					for(int i=0;i<8;i++){ float a=float(i)*.7854+.3; s+=max(textureLod(map,at+vec2(cos(a)/aspect,sin(a))*wide,level).rgb-.32,0.); }
					return s/8.;
				}
				float beam(vec2 p,float lean,float where,float narrow){ float d=(p.x+p.y*lean-where)*narrow*(1.25-at.y*.5); return exp(-d*d)*smoothstep(-.15,1.1,at.y); }
				void main(){
					vec4 c=texture2D(map,at)*keep;
					vec2 p=(at-.5)*vec2(aspect,1.),d=(at-middle)*vec2(aspect,1.)/wide;
					vec3 room=vec3(.0035,.003,.0027)+tint*.085*glow*exp(-dot(d,d)*4.2)+vec3(.007,.006,.0055)*exp(-dot(at-.5,at-.5)*5.);
					float a=beam(p,.42,sin(turn*.7)*1.1,2.6),b=beam(p,-.3,cos(turn*.53+1.)*1.2,3.4);
					room+=(mix(vec3(1.,.93,.88),tint,.55)*a+mix(vec3(.9,.95,1.),tint,.8)*b)*.022*shine;
					vec3 v=c.rgb+room*(1.-clamp(c.a,0.,1.));
					v+=(soft(3.,.012)*.13+soft(5.,.045)*.16+soft(6.5,.12)*.14)*keep;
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
			c = camera(f)
		for (const [model, at] of [
			[this.one, p.first],
			[this.two, p.second],
		] as const) {
			model.group.position.set(at.x, at.y, at.z)
			model.group.rotation.set(0, at.yaw, at.tilt)
		}
		this.two.group.visible = f < 372
		this.two.patch.visible = false
		// The laptop stands still from the start. What moves is the phone's twin, which becomes its lid, and the deck behind it.
		const t = twin(f),
			lid = this.laptop.lid
		this.laptop.group.position.set(-14.5, -9.4, -15)
		this.laptop.group.rotation.y = 0.16
		lid.rotation.x = -0.26
		this.laptop.group.visible = t.unfold > 0
		lid.visible = t.whole
		// From flat against the back of the lid, under it, and forward to where a hand would rest.
		this.laptop.deck.rotation.x = mix(-Math.PI / 2 + 2 * Math.PI, 0, t.unfold) - 0.26 * (1 - t.unfold)
		this.laptop.deck.position.set(0, -0.5 * (1 - t.unfold), -1.9 * (1 - over(t.unfold, 0.15, 0.6)))
		this.laptop.deck.scale.setScalar(mix(0.86, 1, t.unfold))
		this.laptop.screen.color.setScalar(deskLevel(f))
		this.middle.group.visible = t.seen
		if (t.seen) {
			this.middle.shape(t.k, t.picture)
			this.laptop.group.updateMatrixWorld()
			const to = new THREE.Vector3(0, 10.3, -0.2).applyMatrix4(lid.matrixWorld),
				turned = new THREE.Quaternion().setFromRotationMatrix(lid.matrixWorld)
			this.middle.group.position.set(mix(0, to.x, t.k), mix(0, to.y, t.k) + Math.sin(t.k * Math.PI) * 1.6, mix(-0.9, to.z, over(t.k, 0, 0.8)))
			this.middle.group.quaternion.identity().slerp(turned, t.k)
			this.middle.group.rotateY(Math.sin(t.k * Math.PI) * -0.55)
		}
		// The studio lamps turn while the phones and the camera do their own thing.
		this.scene.environmentRotation.y = lamps(f)
		this.scene.environmentIntensity = studioLevel(f)
		const [r, g, b] = tint(f),
			lit = Math.max(screens(f), 0),
			pop = burst(f),
			angle = sweep(f)
		this.passing.position.set(Math.sin(angle) * 13, 5, Math.cos(angle) * 13)
		this.passing.lookAt(0, 0, 0)
		this.passing.intensity = studioLevel(f) * 5
		// The screens' own colour, thrown back at the metal and at the laptop's keys.
		this.colour.color.setRGB(r, g, b)
		this.colour.position.set(-Math.sin(angle * 0.5 + f * 0.01) * 16, 2, 9)
		this.colour.lookAt(-4, -2, -4)
		this.colour.intensity = lit * (2.4 + pop * 7)
		this.near.color.setRGB(mix(r, 1, 0.12), mix(g, 1, 0.12), mix(b, 1, 0.12))
		this.near.position.set(-6, -1, -4)
		this.near.intensity = lit * t.unfold * 240
		this.loose(f)
		this.lens.position.set(c.x + Math.sin(c.yaw) * Math.cos(c.pitch) * c.far, c.y + Math.sin(c.pitch) * c.far, c.z + Math.cos(c.yaw) * Math.cos(c.pitch) * c.far)
		this.lens.up.set(Math.sin(c.roll), Math.cos(c.roll), 0)
		this.lens.lookAt(c.x, c.y, c.z)
		this.lens.updateMatrixWorld()
		this.scene.updateMatrixWorld()
	}
	/** The two flights of dots: into the lenses at the start, and from the agent's orb to the chart. */
	private loose(f: number) {
		const m = new THREE.Matrix4(),
			v = new THREE.Vector3(),
			to = new THREE.Vector3(),
			c = new THREE.Color(),
			o = opening(f)
		this.first.visible = o.gone < 1
		if (this.first.visible) {
			this.one.group.updateMatrixWorld()
			const out = 1 - o.gone
			SPHERE.forEach((p, i) => {
				const ring = i % 3,
					a = (Math.floor(i / 3) / 140) * Math.PI * 2 + f * 0.012 * (ring - 1.4),
					k = ease((f + 26 - (p.y + 1) * 11 - (i % 7)) / 58)
				// The lenses are on the phone's back, so they are found through it, wherever it has turned to.
				to.set(PHONE.w / 2 - 1.42 + Math.cos(a) * 0.72, [5.9, 4.02, 2.14][ring] + Math.sin(a) * 0.72, -PHONE.d / 2 - 0.24)
				v.copy(p).applyAxisAngle(UP, o.spin).multiplyScalar(1.45 * (0.02 + 0.98 * o.grow) * (1 + 0.05 * Math.sin(f * 0.09 + p.y * 3)))
				v.add(HEART).lerp(to, k)
				v.z -= Math.sin(k * Math.PI) * 1.5
				v.applyMatrix4(this.one.group.matrixWorld)
				const face = 0.5 - 0.5 * Math.sin(Math.atan2(p.z, p.x) + o.spin),
					bright = mix(0.35 + 1.5 * face, 1.9, k) * out * Math.min(1, (f + LEAD) / 14)
				this.first.setMatrixAt(i, at(m, mix(mix(0.05, 0.03, o.grow), 0.02, k) * (0.4 + 0.6 * out)).setPosition(v))
				this.first.setColorAt(i, c.setRGB(1 * bright, 0.1 * bright, 0.035 * bright))
			})
			this.first.instanceMatrix.needsUpdate = this.first.instanceColor!.needsUpdate = true
		}
		this.second.visible = f > LIFT.seen && f < LIFT.land + 14 && this.chart.length > 0
		if (this.second.visible) {
			const inn = over(f, LIFT.seen, LIFT.off),
				out = 1 - over(f, LIFT.land - 2, LIFT.land + 12)
			CROWD.forEach((p, i) => {
				const [x, y] = this.chart[i % this.chart.length],
					late = ((i * 37) % 100) / 100,
					k = ease((f - LIFT.go - late * 22) / (LIFT.land - LIFT.go - 24))
				v.copy(p).applyAxisAngle(UP, f * 0.022).multiplyScalar(88 * DP * mix(1, 1.06 + 0.05 * Math.sin(f * 0.1 + p.y * 4), inn))
				v.y += (390 - 176) * DP
				v.z += mix(-0.6, 2.2, inn)
				to.set((x - 180) * DP, (390 - y) * DP, PHONE.d / 2 + 0.05)
				const swing = Math.sin(k * Math.PI),
					turn = swing * (1.4 + late)
				v.lerp(to, k)
				v.x += Math.sin(turn + late * 6) * swing * 1.5
				v.y += Math.cos(turn * 1.7 + late * 9) * swing * 0.9
				v.z += swing * (1.6 + late * 1.4)
				const face = clamp(0.55 + p.clone().applyAxisAngle(UP, f * 0.022).z * 0.6, 0.12, 1.1),
					b = mix(face, 1.05, k) * (1 + swing * 0.7) * inn * out
				this.second.setMatrixAt(i, at(m, mix(0.034, 0.042, k) * (0.3 + 0.7 * out)).setPosition(v))
				this.second.setColorAt(i, c.setRGB(b * mix(0.92, 1, k), b * mix(0.86, 0.14, k), b * mix(0.79, 0.07, k)))
			})
			this.second.instanceMatrix.needsUpdate = this.second.instanceColor!.needsUpdate = true
		}
	}
	/** Where some corners land on the picture, to see how far things move in one frame. */
	private corners() {
		const out: THREE.Vector3[] = []
		for (const g of [this.one.group, this.two.group, this.middle.group]) if (g.visible) for (const [x, y] of [[-3.4, 7], [3.4, 7], [-3.4, -7], [3.4, -7], [0, 0]]) out.push(new THREE.Vector3(x, y, 0.4).applyMatrix4(g.matrixWorld).project(this.lens))
		return out
	}
	draw(f: number, pictures: Pictures, finger: Finger) {
		this.show(this.maps.phone, pictures.phone, this.one.screen)
		this.show(this.maps.second, pictures.second, this.two.screen)
		this.show(this.maps.desk, pictures.desk, this.laptop.screen)
		this.show(this.maps.desk, pictures.desk, this.middle.after)
		if (pictures.phone) this.show(this.maps.phone, pictures.phone, this.middle.before)
		const level = screens(f)
		this.one.screen.color.setScalar(pictures.phone ? level : 0)
		this.two.screen.color.setScalar(level)
		this.middle.before.color.setScalar(level)
		this.middle.after.color.setScalar(level)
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
		const b = this.corners()
		// Something has just come or gone. There is nothing to compare it with.
		if (a.length === b.length) b.forEach((v, i) => Math.abs(v.x) < 2 && (far = Math.max(far, Math.hypot((v.x - a[i].x) * this.width, (v.y - a[i].y) * this.height) / 2)))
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
		u.wide.value = mix(1, 1.15, both)
		u.glow.value = level * (1 - 0.2 * over(f, LIGHTS_ON + 40, LIGHTS_ON + 100)) * (1 + 0.9 * burst(f)) * (1 + 0.1 * Math.sin(f * 0.045))
		u.turn.value = f * 0.012
		u.shine.value = studioLevel(f) * (1 + burst(f) * 0.6)
		u.tint.value.set(...tint(f))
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
