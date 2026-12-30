// Puts what the film needs beside the pictures: the fonts, the mark, the sound, and a note of what was filmed when.
import { copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { sound } from './sound.mjs'

const root = new URL('../../', import.meta.url),
  to = new URL('../public/', import.meta.url)
mkdirSync(new URL('fonts/', to), { recursive: true })
for (const f of ['inter', 'doto']) copyFileSync(new URL(`desktop/ui/fonts/${f}-latin-wght-normal.woff2`, root), new URL(`fonts/${f}.woff2`, to))
copyFileSync(new URL('desktop/src-tauri/icons/tandem.svg', root), new URL('tandem.svg', to))
const count = (folder) => readdirSync(new URL('film/' + folder, to)).length
const take = { ...JSON.parse(readFileSync(new URL('film/phone.json', to))), frames: count('phone'), desk: count('desktop'),
  home: { ...JSON.parse(readFileSync(new URL('film/home.json', to))), frames: count('home') },
  ...Object.fromEntries(['wall', 'pairs'].map((set) => [set, Object.fromEntries(readdirSync(new URL(`film/${set}/`, to)).map((name) => [name, count(`${set}/${name}`)]))])) }
writeFileSync(new URL('film/take.json', to), JSON.stringify(take))
writeFileSync(new URL('film/sound.wav', to), sound(take))
console.log(take.frames, 'phone,', take.desk, 'desktop')
