import { spawn } from 'node:child_process'
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { once } from 'node:events'
import { serve } from './mock-server.mjs'

const scratch = join(import.meta.dirname, '../build/tmp')
await mkdir(scratch, { recursive: true })
const profile = await mkdtemp(join(scratch, 'shots-'))
const output = process.argv[2] ?? 'build/shots'
await mkdir(output, { recursive: true })
let mock = await serve(0),
  base = 'http://127.0.0.1:' + mock.address().port + '/'
const child = spawn(
  'chromium',
  [
    '--headless=new',
    '--disable-background-networking',
    '--disable-sync',
    '--no-first-run',
    '--disable-extensions',
    '--user-data-dir=' + profile,
    '--remote-debugging-pipe',
    'about:blank',
  ],
  { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] },
)
const exited = once(child, 'exit')
const queue = new Map()
let id = 0,
  target,
  buffer = '',
  errors = 0
child.stdio[4].setEncoding('utf8')
child.stdio[4].on('data', (data) => {
  buffer += data
  const packets = buffer.split('\0')
  buffer = packets.pop()
  for (const str of packets) {
    const msg = JSON.parse(str)
    if (msg.method === 'Runtime.exceptionThrown') {
      errors++
      const d = msg.params.exceptionDetails
      console.error(d.exception?.description?.split('\n')[0], d.lineNumber, d.url)
    }
    if (msg.id) {
      queue.get(msg.id)?.(msg)
      queue.delete(msg.id)
    }
  }
})
function call(method, params = {}, sessionId = target) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error(method + ' timed out')), 10000)
    queue.set(++id, (msg) => {
      clearTimeout(timer)
      if (msg.error) reject(Error(msg.error.message))
      else resolve(msg.result)
    })
    child.stdio[3].write(JSON.stringify({ method, params, id, sessionId }) + '\0')
  })
}
async function run(expression) {
  const r = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
  if (r.exceptionDetails) throw Error(r.exceptionDetails.exception.description)
  return r.result.value
}
async function until(expression) {
  for (let i = 0; i < 70; i++) {
    if (await run(expression)) return
    await wait(80)
  }
  throw Error('Timed out waiting for ' + expression)
}
try {
  const { targetId } = await call('Target.createTarget', { url: 'about:blank' })
  target = (await call('Target.attachToTarget', { targetId, flatten: true })).sessionId
  await call('Runtime.enable')
  await call('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
  })
  for (const [width, height] of [
    [390, 844],
    [1180, 800],
  ]) {
    if (width >= 760) {
      mock.close()
      mock = await serve(0)
      base = 'http://127.0.0.1:' + mock.address().port + '/'
    }
    await call('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    })
    for (const mode of ['demo', 'live', 'offline']) {
      const url =
        base +
        '?scene=' +
        mode +
        (mode === 'demo' ? '&demo' : mode === 'live' ? '#token=' + mock.devToken : '')
      await call('Page.navigate', { url })
      await until(
        "document.readyState==='complete'&&location.search.includes('" +
          mode +
          "')&&!!document.querySelector('nav button')",
      )
      await run('document.fonts.ready.then(()=>true)')

      await wait(200)
      if (errors) throw Error('UI exception')
      const click = (selector) =>
        run('document.querySelector(' + JSON.stringify(selector) + ').click()')
      const shot = async (name) => {
        await wait(130)
        if (errors) throw Error('UI exception')
        const { data } = await call('Page.captureScreenshot', { format: 'png' })
        await writeFile(
          join(output, mode + '-' + width + '-' + name + '.png'),
          Buffer.from(data, 'base64'),
        )
      }
      if (mode === 'offline') {
        await shot('home')
        continue
      }
      await until("!!document.querySelector('.need')")
      await shot('home')
      for (const key of ['cpu', 'mem', 'temp', 'net', 'disk', 'batt']) {
        if (key === 'disk') {
          await click('#editb')
          await run("document.querySelector('#home').scrollTop=1000")
          await shot('home-edit')
          await click('[data-add=disk]')
          await click('#editb')
        }
        await click('#tiles [data-id=' + key + '] .m')
        await shot('home-' + key)
        if (mode === 'demo' && key === 'batt') {
          await click('[data-e=load]')
          await until(
            "parseInt(document.querySelector('#tiles [data-id=cpu] .m').getAttribute('aria-label').split(' ')[1])>70",
          )
          await until("!document.querySelector('#isle').classList.contains('on')")
          await shot('home-cpu')
        }
      }
      if (width < 760) {
        await click('[data-tab=look]')
        await click('#show-phone')
        await shot('phone')
        await click('#laptop-back')
      }
      if (width >= 760)
        for (const key of ['mem', 'disk', 'temp', 'batt']) {
          await click('#p-tiles [data-id=' + key + '] .m')
          await shot('phone-' + key)
        }
      await click('[data-tab=agents]')
      if (mode === 'demo') {
        await click('[data-e=incoming]')
        await shot('incoming')
        await click('#incoming button:nth-last-child(2)')
      }
      await click('[data-tab=link]')
      for (const name of ['notifications', 'messages', 'calls', 'photos']) {
        await click('[data-key=' + name + ']')
        await wait(120)
        await run(
          "document.querySelector('#link').scrollTop=innerWidth<760?document.querySelector('#feed').offsetTop-18:0",
        )
        await shot(name)
        if (mode === 'demo' && name === 'notifications') {
          await click('#list .notice')
          await shot('expanded')
          await run(
            "(()=>{const i=document.querySelector('#list .expanded input');i.value='See you at six';i.dispatchEvent(new Event('input'))})()",
          )
          await shot('reply')
          await click('#list .notice')
          await click('#list .notice:nth-of-type(3)')
          await shot('picture')
          await click('#list .notice:nth-of-type(3)')
          await click('#list .notice')
        }
        if (mode === 'demo' && name === 'photos') {
          await click('.gallery button')
          await wait(160)
          await shot('photo-detail')
          await click('#list .round:last-child')
        }
      }
      if (mode === 'demo') {
        await click('[data-key=messages]')
        await click('#list .threads .contact')
        await wait(150)
        await run("document.querySelector('#feed').scrollIntoView({block:'start'})")
        await shot('conversation')
        await click('[aria-label="New message"]')
        await run("document.querySelector('#feed').scrollIntoView({block:'start'})")
        await shot('new-message')
        await click('[data-key=notifications]')
        await run("document.querySelector('#link').scrollTop=0")
        await shot('player')
        await click('.transport button:nth-child(2)')
        await shot('paused')
        await click('.transport button:nth-child(2)')
        await run("document.querySelector('#list').scrollTop=0")
        await click('[data-e=incoming]')
        await click('#incoming button')
        await shot('active-call')
        await click('#incoming button')
        await run("document.querySelector('#dock').scrollIntoView({block:'end'})")
        await shot('controls')
        await click('#ring')
        await click('#do-not-disturb')
        await until("document.querySelectorAll('#quick .actions [aria-pressed=true]').length===2")
        await run("document.querySelector('#quick .actions').scrollIntoView({block:'center'})")
        await shot('enabled-controls')
        await click('#do-not-disturb')
        await click('#ring')
        await run(`(()=>{
          const transfer = new DataTransfer()
          transfer.items.add(new File([new Uint8Array(8*1048576)],'Coast.png',{type:'image/png'}))
          window.dispatchEvent(new DragEvent('drop',{dataTransfer:transfer,cancelable:true}))
          return true
        })()`)
        await wait(350)
        await shot('files')
        await click('#files .go')
        await wait(350)
        await shot('uploading')
        await click('#files .move button')
        await click('[data-tab=link]')
        await run("document.querySelector('#quick input').focus()")
        await shot('slider-focus')
        await run("document.querySelector('#quick input').blur()")
        await run("document.querySelector('#home').scrollTop=0")
        await click('[data-tab=home]')
        await run(
          "document.querySelector('#home').scrollTop=innerWidth>=760?document.querySelector('#alerts').offsetTop-48:0",
        )
        await shot('home-alerts')
        await click('[data-tab=link]')
        await click('[data-key=notifications]')
        await run("document.querySelector('#feed').scrollIntoView({block:'start'})")
        await click('#list > button')
        await wait(400)
        await shot('cleared')
        await click('[data-tab=look]')
        await click('#features input')
        await click('[data-tab=link]')
        await click('[data-key=notifications]')
        await run("document.querySelector('#feed').scrollIntoView({block:'start'})")
        await shot('permission')
        await click('[data-tab=look]')
        await click('#features input')
      }
      await click('[data-tab=agents]')
      await shot('agents')
      await click('.ag')
      await shot('agent-detail')
      // Exercise keyboard activation. Releasing early must not send a decision.
      if (mode === 'live') {
        await run("document.querySelector('.hold').focus()")
        const key = (type) =>
          call('Input.dispatchKeyEvent', {
            type,
            key: ' ',
            code: 'Space',
            windowsVirtualKeyCode: 32,
          })
        await key('keyDown')
        await wait(180)
        await key('keyUp')
        await wait(820)
        if (
          !(await run(
            "!!document.querySelector('.hold')&&!document.querySelector('.hold').disabled",
          ))
        )
          throw Error('Short hold accepted')
        await key('keyDown')
        await wait(1050)
        await key('keyUp')
        await until("!document.querySelector('.hold')&&!!document.querySelector('.dh')")
        await shot('decided')
        await until("!document.querySelector('#isle').classList.contains('on')")
      }
      await click('.back')
      await click('[data-tab=processes]')
      await shot('running')
      await click('[data-s=mem]')
      await shot('running-memory')
      await click('[data-tab=day]')
      await shot('day')
      await click('[data-tab=look]')
      await click('[data-k=speed] [data-v="1"]')
      await shot('look')
      await run("document.querySelector('#look').scrollTop=2000")
      await shot('settings')
      await click('#keys')
      await shot('shortcuts')
      await click('dialog button')
      await click('[data-v=day]')
      await click('[data-t=lime]')
      await click('[data-tab=home]')
      await click('[data-id=cpu] .m')
      await run("document.querySelector('#home').scrollTop=398")
      await shot('home-light-lime')
      await run('localStorage.clear()')
      if (mode === 'live') {
        await click('[data-tab=look]')
        await click('#devices button')
        await click('#devices button')
        await until("!document.querySelector('#paired').offsetWidth")
        await click('#pairb')
        await until("document.querySelector('#code').textContent.length>5")
        await shot('unpaired')
      }
      console.log(mode, width)
    }
  }
} finally {
  if (child.exitCode == null) child.kill()
  await Promise.race([exited, wait(2000)])
  if (child.exitCode == null && child.signalCode == null) {
    child.kill()
    await exited
  }
  mock.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 6, retryDelay: 150 })
}
