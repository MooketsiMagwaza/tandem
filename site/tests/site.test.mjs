// Needs a built site: npm run build. Set CHROMIUM when the browser has another name.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { launch, serve, wait } from '../tools/browser.mjs'
let site, browser
before(async () => {
  site = await serve()
  browser = await launch()
})
after(async () => {
  await browser?.close()
  site?.close()
})
const own = (p) => p.asked.filter((u) => !u.startsWith(site.url) && !/^(data|blob|about):/.test(u))
test('the pages fit every width and ask nobody else for anything', async () => {
  for (const where of ['', 'demo/', 'connect/']) {
    const p = await browser.page(site.url + where)
    for (const width of [320, 390, 768, 1280, 1920]) {
      await p.send('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: false })
      await wait(150)
      assert.ok(await p.run('document.documentElement.scrollWidth <= innerWidth'), `${where || 'home'} scrolls sideways at ${width}`)
    }
    assert.deepEqual(own(p), [])
    assert.deepEqual(p.faults, [])
    assert.equal(await p.run(`[...document.querySelectorAll('h1')].filter((h) => h.checkVisibility()).length`), 1)
    assert.deepEqual(await p.run(`[...document.querySelectorAll('a[href^="/tandem/"]')].map(a => a.href)`).then((all) => Promise.all(all.map(async (u) => ((await fetch(u)).ok ? null : u)))).then((a) => a.filter(Boolean)), [])
  }
})
test('a short hold does nothing and a full one approves', async () => {
  const p = await browser.page(site.url)
  const at = await p.run(`(()=>{const b=document.querySelector('#hold');b.scrollIntoView({block:'center'});const r=b.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`)
  const mouse = (type) => p.send('Input.dispatchMouseEvent', { type, x: at[0], y: at[1], button: 'left', clickCount: 1 })
  await mouse('mousePressed')
  await wait(300)
  await mouse('mouseReleased')
  await wait(1000)
  assert.equal(await p.run(`document.querySelector('#state').textContent`), 'Claude is waiting')
  await mouse('mousePressed')
  await p.until(`document.querySelector('#state').textContent === 'Claude goes on'`, 3000)
  await mouse('mouseReleased')
})
test('the three tasks in the window tick themselves off', async () => {
  const p = await browser.page(site.url + 'demo/')
  const app = `document.querySelector('#app').contentDocument`,
    done = (id) => `document.querySelector('[data-task=${id}]').classList.contains('ok')`
  await p.until(`!!${app}.querySelector('.need')`)
  assert.equal(await p.run(`document.querySelectorAll('.ok').length`), 0)
  await p.run(`${app}.querySelector('.need').click()`)
  await p.until(`!!${app}.querySelector('.hold')`)
  // The keyboard way, which goes through the same timer.
  await p.run(`(()=>{const h=${app}.querySelector('.hold');h.focus();h.dispatchEvent(new (document.querySelector('#app').contentWindow.KeyboardEvent)('keydown',{key:'Enter',bubbles:true}))})()`)
  await p.until(done('approve'), 4000)
  await p.run(`document.querySelector('#sample').click()`)
  await p.until(`${app}.querySelector('.queue').textContent.includes('Notes for tonight')`)
  assert.ok(!(await p.run(done('send'))))
  await p.run(`${app}.querySelector('.sendall').click()`)
  await p.until(done('send'), 6000)
  await p.run(`[...${app}.querySelectorAll('nav button')].find(b=>b.textContent.includes('Day')).click()`)
  await p.run(`[...${app}.querySelectorAll('#day .top button')].find(b=>b.textContent==='7 days').click()`)
  await p.until(done('day'), 4000)
  assert.deepEqual(p.faults, [])
})
