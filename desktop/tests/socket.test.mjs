import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { serve } from '../tools/mock-server.mjs'

async function client(t, base, token, client = 'desktop') {
  const socket = new WebSocket(base.replace('http:', 'ws:') + '/v1/ws')
  t.after(() => socket.close())
  const buffered = []
  const waiters = new Map()
  const send = (type, m = {}) => socket.send(JSON.stringify({ type, ...m }))
  socket.onmessage = (event) => {
    const m = JSON.parse(event.data)
    const resolve = waiters.get(m.type)
    if (resolve) {
      waiters.delete(m.type)
      resolve(m)
    } else buffered.push(m)
  }
  function next(type) {
    const i = buffered.findIndex((m) => m.type === type)
    if (i !== -1) return buffered.splice(i, 1)[0]
    return new Promise((resolve) => waiters.set(type, resolve))
  }
  await once(socket, 'open')
  send('hello', { protocol: 1, client, token, can_approve: true })
  return { next, send, socket }
}
test(
  'Mock requires hello and enforces single-use decisions and pairing',
  { timeout: 6000 },
  async (t) => {
    const server = await serve(0)
    t.after(() => server.close())
    const url = 'http://127.0.0.1:' + server.address().port
    const bad = await client(t, url, 'invalid')
    assert.equal((await once(bad.socket, 'close'))[0].code, 4401)
    const desktop = await client(t, url, server.devToken)
    const { send, next } = desktop
    assert.equal((await next('welcome')).protocol, 1)
    const id = (await next('agents')).agents[0].approval.id
    send('decide', { approval_id: id, decision: 'deny' })
    assert.equal((await next('decided')).decision, 'deny')
    send('decide', { approval_id: id, decision: 'allow' })
    assert.equal((await next('error')).code, 'gone')
    send('pair_start')
    const { code } = await next('pairing')
    const pair = () =>
      fetch(url + '/v1/pair', {
        method: 'POST',
        body: JSON.stringify({ name: 'Personal', code, kind: 'phone' }),
      })
    const reply = await pair()
    assert.equal(reply.status, 200)
    assert.equal((await pair()).status, 403)
    const phone = await client(t, url, (await reply.json()).token, 'phone')
    await phone.next('welcome')
    phone.send('devices')
    assert.equal((await phone.next('error')).code, 'not_allowed')
    send('ring_phone')
    assert.equal((await phone.next('ring')).type, 'ring')
    send('forget', { device_id: 'phone' })
    assert.equal((await once(phone.socket, 'close'))[0].code, 4403)
  },
)
test('the first things a window asks for are all answered', { timeout: 6000 }, async (t) => {
  const server = await serve(0)
  t.after(() => server.close())
  const { next, send } = await client(t, 'http://127.0.0.1:' + server.address().port, server.devToken)
  await next('welcome')
  send('subscribe', { topics: ['stats', 'agents', 'phone'] })
  send('devices')
  send('get_history', { hours: 24 })
  const past = await next('history')
  assert.deepEqual([past.hours, past.cpu.length], [24, 48])
  send('ping')
  await next('pong')
})
