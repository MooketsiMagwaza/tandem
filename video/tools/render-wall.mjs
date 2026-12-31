// Draws the tall film in pieces, so that it can be stopped, and shared between computers.
// node tools/render-wall.mjs <folder> [--from 0] [--to end] [--size 120] [--concurrency 4] [--scale 1] [--song 129,0.042,36] [--two 1]
// A piece that is there is not drawn again. For two computers, give each its own --from and --to, on a border between pieces.
import { bundle } from '@remotion/bundler'
import { openBrowser, renderMedia, selectComposition } from '@remotion/renderer'
import { existsSync, mkdirSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'

const here = new URL('..', import.meta.url).pathname,
  { values: o, positionals: [folder] } = parseArgs({
    allowPositionals: true,
    options: Object.fromEntries(['from', 'to', 'size', 'concurrency', 'scale', 'song', 'two'].map((k) => [k, { type: 'string' }])),
  })
// Beats a minute, the first beat in seconds, and the beat of the drop.
const [bpm, first, drop] = (o.song ?? '126.9,0.2,40').split(',').map(Number),
  inputProps = { bpm, first, drop, two: !!o.two }
mkdirSync(folder, { recursive: true })
const browser = { browserExecutable: process.env.CHROMIUM, chromeMode: process.env.CHROMIUM ? 'chrome-for-testing' : 'headless-shell', chromiumOptions: { gl: process.env.GL ?? 'angle-egl' }, timeoutInMilliseconds: 120000 },
  serveUrl = await bundle({ entryPoint: join(here, 'src/index.tsx'), publicDir: join(here, 'public'), symlinkPublicDir: true }),
  puppeteerInstance = await openBrowser('chrome', browser),
  composition = await selectComposition({ serveUrl, id: 'Wall', inputProps, puppeteerInstance, ...browser }),
  size = Number(o.size ?? 120),
  to = Math.min(Number(o.to ?? 1e9), composition.durationInFrames),
  pieces = []
for (let a = Number(o.from ?? 0); a < to; a += size) pieces.push([a, Math.min(a + size, to) - 1])
for (const [a, b] of pieces) {
  const name = `${String(a).padStart(5, '0')}-${String(b).padStart(5, '0')}`,
    done = join(folder, name + '.mp4'),
    half = join(folder, name + '.part.mp4')
  if (existsSync(done)) continue
  const start = Date.now()
  await renderMedia({
    serveUrl, composition, inputProps, puppeteerInstance, ...browser, codec: 'h264', outputLocation: half, frameRange: [a, b], concurrency: Number(o.concurrency ?? 4), scale: Number(o.scale ?? 1),
    crf: 12, x264Preset: 'veryfast', jpegQuality: 96, colorSpace: 'bt709', muted: true, overwrite: true, logLevel: 'error',
  })
  renameSync(half, done)
  const s = (Date.now() - start) / 1000
  console.log(`${name}  ${s.toFixed(0)} s  ${((b - a + 1) / s).toFixed(2)} frames a second`)
}
await puppeteerInstance.close({ silent: true })
process.exit(0)
