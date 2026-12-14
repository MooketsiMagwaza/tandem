// Draws Thinking Orbs in the ink colour of the card they sit on, and picks the orb for what an agent is doing.
import { MODE_FRAMES, PRESETS, STATE_TO_MODE, BASE_PROFILES, resolvePreset, scaleCounts, scaleRadii } from './thinking-orbs.mjs'
const large = new Map()
// The library is tuned for 64 and 20. The big agent view gets twice the dots on a 120 frame.
function tuned(state, width) {
  if (width < 40) return [20, resolvePreset(state, 20)]
  if (width < 130) return [64, resolvePreset(state, 64)]
  if (!large.has(state)) {
    const mode = STATE_TO_MODE[state],
      p = PRESETS[mode][64]
    const opts = { ...scaleRadii(scaleCounts(BASE_PROFILES[mode], p.count * (p.count < 1 ? 1.9 : 1.2)), p.size), ...p.extra }
    large.set(state, { mode, speed: p.speed, opts })
  }
  return [120, large.get(state)]
}
export function orbFor({ state, doing, subagents }) {
  if (state === 'needs') return 'listening'
  if (state === 'work') {
    const known = { read: 'searching', search: 'searching', edit: 'composing', run: 'solving' }[doing]
    return known ?? (subagents > 0 ? 'weaving' : 'working')
  }
  return state === 'done' || state === 'failed' ? state : 'breathing'
}
const LEVELS = 10,
  BOLD = 1.2 // our cards are bolder than the library's plain pages
function sphere(g, name, width, t, strength) {
  const [size, { mode, speed, opts }] = tuned(name, width),
    k = width / size,
    { dots, lines } = MODE_FRAMES[mode](size, t * speed, opts)
  for (const l of lines) {
    g.globalAlpha = strength * (l.a ?? 1) * (1 - 0.72 * l.white)
    g.lineWidth = l.w * k
    g.beginPath()
    g.moveTo(l.x1 * k, l.y1 * k)
    g.lineTo(l.x2 * k, l.y2 * k)
    g.stroke()
  }
  // One ink, so depth is opacity. Batching by level keeps ten orbs down to a few fills each.
  const paths = Array(LEVELS + 1)
  for (const d of dots) {
    const i = Math.round((d.a ?? 1) * (1 - 0.72 * Math.min(1, Math.max(0, d.white))) * LEVELS)
    if (!i) continue
    const p = (paths[i] ??= new Path2D())
    const r = d.r * k * BOLD
    p.moveTo(d.x * k + r, d.y * k)
    p.arc(d.x * k, d.y * k, r, 0, 6.284)
  }
  paths.forEach((p, i) => {
    g.globalAlpha = (strength * i) / LEVELS
    g.fill(p)
  })
  g.globalAlpha = 1
}
function check(g, W, strength) {
  const q = 11,
    C = W / 2,
    B = W * 0.36,
    u = W / 84
  g.globalAlpha = strength
  g.beginPath()
  for (let j = 0; j < q; j++)
    for (let i = 0; i < q; i++) {
      const x = (i - 5) / 5,
        y = (j - 5) / 5
      if (x * x + y * y > 1.08) continue
      const on =
        (Math.abs(y - x - 0.6) < 0.05 && x < -0.1 && x > -0.7) || (Math.abs(y + x - 0.2) < 0.05 && x > -0.3 && x < 0.7)
      const r = (on ? 2.9 : 0.95) * u
      g.moveTo(C + x * B + r, C + y * B)
      g.arc(C + x * B, C + y * B, r, 0, 6.284)
    }
  g.fill()
  g.globalAlpha = 1
}
// Cards are rebuilt on every update, so the last state is remembered per agent rather than per canvas.
const seen = new Map()
export function drawOrb(g, W, name, key, t, still) {
  g.fillStyle = g.strokeStyle = getComputedStyle(g.canvas).color
  const now = performance.now()
  let s = seen.get(key)
  if (!s) {
    if (seen.size > 300) seen.clear()
    seen.set(key, (s = { name, prev: null, at: -1e9 }))
  }
  if (s.name !== name) Object.assign(s, { prev: s.name, name, at: now })
  const age = now - s.at,
    one = (n, strength, time) =>
      n === 'done' ? check(g, W, strength) : n === 'failed' ? sphere(g, 'working', W, 0.6, strength * 0.4) : sphere(g, n, W, time, strength)
  if (still) return one(name, 1, 0.6)
  // Finishing shows the shaping orb for a moment before the check settles.
  const via = name === 'done' && age < 1500,
    current = via ? 'shaping' : name
  const k = via ? Math.min(1, age / 300) : name === 'done' ? Math.min(1, (age - 1500) / 300) : Math.min(1, age / 300)
  const before = name === 'done' && !via ? 'shaping' : s.prev
  if (k < 1 && before) one(before, 1 - k, t)
  one(current, before ? Math.max(0, k) : 1, t)
}
