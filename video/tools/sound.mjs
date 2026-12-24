// Every sound in the film, made here from sine waves and noise. Nothing is sampled, so nothing needs a licence.
const RATE = 48000,
  FPS = 60,
  LEAD = 70, // the opening, as in src/direction.ts
  SECONDS = (LEAD + 2432) / FPS,
  FROM = 245, // where the phone's take starts
  FINALE = 2208

export function sound(marks) {
  const n = Math.round(RATE * SECONDS),
    left = new Float32Array(n),
    right = new Float32Array(n)
  let seed = 7
  const noise = () => ((seed = (seed * 16807) % 2147483647), (seed / 2147483647) * 2 - 1)
  /** Adds a voice. [make] is given the seconds since it began and says how loud the wave is. */
  const voice = (frame, length, pan, make) => {
    const start = Math.round(((frame + LEAD) / FPS) * RATE)
    for (let i = 0; i < length * RATE && start + i < n; i++) {
      const v = make(i / RATE, i)
      left[start + i] += v * Math.sqrt(0.5 - pan / 2)
      right[start + i] += v * Math.sqrt(0.5 + pan / 2)
    }
  }
  const sine = (hz, t) => Math.sin(2 * Math.PI * hz * t)
  const note = (frame, hz, loud, length = 2.4, pan = 0) =>
    voice(frame, length, pan, (t) => loud * Math.min(1, t / 0.012) * Math.exp((-t * 4) / length) * (sine(hz, t) + 0.35 * sine(hz * 2, t) * Math.exp(-t * 3) + 0.12 * sine(hz * 3.01, t) * Math.exp(-t * 6)))
  const tick = (frame, loud, hz = 2100, pan = 0) => voice(frame, 0.05, pan, (t) => loud * Math.exp(-t * 130) * (sine(hz, t) + 0.4 * noise()))
  /** Air moving past: noise through a filter that opens and shuts. */
  const rush = (frame, length, loud, from, to) => {
    let a = 0,
      b = 0
    voice(frame, length, 0, (t) => {
      const k = t / length,
        shape = Math.sin(Math.PI * k) ** 2,
        cut = 1 - Math.exp((-2 * Math.PI * (from + (to - from) * shape)) / RATE)
      a += (noise() - a) * cut
      b += (a - b) * cut
      return b * loud * shape
    })
  }
  // A chord that lies under everything and opens slowly: D, A, D, F sharp, A.
  for (const [i, hz] of [36.71, 55, 73.42, 92.5, 110].entries())
    for (const side of [-1, 1])
      voice(-LEAD, SECONDS, side * 0.7, (t) => {
        const swell = Math.min(1, t / 3.5) * Math.min(1, Math.max(0, SECONDS - t) / 3),
          open = i < 2 ? 1 : 0.5 + 0.5 * Math.sin(t * (0.21 + i * 0.05) + i + side)
        return (0.05 / (1 + i * 0.35)) * swell * open * (sine(hz * (1 + side * 0.0012), t) + 0.3 * sine(hz * 2, t))
      })
  // One dot, then many, then three rims.
  note(-62, 146.83, 0.08, 3)
  for (let i = 0; i < 48; i++) tick(-14 + i * 1.3, 0.03, 1700 + ((i * 419) % 1500), Math.sin(i * 2.1) * 0.6)
  note(34, 220, 0.07, 2.6, -0.3)
  rush(60, 1.1, 0.5, 90, 900)
  rush(196, 1.9, 1.5, 120, 2600) // the flick
  note(246, 73.42, 0.2, 3)
  note(276, 293.66, 0.07, 2.4, -0.2)
  note(282, 440, 0.05, 2.4, 0.2)
  for (let i = 0; i < 26; i++) tick(274 + i * 1.7, 0.035 * (1 - i / 34), 1500 + ((i * 377) % 1400), Math.sin(i * 2.4) * 0.7)
  rush(298, 1.2, 0.8, 100, 1300)
  for (const at of [522, 800, 858, 944, 1052, 1340, 1572]) rush(at, 0.95, 0.42, 90, 1000)
  rush(1852, 1.9, 0.8, 80, 1300)
  // The orb leaves the glass and lands as a chart.
  rush(1262, 1.6, 0.55, 140, 1800)
  for (let i = 0; i < 60; i++) tick(1322 + i * 0.8, 0.026, 1200 + ((i * 353) % 1800), Math.sin(i * 1.7) * 0.7)
  for (const [i, hz] of [293.66, 369.99, 440, 587.33].entries()) {
    tick(FROM + marks['colour' + i], 0.09, 1200)
    note(FROM + marks['colour' + i] + 5, hz, 0.075, 2.2, (i - 1.5) * 0.25)
  }
  note(1966, 110, 0.13, 3)
  const p = (mark, add = 0) => FROM + marks[mark] + add
  tick(p('lift', 32), 0.1, 900)
  tick(p('lift', 86), 0.12, 620)
  for (const add of [18, 28, 38]) tick(p('stretch', add), 0.06, 1700)
  tick(p('open'), 0.09, 1100)
  // The hold rises for as long as the finger is down, and the approval answers it.
  voice(p('hold'), 1, 0, (t) => 0.05 * t * sine(146.83 + 73 * t * t, t))
  note(p('approved'), 146.83, 0.17, 2.8)
  note(p('approved', 6), 220, 0.12, 2.8, -0.25)
  note(p('approved', 12), 369.99, 0.08, 3, 0.25)
  // The dots coming home.
  for (let i = 0; i < 70; i++) tick(FINALE + 30 + i * 1.15, 0.022, 1300 + ((i * 531) % 1900), Math.sin(i * 1.9) * 0.8)
  note(FINALE + 94, 73.42, 0.2, 3.2)
  note(FINALE + 94, 293.66, 0.08, 3.2, -0.3)
  note(FINALE + 100, 369.99, 0.06, 3.2, 0.3)
  note(FINALE + 106, 587.33, 0.035, 3)

  let peak = 0
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]))
  const gain = 0.7 / peak,
    out = Buffer.alloc(44 + n * 4)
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
  for (let i = 0; i < n; i++) {
    out.writeInt16LE(Math.round(left[i] * gain * 32767), 44 + i * 4)
    out.writeInt16LE(Math.round(right[i] * gain * 32767), 46 + i * 4)
  }
  return out
}
