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
  assert.equal(samplePhone().act({ action: 'messages' }).length, 2)
})
test('dismiss only the chosen notification', () => {
  const sim = samplePhone()
  const ids = sim.notes.map((n) => n.id)
  sim.act({ action: 'notification_dismiss', id: ids[1] })
  assert.deepEqual(
    sim.notes.map((n) => n.id),
    [ids[0], ids[2]],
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
