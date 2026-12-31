// Two isolated real daemons, two desktop sessions, two phones. No user's state or tailnet.
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, statSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'

const bin = resolve(process.argv[2] || 'core/target/debug/tandemd')
const root = mkdtempSync(join(tmpdir(), 'tandem-network-'))
const services = [],
  sockets = []
async function start(name, port = 0) {
  const dir = join(root, name)
  const env = { HOME: root, PATH: root, TANDEM_STATE_DIR: dir }
  const child = spawn(bin, ['run', '--headless', '--loopback-only', '--port', String(port)], {
    env,
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  services.push(child)
  const [line] = await Promise.race([
    once(child.stdout, 'data'),
    once(child, 'exit').then(() => {
      throw Error('startup')
    }),
  ])
  env.TANDEM_PORT = line.toString().trim().split(':').at(-1)
  const address = '127.0.0.1:' + env.TANDEM_PORT
  const read = (file) => readFileSync(join(dir, file), 'utf8').trim()
  async function connect(token, client = 'phone') {
    const ws = new WebSocket('ws://' + address + '/v1/ws')
    sockets.push(ws)
    const queue = []
    ws.onmessage = ({ data }) => {
      const m = JSON.parse(data)
      if (m.type === 'network') queue.push(m.data)
      if (m.type === 'pairing') queue.push({ ...m, event: 'pairing' })
    }
    await once(ws, 'open')
    const raw = (obj) => ws.send(JSON.stringify(obj))
    raw({ type: 'hello', client, token, protocol: 1 })
    return {
      raw,
      ws,
      queue,
      send: (action, obj = {}) => raw({ type: 'network', action, ...obj }),
      async get(event, match = () => true) {
        for (let i = 0; i < 500; i++) {
          const at = queue.findIndex((m) => m.event === event && match(m))
          if (at >= 0) return queue.splice(at, 1)[0]
          await wait(10)
        }
        throw Error('Missing ' + event + ' in ' + queue.map((m) => m.event))
      },
      roster(n) {
        return this.get('roster', (m) => m.peers.length === n)
      },
    }
  }
  const desktop = await connect(read('local.token'), 'desktop')
  return {
    address,
    desktop,
    read,
    dir,
    child,
    run: (...args) => execFileSync(bin, args, { env, timeout: 6000, input: 'q\n', encoding: 'utf8' }),
    cli: (...args) => JSON.parse(execFileSync(bin, ['network', ...args], { env, timeout: 6000 })).data,
    async phone(name) {
      desktop.raw({ type: 'pair_start' })
      const { code } = await desktop.get('pairing')
      const res = await fetch('http://' + address + '/v1/pair', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, name, kind: 'phone' }),
      })
      assert.equal(res.status, 200)
      const { token, device_id } = await res.json()
      return { ...(await connect(token)), device_id }
    },
  }
}

