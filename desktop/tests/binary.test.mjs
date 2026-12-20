import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { serve } from '../tools/mock-server.mjs'
import { binaryStore } from '../tools/binary.mjs'
import http from 'node:http'
test('mock verifies blob type, bearer and digest before serving', async (t) => {
  const server = await serve(0)
  t.after(() => server.close())
  const data = Buffer.from('abc')
  const url =
    'http://127.0.0.1:' +
    server.address().port +
    '/v1/blob/' +
    createHash('sha256').update(data).digest('hex')
  const headers = { Authorization: 'Bearer ' + server.devToken, 'Content-Type': 'image/png' }
  assert.equal((await fetch(url)).status, 401)
  assert.equal((await fetch(url, { headers })).status, 404)
  for (const [body, type, status] of [
    ['bad', 'image/png', 400],
    [data, 'text/plain', 415],
    [data, 'image/png', 204],
  ])
    assert.equal(
      (await fetch(url, { headers: { ...headers, 'Content-Type': type }, method: 'PUT', body }))
        .status,
      status,
    )
  assert.equal((await fetch(url, { headers, method: 'HEAD' })).headers.get('content-length'), '3')
  assert.deepEqual(Buffer.from(await (await fetch(url, { headers })).arrayBuffer()), data)
})
test('file ranges require an offer, reject gaps and resume idempotently', async (t) => {
  const storage = binaryStore((x) => x === 'demo')
  const server = http.createServer((req, res) => storage.handle(req, res, req.url))
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  t.after(() => server.close())
  const id = crypto.randomUUID()
  const url = 'http://127.0.0.1:' + server.address().port + '/v1/file/' + id
  const headers = { Authorization: 'Bearer demo' }
  const put = (range, body) =>
    fetch(url, {
      method: 'PUT',
      headers: { ...headers, 'Content-Range': 'bytes ' + range + '/6' },
      body,
    })
  assert.equal((await put('0-2', 'abc')).status, 404)
  assert.equal(storage.offer({ transfer_id: id, size: 6 }), true)
  assert.equal((await put('3-5', 'def')).status, 416)
  for (let i = 0; i < 2; i++) assert.equal((await put('0-2', 'abc')).status, 204)
  assert.equal((await put('3-5', 'def')).status, 204)
  const result = await fetch(url, { headers: { ...headers, range: 'bytes=1-4' } })
  assert.equal(result.status, 206)
  assert.equal(await result.text(), 'bcde')
})
