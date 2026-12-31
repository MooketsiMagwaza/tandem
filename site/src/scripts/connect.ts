/** The connection page. The laptop's side stands in for the service, and both speak a small part of its protocol. */
import { Dots } from './dots'
import { hold } from './hold'
import { peer, type Message, type Peer } from './peer'
import { draw, scan } from './qr'

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!
const theirs = location.hash.slice(1),
  phone = theirs.length > 0,
  other = phone ? 'laptop' : 'phone'
// A code is good for one connection, so a reload should not try it again.
if (phone) history.replaceState(null, '', location.pathname)

let link: Peer | undefined,
  stop = () => {},
  sound: AudioContext | undefined,
  dots: Dots | undefined,
  level: string | undefined
const show = (step: string) => {
  for (const s of document.querySelectorAll<HTMLElement>('[data-step]')) s.hidden = s.dataset.step !== step
}
const status = (text: string) => ($('#status').textContent = text)

/* What both sides can read about themselves. Anything a browser keeps to itself is null, never made up. */
interface Battery extends EventTarget {
  level: number
  charging: boolean
}
const battery: Promise<Battery | null> = (navigator as any).getBattery?.().catch(() => null) ?? Promise.resolve(null)
async function tell() {
  const b = await battery,
    percent = b && Math.round(b.level * 100)
  if (phone) {
    const name = /iPhone|iPad/.exec(navigator.userAgent)?.[0] ?? (/Android/.test(navigator.userAgent) ? 'Android phone' : 'Phone')
    link?.send({ type: 'phone_stats', phone: { at: Date.now(), name, battery: b && { level: percent, charging: b.charging } } })
  } else link?.send({ type: 'stats', stats: { at: Date.now(), battery: b && { level: percent, state: b.charging ? 'charging' : 'discharging' } } })
}
battery.then((b) => ['levelchange', 'chargingchange'].forEach((e) => b?.addEventListener(e, tell)))

/* Requests carry an id and are answered, as between the real two. */
const waiting = new Map<string, (ok: boolean) => void>()
let count = 0
function ask(action: string, more: object = {}) {
  const req = String(++count)
  link?.send({ type: phone ? 'laptop_do' : 'phone_do', req, action, ...more })
  return new Promise<boolean>((r) => {
    waiting.set(req, r)
    setTimeout(() => waiting.delete(req) && r(false), 15000)
  })
}
function line(text: string, mine: boolean) {
  const p = document.createElement('p')
  p.className = mine ? 'mine' : ''
  // Text from the other device is only ever text.
  p.textContent = text
  $('#thread').append(p)
  while ($('#thread').children.length > 60) $('#thread').firstElementChild!.remove()
  $('#thread').scrollTop = 1e6
}
function ring() {
  navigator.vibrate?.([300, 150, 300, 150, 300])
  if (sound)
    for (let i = 0; i < 6; i++) {
      const o = sound.createOscillator(),
        g = sound.createGain(),
        at = sound.currentTime + i * 0.35
      o.frequency.value = i % 2 ? 660 : 880
      g.gain.setValueAtTime(0.0001, at)
      g.gain.exponentialRampToValueAtTime(0.4, at + 0.03)
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.32)
      o.connect(g).connect(sound.destination)
      o.start(at)
      o.stop(at + 0.34)
    }
  flash('RING')
}
let back = 0
/** Shows a word for a moment, then the battery again. */
function flash(word: string) {
  clearTimeout(back)
  dots?.say(word)
  back = window.setTimeout(() => dots?.say(level ?? 'HI'), 3500)
}
function reading(name: string, b: { level?: unknown; charging?: unknown; state?: unknown } | null | undefined) {
  const n = typeof b?.level === 'number' && b.level >= 0 && b.level <= 100 ? Math.round(b.level) : null
  level = n === null ? undefined : n + '%'
  $('#about').textContent = n === null ? 'Connected' : b?.charging || b?.state === 'charging' ? 'Plugged in' : 'On battery'
  $('#detail').textContent = n === null ? 'Its browser doesn’t share the battery' : ''
  $('#who').textContent = name + ', live'
  dots?.say(level ?? 'HI')
}

