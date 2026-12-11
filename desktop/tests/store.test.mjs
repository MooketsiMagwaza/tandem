import test from 'node:test'
import assert from 'node:assert/strict'
import {
  store,
  receive,
  readings,
  metrics,
  history,
  canApprove,
  agent,
  backoff,
  fmt,
  ago,
  dash,
} from '../ui/store.mjs'

test('Offline retains measurements and discards pairing', () => {
  const s = store()
  assert.equal(s.online, false)
  assert.equal(s.stats, null)
  assert.equal(receive(s, { type: 'welcome', protocol: 2 }), false)
  assert.equal(receive(s, { type: 'welcome', protocol: 1, demo: true }), true)
  assert.equal(s.online, true)
  assert.equal(s.demo, true)
  receive(s, { type: 'stats', stats: { cpu: 0 } })
  receive(s, { type: 'pairing', expires_at: 500 })
  receive(s, { type: 'offline' })
  assert.equal(s.online, false)
  assert.equal(s.pairing, null)
  assert.equal(s.stats.cpu, 0)
})
test('Unknown messages and extra fields are ignored', () => {
  const s = store()
  assert.equal(receive(s, { type: 'future' }), false)
  receive(s, { type: 'devices', devices: [], extra: true })
  assert.deepEqual(s.devices, [])
  assert.equal(s.extra, undefined)
})
test('A decision consumes only the matching request', () => {
  const state = store()
  receive(state, { type: 'agents', agents: [{ approval: { id: 'a' } }, { approval: { id: 'b' } }] })
  receive(state, { type: 'decided', approval_id: 'a', decision: 'expired' })
  assert.equal(state.agents[0].approval, null)
  assert.equal(state.agents[1].approval.id, 'b')
})
test('Only complete, current requests can be approved', () => {
  const a = { id: 'a', command: 'example', expires_at: 100 }
  assert.ok(canApprove(a, 99))
  assert.ok(!canApprove(a, 100))
  assert.ok(!canApprove({ ...a, truncated: true }, 99))
  assert.ok(!canApprove({ ...a, command: null }, 99))
  assert.ok(!canApprove(null, 99))
  assert.equal(agent({ state: 'needs' }).d, 'Answer at the laptop')
})
test('Missing values do not look like zero', () => {
  assert.equal(fmt(null, '%'), dash)
  assert.equal(fmt(0, '%', 1), '0.0%')
  assert.equal(ago(60000, 180000), '2 min')
  assert.equal(ago(null), dash)
  const s = readings(null)
  for (const metric of Object.values(metrics(s))) {
    assert.equal(metric.f(), null)
    assert.equal(metric.v(), dash)
  }
  const zero = metrics(readings({ cpu: 0, mem_used: 0, mem_total: 4, disk_total: 0, disk_used: 0 }))
  assert.equal(zero.mem.v(), '0')
  assert.equal(zero.disk.v(), dash)
  assert.equal(zero.cpu.v(), '0')
})
test('Phone units and modes follow the wire format', () => {
  const data = readings(
    { battery: { level: 58, temp: 32 }, disk_total: 2 ** 32, disk_used: 2 ** 31 },
    true,
  )
  const m = metrics(data, true)
  assert.deepEqual(Object.keys(m), ['batt', 'mem', 'temp', 'disk'])
  assert.equal(m.disk.v(), '50')
  assert.equal(m.temp.v(), '32')
  assert.equal(m.batt.v(), '58')
})
test('History keeps gaps and open runs', () => {
  const h = history({
    cpu: [0, null, 80],
    start: 100,
    step_ms: 10,
    runs: [{ start: 120, end: null, title: 'Run' }],
  })
  assert.deepEqual(h.cpu.slice(0, 4), [0, null, 0.8, null])
  assert.deepEqual(h.runs, [[2, 48, 'Run']])
})
test('Reconnect delay doubles, saturates and resets', () => {
  assert.deepEqual([0, 1, 2, 6, 22, 0].map(backoff), [500, 1000, 2000, 30000, 30000, 500])
})
