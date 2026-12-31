// An isolated server, with a WebSocket peer in place of Android. Pass an even number of MiB for a paced run.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'

const bin = resolve(process.argv[2] || 'core/target/release/tandemd')
const MiB = 1024 ** 2, size = Number(process.argv[3] || 2)
assert.ok(Number.isInteger(size) && size >= 2 && size <= 512 && size % 2 === 0)
const home = mkdtempSync(join(tmpdir(), 'tandem-'))
const env = { HOME: home, PATH: home, TANDEM_STATE_DIR: join(home, 'state') }
const cli = (...args) => JSON.parse(execFileSync(bin, args, { env, timeout: 8000 }))
const digest = b => createHash('sha256').update(b).digest('hex')
let service, base, sender
async function launch() {
  service = spawn(bin, ['run', '--headless', '--loopback-only', '--port', '0'], { env, stdio: ['ignore', 'pipe', 'inherit'] })
  const [line] = await Promise.race([once(service.stdout, 'data'), once(service, 'exit').then(() => { throw Error('Service stopped') })])
  env.TANDEM_PORT = line.toString().trim().split(':').at(-1)
  base = 'http://127.0.0.1:' + env.TANDEM_PORT + '/v1/'
  assert.equal(cli('status').welcome.headless, true)
}
async function stop() {
  if (service?.exitCode === null && !service.signalCode) {
    const done = once(service, 'exit')
    service.kill()
    await done
  }
}
async function connect(token, client = 'phone') {
  const ws = new WebSocket(base.replace('http:', 'ws:') + 'ws')
  const queue = []
  ws.onmessage = e => queue.push(JSON.parse(e.data))
  await once(ws, 'open')
  const send = obj => ws.send(JSON.stringify(obj))
  send({ type: 'hello', client, protocol: 1, token })
  async function read(type) {
    for (let i = 0; i < 500; i++) {
      const at = queue.findIndex(m => m.type === type)
      if (at >= 0) return queue.splice(at, 1)[0]
      await wait(10)
    }
    throw Error('Timed out waiting for ' + type)
  }
  return { ws, send, read }
}
try {
  await launch()
  assert.equal(cli('away', 'on').active, true)
  assert.equal(cli('sharing', 'off').agents, 'off')
  const desk = await connect(readFileSync(join(env.TANDEM_STATE_DIR, 'local.token'), 'utf8'), 'desktop')
  desk.send({ type: 'pair_start' })
  const { code } = await desk.read('pairing')
  const paired = await fetch(base + 'pair', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, name: 'Test phone', kind: 'phone' }) })
  assert.equal(paired.status, 200)
  const { token, device_id } = await paired.json()
  await stop()
  await launch()
  const { send, read, ws } = await connect(token)
  assert.equal((await read('welcome')).away.active, true)
  assert.equal((await read('sharing')).agents, 'off')
  assert.equal(cli('away', 'auto').active, false)
  const { features } = await read('capabilities')
  assert.equal(features.files, 'on')
  for (const action of ['lock', 'media', 'volume', 'clipboard']) {
    assert.equal(features[action], 'unsupported')
    send({ type: 'laptop_do', req: action, action })
    assert.equal((await read('result')).code, 'not_allowed')
  }
  const data = randomBytes(size * MiB), hash = digest(data)
  const headers = { Authorization: 'Bearer ' + token }
  const offer = { type: 'laptop_do', req: 'put', action: 'offer_file', name: 'sample.bin', size: data.length, transfer_id: 'phone-to-server' }
  const pause = process.argv[3] ? 250 : 0
  const speed = (direction, start) => console.log(direction, size, 'MiB, resumed halfway, SHA-256 matched,', (size * 1000 / (performance.now() - start)).toFixed(2), 'MiB/s')
  send(offer)
  assert.equal((await read('result')).data.offset, 0)
  let start = performance.now()
  for (let i = 0; i < data.length; i += MiB) {
    if (i === data.length / 2) {
      send(offer)
      assert.equal((await read('result')).data.offset, i)
    }
    const r = await fetch(base + 'file/' + offer.transfer_id, { method: 'PUT', body: data.subarray(i, i + MiB),
      headers: { ...headers, 'Content-Range': 'bytes ' + i + '-' + (i + MiB - 1) + '/' + data.length,
        ...(i + MiB === data.length / 2 ? { Connection: 'close' } : {}) } })
    assert.equal((await r.json()).offset, i + MiB)
    await wait(pause)
  }
  const path = join(home, 'Downloads/Tandem/sample.bin')
  assert.equal(digest(readFileSync(path)), hash)
  speed('To server', start)
  sender = spawn(bin, ['send', path], { env })
  const sent = once(sender, 'exit', { signal: AbortSignal.timeout(size * pause + 15000) })
  // Observe a timeout even if an earlier transfer assertion fails.
  sent.catch(() => {})
  const request = await read('phone_do')
  assert.equal(request.action, 'offer_file')
  send({ type: 'result', req: request.req, ok: true, data: { receipt: true } })
  const received = createHash('sha256')
  start = performance.now()
  let offset = 0
  for (const end of [data.length / 2, data.length]) {
    const r = await fetch(base + 'file/' + request.transfer_id, { headers: { ...headers, Range: 'bytes=' + offset + '-', 'Tandem-Receipt': '1' } })
    assert.equal(r.status, 206)
    const reader = r.body.getReader()
    while (offset < end) {
      const { value, done } = await reader.read()
      assert.ok(!done)
      const chunk = value.subarray(0, end - offset)
      received.update(chunk)
      offset += chunk.length
      await wait(Math.max(0, pause * offset / MiB - (performance.now() - start)))
    }
    await reader.cancel()
  }
  assert.equal(received.digest('hex'), hash)
  send({ type: 'transfer', state: 'done', id: request.transfer_id, direction: 'outgoing', size: offset, sent: offset, name: 'sample.bin' })
  assert.equal((await sent)[0], 0)
  speed('From server', start)
  const revoked = once(ws, 'close', { signal: AbortSignal.timeout(5000) })
  cli('forget', device_id)
  await revoked
  const again = await connect(token)
  assert.equal((await once(again.ws, 'close'))[0].code, 4401)
  console.log('Pairing survived restart. Revoked token refused.')
} finally {
  if (sender?.exitCode === null) sender.kill()
  await stop()
  rmSync(home, { recursive: true, force: true })
}
