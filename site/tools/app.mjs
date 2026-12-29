// Puts the laptop window, as it is, under /app/. The site shows that one and never a copy that can fall behind.
import fs from 'node:fs'
const from = new URL('../../desktop/ui/', import.meta.url),
  to = new URL('../public/app/', import.meta.url)
fs.rmSync(to, { recursive: true, force: true })
fs.cpSync(from, to, { recursive: true })