try {
  let a = await start('a')
  const b = await start('b')
  const host = a.desktop,
    pc = b.desktop
  assert.match(a.run('doctor'), /Loopback only/)
  assert.match(a.run('setup'), /Choose/)
  assert.match(a.run('pair', '--ascii', '--network-only'), /Messages only[\s#]+###/)
  a.run('cancel-pair')
  const first = await a.phone('One'),
    second = await a.phone('Two')
  first.send('invite')
  assert.equal((await first.get('failed')).reason, 'denied')
  first.send('open')
  const one = (await first.roster(0)).me
  second.send('open')
  const two = (await second.roster(0)).me
  first.send('send', { to: two.id, text: 'not allowed' })
  assert.equal((await first.get('result')).ok, false)
  first.send('link', { id: first.device_id, peer: second.device_id })
  assert.equal((await first.get('failed')).reason, 'denied')
  assert.equal(a.cli('link', first.device_id, second.device_id).links.length, 1)
  assert.deepEqual((await second.roster(1)).peers, [one])
  assert.deepEqual((await first.roster(1)).peers, [two])
  const text = 'https://example.org/hello?x=🌍'
  first.send('send', { to: two.id, text, from: { name: 'fake' } })
  assert.equal((await first.get('result')).ok, true)
  assert.deepEqual(await second.get('message'), { event: 'message', from: one, text })
  first.send('send', { to: two.id, text: '🌍'.repeat(1025) })
  assert.equal((await first.get('result')).ok, false)
  assert(!host.queue.some((m) => m.event === 'message'))
  a.cli('unlink', second.device_id, first.device_id)
  await first.roster(0)
  second.send('send', { to: one.id, text })
  assert.equal((await second.get('result')).ok, false)
  a.cli('link', first.device_id, second.device_id)
  host.send('open')
  const home = (await host.roster(2)).me
  const { address, code } = a.cli('invite')
  assert.equal(address, a.address)
  pc.send('join', { address: '192.168.0.1:8737', code })
  assert.equal((await pc.get('failed')).reason, 'address')
  pc.send('join', { address, code })
  const guest = (await pc.roster(1)).me
  const grant = a.cli('settings').pcs[0].id
  for (const phone of [first, second]) a.cli('link', grant, phone.device_id)
  await pc.roster(3)
  assert.equal(guest.kind, 'pc')
  const { token } = JSON.parse(b.read('network.json')).saved
  assert(!a.read('network.json').includes(token))
  assert.equal(statSync(join(b.dir, 'network.json')).mode & 0o777, 0o600)
  const refused = new WebSocket('ws://' + address + '/v1/ws')
  await once(refused, 'open')
  refused.send(JSON.stringify({ type: 'hello', protocol: 1, client: 'phone', token }))
  assert.equal((await once(refused, 'close'))[0].code, 4401)
  pc.send('send', { to: home.id, text })
  assert.deepEqual(await host.get('message'), { event: 'message', from: guest, text })
  host.send('send', { to: guest.id, text: 'back' })
  assert.equal((await pc.get('message')).text, 'back')
  assert(!second.queue.some((m) => m.event === 'message'))
  host.raw({ type: 'forget', device_id: first.device_id })
  // An earlier two-peer roster contains the host and the first phone.
  // Wait for proof of removal before checking a send from a different socket.
  const remaining = await pc.get('roster', (m) => m.peers.length === 2 && m.peers.some((p) => p.id === two.id))
  assert.deepEqual(remaining.peers.map((p) => p.id).sort(), [home.id, two.id].sort())
  second.send('send', { to: one.id, text })
  assert.equal((await second.get('result')).ok, false)
  assert.equal(a.cli('settings').links.length, 1)
  host.raw({ type: 'pair_guest' })
  const limited = await host.get('pairing')
  assert.equal(limited.network_only, true)
  const res = await fetch('http://' + address + '/v1/pair', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: limited.code, kind: 'phone', name: 'Guest' }),
  })
  const mobile = await res.json()
  assert.equal(mobile.network_only, true)
  const blocked = new WebSocket('ws://' + address + '/v1/ws')
  await once(blocked, 'open')
  blocked.send(JSON.stringify({ type: 'hello', client: 'phone', protocol: 1, token: mobile.token }))
  assert.equal((await once(blocked, 'close'))[0].code, 4401)
  const restricted = new WebSocket('ws://' + address + '/v1/network')
  sockets.push(restricted)
  await once(restricted, 'open')
  const frames = []
  restricted.onmessage = ({ data }) => frames.push(JSON.parse(data))
  restricted.send(JSON.stringify({ token: mobile.token }))
  for (let i = 0; i < 200 && frames.length < 2; i++) await wait(10)
  assert.equal(frames[0].ok, true)
  assert.equal(frames[1].me.kind, 'phone')
  assert.deepEqual(frames[1].peers, [home])
  const closed = once(restricted, 'close')
  a.cli('forget', mobile.device_id)
  assert.equal((await closed)[0].code, 4403)
  pc.send('leave')
  await pc.get('left')
  pc.send('join', { address, code })
  await pc.get('failed')
  const end = once(a.child, 'exit')
  a.child.kill()
  await end
  a = await start('a', address.split(':')[1])
  pc.send('join')
  await pc.roster(0)
  assert.equal(a.cli('settings').links.length, 1)
  const [{ id, online }] = a.cli('settings').pcs
  assert.equal(online, true)
  assert.deepEqual(a.cli('forget', id).pcs, [])
  assert.deepEqual(a.cli('settings').links, [])
  await pc.get('failed')
  pc.send('join')
  await pc.get('failed')
  pc.send('forget')
  assert.equal((await pc.get('settings')).saved, null)
  console.log(
    'PASS • setup, ASCII QR, messages-only enrollment, visibility, unlink, phone ↔ phone, PC ↔ PC, targeted delivery, size, permissions, restart, one-use invitation, revocation',
  )
} finally {
  for (const ws of sockets) ws.close()
  for (const child of services)
    if (child.exitCode === null && !child.signalCode) {
      const done = once(child, 'exit')
      child.kill()
      await done
    }
  rmSync(root, { recursive: true, force: true })
}
