// The film's sound: recordings of a bicycle, a few switches and a laptop, laid against what is on the screen.
// No music, no synthesised sounds. Tandem is a bicycle, and it should sound like one. Where they come from: foley/README.md
import { execFileSync } from 'node:child_process'
import { readdirSync } from 'node:fs'

const RATE = 48000,
  FPS = 60,
  FINALE = 1800,
  SECONDS = 2010 / FPS
// The same cuts of the phone's take as in src/direction.ts: from this frame, this moment, at this speed.
const cuts = [[0, 30, 1], [50, 80, 0], [128, 80, 1.36], [270, 331, 1], [480, 620, 1], [660, 795, 1], [1012, 1151, 1], [1057, 1204, 1], [1102, 1257, 1], [1170, 1372, 1], [1245, 1454, 1], [1290, 1506, 1], [1335, 1558, 1], [1380, 1625, 1]]
const takeAt = (f) => {
  const [at, from, speed] = cuts.findLast((c) => f >= c[0])
  return from + (f - at) * speed
}

/** The wheel carries the film, so it stands in front of the heavy switches. */
const MIX = { wheel: 2, clunk: 0.72, bell: 1.2, thump: 0.7, ratch: 1.5 }

const folder = new URL('../foley/', import.meta.url).pathname
/** Every recording, as loud as the next: the loudest moment of each is 1. */
const kit = Object.fromEntries(
  readdirSync(folder).filter((n) => n.endsWith('.flac')).map((n) => {
    const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', folder + n, '-f', 'f32le', '-ac', '1', '-ar', String(RATE), '-'], { maxBuffer: 1 << 26 }),
      wave = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length)),
      peak = wave.reduce((a, v) => Math.max(a, Math.abs(v)), 0)
    return [n.slice(0, -5), wave.map((v) => (v / peak) * (MIX[n.slice(0, -5).slice(0, 5)] ?? 1))]
  }),
)

