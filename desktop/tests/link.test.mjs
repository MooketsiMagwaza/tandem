import test from 'node:test'
import assert from 'node:assert/strict'
import { samplePhone } from '../ui/sample.mjs'
import { receive, store } from '../ui/store.mjs'
test('phone events reach the desktop client', () => {
  const state = store()
  for (const event of samplePhone().events) assert.equal(receive(state, event), true)
  assert.equal(receive(state, { type: 'result', ok: false }), true)
})
test('messages stay in the current simulation', () => {
  const sim = samplePhone()
  sim.act({ action: 'send_message', text: 'Thursday?' })
  assert.equal(sim.act({ action: 'messages' })[0].text, 'Thursday?')
  assert.ok(
    samplePhone()
      .act({ action: 'messages' })
      .every((m) => m.text !== 'Thursday?'),
  )
})
test('dismiss only the chosen notification', () => {
  const sim = samplePhone()
  const ids = sim.notes.map((n) => n.id)
  sim.act({ action: 'notification_dismiss', id: ids[1] })
  assert.deepEqual(
    sim.notes.map((n) => n.id),
    ids.filter((id) => id !== ids[1]),
  )
})
test('volume and seek events use the selected stream and position', () => {
  const sim = samplePhone()
  const received = []
  sim.act({ action: 'volume', stream: 'ring', level: 8 }, (event) => received.push(event))
  sim.act({ action: 'media', do: 'seek', position_ms: 23000 }, (event) => received.push(event))
  assert.equal(received[0].volume_ring, 8)
  assert.equal(received[0].volume_media, 42)
  assert.equal(received[1].media.position_ms, 23000)
})
test('silencing keeps the incoming decision available', () => {
  const sim = samplePhone()
  const states = []
  for (const op of ['silence', 'answer', 'hang_up'])
    sim.act({ action: 'call', do: op }, (event) => states.push(event.call.state))
  assert.deepEqual(states, ['ringing', 'active', 'ended'])
})
import { retryQueue, checkpoint } from '../ui/transfer.mjs'
test('reconnection resumes the same offer only once at its acknowledged byte', () => {
  const q = retryQueue(),
    offsets = []
  q.pause('a', (n) => offsets.push(checkpoint(1024, n, 5000)))
  q.pause('b', (n) => offsets.push(checkpoint(1200, n, 5000)))
  q.pause('cancelled', () => assert.fail('cancelled transfer resumed'))
  q.forget('cancelled')
  q.retry('a', 2048)
  q.reconnect()
  q.reconnect()
  assert.deepEqual(offsets, [2048, 1200])
  for (const n of [-1, 1.5, Infinity, 10000]) assert.throws(() => checkpoint(0, n, 5000))
})

test('chat groups follow sender, day and five-minute gaps in reading order', async () => {
  globalThis.matchMedia = () => ({ matches: false })
  const { group, stamp } = await import('../ui/phone-view.mjs')
  const noon = new Date(2026, 3, 2, 12).getTime()
  const rows = [0, 1, 7, 8, 1440]
    .map((minute, i) => ({
      at: noon + minute * 60000,
      from_me: i > 2,
    }))
    .reverse()
  const groups = group(rows)
  assert.deepEqual(
    groups.map((g) => g.items.length),
    [2, 1, 1, 1],
  )
  assert.equal(groups[0].items[0].at, noon)
  assert.equal(stamp(null), '—')
  assert.equal(stamp(65000), '1:05')
})

test('phone demo has six populated threads, varied calls and rich notifications', () => {
  const sim = samplePhone()
  const threads = sim.act({ action: 'threads' })
  assert.ok(threads.length >= 6)
  for (const t of threads) {
    const messages = sim.act({ action: 'messages', thread_id: t.id })
    assert.ok(messages.length >= 3)
    assert.equal(t.snippet, messages[0].text)
    assert.ok(messages.every((m, i) => !i || m.at <= messages[i - 1].at))
  }
  const calls = sim.act({ action: 'call_log' })
  assert.ok(calls.length >= 8)
  assert.deepEqual(new Set(calls.map((c) => c.kind)), new Set(['in', 'out', 'missed']))
  assert.ok(sim.notes.length >= 7)
  assert.ok(sim.notes.some((n) => n.picture))
  assert.ok(sim.notes.some((n) => n.messages && n.actions.some((a) => a.reply)))
})