/* The question an agent would ask. The command is an example and never runs. */
let request: { id: string; command: string; expires_at: number } | null = null
function drawRequest() {
  $('#request').hidden = !phone || !request
  if (request) $('#command').textContent = request.command
  if (!phone) $<HTMLButtonElement>('#ask').disabled = !!request
}
let expiry = 0
function setRequest(r: typeof request) {
  request = r
  clearTimeout(expiry)
  if (r) expiry = window.setTimeout(() => (phone ? setRequest(null) : decided('expired')), Math.max(0, r.expires_at - Date.now()))
  drawRequest()
}
function decided(decision: string) {
  link?.send({ type: 'decided', approval_id: request?.id, decision, by: 'phone' })
  setRequest(null)
  $('#answer').textContent = { allow: 'The phone said yes. A real agent would go on now.', deny: 'The phone said no.' }[decision] ?? 'Nobody answered in time.'
  if (decision !== 'expired') flash(decision === 'allow' ? 'GO' : 'NO')
}

function message(m: Message) {
  if (m.type === 'result') {
    const done = waiting.get(m.req)
    waiting.delete(m.req)
    return done?.(m.ok === true)
  }
  if (m.type === (phone ? 'phone_do' : 'laptop_do')) {
    const known = (m.action === 'chat_text' && typeof m.text === 'string' && m.text.trim() && m.text.length <= 2000) || (m.action === 'ring' && phone)
    link?.send({ type: 'result', req: m.req, ok: !!known, ...(known ? {} : { code: 'bad_request' }) })
    if (!known) return
    return m.action === 'ring' ? ring() : line(m.text, false)
  }
  if (phone) {
    if (m.type === 'stats') reading('Laptop', m.stats?.battery)
    if (m.type === 'agents') {
      const a = m.agents?.[0]?.approval
      setRequest(a && typeof a.id === 'string' && typeof a.command === 'string' ? { id: a.id, command: a.command.slice(0, 400), expires_at: Date.now() + 60000 } : null)
    }
    if (m.type === 'decided') setRequest(null)
  } else {
    if (m.type === 'phone_stats') reading(String(m.phone?.name ?? 'Phone').slice(0, 40), m.phone?.battery)
    // Only an answer to the question that is open counts, and only once.
    if (m.type === 'decide' && request && m.approval_id === request.id && ['allow', 'deny'].includes(m.decision)) decided(m.decision)
  }
}
const events = {
  open() {
    stop()
    show('joined')
    status('')
    $('#who').textContent = (phone ? 'Laptop' : 'Phone') + ', live'
    $('#screen').classList.toggle('deep', !phone)
    dots ??= new Dots($<HTMLCanvasElement>('#screen canvas'), 'HI', phone ? 1 : 0)
    $('#laptop-does').hidden = phone
    drawRequest()
    tell()
    ;(navigator as any).wakeLock?.request('screen').catch(() => {})
  },
  message,
  closed(why: 'never' | 'gone') {
    stop()
    link = undefined
    setRequest(null)
    $('#thread').replaceChildren()
    waiting.forEach((r) => r(false))
    waiting.clear()
    $('#ended h2').textContent = why === 'never' ? 'They couldn’t find each other' : `The ${other} has gone`
    $('#ended .why').textContent =
      why === 'never'
        ? 'Both devices have to be on the same Wi-Fi. Guest networks, mobile data and some VPNs and firewalls keep devices apart.'
        : 'The page was closed, the screen went dark for a while, or the network changed. Messages are cleared on both sides.'
    $('#ended .next').textContent = phone ? 'Start again on the laptop and scan the new code.' : ''
    $('#again').hidden = phone
    show('ended')
  },
}

