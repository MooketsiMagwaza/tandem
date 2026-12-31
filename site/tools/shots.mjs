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
for (const name of ['home', 'agents', 'day', 'devices', 'files', 'widgets']) {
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
