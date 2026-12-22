// node tools/film-desktop.mjs <folder> : films the desktop app's demo for the video.
// The page gets a clock that only moves when a picture has been taken, so nothing is ever dropped.
import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { serve } from '../../desktop/tools/mock-server.mjs'

const out = resolve(process.argv[2]),
  only = Number(process.argv[3] ?? 1) // 8 keeps every eighth picture, for a quick look
await mkdir(out, { recursive: true })
const home = await mkdtemp(join(out, '../profile-')),
  mock = await serve(0)
const chrome = spawn('chromium', ['--headless=new', '--hide-scrollbars', '--no-first-run', '--remote-debugging-port=0', '--user-data-dir=' + home, 'about:blank'], {
  stdio: ['ignore', 'ignore', 'pipe'],
})
const port = await new Promise((ok) => {
  let said = ''
  chrome.stderr.on('data', (d) => {
    const m = (said += d).match(/127\.0\.0\.1:(\d+)/)
    if (m) ok(m[1])
  })
})
let page
while (!(page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((x) => x.type === 'page'))) await new Promise((r) => setTimeout(r, 50))
const ws = new WebSocket(page.webSocketDebuggerUrl)
await new Promise((ok) => (ws.onopen = ok))
let id = 0
const calls = new Map()
ws.onmessage = (m) => {
  const d = JSON.parse(m.data)
  calls.get(d.id)?.(d.result ?? d)
  calls.delete(d.id)
}
const send = (method, params = {}) => new Promise((ok) => (calls.set(++id, ok), ws.send(JSON.stringify({ id, method, params }))))
const js = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.value

function clock() {
  let now = 1000
  const start = Date.now(),
    RealDate = Date
  let frames = new Map(),
    timers = new Map(),
    next = 1
  performance.now = () => now
  window.Date = class extends RealDate {
    constructor(...a) {
      super(...(a.length ? a : [start + now]))
    }
    static now() {
      return start + now
    }
  }
  window.requestAnimationFrame = (f) => (frames.set(++next, f), next)
  window.cancelAnimationFrame = (k) => frames.delete(k)
  const later = (f, ms, a, every) => (timers.set(++next, { f, a, at: now + (ms || 0), every: every && Math.max(1, ms || 0) }), next)
  window.setTimeout = (f, ms, ...a) => later(f, ms, a, false)
  window.setInterval = (f, ms, ...a) => later(f, ms, a, true)
  window.clearTimeout = window.clearInterval = (k) => timers.delete(k)
  const seen = new Map()
  window.__step = (ms) => {
    now += ms
    for (const [k, t] of [...timers].sort((a, b) => a[1].at - b[1].at)) {
      if (t.at > now || !timers.has(k)) continue
      if (t.every) t.at += t.every
      else timers.delete(k)
      t.f(...t.a)
    }
    const due = frames
    frames = new Map()
    for (const f of due.values()) f(now)
    // Style animations have a clock of their own, so each is held and moved by hand.
    for (const a of document.getAnimations()) {
      if (!seen.has(a)) {
        seen.set(a, now - 8)
        a.pause()
      }
      const t = now - seen.get(a),
        end = a.effect.getComputedTiming().endTime
      if (t >= end) a.finish()
      else a.currentTime = t
    }
  }
}
await send('Page.enable')
await send('Emulation.setDeviceMetricsOverride', { width: 1296, height: 810, deviceScaleFactor: 2, mobile: false })
await send('Page.addScriptToEvaluateOnNewDocument', { source: `(${clock})()` })
await send('Page.navigate', { url: `http://127.0.0.1:${mock.address().port}/?demo` })
await new Promise((r) => setTimeout(r, 1200))
await js('document.fonts.ready.then(()=>1)')
// The film says that it shows sample data, once and for all of it.
await js(`document.querySelector('#badge')?.remove()`)
let n = 0
async function roll(count, each) {
  for (let i = 0; i < count; i++) {
    await each?.(i)
    await js('__step(1000/60)')
    if (n % only === 0) {
      const { data } = await send('Page.captureScreenshot', { format: 'jpeg', quality: 92 })
      await writeFile(join(out, String(n).padStart(4, '0') + '.jpg'), Buffer.from(data, 'base64'))
    }
    n++
  }
}
const mouse = (type, x, y) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 })
const go = (tab) => js(`document.querySelector('[data-tab=${tab}]').click()`)
for (let i = 0; i < 90; i++) await js('__step(1000/60)')
await roll(40)
await mouse('mousePressed', 120, 200)
await roll(80, (i) => {
  const t = (i + 1) / 80,
    k = t * t * (3 - 2 * t)
  return mouse('mouseMoved', 120 + 420 * k, 190 + Math.sin(t * 6.28) * 45)
})
await mouse('mouseReleased', 540, 190)
await roll(60)
await go('link')
await roll(90)
await go('day')
await roll(90)
ws.close()
chrome.kill()
mock.close()
await new Promise((r) => setTimeout(r, 300))
await rm(home, { recursive: true, force: true })
console.log(n, 'frames')
process.exit(0)
