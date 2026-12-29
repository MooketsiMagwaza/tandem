import { binaryStore } from './binary.mjs'
import { samplePhone } from '../ui/sample.mjs'
import http from 'node:http'
import { readFile } from 'node:fs/promises'
import { createHash, timingSafeEqual, randomInt, randomBytes } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { simulation } from '../ui/demo.mjs'

const host = '127.0.0.1'

const GiB = 2 ** 30
const now = Date.now
const encode = (x) => Buffer.from(JSON.stringify(x))
export async function serve(port = 8788) {
  const token = randomBytes(32).toString('base64url')
  const clients = new Set()
  let paired = !unpaired,
    session,
    pairToken,
    phoneSocket,
    deviceName = 'Pixel 8',
    lastPhone,
    seen
  const notifications = new Map()
  const fixture = samplePhone()
  const binary = binaryStore((value) => value === token || value === pairToken)
  function changed() {
    for (const client of clients) client.sync()
  }
  function forget() {
    binary.clear()
    paired = false
    session = null
    pairToken = null
    lastPhone = null
    seen = null
    notifications.clear()
    phoneSocket?.kick()
    phoneSocket = null
    changed()
  }
  const server = http.createServer(async (req, res) => {
    const path = req.url.split('?')[0]
    if (req.headers.host !== host + ':' + server.address().port) return res.writeHead(403).end()
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; style-src 'self'; connect-src 'self' ws://" +
        req.headers.host +
        "; frame-ancestors 'none'",
    )
    if (/^\/v1\/(file|blob)\/[^/]+$/.test(path)) {
      if (req.headers.origin && req.headers.origin !== 'http://' + req.headers.host)
        return res.writeHead(403).end()
      return binary.handle(req, res, path).catch(() => res.destroy())
    }
    if (path === '/dev' && req.headers['sec-fetch-site'] !== 'cross-site') {
      res.writeHead(302, { Location: '/#token=' + token })
      return res.end()
    }
    if (path === '/v1/pair' && req.method === 'POST') {
      if (req.headers.origin) return res.writeHead(403).end()
      res.setHeader('Content-Type', 'application/json')
      if (!session || now() >= session.expires_at) return res.writeHead(403).end()
      if (session.errors >= 5) return res.writeHead(429).end()
      try {
        let body = ''
        for await (const chunk of req) {
          body += chunk
          if (body.length > 4096) return res.writeHead(413).end()
        }
        const m = JSON.parse(body)
        if (!session || session.expires_at <= now() || session.errors >= 5)
          return res.writeHead(403).end()
        if (m.code !== session.code || m.kind !== 'phone' || !m.name) {
          session.errors++
          return res.writeHead(session.errors >= 5 ? 429 : 403).end()
        }
        forget()
        paired = true
        deviceName = m.name
        pairToken = randomBytes(32).toString('base64url')
        changed()
        return res.end(encode({ device_id: 'phone', token: pairToken, laptop_name: 'Workshop' }))
      } catch {
        return res.writeHead(403).end()
      }
    }
    if (path === '/v1/health') return res.end(encode({ ok: true, protocol: 1 }))
    const file = path === '/' ? 'index.html' : path.slice(1)
    if (!/^((fonts|logos)\/)?[a-z0-9-]+\.(html|css|mjs|svg|woff2)$/.test(file)) return res.writeHead(404).end()
    try {
      const data = await readFile(new URL('../ui/' + file, import.meta.url))
      res.setHeader(
        'Content-Type',
        { html: 'text/html', css: 'text/css', mjs: 'text/javascript', svg: 'image/svg+xml', woff2: 'font/woff2' }[
          file.split('.').pop()
        ],
      )
      res.end(data)
    } catch {
      res.writeHead(404).end()
    }
  })
  server.on('upgrade', (req, socket) => {
    const authority = host + ':' + server.address().port
    if (
      req.url !== '/v1/ws' ||
      req.headers.host !== authority ||
      (req.headers.origin && req.headers.origin !== 'http://' + authority)
    )
      return socket.destroy()
    const accept = createHash('sha1')
      .update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
      .digest('base64')
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' +
        accept +
        '\r\n\r\n',
    )
    function frame(data, op = 1) {
      const head = Buffer.alloc(data.length < 126 ? 2 : data.length < 65536 ? 4 : 10)
      head[0] = 128 | op
      head[1] = head.length === 2 ? data.length : head.length === 4 ? 126 : 127
      if (head.length === 4) head.writeUInt16BE(data.length, 2)
      if (head.length === 10) head.writeUInt32BE(data.length, 6)
      socket.write(Buffer.concat([head, data]))
    }
    function close(code) {
      const b = Buffer.alloc(2)
      b.writeUInt16BE(code)
      frame(b, 8)
      socket.end()
    }
    const send = (type, fields) => frame(encode({ type, ...fields }))
    const sim = simulation({
      clamp: (x, a = 0, b = 1) => Math.max(a, Math.min(x, b)),
      rnd: (a, b) => a + (b - a) * Math.random(),
      hash: (x) => Math.abs(Math.sin(x * 83)) % 1,
    })
    const { S, P, A, D, runs } = sim
    let ok = false,
      last = now(),
      topics = [],
      count = 0,
      isPhone = false,
      expiry = now() + 120000,
      request = true
    const start = now() - 47 * 1800000
    const agents = () =>
      send('agents', {
        agents: A.map((a, i) => ({
          id: 'id-' + i,
          title: i ? a.t : 'Repair <auth> redirect',
          state: a.s,
          project: a.p,
          tool: 'claude',
          activity: a.d,
          started_at: now() - parseInt(a.run) * 60000,
          updated_at: now(),
          tokens: parseInt(a.tok) * 1000,
          subagents: a.sub,
          log: a.log.map(([t, text]) => ({ text, at: now() - (parseInt(t) || 0) * 60000 })),
          approval:
            !i && request
              ? {
                  id: 'req',
                  summary: a.d,
                  tool: 'Bash',
                  command: a.request.command,
                  expires_at: expiry,
                }
              : null,
        })),
      })
    const devices = () =>
      send('devices', {
        devices: paired
          ? [
              {
                id: 'phone',
                name: deviceName,
                kind: 'phone',
                online: !!phoneSocket || !pairToken,
                seen_at: pairToken ? seen : now(),
              },
            ]
          : [],
      })
    function sample() {
      count++
      const at = now()
      if (topics.includes('stats'))
        send('stats', {
          stats: {
            at,
            cpu: S.cpu,
            cores: S.cores.map((x) => x * 100),
            mem_used: Math.round(S.mem * GiB),
            mem_total: 15 * GiB,
            temp: S.temp,
            net_down: Math.round(S.net * 1e6),
            net_up: 400000,
            disk_used: 346 * GiB,
            disk_total: 464 * GiB,
            battery: { level: S.batt, state: 'charging', minutes: 18 },
          },
        })
      if (topics.includes('procs') && count % 2)
        send('procs', {
          procs: P.slice(0, 8).map((p) => ({
            name: p.n,
            detail: p.d,
            count: 1,
            cpu: p.c,
            mem: Math.round(p.m * GiB),
          })),
        })
      if (topics.includes('phone') && count % 5 === 1) {
        if (pairToken)
          send('phone', {
            online: !!phoneSocket,
            seen_at: seen ?? null,
            phone: lastPhone ?? null,
            notifications: [...notifications.values()],
          })
        else
          send('phone', {
            online: paired,
            seen_at: paired ? at : null,
            phone: paired
              ? {
                  at,
                  name: 'Phone',
                  model: 'Pixel 8',
                  android: '16',
                  version: '0.1.0',
                  network: 'wifi',
                  cpu: null,
                  battery: { level: 68, charging: false, temp: 32 },
                  mem_used: 4 * GiB,
                  mem_total: 8 * GiB,
                  disk_used: 70 * GiB,
                  disk_total: 128 * GiB,
                }
              : null,
            notifications: paired ? fixture.notes : [],
          })
      }
    }
    const client = {
      sync() {
        devices()
        count = 0
        sample()
      },
      kick: () => close(4403),
      ring: () => send('ring'),
    }
    const timer = setInterval(() => {
      if (now() - last > (ok ? 45000 : 5000)) return close(ok ? 1001 : 4401)
      if (ok) {
        sim.tick()
        sample()
        if (request && expiry < now()) {
          request = false
          send('decided', { approval_id: 'req', decision: 'expired', by: null })
          agents()
        }
      }
    }, 1000)
    socket.on('error', () => socket.destroy())
    socket.on('close', () => {
      clearInterval(timer)
      clients.delete(client)
      if (phoneSocket === client) {
        phoneSocket = null
        changed()
      }
    })
    function message(m) {
      last = now()
      if (!ok) {
        isPhone = m.client === 'phone'
        const expected = isPhone ? pairToken : token
        if (!expected) return close(4401)
        const input = Buffer.from(String(m.token))
        if (
          m.type !== 'hello' ||
          m.protocol !== 1 ||
          input.length !== expected.length ||
          !timingSafeEqual(input, Buffer.from(expected))
        )
          return close(4401)
        ok = true
        if (isPhone) {
          phoneSocket = client
          changed()
        } else clients.add(client)
        send('welcome', {
          protocol: 1,
          demo: true,
          laptop: { name: 'Workshop', version: '0.1.0', threads: 16 },
          away: { mode: 'auto', active: true },
        })
        if (!isPhone) for (const event of fixture.events.slice(0, 3)) send(event.type, event)
        return agents()
      }
      if (isPhone) {
        switch (m.type) {
          case 'phone_stats':
            lastPhone = m.phone
            seen = now()
            break
          case 'phone_notification':
            notifications.set(m.notification.id, m.notification)
            break
          case 'phone_notification_removed':
            notifications.delete(m.id)
            break
          case 'decide':
          case 'get_history':
          case 'ping':
          case 'subscribe':
            break
          default:
            return send('error', { code: 'not_allowed', message: 'Local only' })
        }
        if (m.type.startsWith('phone_')) return changed()
      }
      switch (m.type) {
        case 'transfer_cancel':
          return binary.remove(m.id)
        case 'phone_do': {
          if (!paired) return send('result', { req: m.req, ok: false, code: 'offline' })
          if (m.action === 'offer_file' && !binary.offer(m))
            return send('result', { req: m.req, ok: false, code: 'bad_request' })
          const data = fixture.act(m, (e) => send(e.type, e))
          if (m.action.startsWith('notification_')) changed()
          return send('result', { req: m.req, ok: true, data })
        }
        case 'ping':
          return send('pong')
        case 'subscribe':
          topics = m.topics
          return sample()
        case 'get_history':
          return send('history', {
            step_ms: 1800000,
            start,
            cpu: D.map((v, i) => (i === 21 ? null : v * 100)),
            runs: runs.map(([a, b, title]) => ({
              title,
              start: start + a * 1800000,
              end: b === 48 ? null : start + b * 1800000,
            })),
          })
        case 'devices':
          return devices()
        case 'set_away':
          return send('away', { mode: m.mode, active: m.mode !== 'off' })
        case 'pair_start': {
          const code = Array.from(
            { length: 12 },
            () => 'ABCDEFGHJKMNPQRSTVWXYZ23456789'[randomInt(30)],
          )
            .join('')
            .match(/..../g)
            .join('-')
          const port = server.address().port
          session = { code, errors: 0, expires_at: now() + 600000 }
          return send('pairing', {
            host,
            port,
            code,
            uri:
              'tandem://pair?host=' + host + '&port=' + port + '&code=' + code + '&name=Workshop',
            expires_at: session.expires_at,
          })
        }
        case 'pair_cancel':
          session = null
          return
        case 'forget':
          if (m.device_id === 'phone') forget()
          return devices()
        case 'decide':
          if (
            request &&
            m.approval_id === 'req' &&
            expiry > now() &&
            ['allow', 'deny'].includes(m.decision)
          ) {
            request = false
            A[0].s = m.decision === 'allow' ? 'work' : 'idle'
            A[0].d = m.decision === 'allow' ? 'Running the migration' : 'Denied'
            send('decided', { approval_id: 'req', decision: m.decision, by: 'Workshop' })
            return agents()
          }
          return send('error', { code: 'gone', message: 'Expired' })
        case 'ring_phone':
          if (phoneSocket) return phoneSocket.ring()
          return send('error', { code: 'offline', message: 'No physical phone' })
      }
    }
    let data = Buffer.alloc(0)
    socket.on('data', (chunk) => {
      data = Buffer.concat([data, chunk])
      while (data.length >= 2) {
        const op = data[0] & 15
        if (op === 8) return socket.end()
        if (!(data[1] & 128) || !(data[0] & 128)) return close(1002)
        let n = data[1] & 127,
          i = 2
        if (n === 126) {
          if (data.length < 4) return
          n = data.readUInt16BE(2)
          i = 4
        } else if (n === 127) {
          if (data.length < 10) return
          n = Number(data.readBigUInt64BE(2))
          i = 10
        }
        if (n > 262144) return close(1009)
        if (data.length < i + 4 + n) return
        const bytes = data.subarray(i + 4, i + 4 + n)
        for (let j = 0; j < n; j++) bytes[j] ^= data[i + (j % 4)]
        data = data.subarray(i + 4 + n)
        if (op === 9) frame(bytes, 10)
        else if (op === 1)
          try {
            message(JSON.parse(bytes))
          } catch {
            return close(1007)
          }
      }
    })
  })
  await new Promise((resolve) => server.listen(port, host, resolve))
  return Object.assign(server, { devToken: token })
}
const unpaired = process.argv.includes('--unpaired')
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await serve()
  console.log('Demo server at http://127.0.0.1:8788/dev')
}
