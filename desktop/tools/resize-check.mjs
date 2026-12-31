// Checks every tab at the sizes a tiling window manager produces, right after a resize and once settled,
// then resizes in 60 small steps and samples the display on every frame. Usage: node tools/resize-check.mjs [picture folder]
// PAGES=home,link checks only those pages, so parts of it can run side by side.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
const root = path.join(import.meta.dirname, '../ui'),
  out = process.argv[2],
  wait = (ms) => new Promise((r) => setTimeout(r, ms))
if (out) fs.mkdirSync(out, { recursive: true })
const types = { '.html': 'text/html', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }
const server = http.createServer((q, r) => {
  const p = path.normalize(new URL(q.url, 'http://x').pathname)
  fs.readFile(path.join(root, p === '/' ? 'index.html' : p), (e, b) =>
    e ? r.writeHead(404).end() : r.writeHead(200, { 'content-type': types[path.extname(p)] ?? 'text/html' }).end(b),
  )
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const scratch = path.join(import.meta.dirname, '../build/tmp')
fs.mkdirSync(scratch, { recursive: true })
const home = fs.mkdtempSync(path.join(scratch, 'resize-')),
  browser = spawn(process.env.CHROMIUM ?? 'chromium', ['--headless=new', '--hide-scrollbars', '--remote-debugging-port=0', '--user-data-dir=' + home, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] })
// Without its browser the check would wait for ever.
let said = ''
const stopped = (code) => (console.error(`The browser stopped (${code}) before the check was done\n${said}`), process.exit(2))
browser.stderr.on('data', (d) => (said = (said + d).slice(-600)))
browser.on('exit', stopped)
const port = await new Promise((r) => {
  let b = ''
  browser.stderr.on('data', (d) => {
    const m = (b += d).match(/127\.0\.0\.1:(\d+)/)
    if (m) r(m[1])
  })
})
let page
while (!(page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((x) => x.type === 'page'))) await wait(100)
const ws = new WebSocket(page.webSocketDebuggerUrl)
await new Promise((r) => (ws.onopen = r))
let id = 0
const calls = {},
  faults = []
ws.onmessage = (m) => {
  const d = JSON.parse(m.data)
  if (d.id) calls[d.id]?.(d.result)
  if (d.method === 'Runtime.exceptionThrown') faults.push('script error: ' + d.params.exceptionDetails.exception?.description?.slice(0, 300))
}
const send = (method, params = {}) => new Promise((r) => ((calls[++id] = r), ws.send(JSON.stringify({ id, method, params }))))
const run = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (r.exceptionDetails) faults.push('check failed: ' + r.exceptionDetails.exception?.description?.slice(0, 300))
  return r.result?.value
}
const size = (width, height, deviceScaleFactor = 1) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor, mobile: false })
const shot = async (n) => out && fs.writeFileSync(`${out}/${n}.png`, Buffer.from((await send('Page.captureScreenshot')).data, 'base64'))
await send('Runtime.enable')
await send('Page.enable')
await size(1240, 680)
await send('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/?demo` })
await wait(1500)
await run(`window.ink=(c)=>{const g=c.getContext('2d'),d=g.getImageData(0,0,c.width,c.height).data;let n=0;for(let i=3;i<d.length;i+=16)if(d[i]>200)n++;return n/(d.length/16)}
window.audit=()=>{const W=innerWidth,H=innerHeight,o=[],see=e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width&&r.height&&s.visibility!='hidden'&&s.opacity!=0}
const nav=document.querySelector('nav').getBoundingClientRect(),pill=document.querySelector('#pill').getBoundingClientRect()
if(nav.top<-1||nav.left<-1||nav.bottom>H+1||nav.right>W+1)o.push('nav outside window')
if(pill.top<nav.top-8||pill.bottom>nav.bottom+8||pill.left<nav.left-8||pill.right>nav.right+8)o.push('highlight outside nav')
if(document.documentElement.scrollWidth>W)o.push('page scrolls sideways')
const s=document.querySelector('.screen.on');if(s.scrollWidth>s.clientWidth+1){const w=[...s.querySelectorAll('*')].filter(e=>e.getBoundingClientRect().right>s.getBoundingClientRect().right+1).pop();o.push('tab wider than the window by '+(s.scrollWidth-s.clientWidth)+' '+(w?.id||w?.className||w?.tagName))}
for(const e of s.querySelectorAll('*'))if(see(e)&&!e.closest('svg')&&!e.getAnimations({subtree:false}).length&&e.getBoundingClientRect().right>W+1.5){o.push('past the right edge: '+(e.id||e.className||e.tagName));break}
for(const e of s.querySelectorAll('.hero canvas'))if(see(e)){const r=e.getBoundingClientRect(),d=Math.min(devicePixelRatio,2);if(r.top>=H||r.bottom<=0)continue;if(Math.abs(e.width-r.width*d)>2||Math.abs(e.height-r.height*d)>2)o.push('stretched display');if(ink(e)<.02)o.push('empty display '+ink(e).toFixed(3))
const b=e.nextElementSibling,c=b.nextElementSibling;if(c.offsetTop-b.offsetTop-b.offsetHeight<40)o.push('no room for the figure')}
return o}`)
const sizes = [
  [1240, 680], [615, 680], [615, 330], [1240, 330], [405, 680], [820, 680], [300, 680], [760, 420], [1880, 1000], [280, 260], [2560, 1440], [1240, 680, 1.5],
  // Where the menu goes from the bottom to the side, and from icons to names.
  [600, 461], [900, 600], [1000, 520],
]
const pages = ['home', 'link', 'files', 'network', 'agents', 'processes', 'day', 'look', 'look phone', 'look refresh', 'look agents', 'look app'].filter((p) => !process.env.PAGES || process.env.PAGES.split(',').includes(p))
for (const page of pages) {
  const [t, part] = page.split(' ')
  await run(`document.querySelector('[data-tab=${t}]').click()`)
  if (part) await run(`document.querySelector('[data-to=${part}]').click()`)
  await wait(950)
  for (const [x, y, z] of sizes) {
    await size(x, y, z)
    const early = (await run(`new Promise(r=>requestAnimationFrame(()=>r(audit())))`)) ?? ['no answer']
    await wait(out ? 350 : 200)
    const late = (await run('audit()')) ?? ['no answer']
    for (const f of new Set([...early.filter((e) => !late.includes(e)).map((e) => 'just after: ' + e), ...late])) faults.push(`${x}x${y} ${page}: ${f}`)
    // In a narrow window the laptop is below the phone. Its display is only drawn once it can be seen.
    if (page === 'home') {
      await run(`document.querySelector('#laptop').scrollIntoView({behavior:'instant'})`)
      const below = (await run(`new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(audit()))))`)) ?? ['no answer']
      for (const f of below) faults.push(`${x}x${y} home, at the laptop: ${f}`)
      await run(`document.querySelector('#home').scrollTop=0`)
    }
    if (['home', 'link', 'files', 'agents'].includes(t)) await shot(`${x}x${y}${z ? '@' + z : ''}-${t}`)
  }
}
await size(1240, 680)
// An animated retile: the figure must be on screen in every single frame.
await run(`document.querySelector('[data-tab=home]').click()`)
await wait(900)
await run(`window.seen=[];window.watch=true;(function f(){if(!watch)return;seen.push([innerWidth,ink(document.querySelector('#dots'))]);requestAnimationFrame(f)})()`)
for (let i = 0; i <= 60; i++) {
  const k = i / 60
  await size(Math.round(1240 - 625 * k), Math.round(680 - 350 * k))
}
await wait(300)
const inks = (await run('watch=false,seen')) ?? []
const low = Math.min(...inks.map((q) => q[1])),
  jumps = inks.filter((q, i) => i && Math.abs(q[1] - inks[i - 1][1]) > 0.09)
if (low < 0.03) faults.push('display went blank during a retile')
if (jumps.length) faults.push('display jumped during a retile: ' + JSON.stringify(jumps.slice(0, 4)))
console.log(`${sizes.length * pages.length} layouts, ${inks.length} frames sampled during a retile, lightest ${low.toFixed(3)}`)
console.log(faults.length ? faults.join('\n') : 'No problems')
browser.off('exit', stopped)
ws.close()
browser.kill()
server.close()
await wait(300)
fs.rmSync(home, { recursive: true, force: true })
process.exit(faults.length ? 1 : 0)
