// The tall film's sound, laid on the beats of the song it is cut to. node tools/wall-sound.mjs <bpm> <first> <drop> <file>
// The same recordings as in the other film, a little lower. Where they come from: foley/README.md
import { readFileSync, writeFileSync } from 'node:fs'
import { mixer } from './mixer.mjs'

const [bpm, first, drop] = process.argv.slice(2, 5).map(Number)
const at = (b) => (first + (b * 60) / bpm) * 60,
  { play, click, wav } = mixer(first + ((drop + 24) * 60) / bpm)
const { marks } = JSON.parse(readFileSync(new URL('../public/film/take.json', import.meta.url)))
const noise = (n) => (((Math.sin(n * 127.1) * 43758.5453) % 1) + 1) % 1

// The phones switch on, from the middle outwards. The same sum as in src/wallstage.ts.
for (let c = 1; c < 6; c++) for (let r = 0; r < 6; r++) {
  const b = -3.2 + Math.hypot((c - 3) * 0.8, r - 3 + (c % 2 ? 0 : 0.5)) * 1.7 + noise(c * 9 + r) * 1.4
  if (b > -0.2) play('switch-soft', at(b + 0.2), 0.2, { pan: (c - 3) * 0.28, speed: 0.72 + 0.2 * noise(c + r * 7), soft: 0.35 })
}
play('clunk', at(0), 0.4, { speed: 0.62, soft: 0.5 })
// On every second beat the wall moves on.
for (let b = drop - 17; b >= 8; b -= 2) play('ratchet', at(b) + 6, 0.17, { speed: 0.62 + 0.06 * (b % 4), pan: b % 4 < 2 ? 0.3 : -0.3, soft: 0.25 })
// Closer, to the one that asks.
play('spokes', at(drop - 17), 0.2, { speed: 0.8, soft: 0.5 })
play('clunk', at(drop - 13.2), 0.34, { speed: 0.72, soft: 0.5 })
const moment = (name) => at(drop) - (marks.approved - marks[name])
play('press', moment('open'), 0.34, { speed: 0.85 })
play('release', moment('open') + 5, 0.2, { speed: 0.85 })
play('press', moment('hold'), 0.4, { speed: 0.8 })
for (let i = 0; i < 20; i++) click(moment('hold') + 3 + 56 * (1 - (1 - i / 20) ** 1.7), 0.1 + 0.16 * (i / 20), { speed: 0.75 + 0.25 * (i / 20), pan: -0.4 + i * 0.04 })
// Yes.
play('thump', at(drop), 0.75, { speed: 0.68, soft: 0.35 })
play('clunk', at(drop) + 1, 0.5, { speed: 0.6, soft: 0.4 })
play('bell', at(drop) + 2, 0.24, { speed: 0.75, soft: 0.45 })
// The wall moves on by a notch a beat, and every colour is a heavier one.
for (let i = 1; i < 14; i++) play('ratchet', at(drop + i) + 5, 0.15, { speed: 0.66 + 0.05 * (i % 4), pan: i % 2 ? 0.3 : -0.3, soft: 0.25 })
for (const [i, add] of [4, 6, 8, 10, 12].entries()) play('clunk', at(drop + add), 0.42, { speed: [0.7, 0.82, 0.94, 0.62, 0.74][i], soft: 0.35 })
// They turn away one after the other, and the name comes in a column at a time.
for (let i = 0; i < 18; i++) click(at(drop + 14.4 + i * 0.09), 0.16 * (1 - i / 26), { speed: 0.85, pan: -0.5 + i * 0.06 })
play('clunk', at(drop + 15.6), 0.42, { speed: 0.66, soft: 0.45 })
for (let i = 0; i < 20; i++) click(at(drop + 16.7 + i * 0.105), 0.14 * (1 - i / 34), { speed: 0.95, pan: -0.7 + i * 0.07 })
play('clunk', at(drop + 19), 0.24, { speed: 0.8, soft: 0.5 })
play('bell', at(drop + 19.05), 0.16, { speed: 0.75, soft: 0.45 })
writeFileSync(process.argv[5], wav())
