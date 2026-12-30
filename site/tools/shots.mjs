// Takes the website's and the README's pictures again, the website's in the theme of the part they stand in: npm run shots
// The phone's come from its own tests, so run those first: (cd android && ./gradlew :app:testDebugUnitTest --tests '*ScreensTest.site*')
import fs from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import { launch, serve, wait } from './browser.mjs'
const here = new URL('..', import.meta.url).pathname,
  out = path.join(here, 'src/shots'),
  docs = path.join(here, '../docs/images'),
  phone = path.join(here, '../android/app/build/screens')
fs.mkdirSync(out, { recursive: true })
for (const name of ['home', 'agents', 'day']) {
  const from = path.join(phone, `site-${name}.png`)
  if (!fs.existsSync(from)) throw Error(`${from} is missing. Run the phone's tests first`)
  await sharp(from).resize(720).webp({ quality: 88 }).toFile(path.join(out, `phone-${name}.webp`))
}
const site = await serve(),
  browser = await launch()
try {
  // The last three are the README's.
  for (const [name, theme, tab] of [
    ['window-phone', 'cobalt', 'link'], ['window-home', 'bone', 'home'],
    ['desktop-home', 'orange', 'home'], ['desktop-phone', 'orange', 'link'], ['desktop-day', 'orange', 'day'],
  ]) {
    const page = await browser.page(site.url + 'app/index.html', { width: 1240, height: 780, scale: 1.5 })
    await page.run(`localStorage.look = JSON.stringify({ theme: '${theme}', ground: 'night', speed: '0' })`)
    await page.send('Page.navigate', { url: site.url + 'app/index.html?demo' })
    await wait(1500)
    await page.run(`document.querySelector('nav [data-tab=${tab}]').click()`)
    await wait(900)
    const file = path.join(out, name + '.png')
    await page.shot(file)
    if (name.startsWith('desktop')) await sharp(file).png({ palette: true, compressionLevel: 9 }).toFile(path.join(docs, name + '.png'))
    else await sharp(file).webp({ quality: 88 }).toFile(path.join(out, name + '.webp'))
    fs.rmSync(file)
  }
} finally {
  await browser.close()
  site.close()
}
console.log(fs.readdirSync(out).map((f) => `${f} ${Math.round(fs.statSync(path.join(out, f)).size / 1024)} KB`).join('\n'))
