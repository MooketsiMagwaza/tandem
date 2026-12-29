// Puts the laptop window, as it is, under /app/. The site shows that one and never a copy that can fall behind.
import fs from 'node:fs'
const from = new URL('../../desktop/ui/', import.meta.url),
  to = new URL('../public/app/', import.meta.url)
fs.rmSync(to, { recursive: true, force: true })
fs.cpSync(from, to, { recursive: true })
// What the pages contain of other people's work, with the terms it came under.
const texts = [
  ['jsQR, which reads the codes', '../node_modules/jsqr/LICENSE'],
  ['qrcode-generator, which draws them', '../../desktop/ui/qr-MIT.txt'],
  ['Doto', '../../desktop/ui/fonts/doto-OFL.txt'],
  ['Inter', '../../desktop/ui/fonts/inter-OFL.txt'],
]
fs.writeFileSync(
  new URL('../public/licences.txt', import.meta.url),
  texts.map(([name, file]) => `${name}\n${'='.repeat(name.length)}\n\n${fs.readFileSync(new URL(file, import.meta.url), 'utf8').trim()}\n`).join('\n\n'),
)
