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
  // All at once: each is a page of its own in the same browser.
  await Promise.all(['', 'demo/', 'connect/', 'docs/install/', 'docs/protocol/', 'docs/decisions/'].map(async (where) => {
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
  }))
})
test('a short hold does nothing and a full one approves', async () => {
  const p = await browser.page(site.url)
  const at = await p.run(`(()=>{const b=document.querySelector('#hold');b.scrollIntoView({block:'center',behavior:'instant'});const r=b.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`)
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
test('links inside the documentation lead to a page and a heading that exist', async () => {
  const start = site.url + 'docs/install/',
    seen = new Map(),
    wanted = []
  const read = async (url) => {
    if (seen.has(url)) return
    const r = await fetch(url),
      html = r.ok ? await r.text() : ''
    seen.set(url, r.ok ? html : null)
    if (!url.includes('/docs/')) return
    for (const [, href] of html.matchAll(/<a [^>]*?href="([^"]+)"/g)) {
      const to = new URL(href, url)
      if (!to.href.startsWith(site.url)) continue
      const hash = decodeURIComponent(to.hash.slice(1))
      to.hash = ''
      wanted.push([url, to.href, hash])
      await read(to.href)
    }
  }
  await read(start)
  assert.ok(seen.size > 15)
  assert.deepEqual(wanted.filter(([, to, hash]) => !seen.get(to) || (hash && !seen.get(to).includes(`id="${hash}"`))), [])
})
test('the first screen says what it is and has both buttons on it', async () => {
  for (const [width, height] of [[1280, 720], [390, 740], [360, 640]]) {
    const p = await browser.page(site.url, { width, height })
    const low = await p.run(`Math.max(...[...document.querySelectorAll('.hero .btn')].map((b) => b.getBoundingClientRect().bottom))`)
    assert.ok(low <= height, `the buttons end at ${low} on a screen of ${width} by ${height}`)
    assert.ok((await p.run(`document.querySelector('.top').offsetHeight`)) < 100, `the header wraps at ${width}`)
  }
})
test('each part of the page brings its own theme, and all six are used', async () => {
  const p = await browser.page(site.url)
  const parts = await p.run(`[...document.querySelectorAll('section[data-theme]')].map((s) => [s.id, s.dataset.theme])`)
  assert.equal(new Set(parts.map(([, theme]) => theme)).size, 6)
  for (const [id, theme] of [...parts, parts[0]]) {
    await p.run(`document.getElementById('${id}').scrollIntoView({ behavior: 'instant' })`)
    await p.until(`document.documentElement.dataset.theme === '${theme}'`)
    // The colours have arrived, and the words can be read on them.
    await p.until(`getComputedStyle(document.documentElement).backgroundColor === getComputedStyle(document.querySelector('.rail a[href="#${id}"]'), '::before').backgroundColor`, 3000)
    const ratio = await p.run(`(() => {
      const light = (c) => c.match(/[\\d.]+/g).slice(0, 3).map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0),
        [a, b] = [getComputedStyle(document.documentElement).backgroundColor, getComputedStyle(document.querySelector('#${id} :is(h1, h2)')).color].map(light).sort((x, y) => y - x)
      return (a + 0.05) / (b + 0.05)
    })()`)
    assert.ok(await p.run(`getComputedStyle(document.querySelector('.mark .grains')).fill === getComputedStyle(document.documentElement).backgroundColor`), `the mark is not in ${theme}`)
    assert.ok(ratio >= 4.5, `${theme} has a contrast of ${ratio}`)
  }
  // Two parts that share a theme: straight from one to the other, the marked dot still moves.
  await p.run(`document.getElementById('more').scrollIntoView({ behavior: 'instant' })`)
  await p.until(`document.querySelector('.rail [aria-current]').hash === '#more'`)
  assert.deepEqual(p.faults, [])
})
test('the search finds a heading and goes there', async () => {
  const p = await browser.page(site.url)
  await p.run(`document.querySelector('#find').click()`)
  await p.run(`(() => { const i = document.querySelector('#search input'); i.value = 'waybar'; i.dispatchEvent(new Event('input')) })()`)
  await p.until(`document.querySelector('#search li a')?.href.endsWith('/docs/commands/#in-waybar')`)
  await p.run(`(() => { const i = document.querySelector('#search input'); i.value = 'zzzz'; i.dispatchEvent(new Event('input')) })()`)
  assert.match(await p.run(`document.querySelector('#search p').textContent`), /Nothing found/)
})
