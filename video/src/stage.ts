// Draws one frame of the film. It is given the frame number and the pictures for it, and keeps nothing from the frame before.
import * as THREE from 'three'
import {RectAreaLightUniformsLib} from 'three/examples/jsm/lights/RectAreaLightUniformsLib.js'
import {Reflector} from 'three/examples/jsm/objects/Reflector.js'
import {camera, clamp, DESK, deskLight, ease, FLOOR, ground, lamps, LIFT, light, mix, over, place, studioLevel, sweep, takeAt, twin} from './direction'
import {ball, between, cloud, DP, LAPTOP, laptop, LID, PHONE, phone, studio} from './models'

export type Pictures = {phone?: ImageBitmap; desk?: ImageBitmap; close?: {image: ImageBitmap; y: number; h: number}}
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
const CROWD = ball(900)
const at = (m: THREE.Matrix4, size: number) => m.makeScale(size, size, size)
const triangle = new THREE.BufferGeometry()
triangle.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3))
const vertexShader = 'varying vec2 at; void main(){ at=position.xy*.5+.5; gl_Position=vec4(position.xy,0.,1.); }'

/** Black glass that both stand on. It shows them upside down, softer the further down, and then nothing. */
const floor = () => {
	const mirror = new Reflector(new THREE.PlaneGeometry(400, 400), {
		textureWidth: 1920,
		textureHeight: 1080,
		clipBias: 0.001,
		shader: {
			name: 'floor',
			uniforms: {color: {value: null}, tDiffuse: {value: null}, textureMatrix: {value: null}, level: {value: 0}},
			vertexShader: 'uniform mat4 textureMatrix; varying vec4 there; varying vec3 at; void main(){ there=textureMatrix*vec4(position,1.); at=(modelMatrix*vec4(position,1.)).xyz; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
			fragmentShader: `uniform sampler2D tDiffuse; uniform float level; varying vec4 there; varying vec3 at;
				void main(){
					vec2 uv=there.xy/there.w;
					vec3 c=vec3(0.);
					for(int i=0;i<24;i++){ float k=(float(i)+.5)/24.,a=float(i)*2.4; c+=min(texture2D(tDiffuse,uv+vec2(cos(a)*.5,sin(a))*sqrt(k)*.012).rgb,vec3(1.)); }
					gl_FragColor=vec4(c/24.*.3*level,0.);
				}`,
		},
	})
	mirror.rotation.x = -Math.PI / 2
	mirror.position.y = FLOOR
	const m = mirror.material as THREE.ShaderMaterial
	m.transparent = true
	m.blending = THREE.CustomBlending
	m.blendSrc = THREE.OneFactor
	m.blendDst = THREE.OneFactor
	return mirror
}

/** Far behind stands a display like the ones in the app, with every dot resting. It is what shows how far off things are. */
const wall = () => {
	const m = new THREE.Mesh(
		new THREE.PlaneGeometry(260, 90),
		new THREE.ShaderMaterial({
			uniforms: {level: {value: 0}},
			vertexShader: 'varying vec2 at; void main(){ at=position.xy; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
			fragmentShader: `uniform float level; varying vec2 at;
				void main(){
					vec2 g=at/1.5; float d=length(fract(g)-.5),e=fwidth(g.x);
					vec2 q=(floor(g)+.5)*1.5;
					float near=exp(-dot(q*vec2(.7,1.),q*vec2(.7,1.))/620.);
					gl_FragColor=vec4(vec3(.1*near*level*smoothstep(.15+e,.15-e,d)),0.);
				}`,
			transparent: true,
			depthWrite: false,
			blending: THREE.CustomBlending,
			blendSrc: THREE.OneFactor,
			blendDst: THREE.OneFactor,
		}),
	)
	m.position.set(DESK[0] + 6, FLOOR + 24, -46)
	return m
}

