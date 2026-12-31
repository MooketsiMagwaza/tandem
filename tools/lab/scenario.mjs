// Management clients run inside the lab namespace. Credentials travel only on inherited pipes.
import { readFileSync } from 'node:fs'
import { once } from 'node:events'
import { setTimeout as wait } from 'node:timers/promises'

const { tokens, action, count } = JSON.parse(readFileSync(0, 'utf8'))
const sessions = []
const tests = []
function verify(ok, label) {
  if (!ok) throw Error('Failed: ' + label)
  tests.push(label)
}
async function connect(port, token, client = 'desktop') {
  const socket = new WebSocket('ws://127.0.0.1:' + port + '/v1/ws')
  const queue = []
  socket.onmessage = ({ data }) => {
    const msg = JSON.parse(data)
    queue.push(msg.type === 'network' ? msg.data : msg)
  }
  sessions.push(socket)
  await once(socket, 'open', { signal: AbortSignal.timeout(8000) })
  const send = (msg) => socket.send(JSON.stringify(msg))
  const net = (action, args = {}) => send({ type: 'network', action, ...args })
  async function take(key, match = () => true) {
    for (let i = 0; i < 500; i++) {
      const at = queue.findIndex((m) => (m.event ?? m.type) === key && match(m))
      if (at >= 0) return queue.splice(at, 1)[0]
      await wait(20)
    }
    throw Error(
      'Missing ' + key + ' on port ' + port + ', saw ' + queue.map((m) => m.event ?? m.type).slice(-8),
    )
  }
  send({ type: 'hello', client, token, protocol: 1 })
  const welcome = await take('welcome')
  if (client === 'desktop' && action === 'core')
    verify(welcome.headless === (port !== 18002), 'daemon mode on ' + port)
  return {
    welcome,
    send,
    net,
    take,
    queue,
    roster: (n) => take('roster', (m) => m.peers.length === n),
    async code() {
      send({ type: action === 'guest_code' ? 'pair_guest' : 'pair_start' })
      return (await take('pairing')).code
    },
    async paired() {
      send({ type: 'devices' })
      return (await take('devices')).devices
    },
  }
}
async function transfer(hub, phone, port, token) {
  const size = 512 * 1024
  const bytes = Buffer.alloc(size)
  for (let i = 0; i < size; i++) bytes[i] = i % 251
  const url = 'http://127.0.0.1:' + port + '/v1/file/'
  const auth = { Authorization: 'Bearer ' + token }
  const offer = {
    type: 'laptop_do',
    req: 'upload',
    action: 'offer_file',
    name: 'sample.bin',
    transfer_id: 'lab-upload-file',
    size,
  }
  for (const offset of [0, size / 2]) {
    phone.send(offer)
    const reply = await phone.take('result', (m) => m.req === 'upload')
    verify(reply.ok && reply.data.offset === offset, offset ? 'resume offset agreed' : 'upload accepted')
    const end = offset + size / 2
    const response = await fetch(url + 'lab-upload-file', {
      method: 'PUT',
      body: bytes.subarray(offset, end),
      headers: {
        ...auth,
        'Content-Range': 'bytes ' + offset + '-' + (end - 1) + '/' + size,
        Connection: 'close',
      },
    })
    verify(response.ok && (await response.json()).offset === end, 'saved upload through byte ' + end)
  }
  hub.send({
    type: 'phone_do',
    req: 'download',
    action: 'offer_file',
    name: 'sample.bin',
    size,
    transfer_id: 'lab-download-file',
    _local_file: '/home/tester/Downloads/Tandem/sample.bin',
  })
  const download = await phone.take('phone_do', (m) => m.transfer_id === 'lab-download-file')
  phone.send({ type: 'result', req: download.req, ok: true, data: { receipt: true } })
  const parts = []
  for (const offset of [0, size / 2]) {
    const response = await fetch(url + 'lab-download-file', {
      headers: {
        ...auth,
        Range: 'bytes=' + offset + '-' + (offset + size / 2 - 1),
        'Tandem-Receipt': '1',
        Connection: 'close',
      },
    })
    verify(response.status === 206, 'download range from offset ' + offset)
    parts.push(Buffer.from(await response.arrayBuffer()))
  }
  verify(Buffer.concat(parts).equals(bytes), '512 KiB resumable round trip, byte for byte')
  // No HTTP body follows an empty offer. Keep the result for the Android guest after restart.
  phone.send({ ...offer, req: 'empty', name: 'empty.txt', size: 0, transfer_id: 'lab-empty-upload' })
  verify((await phone.take('result', (m) => m.req === 'empty')).ok, 'empty upload accepted')
  const saved = await hub.take('transfer', (m) => m.id === 'lab-empty-upload')
  verify(saved.state === 'done' && saved.size === 0, 'desktop sees an empty file without a PUT')
  phone.send({
    type: 'transfer',
    state: 'done',
    id: 'lab-download-file',
    direction: 'outgoing',
    name: 'sample.bin',
    size,
    sent: size,
  })
}

