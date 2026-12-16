import test from 'node:test'
import assert from 'node:assert/strict'
globalThis.matchMedia = () => ({ matches: false })
globalThis.localStorage = {}
const { parts, where } = await import('../ui/talk.mjs')
const { rhythm, presets, kinds } = await import('../ui/refresh.mjs')
const { uses, agent, receive, store } = await import('../ui/store.mjs')

test('Messages keep their code, and markup stays text', () => {
  assert.deepEqual(parts('Run `ls` in **src**'), [
    ['span', 'Run '],
    ['code', 'ls'],
    ['span', ' in '],
    ['strong', 'src'],
  ])
  assert.deepEqual(parts('See:\n\n```js\na\n\nb\n```\n\nDone'), [
    ['span', 'See:'],
    ['pre', 'a\n\nb'],
    ['span', 'Done'],
  ])
  assert.deepEqual(parts('<b>x</b>'), [['span', '<b>x</b>']])
  assert.deepEqual(parts('```\nunclosed'), [['pre', 'unclosed']])
  assert.deepEqual(parts(''), [])
})
test('Says why an agent cannot be written to', () => {
  assert.equal(where({ reach: 'queue' }), null)
  assert.match(where({ reach: null, s: 'work' }), /tmux/)
  assert.match(where({ reach: null, s: 'needs' }), /waiting/)
})
test('The measured rate follows a change instead of averaging it away', () => {
  const r = rhythm()
  assert.equal(r(0), null)
  assert.equal(r(1000), 1000)
  assert.ok(Math.abs(r(2100) - 1030) < 1)
  assert.equal(r(12100), 10000)
  assert.equal(r(12600), 500)
})
test('Every preset is a choice that exists', () => {
  for (const p of Object.values(presets))
    for (const [key, , , steps] of kinds) assert.ok(steps.includes(p[key]), key)
})
test('An agent shows only what is known about it', () => {
  assert.deepEqual(uses(agent({ state: 'work' })), [])
  assert.deepEqual(uses(agent({ mem: 2 ** 31, cpu: 12.4, context: 50, window: 200 })), ['2.0 GB', '12% CPU', '25% context'])
  assert.deepEqual(uses(agent({ mem: 2 ** 28, context: 163400 })), ['256 MB', '163k context'])
  const s = store()
  assert.ok(receive(s, { type: 'agents', agents: [] }))
  assert.deepEqual(s.limits, [])
  assert.ok(receive(s, { type: 'rates', rates: { stats: 500 } }) && s.rates.stats === 500)
})
