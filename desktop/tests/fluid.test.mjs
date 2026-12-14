import test from 'node:test'
import assert from 'node:assert/strict'
import { Fluid } from '../ui/fluid.mjs'
const run = (f, seconds, fps) => {
  for (let i = 0; i < Math.round(seconds * fps); i++) f.advance(1 / fps)
}
const furthest = (f) => Math.max(...f.dx.map((x, i) => Math.hypot(x, f.dy[i])))
test('a press parts the dots away from the finger', () => {
  const f = new Fluid(), out = [0, 0]
  f.press(1, 27, 20)
  run(f, 0.4, 60)
  f.at(31, 20, out)
  assert.ok(out[0] > 1, 'right side moves right: ' + out[0])
  f.at(23, 20, out)
  assert.ok(out[0] < -1, 'left side moves left: ' + out[0])
})
test('everything flows home and falls asleep', () => {
  const f = new Fluid()
  f.press(1, 27, 20)
  run(f, 0.5, 60)
  const peak = furthest(f)
  f.release(1)
  run(f, 1.3, 60)
  assert.ok(furthest(f) < peak * 0.12, `${furthest(f)} of ${peak}`)
  run(f, 3, 60)
  assert.equal(f.awake, false)
  assert.equal(furthest(f), 0)
})
test('wild movement stays bounded', () => {
  const f = new Fluid()
  f.press(1, 5, 5)
  for (let i = 0; i < 600; i++) {
    f.move(1, 27 + 26 * Math.sin(i * 1.7), 20 + 19 * Math.cos(i * 2.3))
    f.advance(1 / 60)
    assert.ok(furthest(f) <= 6.01 && [...f.vx].every(Number.isFinite))
  }
})
test('a drag leaves a wake and looks the same at 60 and 120 frames', () => {
  const [a, b] = [60, 120].map((fps) => {
    const f = new Fluid()
    f.press(1, 10, 20)
    for (let i = 0; i < 0.4 * fps; i++) {
      f.move(1, 10 + (i / fps) * 60, 20)
      f.advance(1 / fps)
    }
    return f
  })
  assert.ok(furthest(a) > 2)
  let worst = 0
  a.dx.forEach((x, i) => (worst = Math.max(worst, Math.hypot(x - b.dx[i], a.dy[i] - b.dy[i]))))
  assert.ok(worst < 0.8, 'differs by ' + worst)
})
