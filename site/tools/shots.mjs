// Takes the website's and the README's pictures again, the website's in the theme of the part they stand in: npm run shots
// The phone's come from its own tests, so run those first: (cd android && ./gradlew :app:testDebugUnitTest --tests '*ScreensTest*' --tests '*FilmTest.widget*')
import fs from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import { launch, serve, wait } from './browser.mjs'
const here = new URL('..', import.meta.url).pathname,
  out = path.join(here, 'src/shots'),
  docs = path.join(here, '../docs/images'),
  cover = path.join(here, '../video/cover'),
  phone = path.join(here, '../android/app/build/screens')
fs.mkdirSync(out, { recursive: true })
for (const name of ['home', 'agents', 'day']) {
  const from = path.join(phone, `site-${name}.png`)
  if (!fs.existsSync(from)) throw Error(`${from} is missing. Run the phone's tests first`)
  await sharp(from)
    .resize(720)
    .webp({ quality: 88 })
    .toFile(path.join(out, `phone-${name}.webp`))
}
for (const name of ['home', 'agents', 'day', 'devices', 'files', 'widgets', 'pairing']) {
  const from = path.join(phone, (name === 'widgets' ? 'widgets-moved' : name) + '.png')
  await sharp(from)
    .resize(540)
    .png({ palette: true })
    .toFile(path.join(docs, 'phone-' + name + '.png'))
}
await sharp(path.join(phone, 'cover-agents.png'))
  .resize(720)
  .webp({ quality: 88 })
  .toFile(path.join(cover, 'phone.webp'))
const site = await serve(path.join(here, 'public')),
  browser = await launch()
try {
  // Use the freshly copied UI, even before the next Astro build.
  for (const [name, theme, tab, channel] of [
    ['cover', 'cobalt', 'home'],
    ['desktop-devices', 'orange', 'link', 'network'],
    ['desktop-calls', 'orange', 'link', 'calls'],
    ['desktop-sms', 'orange', 'link', 'messages'],
    ['window-phone', 'orange', 'link'],
    ['window-home', 'bone', 'home'],
    ['desktop-home', 'orange', 'home'],
    ['desktop-phone', 'orange', 'link'],
    ['desktop-day', 'orange', 'day'],
  ]) {
    const page = await browser.page(site.url + 'app/index.html', { width: 1240, height: 780, scale: 1.5 })
    await page.run(`localStorage.look = JSON.stringify({ theme: '${theme}', ground: 'night', speed: '0' })`)
    await page.send('Page.navigate', { url: site.url + 'app/index.html?demo' })
    await page.until(`!!document.querySelector('#channels [data-key=network]')`)
    await wait(1200)
    await page.run(`document.querySelector('nav [data-tab=${tab}]').click()`)
    if (channel) await page.run(`document.querySelector('#channels [data-key=${channel}]').click()`)
    await wait(900)
    if (page.faults.length) throw Error(page.faults.join('\n'))
    const file = path.join(out, name + '.png')
    await page.shot(file)
    if (name.startsWith('desktop'))
      await sharp(file)
        .png({ palette: true, compressionLevel: 9 })
        .toFile(path.join(docs, name + '.png'))
    else if (name === 'cover')
      await sharp(file).webp({ quality: 90 }).toFile(path.join(cover, 'desktop.webp'))
    else
      await sharp(file)
        .webp({ quality: 88 })
        .toFile(path.join(out, name + '.webp'))
    fs.rmSync(file)
    await page.send('Page.navigate', { url: 'about:blank' })
  }
  // Use the normal host controls with invented enrollments. Never use a real
  // desktop token, pairing code or saved address for a documentation shot.
  const access = await browser.page('about:blank', { width: 1200, height: 1030, scale: 1.5 })
  await access.send('Page.addScriptToEvaluateOnNewDocument', { source: `
    localStorage.look = JSON.stringify({ theme: 'orange', ground: 'night', speed: '0' })
    window.WebSocket = class {
      constructor() {
        this.readyState = 1
        window.receiveFrame = msg => this.onmessage({ data: JSON.stringify(msg) })
        queueMicrotask(() => this.onopen())
      }
      send() {}
    }
  ` })
  await access.send('Page.navigate', { url: site.url + 'app/index.html#token=mock' })
  await access.until('!!window.receiveFrame')
  await access.run(`(() => {
    const phones = [{name:'Pixel',id:'HF26QW45',kind:'phone',online:true}]
    const pcs = [{name:'Studio',id:'TX73NW28',kind:'pc',online:true},
                 {name:'Galaxy',id:'WA52VC19',kind:'phone',online:true}]
    const net = data => receiveFrame({type:'network',data})
    receiveFrame({type:'welcome',protocol:1,laptop:{name:'Workstation'},away:{mode:'off'},vpn:'listening'})
    receiveFrame({type:'devices',devices:phones})
    document.querySelector('#net-settings').click()
    document.querySelector('#net-open').click()
    net({event:'settings',phones,pcs,links:[[phones[0].id,pcs[1].id]]})
    net({event:'roster',me:{id:'HM72'},peers:[...phones,...pcs].map((d,i)=>({...d,id:['GX38','FA84','XM27'][i]}))})
    document.querySelector('#net-roster button:last-child').click()
    net({event:'message',from:{...pcs[1],id:'XM27'},text:'Can I send a link to the Pixel?'})
  })()`)
  await wait(900)
  if (access.faults.length) throw Error(access.faults.join('\n'))
  const screenshot = path.join(out, 'desktop-access.png')
  await access.shot(screenshot)
  await sharp(screenshot).png({ palette: true }).toFile(path.join(docs, 'desktop-access.png'))
  fs.rmSync(screenshot)
  await access.send('Emulation.setDeviceMetricsOverride', { width: 1120, height: 660, deviceScaleFactor: 1.5, mobile: false })
  await access.run(`(() => {
    receiveFrame({type:'phone',device_id:'HF26QW45',online:true,notifications:[]})
    receiveFrame({type:'capabilities',device_id:'HF26QW45',features:{
      messages:'needs_permission',notifications:'on',photos:'on',files:'on',calls:'off',volume:'on'
    }})
    document.querySelector('#channels [data-key=messages]').click()
  })()`)
  await access.until("document.querySelector('#list .access-note')?.innerText.includes('Permissions')")
  await wait(900)
  if (access.faults.length) throw Error(access.faults.join('\n'))
  await access.shot(screenshot)
  await sharp(screenshot).png({ palette: true }).toFile(path.join(docs, 'desktop-permissions.png'))
  fs.rmSync(screenshot)
} finally {
  await browser.close()
  site.close()
}
console.log(
  fs
    .readdirSync(out)
    .map((f) => `${f} ${Math.round(fs.statSync(path.join(out, f)).size / 1024)} KB`)
    .join('\n'),
)