async function laptop(camera: boolean) {
  show('codes')
  status('Getting ready')
  const video = $<HTMLVideoElement>('#camera')
  let stream: MediaStream | undefined
  if (camera)
    try {
      // First, because a browser that may use the camera also gives its real address, which connects more often.
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 } } })
      video.srcObject = stream
      await video.play()
    } catch {
      stream?.getTracks().forEach((track) => track.stop())
      video.srcObject = null
      stream = undefined
    }
  $('.eye').hidden = !stream
  $<HTMLDetailsElement>('#paste').open = !stream
  let busy = false
  try {
    link = await peer(events)
  } catch (e) {
    stream?.getTracks().forEach((t) => t.stop())
    show('start')
    return status((e as Error).message)
  }
  const local = /^(localhost|127\.|\[::1])/.test(location.host)
  const page = (local && __LAN__ ? location.origin.replace(location.hostname, __LAN__) : location.origin) + location.pathname
  $('#only-here').hidden = !local || !!__LAN__
  draw($<HTMLCanvasElement>('#offer'), page + '#' + link.code)
  $('#offer').dataset.link = page + '#' + link.code
  status(stream ? 'Waiting for the phone’s code' : 'No camera. Paste the phone’s code instead')
  const take = async (text: string) => {
    if (busy || !link) return
    busy = true
    try {
      await link.accept(text)
      status('Got it. Connecting')
      halt()
    } catch {
      busy = false
      status('That was another code. Show the one on the phone’s Tandem page')
    }
  }
  const watching = stream ? scan(video, take) : () => {}
  const halt = () => {
    watching()
    stream?.getTracks().forEach((t) => t.stop())
    video.srcObject = null
  }
  stop = halt
  $('#paste form').onsubmit = (e) => {
    e.preventDefault()
    take($<HTMLTextAreaElement>('#paste textarea').value)
  }
}
async function join() {
  // Sound is only allowed after a tap, and this is one.
  sound = 'AudioContext' in window ? new AudioContext() : undefined
  status('Getting ready')
  try {
    link = await peer(events, theirs)
    draw($<HTMLCanvasElement>('#reply'), link.code)
    $('#reply').dataset.code = link.code
    show('reply')
    status('Waiting for the laptop')
  } catch (e) {
    show('ended')
    $('#ended h2').textContent = 'That code didn’t work'
    $('#ended .why').textContent = (e as Error).message
    $('#ended .next').textContent = 'Start again on the laptop and scan the new code.'
    $('#again').hidden = true
    status('')
  }
}

$('#with-camera').onclick = () => laptop(true)
$('#without').onclick = () => laptop(false)
$('#join').onclick = join
$('#again').onclick = () => {
  show('start')
  status('')
}
$('#copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText($('#reply').dataset.code!)
    status('Copied')
  } catch {
    status('This browser doesn’t allow copying here')
  }
}
$('#leave').onclick = () => {
  link?.close()
  events.closed('gone')
  $('#ended h2').textContent = 'Disconnected'
  $('#ended .why').textContent = 'Nothing was kept on either side.'
}
$('#ring').onclick = async () => {
  const text = (await ask('ring')) ? 'The phone is ringing' : 'The phone didn’t answer'
  if (request) status(text)
  else $('#answer').textContent = text
}
$('#ask').onclick = () => {
  const command = 'npm run migrate -- --env staging'
  $('#answer').textContent = 'Waiting for the phone'
  setRequest({ id: crypto.randomUUID?.() ?? String(Math.random()), command, expires_at: Date.now() + 60000 })
  link?.send({
    type: 'agents',
    agents: [{ id: 'example', tool: 'claude', title: 'Fix login redirect', state: 'needs', approval: { id: request!.id, tool: 'Bash', summary: 'Run a command', command, expires_at: request!.expires_at } }],
  })
}
const decide = (decision: string) => {
  if (!request) return
  link?.send({ type: 'decide', approval_id: request.id, decision })
  flash(decision === 'allow' ? 'OK' : 'NO')
  setRequest(null)
}
hold($<HTMLButtonElement>('#allow'), () => decide('allow'))
$('#deny').onclick = () => decide('deny')
$('#say').onsubmit = async (e) => {
  e.preventDefault()
  const box = $<HTMLInputElement>('#say input'),
    text = box.value.trim()
  if (!text) return
  box.value = ''
  if (await ask('chat_text', { text })) line(text, true)
  else {
    box.value = text
    status(`The ${other} didn’t get that`)
  }
}
addEventListener('pagehide', () => link?.close())
show(phone ? 'join' : 'start')
