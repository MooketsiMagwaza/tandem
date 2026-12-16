import test from 'node:test'
import assert from 'node:assert/strict'
import { bytes, kind, meter } from '../ui/transfer.mjs'
test('sizes read the way people say them', () => {
  assert.equal(bytes(900), '900 B')
  assert.equal(bytes(1500), '1.5 KB')
  assert.equal(bytes(48_000_000), '48 MB')
  assert.equal(bytes(null), '—')
})
test('file kinds', () => {
  assert.equal(kind('a.b.JPG'), 'photo')
  assert.equal(kind('notes'), 'page')
})
test('speed follows the last seconds and restarts with the transfer', () => {
  const m = meter()
  assert.equal(m(0, 0), null)
  assert.equal(m(1000, 1000), 1000)
  assert.equal(m(9000, 2000), 4500)
  assert.equal(m(0, 2100), null)
})