export class Stage {
	private scene = new THREE.Scene()
	private lens = new THREE.PerspectiveCamera(30, 16 / 9, 0.3, 400)
	private renderer: THREE.WebGLRenderer
	private one
	private laptop = laptop()
	private middle = between()
	private crowd = cloud(900)
	private passing = new THREE.RectAreaLight(0xffffff, 0, 1.6, 70)
	private side = new THREE.RectAreaLight(0xffffff, 0, 9, 15)
	private rim = new THREE.RectAreaLight(0xffffff, 0, 34, 5)
	private floor = floor()
	private wall = wall()
	private touch = new THREE.Group()
	private maps = {phone: picture(), desk: picture(), close: picture()}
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
		this.scene.environment = studio(this.renderer)
		this.scene.add(this.one.group, this.laptop.group, this.middle.group, this.crowd, this.passing, this.side, this.rim, this.floor, this.wall)
		const tip = new THREE.Mesh(new THREE.CircleGeometry(0.36, 48), new THREE.MeshBasicMaterial({color: 0xffffff, transparent: true, opacity: 0.3, depthWrite: false}))
		const rim = new THREE.Mesh(new THREE.RingGeometry(0.33, 0.37, 64), new THREE.MeshBasicMaterial({color: 0xffffff, transparent: true, opacity: 0.75, depthWrite: false}))
		this.touch.add(tip, rim)
		this.one.group.add(this.touch)
		this.lens.aspect = width / height
		const full = {type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter}
		this.raw = new THREE.WebGLRenderTarget(width, height, full)
		this.sum = new THREE.WebGLRenderTarget(width, height, {...full, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter})
		this.adder = new THREE.ShaderMaterial({
			uniforms: {map: {value: this.raw.texture}, part: {value: 1}},
			vertexShader,
			fragmentShader: 'uniform sampler2D map; uniform float part; varying vec2 at; void main(){ vec4 c=texture2D(map,at); gl_FragColor=vec4(min(c.rgb,vec3(1.5)),min(c.a,1.))*part; }',
			blending: THREE.CustomBlending,
			blendSrc: THREE.OneFactor,
			blendDst: THREE.OneFactor,
			depthTest: false,
			depthWrite: false,
		})
		this.finish = new THREE.ShaderMaterial({
			uniforms: {map: {value: this.sum.texture}, before: {value: new THREE.Vector3()}, now: {value: new THREE.Vector3()}, fill: {value: 1}, from: {value: new THREE.Vector3()}, box: {value: new THREE.Vector4()}, shade: {value: 0}, dark: {value: 0}, aspect: {value: width / height}, seed: {value: 0}, lit: {value: new THREE.Vector4()}, dim: {value: 0}},
			vertexShader,
			// Behind everything is one plain colour, and the next one coming over it. The phone throws a soft shadow on it.
			// In the studio only what is really there is lit, and everything else is black. The screens glow a little.
			// What is not the subject goes dim, but never the ground behind it.
			// A little noise keeps soft edges free of bands.
			fragmentShader: `uniform sampler2D map; uniform float fill,shade,dark,aspect,seed; uniform vec3 before,now,from; uniform vec4 box,lit; uniform float dim; varying vec2 at;
				float noise(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233))+seed)*43758.5453); }
				vec3 soft(float level,float wide){
					vec3 s=vec3(0.);
					for(int i=0;i<8;i++){ float a=float(i)*.7854+.3; s+=max(textureLod(map,at+vec2(cos(a)/aspect,sin(a))*wide,level).rgb-.32,0.); }
					return s/8.;
				}
				void main(){
					vec4 c=texture2D(map,at);
					float edge=from.z>0.?length((at-from.xy)*vec2(aspect,1.))-fill*from.z:at.x-fill;
					vec3 room=mix(now,before,smoothstep(-.0006,.0006,edge)*step(fill,.9999));
					vec2 q=abs((at-box.xy+vec2(-.004,.018))*vec2(aspect,1.))-box.zw+.05;
					float far=length(max(q,0.))+min(max(q.x,q.y),0.)-.05;
					room*=1.-shade*(.27*exp(-max(far,0.)*max(far,0.)*260.)+.1*exp(-max(far,0.)*9.));
					vec2 o=abs((at-lit.xy)*vec2(aspect,1.))-lit.zw+.022;
					float out_=length(max(o,0.))+min(max(o.x,o.y),0.)-.022;
					c.rgb*=1.-dim*.8*smoothstep(-.002,.012,out_);
					vec3 v=c.rgb+room*(1.-clamp(c.a,0.,1.));
					v+=(soft(3.,.012)*.1+soft(5.,.045)*.06)*dark;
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
		const p = place(f),
			c = camera(f)
		this.one.group.position.set(p.x, p.y, p.z)
		this.one.group.rotation.set(0, p.yaw, 0)
		// The laptop stands still from the start. What moves is the phone's twin, which becomes its lid, and the deck behind it.
		const t = twin(f),
			lid = this.laptop.lid
		const [dx, dy, dz] = DESK
		this.laptop.group.position.set(dx, dy - 40 * t.sink, dz)
		// Turned a little to the phone, so that both belong to one picture and its side can be seen.
		this.laptop.group.rotation.y = 0.15
		lid.rotation.x = -0.1
		this.laptop.group.visible = t.unfold > 0 && t.sink < 1
		lid.visible = this.laptop.hinge.visible = t.whole
		// From flat against the back of the lid, under it, and forward to where a hand would rest.
		this.laptop.deck.rotation.x = mix(-Math.PI / 2 + 2 * Math.PI, 0, t.unfold) - 0.1 * (1 - t.unfold)
		this.laptop.deck.position.set(0, -0.5 * (1 - t.unfold), -1.9 * (1 - over(t.unfold, 0.15, 0.6)))
		this.laptop.deck.scale.setScalar(mix(0.86, 1, t.unfold))
		this.middle.group.visible = t.seen
		if (t.seen) {
			this.middle.shape(t.k, t.picture)
			this.laptop.group.updateMatrixWorld()
			const to = new THREE.Vector3(0, LID.y, -0.2).applyMatrix4(lid.matrixWorld),
				turned = new THREE.Quaternion().setFromRotationMatrix(lid.matrixWorld)
			this.middle.group.position.set(mix(0, to.x, t.k), mix(0, to.y, t.k) + Math.sin(t.k * Math.PI) * 1.6, mix(-0.9, to.z, over(t.k, 0, 0.8)))
			this.middle.group.quaternion.identity().slerp(turned, t.k)
			this.middle.group.rotateY(Math.sin(t.k * Math.PI) * -0.55)
		}
		// The studio lamps turn while the phones and the camera do their own thing.
		this.scene.environmentRotation.y = lamps(f)
		this.scene.environmentIntensity = 1 - 0.2 * t.unfold
		const dark = studioLevel(f),
			angle = sweep(f)
		this.passing.position.set(Math.sin(angle) * 13, 5, Math.cos(angle) * 13)
		this.passing.lookAt(0, 0, 0)
		this.passing.intensity = dark * 6 * (1 - 0.8 * t.unfold)
		// White as well. A coloured lamp on grey metal makes brown, and the colour belongs to the screens.
		this.side.position.set(-Math.sin(angle * 0.5 + f * 0.01) * 16, 2, 9)
		this.side.lookAt(-4, -2, -4)
		this.side.intensity = 1.2 + dark * 1.2 - 2.4 * t.unfold * dark
		// From behind and above: it draws the lid's edge and the hinge out of the black.
		this.rim.position.set(dx + 2, dy + 34, dz - 16)
		this.rim.lookAt(dx, dy + 8, dz)
		this.rim.intensity = dark * t.unfold * 9
		this.wall.visible = dark > 0
		;(this.wall.material as THREE.ShaderMaterial).uniforms.level.value = dark * over(f, 1440, 1560)
		// Not before the keys are down: on their way they pass through it.
		this.floor.visible = dark > 0 && t.unfold > 0.96
		;(this.floor.material as THREE.ShaderMaterial).uniforms.level.value = dark * over(f, 1594, 1626)
		this.loose(takeAt(f))
		this.lens.position.set(c.x + Math.sin(c.yaw) * Math.cos(c.pitch) * c.far, c.y + Math.sin(c.pitch) * c.far, c.z + Math.cos(c.yaw) * Math.cos(c.pitch) * c.far)
		this.lens.up.set(Math.sin(c.roll), Math.cos(c.roll), 0)
		this.lens.lookAt(c.x, c.y, c.z)
		this.lens.updateMatrixWorld()
		this.scene.updateMatrixWorld()
	}
	/** The dots of the agent's orb, on their way to the chart. Timed by the phone's take. */
	private loose(f: number) {
		const m = new THREE.Matrix4(),
			v = new THREE.Vector3(),
			to = new THREE.Vector3(),
			c = new THREE.Color()
		this.crowd.visible = f > LIFT.seen && f < LIFT.land + 14 && this.chart.length > 0
		if (this.crowd.visible) {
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
				this.crowd.setMatrixAt(i, at(m, mix(0.034, 0.042, k) * (0.3 + 0.7 * out)).setPosition(v))
				this.crowd.setColorAt(i, c.setRGB(b * mix(0.92, 1, k), b * mix(0.86, 0.14, k), b * mix(0.79, 0.07, k)))
			})
			this.crowd.instanceMatrix.needsUpdate = this.crowd.instanceColor!.needsUpdate = true
		}
	}
	/** Where some corners land on the picture, to see how far things move in one frame. */
	private corners() {
		const out: THREE.Vector3[] = []
		for (const g of [this.one.group, this.middle.group, this.laptop.group]) if (g.visible) for (const [x, y] of [[-3.4, 7], [3.4, 7], [-3.4, -7], [3.4, -7], [0, 0]]) out.push(new THREE.Vector3(x, y, 0.4).applyMatrix4(g.matrixWorld).project(this.lens))
		return out
	}
	draw(f: number, pictures: Pictures, finger: Finger) {
		this.show(this.maps.phone, pictures.phone, this.one.screen)
		this.show(this.maps.desk, pictures.desk, this.laptop.screen)
		this.show(this.maps.desk, pictures.desk, this.middle.after)
		if (pictures.phone) this.show(this.maps.phone, pictures.phone, this.middle.before)
		this.one.patch.visible = !!pictures.close
		if (pictures.close) {
			const {image, y, h} = pictures.close
			this.show(this.maps.close, image, this.one.close)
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
		const times = Math.min(40, Math.max(24, Math.ceil(far / 2.5)))
		this.renderer.setRenderTarget(this.sum)
		this.renderer.clear()
		for (let i = 0; i < times; i++) {
			this.pose(f + ((i + 0.5) / times - 0.5) * 0.5)
			// Each moment also looks from a fraction of a pixel further on. Without that a thin lit edge turns into dashes.
			const [x, y] = [(i * 0.7549) % 1, (i * 0.5698) % 1]
			this.lens.setViewOffset(this.width, this.height, x - 0.5, y - 0.5, this.width, this.height)
			this.renderer.setRenderTarget(this.raw)
			this.renderer.clear()
			this.renderer.render(this.scene, this.lens)
			this.adder.uniforms.part.value = 1 / times
			this.quad.material = this.adder
			this.renderer.setRenderTarget(this.sum)
			this.renderer.render(this.sheetScene, this.flat)
		}
		this.lens.clearViewOffset()
		this.pose(f)
		const u = this.finish.uniforms,
			g = ground(f),
			dark = studioLevel(f)
		const [x, y] = this.onPhone(0, 780),
			[x2, y2] = this.onPhone(360, 0)
		// The shadow belongs to a phone that faces us.
		u.box.value.set((x + x2) / 2 / this.width, 1 - (y + y2) / 2 / this.height, ((x2 - x) / 2 / this.height) * 1.04, ((y - y2) / 2 / this.height) * 1.02)
		u.shade.value = 1 - dark
		u.before.value.set(...g.before)
		u.now.value.set(...g.now)
		u.fill.value = g.k
		if (g.from) {
			const [fx, fy] = this.onPhone(...g.from),
				w = this.width / this.height,
				ax = fx / this.width,
				ay = 1 - fy / this.height
			u.from.value.set(ax, ay, 1.02 * Math.hypot(Math.max(ax, 1 - ax) * w, Math.max(ay, 1 - ay)))
		} else u.from.value.set(0, 0, 0)
		u.dark.value = dark
		const l = light(f),
			desk = deskLight(f)
		const [a1, b1, a2, b2] = desk ? [...this.fromDesk(f, -0.03, -0.05), ...this.fromDesk(f, 1.03, 1.9)] : [...this.onPhone(l.box[0], l.box[1]), ...this.onPhone(l.box[0] + l.box[2], l.box[1] + l.box[3])]
		u.lit.value.set((a1 + a2) / 2 / this.width, 1 - (b1 + b2) / 2 / this.height, Math.abs(a2 - a1) / 2 / this.height, Math.abs(b2 - b1) / 2 / this.height)
		u.dim.value = desk ? desk * 0.75 : l.k
		u.seed.value = (f % 97) * 0.13
		this.quad.material = this.finish
		this.renderer.setRenderTarget(null)
		this.renderer.render(this.sheetScene, this.flat)
		this.renderer.getContext().finish()
		return times
	}
	/** Where a point on the phone's screen, in dp, is in the picture as it was last posed. */
	private onPhone(x: number, y: number): [number, number] {
		const v = new THREE.Vector3((x - 180) * DP, (390 - y) * DP, PHONE.d / 2).applyMatrix4(this.one.group.matrixWorld).project(this.lens)
		return [(v.x * 0.5 + 0.5) * this.width, (0.5 - v.y * 0.5) * this.height]
	}
	/** The same for many points at any frame. The name's dots land there. */
	fromPhone(f: number, points: [number, number][]) {
		this.pose(f)
		return points.map(([x, y]) => this.onPhone(x, y))
	}
	/** Where a point on the laptop's screen (from its top left, 0 to 1) is in the picture. The ending's dots start there. */
	fromDesk(f: number, x: number, y: number): [number, number] {
		this.pose(f)
		const v = new THREE.Vector3((x - 0.5) * LAPTOP.w, LID.screen + (0.5 - y) * LAPTOP.h, 0.05).applyMatrix4(this.laptop.lid.matrixWorld).project(this.lens)
		return [(v.x * 0.5 + 0.5) * this.width, (0.5 - v.y * 0.5) * this.height]
	}
}