export function sound(take) {
  const n = Math.round(RATE * SECONDS),
    left = new Float32Array(n),
    right = new Float32Array(n)
  let seed = 7
  const chance = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  /** Plays a recording. [speed] also moves its pitch, and [soft] takes the edge off, from 0 to 1. */
  const play = (name, frame, loud, { pan = 0, speed = 1, soft = 0 } = {}) => {
    const wave = kit[name],
      // The switch's lever moves a moment before it hits.
      start = Math.round((frame / FPS - (name.startsWith('switch') ? 0.026 : 0)) * RATE)
    let held = 0
    for (let i = 0; i * speed < wave.length - 1 && start + i < n; i++) {
      if (start + i < 0) continue
      const at = i * speed,
        k = at - Math.floor(at),
        v = wave[Math.floor(at)] * (1 - k) + wave[Math.floor(at) + 1] * k
      held += (v - held) * (1 - soft * 0.93)
      left[start + i] += held * loud * Math.sqrt(0.5 - pan / 2) * Math.SQRT2
      right[start + i] += held * loud * Math.sqrt(0.5 + pan / 2) * Math.SQRT2
    }
  }
  let last = -1
  /** One click of the wheel. Never the same one twice running, and never quite as loud. */
  const click = (frame, loud, o = {}) => {
    let i = Math.floor(chance() * 10)
    if (i === last) i = (i + 1) % 10
    last = i
    play('wheel' + i, frame, loud * (0.75 + 0.4 * chance()), { ...o, speed: (o.speed ?? 1) * (0.96 + 0.08 * chance()) })
  }

  // The name, a column at a time. Then the phone arrives.
  for (let i = 0; i < 11; i++) click(-2 + i * 2.4, 0.16 + i * 0.012, { pan: -0.7 + i * 0.07 })
  play('clunk', 32, 0.34, { pan: 0.35, speed: 1.12, soft: 0.5 })
  play('switch', 33, 0.2, { pan: 0.35 })
  // Its dots run along the spokes into the phone.
  play('spokes', 86, 0.3, { speed: 1.45, soft: 0.35 })
  play('clunk', 119, 0.62, { speed: 0.86, soft: 0.3 })

  // Whatever the finger drags clicks as it goes, once every so many dp, so it is exactly as quick as the finger.
  const finger = take.finger
  let gone = 0
  for (let f = 1; f < 1380; f++) {
    const a = finger.findLast((t) => t[0] <= takeAt(f - 1)),
      b = finger.findLast((t) => t[0] <= takeAt(f))
    if (!a || !b || a[1] === null || b[1] === null || takeAt(f) < takeAt(f - 1)) continue
    const way = Math.hypot(b[1] - a[1], b[2] - a[2])
    if (way > 60) continue
    gone += way
    if (gone > 24) {
      gone %= 24
      click(f, Math.min(0.2, 0.07 + way * 0.012), { pan: (b[1] - 180) / 400 })
    }
  }
  const when = (moment) => {
    const i = cuts.findIndex(([at, from, speed], i) => moment >= from && moment < from + ((cuts[i + 1]?.[0] ?? FINALE) - at) * speed)
    return cuts[i][0] + (moment - cuts[i][1]) / cuts[i][2]
  }
  const m = take.marks

  // Out of the display, and a widget is lifted, dropped and stretched.
  play('clunk', 276, 0.42, { speed: 1.05, soft: 0.4 })
  play('press', when(m.lift + 30), 0.4, { pan: 0.3 })
  play('switch', when(m.lift + 86), 0.42, { pan: 0.3 })
  for (const [i, add] of [18, 28, 38].entries()) play('ratchet', when(m.stretch + add), 0.24, { pan: 0.3, speed: 1 + i * 0.12 })
  // Plans, agents.
  play('switch', 480, 0.5, { pan: -0.2 })
  play('clunk', 480, 0.3, { speed: 1.2, soft: 0.6 })
  play('clunk', 660, 0.5, { speed: 0.74, soft: 0.5 })
  play('press', when(m.open), 0.4, { pan: 0.3 })
  play('release', when(m.open) + 5, 0.25, { pan: 0.3 })
  // Holding winds it up, tighter and tighter. Letting go rings.
  play('press', 750, 0.5, { pan: 0.3 })
  for (let i = 0; i < 22; i++) {
    const k = i / 22
    click(752 + 57 * (1 - (1 - k) ** 1.7), 0.14 + 0.24 * k, { pan: -0.8 + 1.1 * k, speed: 0.9 + 0.35 * k })
  }
  play('clunk', 809, 0.4, { soft: 0.4 })
  play('bell', 810, 0.6)
  // The orb comes apart, and lands dot by dot as the chart.
  play('spokes', 905, 0.24, { speed: 1.15, soft: 0.45, pan: -0.2 })
  for (let i = 0; i < 34; i++) click(948 + i * 1.25, 0.15 * (1 - i / 50), { pan: -0.7 + i * 0.025, speed: 1.1 })
  play('clunk', 989, 0.26, { speed: 1.25, soft: 0.6, pan: -0.3 })
  for (const at of [1020, 1065, 1110]) {
    play('press', at, 0.36, { pan: -0.3 })
    play('ratchet', at + 4, 0.2, { pan: -0.3, speed: 1.15 })
  }
  // Each colour is thrown like a switch, and none of them has the same weight.
  play('switch-soft', 1170, 0.4)
  for (const [i, at] of [1200, 1245, 1290, 1335].entries()) {
    play('press', at - 1, 0.45, { pan: 0.35 })
    play('clunk', at + 2, 0.5, { speed: [1, 1.16, 1.3, 0.82][i], soft: 0.25, pan: 0.15 })
  }
  // The dark, and the one turn: a click every 12 degrees, so it runs out as the phone does.
  play('clunk', 1378, 0.6, { speed: 0.62, soft: 0.5 })
  const ease = (x) => ((x = Math.min(1, Math.max(0, x))), x * x * x * (x * (x * 6 - 15) + 10)),
    turned = (f) => (1 - (1 - Math.min(1, Math.max(0, (f - 1396) / 90))) ** 3.4) * ease((f - 1384) / 24) * 360
  for (let f = 1396, next = 12; f < 1486; f += 0.05)
    if (turned(f) >= next) {
      click(f, 0.36, { pan: Math.sin((next / 180) * Math.PI) * 0.4 })
      next += 12
    }
  // It stretches, notch by notch. The laptop shuts into place, open.
  for (let i = 0; i < 7; i++) play('ratchet', 1484 + i * 8.5, 0.12 + i * 0.02, { pan: 0.2 - i * 0.09, speed: 1.15 - i * 0.05 })
  play('clunk', 1550, 0.5, { speed: 0.8, soft: 0.4, pan: -0.25 })
  play('thump', 1602, 0.6, { pan: -0.2 })
  play('switch-soft', 1604, 0.3, { pan: -0.2 })
  for (const at of [1635, 1725]) {
    play('press', at, 0.38, { pan: -0.3 })
    play('release', at + 6, 0.22, { pan: -0.3 })
  }
  // Home: the dots run back, and settle. One last bell, further away.
  play('clunk', FINALE, 0.5, { speed: 0.92, soft: 0.4 })
  play('spokes', FINALE + 6, 0.26, { speed: 1.2, soft: 0.4 })
  for (let i = 0; i < 26; i++) click(FINALE + 48 + i * 1.3 + (i / 26) ** 3 * 14, 0.17 * (1 - i / 36), { pan: -0.8 + i * 0.03 })
  play('bell', 1890, 0.3, { soft: 0.35 })

  const out = Buffer.alloc(44 + n * 4)
  out.write('RIFF', 0)
  out.writeUInt32LE(36 + n * 4, 4)
  out.write('WAVEfmt ', 8)
  out.writeUInt32LE(16, 16)
  out.writeUInt16LE(1, 20)
  out.writeUInt16LE(2, 22)
  out.writeUInt32LE(RATE, 24)
  out.writeUInt32LE(RATE * 4, 28)
  out.writeUInt16LE(4, 32)
  out.writeUInt16LE(16, 34)
  out.write('data', 36)
  out.writeUInt32LE(n * 4, 40)
  // Rounds off a hit that is too loud, the way tape does, so nothing clips.
  const press = (v) => Math.round(Math.tanh(v * 2.6) * 0.57 * 32767)
  for (let i = 0; i < n; i++) {
    out.writeInt16LE(press(left[i]), 44 + i * 4)
    out.writeInt16LE(press(right[i]), 46 + i * 4)
  }
  return out
}