async function scenario() {
  const hub = await connect(18001, tokens[0])
  if (action === 'vpn') return { vpn: (await connect(18002, tokens[1])).welcome.vpn }
  if (action === 'code' || action === 'guest_code') return { code: await hub.code() }
  if (action === 'notifications') {
    hub.send({ type: 'subscribe', topics: ['phone'] })
    const caps = await hub.take('capabilities', (m) => m.features.notifications === 'on')
    verify(caps.features.dismiss === 'off', 'notification access leaves phone dismissal off')
    const fixture = (n) => n.title === 'TandemLab' && n.text === 'KeepInShade'
    const snapshot = await hub.take('phone', (m) => m.notifications?.some(fixture))
    const id = snapshot.notifications.find(fixture).id
    for (const explicit of [false, true]) {
      const req = explicit ? 'panel' : 'legacy'
      hub.send({ type: 'phone_do', action: 'notification_dismiss', req, id, ...(explicit && { explicit }) })
      const response = await hub.take('result', (m) => m.req === req)
      verify(!response.ok && response.code === 'not_allowed', req + ' cannot dismiss without consent')
    }
    return { tests }
  }
  if (action === 'mobile') {
    hub.net('open')
    const room = await hub.roster(count)
    verify(
      room.peers.every((p) => p.kind === 'phone'),
      'Android guests appear as phones',
    )
    hub.net('settings')
    const { phones, pcs } = await hub.take('settings')
    verify(phones.length === 1 && phones[0].online, 'full phone joined')
    hub.send({
      type: 'phone_do',
      device_id: phones[0].id,
      action: 'offer_file',
      req: 'empty-download',
      name: 'empty.txt',
      mime: 'text/plain',
      size: 0,
      transfer_id: 'lab-empty-download',
      _local_file: '/home/tester/Downloads/Tandem/empty.txt',
    })
    verify((await hub.take('result', (m) => m.req === 'empty-download')).ok, 'Android accepted the empty file')
    const receipt = await hub.take('transfer', (m) => m.id === 'lab-empty-download')
    verify(receipt.state === 'done' && receipt.size === 0, 'Android confirmed saving the empty file')
    const caps = await hub.take('capabilities', (m) => m.device_id === phones[0].id)
    verify(caps.features.photos === 'needs_permission', 'desktop sees missing Android photo permission')
    verify(
      caps.features.notifications === 'needs_permission',
      'posting notifications does not grant notification access',
    )
    hub.send({ type: 'phone_do', action: 'photos', req: 'denied-photos', device_id: phones[0].id })
    const refused = await hub.take('result', (m) => m.req === 'denied-photos')
    verify(
      !refused.ok && refused.code === 'needs_permission',
      'denied access is distinct from an empty gallery',
    )
    if (count === 2) {
      verify(pcs.length === 1 && pcs[0].kind === 'phone' && pcs[0].online, 'messages-only phone joined')
      hub.net('link', { id: phones[0].id, peer: pcs[0].id })
      verify((await hub.take('settings')).links.length === 1, 'linked Android phones')
    }
    for (const [index, peer] of room.peers.entries()) {
      hub.net('send', { to: peer.id, text: 'LabReady' })
      verify((await hub.take('result')).ok, 'hub message accepted for phone ' + (index + 1))
    }
    return { tests }
  }
  const pc = await connect(18002, tokens[1]),
    other = await connect(18003, tokens[2])
  hub.net('open')
  const local = (await hub.roster(0)).me
  if (action === 'reconnect') {
    pc.net('join')
    const roster = await pc.roster(1)
    verify(roster.peers[0].id === local.id, 'guest reconnect after hub restart')
    hub.net('settings')
    const { pcs } = await hub.take('settings')
    verify(pcs.length === 1 && pcs[0].online, 'one saved PC grant')
    hub.net('forget', { id: pcs[0].id })
    await pc.take('failed')
    pc.net('join')
    verify((await pc.take('failed')).reason === 'disconnected', 'revoked guest cannot reconnect')
    pc.net('forget')
    verify((await pc.take('settings')).saved === null, 'guest forgets saved host')
    return { tests }
  }
  hub.net('invite')
  const { address, code } = await hub.take('invite')
  verify(address === '100.64.18.1:8737', 'invitation advertises only the private VPN')
  pc.net('join', { address, code })
  const guest = (await pc.roster(1)).me
  verify(guest.name === 'lab-2', 'PC joined across WireGuard')
  other.net('join', { address, code })
  verify((await other.take('failed')).reason === 'disconnected', 'single-use PC invite')
  const note = 'TANDEM_LAB_SENTINEL_https://example.invalid/hello'
  pc.net('send', { to: local.id, text: note })
  verify((await hub.take('message')).text === note, 'PC to hub')
  hub.net('send', { to: guest.id, text: 'back' })
  verify((await pc.take('message')).text === 'back', 'hub to PC')
  const phones = []
  for (const port of [18102, 18103]) {
    const pair = await fetch('http://127.0.0.1:' + port + '/v1/pair', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'phone', name: 'Lab phone', code: await hub.code() }),
    })
    verify(pair.status === 200, 'phone pairing via edge ' + port)
    const { token, device_id } = await pair.json()
    const client = await connect(port, token, 'phone')
    if (port === 18102) await transfer(hub, client, port, token)
    client.net('open')
    const { me } = await client.roster(1)
    phones.push({ ...client, device_id, me })
  }
  const [a, b] = phones
  a.net('send', { to: b.me.id, text: note })
  verify(!(await a.take('result')).ok, 'unlinked devices cannot message by known address')
  hub.net('settings')
  const grant = (await hub.take('settings')).pcs[0].id
  for (const [id, peer] of [
    [a.device_id, b.device_id],
    [a.device_id, grant],
    [b.device_id, grant],
  ]) {
    hub.net('link', { id, peer })
    await hub.take('settings')
  }
  await a.roster(3)
  await b.roster(3)
  await pc.roster(3)
  verify(a.me.name === b.me.name && a.me.id !== b.me.id, 'duplicate display names have distinct addresses')
  a.net('send', { to: b.me.id, text: note })
  const message = await b.take('message')
  verify(message.from.id === a.me.id && message.text === note, 'phone to phone through different gateways')
  verify(
    !pc.queue.some((m) => m.event === 'message') && !hub.queue.some((m) => m.event === 'message'),
    'no message delivered to observers',
  )
  b.net('send', { to: guest.id, text: '🌎'.repeat(1024) })
  verify((await pc.take('message')).text.length === 2048, '4096-byte message accepted')
  await b.take('result')
  b.net('send', { to: guest.id, text: '🌎'.repeat(1025) })
  verify(!(await b.take('result')).ok, 'oversize message rejected')
  a.net('settings')
  verify((await a.take('failed')).reason === 'denied', 'phone cannot manage PC grants')
  hub.send({ type: 'forget', device_id: b.device_id })
  await a.take('roster', (m) => m.peers.length === 2 && m.peers.some((p) => p.id === guest.id))
  await a.take('result')
  a.net('send', { to: b.me.id, text: note })
  verify(!(await a.take('result')).ok, 'removed phone no longer addressable')
  hub.send({ type: 'forget', device_id: a.device_id })
  await pc.roster(1)
  verify(
    (await hub.take('devices', (m) => m.devices.length === 0)).devices.length === 0,
    'phone pairings cleaned up',
  )
  return { tests }
}
try {
  process.stdout.write(JSON.stringify(await scenario()))
} finally {
  for (const ws of sessions) ws.close()
}
