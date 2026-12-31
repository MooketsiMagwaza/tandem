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
  await Promise.all(['', 'demo/', 'connect/', 'docs/install/', 'docs/headless/', 'docs/network/', 'docs/protocol/', 'docs/decisions/'].map(async (where) => {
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
test('the hero shows both apps, and nothing lies over its words', async () => {
  for (const [width, height] of [[1920, 1000], [1280, 720], [1000, 700], [390, 740]]) {
    const p = await browser.page(site.url, { width, height })
    await p.until(`[...document.querySelectorAll('.hero img')].every((i) => i.complete && i.naturalWidth)`)
    const over = await p.run(`(() => {
      const words = document.querySelector('.words').getBoundingClientRect()
      return [...document.querySelectorAll('.hero img')].filter((i) => { const r = i.getBoundingClientRect(); return r.left < words.right && r.top < words.bottom }).length
    })()`)
    assert.equal(over, 0, `a picture covers the words at ${width}`)
  }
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
  await p.run(`${app}.querySelector('.words .go').click()`)
  await p.until(done('send'), 6000)
  await p.run(`[...${app}.querySelectorAll('nav button')].find(b=>b.textContent.includes('Day')).click()`)
  await p.run(`[...${app}.querySelectorAll('#day .top button')].find(b=>b.textContent==='7 days').click()`)
  await p.until(done('day'), 4000)
  assert.deepEqual(p.faults, [])
})
test('Messages in the window is one conversation with one Send', async () => {
  const p = await browser.page(site.url + 'app/index.html?demo', { width: 405, height: 680 })
  await p.until(`!!document.querySelector('#channels [data-tab=files]')`)
  await p.run(`(()=>{
    document.querySelector('#channels [data-tab=files]').click()
    window.box=document.querySelector('#files textarea'),window.go=document.querySelector('#files .go')
    window.type=t=>{box.value=t;box.dispatchEvent(new Event('input'))}
    window.enter=o=>box.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true,...o}))
    window.drop=n=>{const d=new DataTransfer();d.items.add(new File([new Uint8Array(3e6)],n));dispatchEvent(new DragEvent('drop',{dataTransfer:d,cancelable:true}))}
  })()`)
  assert.equal(await p.run('go.disabled'), true, 'nothing to send yet')
  await p.run(`type('First');enter({shiftKey:true})`)
  assert.equal(await p.run(`document.querySelectorAll('#files .bubble').length`), 0, 'Shift+Enter does not send')
  await p.run(`enter()`)
  await p.until(`document.querySelectorAll('#files .bubble').length===1&&box.value===''`)
  // A file and a text go together.
  await p.run(`drop('Coast.png');type('Second');go.click()`)
  await p.until(`document.querySelectorAll('#files .bubble').length===2`)
  assert.deepEqual(await p.run(`[...document.querySelector('#files .thread').children].map(e=>e.className.split(' ')[0])`), ['bubble', 'file', 'bubble'])
  // Enter goes on with a checklist, and on an empty item sends it without that item.
  await p.run(`type('☐ Prints');box.setSelectionRange(8,8);enter()`)
  assert.equal(await p.run('box.value'), '☐ Prints\n☐ ')
  await p.run('enter()')
  await p.until(`document.querySelectorAll('#files .bubble').length===3`)
  assert.equal(await p.run(`document.querySelectorAll('#files .bubble:last-child label').length`), 1)
  // What is attached does not cover the newest message.
  await p.run(`for(let i=0;i<4;i++)drop(i+'.png');document.querySelector('#files .attach').click()`)
  await p.until(`(()=>{const t=document.querySelector('#files .thread');return t.scrollHeight-t.scrollTop-t.clientHeight<2})()`)
  assert.deepEqual(p.faults, [])
})
test('what the phone sends lands in the conversation, and a draft survives a lost connection', async () => {
  const p = await browser.page(site.url + 'app/index.html?demo')
  await p.until(`!!document.querySelector('#channels [data-tab=files]')`)
  const got = await p.run(`(async()=>{
    const { filesPage } = await import('./files.mjs'), $ = (q) => document.querySelector(q)
    let off = ''
    const page = filesPage({ reason: () => off, phone: () => ({ model: 'Pixel' }), text: async () => false, upload() {}, cancel() {}, clipboard() {}, open() {} }),
      dot = () => $('#channels [data-tab=files]').classList.contains('fresh'), out = {}
    page.message('Hello', false)
    page.show({ id: 'a', name: 'Coast.png', size: 10, sent: 10, state: 'done', direction: 'incoming' })
    out.dot = dot()
    $('#channels [data-tab=files]').click()
    out.read = dot()
    out.mine = document.querySelectorAll('#files .mine, #files .outgoing').length
    out.said = $('#files .move small').textContent
    const box = $('#files textarea')
    box.value = 'Not sent'
    box.dispatchEvent(new Event('input'))
    $('#files .go').click()
    await new Promise((r) => setTimeout(r, 50))
    out.kept = box.value
    off = 'Phone offline'
    page.clear(false)
    out.offline = [$('#files .who').textContent, $('#files .go').disabled, box.value, document.querySelectorAll('#files .bubble').length, document.querySelectorAll('#files .move').length]
    page.clear(true)
    out.other = [box.value, document.querySelectorAll('#files .move').length]
    return out
  })()`)
  assert.deepEqual(got, { dot: true, read: false, mine: 0, said: 'From phone, 10 B', kept: 'Not sent', offline: ['Pixel, phone offline', true, 'Not sent', 0, 1], other: ['', 0] })
  assert.deepEqual(p.faults, [])
})
test('widgets in the window move, grow and arrive by hand', async () => {
  const p = await browser.page(site.url + 'app/index.html?demo', { width: 1256, height: 670 }),
    mouse = (type, [x, y]) => p.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 }),
    mid = (what) => p.run(`(()=>{const r=document.querySelector('${what}').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`),
    tiles = () => p.run(`[...document.querySelectorAll('#tiles .tile')].map((e) => e.dataset.id + (e.classList.contains('tall') ? 2 : e.classList.contains('wide') ? 1 : 0))`),
    drag = async (from, to) => {
      await mouse('mousePressed', from)
      for (let i = 1; i <= 12; i++) {
        await mouse('mouseMoved', from.map((v, k) => v + ((to[k] - v) * i) / 12))
        await wait(16)
      }
    }
  await p.until(`!!document.querySelector('#tiles .tile')`)
  await wait(500)
  assert.ok(await p.run(`document.querySelector('#mobile').getBoundingClientRect().x < document.querySelector('#laptop').getBoundingClientRect().x`), 'the phone comes first')
  await p.run(`document.querySelector('#editb').click()`)
  await wait(400)
  assert.deepEqual((await tiles()).slice(0, 2), ['cpu0', 'mem0'])
  const to = await mid('#tiles [data-id=mem]')
  await drag(await mid('#tiles [data-id=cpu]'), to)
  // A hand is never still, and the two must not keep trading places under it.
  for (let i = 0; i < 9; i++) await mouse('mouseMoved', [to[0] + (i % 2) * 3, to[1]])
  await mouse('mouseReleased', to)
  await wait(400)
  assert.deepEqual((await tiles()).slice(0, 2), ['mem0', 'cpu0'])
  const corner = await mid('#tiles [data-id=cpu] .size'),
    far = [corner[0] - 200, corner[1] + 120]
  await drag(corner, far)
  await mouse('mouseReleased', far)
  await wait(400)
  assert.ok((await tiles()).includes('cpu2'))
  // Held at the bottom the page follows, and stops where the widgets end.
  await p.run(`document.querySelector('#home').scrollTop = 0`)
  const offer = await mid('#add [data-add]'),
    id = await p.run(`document.querySelector('#add [data-add]').dataset.add`)
  await drag(offer, [offer[0] + 30, 660])
  await wait(1200)
  assert.ok(await p.run(`document.querySelector('#tiles').getBoundingClientRect().bottom > 0`), 'scrolled past the widgets')
  await mouse('mouseReleased', [offer[0] + 30, 660])
  await wait(400)
  assert.ok((await tiles()).includes(id + '0'))
  assert.deepEqual(p.faults, [])
})
test('Day shows the phone first and the laptop when asked', async () => {
  const p = await browser.page(site.url + 'app/index.html?demo', { width: 1256, height: 670 })
  await p.until(`!!document.querySelector('nav [data-tab=day]')`)
  await wait(500)
  await p.run(`document.querySelector('nav [data-tab=day]').click()`)
  await p.until(`document.querySelector('#day [data-d=phone]')?.getAttribute('aria-pressed') === 'true'`)
  await wait(300)
  const phone = await p.run(`document.querySelector('#day').innerText`)
  assert.match(phone, /Storage/)
  assert.doesNotMatch(phone, /CPU/)
  await p.run(`document.querySelector('#day [data-d=laptop]').click()`)
  await wait(300)
  const laptop = await p.run(`document.querySelector('#day').innerText`)
  assert.match(laptop, /CPU/)
  assert.doesNotMatch(laptop, /Storage/)
  assert.deepEqual(p.faults, [])
})
test('one Connect panel switches between phone tools and devices, also from an open agent', async () => {
  const p = await browser.page(site.url + 'app/index.html?demo', { width: 1240, height: 680 })
  await p.until(`!!document.querySelector('nav [data-tab=home][aria-current]')`)
  await p.run(`window.where=()=>[document.querySelector('.screen.on').id,...[...document.querySelectorAll('nav button[aria-current]')].filter(b=>b.offsetHeight).map(b=>b.title)].join()`)
  assert.equal(await p.run('where()'), 'home,Home')
  await p.run(`document.querySelector('nav [data-tab=link]').click()`)
  for (const part of ['messages', 'calls', 'photos', 'notifications']) {
    await p.run(`document.querySelector('#channels [data-key=${part}]').click()`)
    assert.equal(await p.run('where()'), 'link,Connect')
    await p.until(`document.querySelector('#list').dataset.page==='${part}'&&document.querySelector('#list').children.length>0`)
  }
  for (const tab of ['files', 'network']) {
    await p.run(`document.querySelector('#channels [data-key=${tab}]').click()`)
    assert.equal(await p.run('where()'), tab + ',Connect')
    assert.equal(await p.run(`document.querySelector('#channels [aria-pressed=true]').dataset.key`), tab)
  }
  await p.run(`document.querySelector('#net-text').value='personal';document.querySelector('#net-roster button:last-child').click()`)
  assert.equal(await p.run(`document.querySelector('#net-text').value`), '')
  await p.run(`document.querySelector('nav [data-tab=look]').click()`)
  assert.equal(await p.run(`document.querySelectorAll('#look [data-part]:not([hidden])').length`), 1)
  await p.run(`document.querySelector('nav [data-tab=agents]').click();document.querySelector('#aglist .ag').click()`)
  assert.equal(await p.run(`document.querySelector('#detail').classList.contains('on')`), true)
  await p.run(`document.querySelector('nav [data-tab=day]').click()`)
  assert.deepEqual(await p.run(`[where(),document.querySelector('#detail').classList.contains('on'),document.querySelector('#day').inert]`), ['day,Day', false, false])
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
test('a second phone closes its one-time code, and device notes stay with the selected recipient', async () => {
  const p = await browser.page('about:blank', { width: 1100, height: 750 })
  await p.send('Page.addScriptToEvaluateOnNewDocument', { source: `
    window.sent=[]
    window.WebSocket=class {
      constructor() {
        this.readyState=1
        window.incoming=m=>this.onmessage({data:JSON.stringify(m)})
        queueMicrotask(()=>this.onopen())
      }
      send(data){sent.push(JSON.parse(data))}
    }
    window.q=s=>document.querySelector(s)
    window.net=data=>incoming({type:'network',data})
  ` })
  await p.send('Page.navigate', {url:site.url+'app/index.html#token=mock'})
  await p.until("window.sent?.[0]?.type==='hello'")
  await p.run(`(()=>{
    incoming({type:'welcome',protocol:1,laptop:{name:'Lab'},away:{mode:'off'}})
    window.devices=[{kind:'phone',id:'a',name:'One',online:true}]
    incoming({type:'devices',devices})
    q('#pairb').click()
    incoming({type:'pairing',code:'ABCD',expires_at:Date.now()+60000,uri:'tandem://pair',tailscale:true})
    incoming({type:'devices',devices})
  })()`)
  assert.equal(await p.run("q('#code').textContent"),'ABCD')
  await p.run("incoming({type:'devices',devices:[...devices,{kind:'phone',id:'b',name:'Two'}]})")
  assert.equal(await p.run("q('#code').textContent"),'')
  await p.run("incoming({type:'vpn',vpn:'missing'})")
  assert.match(await p.run("q('#net-vpn').textContent"), /No active Tailscale/)
  await p.run("q('#net-settings').click();q('#net-phone').click()")
  assert.equal(await p.run("sent.at(-1).type"),'pair_guest')
  await p.run("incoming({type:'pairing',code:'EFGH',expires_at:Date.now()+60000,uri:'tandem://pair',tailscale:true,network_only:true})")
  assert.equal(await p.run("q('.pair h2').textContent"),'Messages only')
  await p.run("net({event:'changed',paired:true})")
  assert.equal(await p.run("q('#code').textContent"),'')
  await p.run(`window.access={event:'settings',phones:devices,pcs:[{id:'g',kind:'phone',name:'Guest'}],links:[]};net(access);q('#net-links input').click()`)
  assert.deepEqual(await p.run("sent.at(-1)"),{type:'network',action:'link',id:'a',peer:'g'})
  await p.run("net({...access,links:[['g','a']]});q('#net-links input').click()")
  assert.deepEqual(await p.run("sent.at(-1)"),{type:'network',action:'unlink',id:'a',peer:'g'})
  await p.run(`q('#net-settings').click();q('#net-open').click()`)
  assert.equal(await p.run('sent.at(-1).action'),'open')
  await p.run(`(()=>{
    window.roster={event:'roster',me:{id:'mine'},peers:[{name:'One',kind:'phone',id:'a123'},{name:'One',kind:'pc',id:'b123'}]}
    net(roster)
    q('#net-roster button:last-child').click()
    q('#net-text').value='https://example.org'
    q('#net-compose').requestSubmit()
  })()`)
  assert.deepEqual(await p.run('sent.at(-1)'),{type:'network',action:'send',to:'b123',text:'https://example.org'})
  await p.run("net({event:'result',ok:true}); net({event:'message',from:roster.peers[0],text:'<img src=x>'})")
  assert.equal(await p.run("q('#net-notes').children.length"),2)
  assert.equal(await p.run("!!q('#net-notes img')"),false)
  await p.run("q('#net-text').value='draft';net({...roster,peers:roster.peers.slice(0,1)})")
  assert.deepEqual(await p.run("[q('#net-compose').hidden,q('#net-text').value]"),[true,''])
  await p.run("q('#net-leave').click()")
  assert.equal(await p.run("q('#net-notes').children.length"),0)
  assert.deepEqual(p.faults, [])
})
test('Connect distinguishes denied access, turned off, unsupported, offline and empty, and handles live permission changes', async () => {
  const p = await browser.page('about:blank', { width: 1100, height: 750 })
  await p.send('Page.addScriptToEvaluateOnNewDocument', { source: `
    window.sent=[]
    window.WebSocket=class {
      constructor() {
        this.readyState=1
        window.incoming=m=>this.onmessage({data:JSON.stringify(m)})
        queueMicrotask(()=>this.onopen())
      }
      send(data){sent.push(JSON.parse(data))}
    }
    window.q=s=>document.querySelector(s)
    window.tabFor=k=>q('#channels [data-key='+k+']')
    window.permissions=(features,device_id='abc')=>incoming({type:'capabilities',features,device_id})
    window.answer=(req,data)=>incoming({type:'result',req,ok:true,data})
    window.device={type:'phone',device_id:'abc',online:true,notifications:[]}
  ` })
  await p.send('Page.navigate', {url:site.url+'app/index.html#token=mock'})
  await p.until("window.sent?.[0]?.type==='hello'")
  const panel = () => p.run("q('#list').innerText")
  await p.run(`(()=>{
    incoming({type:'welcome',protocol:1,laptop:{name:'Lab'},away:{mode:'off'}})
    incoming({type:'devices',devices:[{kind:'phone',id:'abc',name:'Pixel',online:true}]})
    incoming(device)
    permissions({notifications:'needs_permission',calls:'unsupported',photos:'off',messages:'needs_permission',files:'off'})
    tabFor('notifications').click()
  })()`)
  assert.match(await panel(), /grant Tandem notification access/)
  await p.run("incoming(device);tabFor('messages').click()")
  assert.match(await panel(), /Permissions → SMS/)
  assert.equal(await p.run("tabFor('messages').hasAttribute('data-blocked')"),true)
  await p.run("permissions({messages:'on'},'elsewhere')")
  assert.match(await panel(), /Permission needed/)
  assert.equal(await p.run("sent.some(m=>m.action==='threads')"),false)
  await p.run("tabFor('calls').click()")
  assert.match(await panel(), /does not support Calls/)
  await p.run("tabFor('files').click()")
  assert.match(await p.run("q('#files .none p').textContent"), /Turn sharing on/)
  await p.run("tabFor('photos').click()")
  assert.match(await panel(), /Off on your phone/)
  await p.run("permissions({photos:'on',photos_selected:'on'})")
  await p.until("sent.at(-1).action==='photos'")
  await p.run("answer(sent.at(-1).req,[])")
  await p.until("q('#list').textContent.includes('Selected photos only')")
  await p.run("tabFor('messages').click();permissions({messages:'on'})")
  await p.until("sent.at(-1).action==='threads'")
  await p.run("answer(sent.at(-1).req,[])")
  await p.until("q('#list').textContent.includes('No conversations yet')")
  await p.run("permissions({messages:'off'});permissions({messages:'on'});window.late=sent.at(-1).req;permissions({messages:'needs_permission'});answer(late,[])")
  assert.match(await panel(), /Permissions → SMS/)
  await p.run("permissions({messages:'on'});incoming({type:'result',req:sent.at(-1).req,ok:false,code:'needs_permission'})")
  assert.match(await panel(), /Permission needed/)
  await p.run("incoming({...device,online:false})")
  assert.match(await panel(), /Phone offline/)
  await p.run("incoming(device)")
  assert.match(await panel(), /Waiting for phone permissions/)
  await p.run(`incoming({...device,notifications:[{id:'n',title:'Reminder',text:'Ready',app:'Clock',at:Date.now(),dismissable:true}]})
    permissions({notifications:'on',dismiss:'off'})
    tabFor('notifications').click()`)
  await p.until("!!q('#list .notice')")
  assert.equal(await p.run("!!q('#clear')"),false)
  await p.run("permissions({notifications:'on',dismiss:'on'})")
  await p.until("!!q('#clear')")
  await p.run("q('#clear').click()")
  assert.equal(await p.run("sent.some(m=>m.action==='notification_dismiss')"),false)
  await p.run("q('#clear').click()")
  assert.deepEqual(await p.run("sent.filter(m=>m.action==='notification_dismiss').map(m=>[m.id,m.explicit])"),[['n',true]])
  await p.run("answer(sent.at(-1).req,null)")
  assert.deepEqual(p.faults, [])
})
