import test from 'node:test'
import assert from 'node:assert/strict'
import { receive, store } from '../ui/store.mjs'

test('Open terminals are shown only while the service is there to confirm them', () => {
  const state = store()
  receive(state, { type: 'welcome', protocol: 1 })
  assert.equal(receive(state, { type: 'terminals', open: [{ id: '1', name: 'Phone', since: 1 }] }), true)
  assert.equal(state.terminals.length, 1)
  receive(state, { type: 'offline' })
  assert.deepEqual(state.terminals, [])
  receive(state, { type: 'terminals' })
  assert.deepEqual(state.terminals, [])
})
