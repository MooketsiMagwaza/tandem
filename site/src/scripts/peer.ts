/**
 * Two browsers on one network, connected without a server.
 *
 * WebRTC needs each side to know the other's address and key before they can talk. Usually a server passes those on. Here a QR code does, one each way, so nothing leaves the two
 * devices. Only what differs between two connections goes in the code: the rest is always the same, and a smaller code is easier to scan.
 */
export interface End {
  ufrag: string
  pwd: string
  /** SHA-256 of the key this browser made for the connection, in hex. */
  print: string
  /** `address:port`. A browser may give a made-up `.local` name instead of its address. */
  at: string[]
}
const ICE = /^[A-Za-z0-9+/]+$/,
  HOST = /^(?:\d{1,3}(?:\.\d{1,3}){3}|[0-9a-f-]{36}\.local):(\d{1,5})$/

/** What another device says goes into a session description, so it is checked first. */
function sound(e: End): End {
  const ok =
    ICE.test(e.ufrag) && e.ufrag.length >= 4 && e.ufrag.length <= 256 &&
    ICE.test(e.pwd) && e.pwd.length >= 22 && e.pwd.length <= 256 &&
    /^[0-9a-f]{64}$/.test(e.print) &&
    e.at.length > 0 && e.at.length <= 6 && e.at.every((a) => Number(a.match(HOST)?.[1] ?? 1e6) < 65536)
  if (!ok) throw Error('That is not a Tandem code')
  return e
}
export const pack = (e: End) => ['1', e.ufrag, e.pwd, e.print, ...e.at].map(encodeURIComponent).join('~')
export function unpack(text: string): End {
  const [version, ufrag = '', pwd = '', print = '', ...at] = text.trim().split('~').map((s) => {
    try {
      return decodeURIComponent(s)
    } catch {
      return ''
    }
  })
  if (version !== '1') throw Error('That is not a Tandem code')
  return sound({ ufrag, pwd, print, at })
}
export function read(sdp: string): End {
  const one = (name: string) => sdp.match(new RegExp(`^a=${name}:(.+?)\\s*$`, 'm'))?.[1] ?? ''
  const at = [...sdp.matchAll(/^a=candidate:\S+ 1 udp \d+ (\S+) (\d+) typ host/gim)].map((m) => `${m[1].toLowerCase()}:${m[2]}`).filter((a) => HOST.test(a))
  return sound({
    ufrag: one('ice-ufrag'),
    pwd: one('ice-pwd'),
    print: one('fingerprint').replace(/^sha-256 /i, '').replaceAll(':', '').toLowerCase(),
    at: [...new Set(at)].slice(0, 6),
  })
}
export const write = (e: End, type: 'offer' | 'answer') =>
  [
    'v=0',
    'o=- 1 1 IN IP4 127.0.0.1',
    's=-',
    't=0 0',
    'a=group:BUNDLE 0',
    'm=application 9 UDP/DTLS/SCTP webrtc-datachannel',
    'c=IN IP4 0.0.0.0',
    'a=mid:0',
    'a=ice-ufrag:' + e.ufrag,
    'a=ice-pwd:' + e.pwd,
    'a=fingerprint:sha-256 ' + e.print.toUpperCase().match(/../g)!.join(':'),
    'a=setup:' + (type === 'offer' ? 'actpass' : 'active'),
    'a=sctp-port:5000',
    'a=max-message-size:65536',
    ...e.at.map((a, i) => `a=candidate:${i + 1} 1 udp ${2130706431 - i} ${a.replace(/:(\d+)$/, ' $1')} typ host`),
    '',
  ].join('\r\n')

export interface Peer {
  /** What the other side has to scan. */
  code: string
  /** Laptop only: what came back. */
  accept(code: string): Promise<void>
  send(m: Message): void
  close(): void
}
export type Message = { type: string } & Record<string, any>
export interface Events {
  open(): void
  message(m: Message): void
  /** `never` when they could not find each other, `gone` when the link was lost. */
  closed(why: 'never' | 'gone'): void
}
const LIMIT = 8000
/** Without a code this is the laptop, which goes first. With the laptop's code it is the phone. */
export async function peer(on: Events, theirs?: string): Promise<Peer> {
  // Checked before anything is opened.
  const other = theirs === undefined ? undefined : unpack(theirs)
  // No servers: only addresses on this network are ever tried.
  const pc = new RTCPeerConnection({ iceServers: [] })
  const line = pc.createDataChannel('tandem', { negotiated: true, id: 0 })
  let over = false,
    opened = false,
    heard = 0,
    beat = 0,
    late = 0
  const end = (why?: 'never' | 'gone') => {
    if (over) return
    over = true
    clearInterval(beat)
    clearTimeout(late)
    pc.close()
    if (why) on.closed(why)
  }
  const send = (m: Message) => {
    if (line.readyState === 'open') line.send(JSON.stringify(m))
  }
  line.onopen = () => {
    opened = true
    heard = Date.now()
    clearTimeout(late)
    // As in the protocol: a side that says nothing for long is gone. A phone that sleeps goes the same way.
    beat = window.setInterval(() => (Date.now() - heard > 20000 ? end('gone') : send({ type: 'ping' })), 5000)
    on.open()
  }
  line.onclose = () => end('gone')
  line.onmessage = (e) => {
    heard = Date.now()
    if (typeof e.data !== 'string' || e.data.length > LIMIT) return
    let m
    try {
      m = JSON.parse(e.data)
    } catch {
      return
    }
    if (m?.type === 'ping') send({ type: 'pong' })
    else if (typeof m?.type === 'string' && m.type !== 'pong') on.message(m)
  }
  pc.onconnectionstatechange = () => pc.connectionState === 'failed' && end(opened ? 'gone' : 'never')
  if (other) await pc.setRemoteDescription({ type: 'offer', sdp: write(other, 'offer') })
  await pc.setLocalDescription()
  await new Promise<void>((r) => {
    const done = () => pc.iceGatheringState === 'complete' && r()
    pc.addEventListener('icegatheringstatechange', done)
    done()
    // An address that takes longer than this is of no use on a home network.
    setTimeout(r, 3000)
  })
  let code
  try {
    code = pack(read(pc.localDescription!.sdp))
  } catch {
    end()
    throw Error('This browser gave no address to connect to')
  }
  return {
    code,
    async accept(answer) {
      const back = unpack(answer)
      await pc.setRemoteDescription({ type: 'answer', sdp: write(back, 'answer') })
      late = window.setTimeout(() => !opened && end('never'), 20000)
    },
    send,
    close: () => end(),
  }
}
