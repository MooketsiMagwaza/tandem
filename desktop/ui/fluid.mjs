// The current under the big display. A coarse velocity grid is stirred by the pointer, kept nearly
// incompressible so wakes curl, and carries a displacement field that springs home. Units are dots.
// The displacement only moves dots around their place; it never changes which dots are lit.
const STEP = 1 / 120,
  STIFF = 34, // spring home: about 0.93 Hz
  DAMP = 6.4, // under-damped, settles in about 1.2 s with one small overshoot
  CARRY = 23, // how strongly the current drags the dots
  FADE = 2.6, // how fast the current dies
  REACH = 5.5, // radius of a press
  PUSH = 3.3, // how far a press parts the dots
  FAST = 90, // fastest current, dots per second
  FAR = 6 // furthest a dot may stray
export class Fluid {
  constructor(nx = 26, ny = 18) {
    this.nx = nx
    this.ny = ny
    const n = nx * ny
    for (const k of ['vx', 'vy', 'tx', 'ty', 'dx', 'dy', 'wx', 'wy', 'ox', 'oy', 'p', 'q', 'div']) this[k] = new Float32Array(n)
    this.hands = new Map()
    this.rest = 0
    this.awake = false
    this.size(54, 40)
  }
  size(cols, rows) {
    this.cols = cols
    this.rows = rows
    this.hx = cols / (this.nx - 1)
    this.hy = rows / (this.ny - 1)
  }
  press(id, x, y, held = true) {
    const h = this.hands.get(id)
    if (h) h.held = held
    else this.hands.set(id, { x, y, vx: 0, vy: 0, lx: x, ly: y, held, grip: 0 })
    this.awake = true
  }
  move(id, x, y) {
    const h = this.hands.get(id)
    if (!h) return
    h.x = x
    h.y = y
    this.awake = true
  }
  release(id) {
    const h = this.hands.get(id)
    if (h) h.gone = true
  }
  advance(dt) {
    if (!this.awake) return
    dt = Math.min(dt, 0.05)
    if (dt > 0)
      for (const h of this.hands.values()) {
        const k = 1 - Math.exp(-dt * 30)
        h.vx += (Math.max(-FAST, Math.min(FAST, (h.x - h.lx) / dt)) - h.vx) * k
        h.vy += (Math.max(-FAST, Math.min(FAST, (h.y - h.ly) / dt)) - h.vy) * k
        h.lx = h.x
        h.ly = h.y
      }
    this.rest += dt
    while (this.rest >= STEP) {
      this.rest -= STEP
      this.step()
    }
  }
  step() {
    const { nx, ny, hx, hy, vx, vy, tx, ty, dx, dy, wx, wy, ox, oy, p, q, div } = this
    ox.set(dx)
    oy.set(dy)
    for (const [id, h] of this.hands) {
      h.grip += ((h.held && !h.gone ? 1 : 0) - h.grip) * 0.09
      if (h.gone && h.grip < 0.02) this.hands.delete(id)
    }
    const fade = Math.exp(-FADE * STEP)
    let energy = this.hands.size ? 1 : 0
    // carry the current along itself, then stir it
    for (let j = 0, i = 0; j < ny; j++)
      for (let c = 0; c < nx; c++, i++) {
        const gx = Math.max(0, Math.min(nx - 1.001, c - (vx[i] * STEP) / hx)),
          gy = Math.max(0, Math.min(ny - 1.001, j - (vy[i] * STEP) / hy)),
          a = gx | 0,
          b = gy | 0,
          u = gx - a,
          v = gy - b,
          k = b * nx + a
        tx[i] = ((vx[k] * (1 - u) + vx[k + 1] * u) * (1 - v) + (vx[k + nx] * (1 - u) + vx[k + nx + 1] * u) * v) * fade
        ty[i] = ((vy[k] * (1 - u) + vy[k + 1] * u) * (1 - v) + (vy[k + nx] * (1 - u) + vy[k + nx + 1] * u) * v) * fade
        for (const h of this.hands.values()) {
          const X = c * hx - h.x,
            Y = j * hy - h.y,
            g = Math.exp(-(X * X + Y * Y) / (2 * REACH * REACH))
          if (g < 0.01 || h.gone) continue
          const pull = Math.min(1, 14 * STEP) * g * (h.held ? 1 : 0.35)
          // a held press also turns the current slowly round the finger
          const turn = h.held ? (h.spin ??= h.vx < 0 ? -1 : 1) * 1.6 : 0
          tx[i] += (h.vx - Y * turn - tx[i]) * pull
          ty[i] += (h.vy + X * turn - ty[i]) * pull
        }
      }
    // remove most of the divergence, which is what makes a wake curl instead of pile up
    p.fill(0)
    for (let j = 1; j < ny - 1; j++)
      for (let c = 1; c < nx - 1; c++) {
        const i = j * nx + c
        div[i] = (tx[i + 1] - tx[i - 1]) / (2 * hx) + (ty[i + nx] - ty[i - nx]) / (2 * hy)
      }
    const ax = 1 / (hx * hx),
      ay = 1 / (hy * hy),
      m = 1 / (2 * (ax + ay))
    let from = p,
      to = q
    to.fill(0)
    for (let r = 0; r < 8; r++) {
      for (let j = 1; j < ny - 1; j++)
        for (let c = 1; c < nx - 1; c++) {
          const i = j * nx + c
          to[i] = ((from[i - 1] + from[i + 1]) * ax + (from[i - nx] + from[i + nx]) * ay - div[i]) * m
        }
      ;[from, to] = [to, from]
    }
    for (let j = 0, i = 0; j < ny; j++)
      for (let c = 0; c < nx; c++, i++) {
        const edge = !j || !c || j === ny - 1 || c === nx - 1
        vx[i] = edge ? tx[i] * 0.9 : tx[i] - (from[i + 1] - from[i - 1]) / (2 * hx)
        vy[i] = edge ? ty[i] * 0.9 : ty[i] - (from[i + nx] - from[i - nx]) / (2 * hy)
        // a press parts the dots: it moves the place they spring to
        let hx0 = 0,
          hy0 = 0
        for (const h of this.hands.values()) {
          const X = c * hx - h.x,
            Y = j * hy - h.y,
            d = Math.hypot(X, Y) + 0.8,
            g = PUSH * h.grip * Math.exp(-(d * d) / (2.6 * REACH * REACH))
          hx0 += (X / d) * g
          hy0 += (Y / d) * g
        }
        wx[i] += (STIFF * (hx0 - dx[i]) * (h2(hx0, hy0) ? 4 : 1) - DAMP * wx[i] + CARRY * vx[i] * 0.55) * STEP
        wy[i] += (STIFF * (hy0 - dy[i]) * (h2(hx0, hy0) ? 4 : 1) - DAMP * wy[i] + CARRY * vy[i] * 0.55) * STEP
        dx[i] += wx[i] * STEP
        dy[i] += wy[i] * STEP
        const far = Math.hypot(dx[i], dy[i])
        if (far > FAR) {
          dx[i] *= FAR / far
          dy[i] *= FAR / far
          wx[i] *= 0.8
          wy[i] *= 0.8
        }
        energy = Math.max(energy, far, Math.abs(wx[i]) * 0.2, Math.abs(wy[i]) * 0.2)
      }
    this.energy = energy
    if (energy < 0.02) this.stop()
  }
  stop() {
    for (const k of ['vx', 'vy', 'dx', 'dy', 'wx', 'wy', 'ox', 'oy']) this[k].fill(0)
    this.hands.clear()
    this.awake = false
    this.energy = this.rest = 0
  }
  // Displacement at a dot, blended between the last two steps. Writes to `out` to avoid allocating.
  at(x, y, out) {
    const { nx, ny, dx, dy, ox, oy } = this,
      f = this.rest / STEP,
      gx = Math.max(0, Math.min(nx - 1.001, x / this.hx)),
      gy = Math.max(0, Math.min(ny - 1.001, y / this.hy)),
      a = gx | 0,
      b = gy | 0,
      u = gx - a,
      v = gy - b,
      k = b * nx + a,
      w0 = (1 - u) * (1 - v),
      w1 = u * (1 - v),
      w2 = (1 - u) * v,
      w3 = u * v,
      e = 1 - f
    out[0] = (dx[k] * f + ox[k] * e) * w0 + (dx[k + 1] * f + ox[k + 1] * e) * w1 + (dx[k + nx] * f + ox[k + nx] * e) * w2 + (dx[k + nx + 1] * f + ox[k + nx + 1] * e) * w3
    out[1] = (dy[k] * f + oy[k] * e) * w0 + (dy[k + 1] * f + oy[k + 1] * e) * w1 + (dy[k + nx] * f + oy[k + nx] * e) * w2 + (dy[k + nx + 1] * f + oy[k + nx + 1] * e) * w3
  }
}
// under a press the spring is stiffer, so the dots part at once and still flow back slowly
const h2 = (a, b) => a * a + b * b > 0.04
