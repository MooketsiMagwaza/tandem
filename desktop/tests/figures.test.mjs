import assert from 'node:assert/strict'
import test from 'node:test'
import { PATIENCE, ceiling, dayView, figure, fresh, mend, reported, shares, shortly, stage, swap, versions } from '../ui/figures.mjs'

test('A lost link is given time before it is called offline', () => {
  assert.equal(stage({ online: true, lost: 0 }, 9e9), 'live')
  assert.equal(stage({ online: false, lost: null }, 9e9), 'connecting')
  assert.equal(stage({ online: false, lost: 1000 }, 1000 + PATIENCE - 1), 'connecting')
  assert.equal(stage({ online: false, lost: 1000 }, 1000 + PATIENCE), 'offline')
})
test('Both windows of a plan are always there, by account', () => {
  const limits = [
    { tool: 'claude', name: 'Week', used: 27, resets_at: 3e8, account: 'Main', at: 0 },
    { tool: 'claude', name: '5 hours', used: 48, resets_at: 72e5, account: 'Main', at: 0 },
    { tool: 'claude', name: '5 hours', used: 0, resets_at: null, account: 'Second', at: 0 },
    { tool: 'codex', name: '5 hours', used: 90, resets_at: 50, at: 0 },
  ]
  const [main, second] = shares(limits, 'claude', 1000)
  assert.deepEqual(main.windows.map((w) => w.line), ['48%', '27%'])
  assert.equal(main.windows[0].note, 'Resets in 1 h 59 min')
  assert.equal(second.windows[0].note, 'Not started')
  assert.equal(second.windows[1].note, 'No report yet')
  // A window that has ended says nothing about the one that began.
  assert.equal(shares(limits, 'codex', 1000)[0].windows[0].used, null)
  assert.equal(shares(undefined, 'codex', 0)[0].windows.length, 2)
  assert.equal(shares([{ tool: 'claude', name: 'Today', used: null, tokens: 12000 }], 'claude')[0].windows[0].line, '12k tokens')
  assert.equal(reported(limits, 'claude', 60000), null)
  assert.equal(reported(limits, 'claude', 36e5), 36e5)
})
test('Times read the way people say them', () => {
  assert.deepEqual([0, 5 * 6e4, 80 * 6e4, 120 * 6e4, 3000 * 6e4].map(shortly), ['less than a minute', '5 min', '1 h 20 min', '2 h', '2 d 2 h'])
})
test('Day keeps gaps, counts every run and never counts a minute twice', () => {
  const v = dayView({
    start: 0, step_ms: 1000, hours: 24, cpu: [1, null, 5], mem: [2, 3, 4], temp: [], battery: [],
    runs: [
      { tool: 'claude', title: 'a', start: 0, end: 3000 },
      { tool: 'claude', title: 'b', start: 2000, end: 4000 },
      { tool: 'codex', title: 'c', start: 2500, end: null },
    ],
  })
  assert.equal(v.series[0][1], null)
  assert.deepEqual([v.last, v.covered(0), v.low(0), v.high(0), v.low(2)], [2, 2, 0, 2, null])
  assert.deepEqual(v.during(2, 2, 10000).map(([r]) => r.title), ['a', 'b', 'c'])
  assert.equal(v.worked('claude', 10000), 4000)
  assert.equal(v.worked('codex', 10000), 7500)
  assert.equal(dayView(null).last, null)
  // An early service keeps no network or power.
  assert.deepEqual([0, 4, 5].map(v.kept), [true, false, false])
  const more = dayView({ start: 0, step_ms: 1, net: [2_500_000, null], power: [] })
  assert.deepEqual([more.kept(4), more.kept(5), more.series[4][0], more.series[4][1]], [true, true, 2.5, null])
  assert.deepEqual([ceiling(0, [3]), ceiling(2, [104]), ceiling(4, [0.2, null]), ceiling(5, [40])], [100, 104, 1, 40])
  assert.deepEqual([figure(4, 0.24), figure(4, 24.4), figure(5, 7.6)], ['0.2', '24', '8'])
})
test('Nothing on Home is there twice, and nothing vanishes', () => {
  const metrics = ['batt', 'cpu', 'mem'],
    known = [...metrics, 'plans'],
    first = { v: 2, hero: 'batt', items: [['cpu', 0]] }
  assert.deepEqual(mend(null, known, metrics, first), first)
  // The layout from before: the display's reading was a tile too.
  const old = mend([['batt', 0], ['cpu', 1], ['cpu', 0], ['gone', 0]], known, metrics, first)
  assert.deepEqual(old, { v: 2, hero: 'batt', items: [['cpu', 1]] })
  assert.equal(mend([['mem', 0], ['cpu', 0]], known, metrics, first).hero, 'mem')
  const next = swap(old, 'cpu')
  assert.deepEqual(next, { v: 2, hero: 'cpu', items: [['batt', 1]] })
  assert.deepEqual(swap(next, 'batt'), old)
  assert.deepEqual(swap(old, 'mem').items, [['batt', 0], ['cpu', 1]])
  assert.deepEqual(mend(next, known, metrics, first), next)
})
test('two versions are shown, and the older side is named', () => {
  const say = (a, b) => versions({ online: true, version: a }, { online: true, version: b })
  assert.deepEqual(say('0.1.0', '0.1.0'), { text: 'Laptop 0.1.0, phone 0.1.0', note: '' })
  assert.match(say('0.1.0', '0.2.0').note, /^Update the laptop/)
  assert.match(say('0.10.0', '0.9.9').note, /^Update the phone/)
  assert.match(say('0.2.0-rc.1', '0.2.0').note, /^Update the laptop/)
  assert.match(say('0.1.0', undefined).note, /^Update the phone/)
  assert.deepEqual(versions({ online: true, version: '0.1.0' }, { online: false }), { text: 'Laptop 0.1.0', note: '' })
  assert.equal(versions({ online: false, version: '0.1.0' }, { online: false }).text, '')
})
test('a quiet phone is not called up to date', () => {
  const say = (online, minutes) => fresh({ online, seen_at: 0 }, minutes * 60000)
  assert.equal(say(true, 1), 'Online, up to date')
  assert.equal(say(true, 12), 'Online, last up to date 12 min ago')
  assert.equal(say(false, 180), 'Offline, last up to date 3 h ago')
  assert.equal(say(false, 4 * 1440), 'Offline, last up to date 4 days ago')
  assert.equal(fresh({ online: false, seen_at: null }), 'Not connected yet')
})
test('A phone has its own readings, and no others', () => {
  const v = dayView({ device_id: 'a', start: 0, step_ms: 1, mem: [50], temp: [31], battery: [80, null], disk: [54], runs: [] })
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6].map(v.kept), [false, true, true, true, false, false, true])
  assert.deepEqual([v.series[6][0], v.series[3][1], ceiling(6, [54])], [54, null, 100])
})
test('A tall widget stays tall', () => {
  const first = { v: 2, hero: 'batt', items: [] },
    kept = { v: 2, hero: 'batt', items: [['cpu', 2], ['mem', 1]] }
  assert.deepEqual(mend(kept, ['batt', 'cpu', 'mem'], ['batt', 'cpu', 'mem'], first), kept)
})
