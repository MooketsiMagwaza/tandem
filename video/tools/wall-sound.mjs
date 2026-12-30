// The tall film's sound, laid on the beats of the song it is cut to. node tools/wall-sound.mjs <bpm> <first> <drop> <file> [E or G#m]
// Everything is touch: thumbs and fingers on glass, and the wheel's clicks. When things happen is in src/wall.json, the same as for the picture.
// Where the recordings come from: foley/README.md
import { readFileSync, writeFileSync } from 'node:fs'
import { mixer } from './mixer.mjs'

const cut = JSON.parse(readFileSync(new URL('../src/wall.json', import.meta.url)))
const [bpm, first, drop] = process.argv.slice(2, 5).map(Number)
// The four notes of the approval, from low to high, in the key of the song. The first two are made of note0, the others of note1.
const [LOW, SECOND, THIRD, HIGH] = { E: [0.634, 0.95, 0.955, 1.204], 'G#m': [0.798, 0.95, 0.902, 1.204] }[process.argv[6] ?? 'E']
const at = (b) => (first + (b * 60) / bpm) * 60,
  { play, click, wav } = mixer(first + ((drop + cut.tail) * 60) / bpm)
const { marks } = JSON.parse(readFileSync(new URL('../public/film/take.json', import.meta.url)))
const noise = (n) => (((Math.sin(n * 127.1) * 43758.5453) % 1) + 1) % 1

// The phones switch on, from the middle outwards. The same sum as in src/wallstage.ts.
for (let c = 1; c < 6; c++) for (let r = 0; r < 6; r++) {
  const b = -3.2 + Math.hypot((c - 3) * 0.8, r - 3 + (c % 2 ? 0 : 0.5)) * 1.7 + noise(c * 9 + r) * 1.4
  if (b > -0.2) play('switch-soft', at(b + 0.2), 0.2, { pan: (c - 3) * 0.28, speed: 0.72 + 0.2 * noise(c + r * 7), soft: 0.35 })
}
// A thumb goes through the readings, one push a beat, and the wall goes on by itself after that. The thumb is loudest when the picture is quickest.
const [quick, slow] = cut.quick
for (let b = quick, n = 0; b < drop - 15; b += b < slow ? 1 : 2, n++) {
  const pan = n % 2 ? 0.25 : -0.25
  play('slide' + (n % 3), at(b + 0.3) - [7, 5, 10][n % 3], b < slow ? 0.09 : 0.06, { speed: 0.8 + 0.05 * (n % 4), soft: 0.78, pan })
  play('tap' + (n % 4), at(b + 0.5), b < slow ? 0.3 : 0.18, { speed: 0.8 + 0.05 * (n % 3), soft: 0.3, pan: pan / 2 })
}
// Closer, slowly, to the one that asks. It knocks, as somebody would at a door.
play('slide2', at(drop - 15.4), 0.1, { speed: 0.62, soft: 0.8 })
play('knock0', at(drop - 13), 0.24, { speed: 0.72, soft: 0.5 })
play('knock1', at(drop - 12.62), 0.19, { speed: 0.72, soft: 0.5 })
const moment = (name) => at(drop) - (marks.approved - marks[name])
// The finger scrolls, opens the request and holds the button.
play('slide0', moment('scroll') + 6, 0.11, { speed: 0.75, soft: 0.78 })
play('tap1', moment('open'), 0.4, { speed: 0.85, soft: 0.2 })
play('release', moment('open') + 5, 0.12, { speed: 0.85, soft: 0.4 })
play('tap3', moment('hold'), 0.44, { speed: 0.75, soft: 0.2 })
for (let i = 0; i < 20; i++) click(moment('hold') + 3 + 56 * (1 - (1 - i / 20) ** 1.7), 0.1 + 0.16 * (i / 20), { speed: 0.75 + 0.25 * (i / 20), pan: -0.4 + i * 0.04 })
// Yes. The song brings the weight, so this is only a soft touch. A thumb piano opens up as the colour does.
play('thump', at(drop), 0.42, { speed: 0.6, soft: 0.6 })
play('note0', at(drop) + 1, 0.3, { speed: LOW, soft: 0.3 })
play('note0', at(drop + 0.5), 0.2, { speed: SECOND, soft: 0.3, pan: -0.25 })
play('note1', at(drop + 1), 0.17, { speed: THIRD, soft: 0.3, pan: 0.25 })
play('note1', at(drop + 2), 0.12, { speed: HIGH, soft: 0.35 })
// The wall moves on by a notch a beat, lightly, and every colour is a tap with a note in it, each a little higher.
for (let i = 2; i < 14; i++) click(at(drop + i) + 5, 0.11, { speed: 0.8 + 0.04 * (i % 4), pan: i % 2 ? 0.3 : -0.3, soft: 0.2 })
for (const [i, b] of cut.drop.colours.entries()) {
  play('tap' + (i % 4), at(drop + b), 0.34, { speed: 0.75 + i * 0.05, soft: 0.25 })
  play(i % 4 ? 'note1' : 'note0', at(drop + b) + 1, 0.12, { speed: [SECOND, THIRD, HIGH, THIRD, SECOND][i], soft: 0.4, pan: [-0.2, 0.2, 0, 0.2, -0.2][i] })
}
// They turn away one after the other. The one that stays is spun by a finger and set down again.
const { turn, name, line } = cut.drop.end
for (let i = 0; i < 18; i++) click(at(drop + cut.drop.away + 0.2 + i * 0.09), 0.13 * (1 - i / 26), { speed: 0.85, pan: -0.5 + i * 0.06 })
play('slide2', at(drop + (turn[0] + turn[1]) / 2) - 12, 0.11, { speed: 0.75, soft: 0.78 })
play('tap2', at(drop + turn[1] - 0.25), 0.34, { speed: 0.7, soft: 0.35 })
// The name comes in a column at a time.
for (let i = 0; i < 20; i++) click(at(drop + name + 0.1 + i * 0.105), 0.14 * (1 - i / 34), { speed: 0.95, pan: -0.7 + i * 0.07 })
play('note0', at(drop + line + 0.6), 0.16, { speed: LOW, soft: 0.4, pan: -0.15 })
play('note1', at(drop + line + 1.1), 0.12, { speed: THIRD, soft: 0.4, pan: 0.15 })
writeFileSync(process.argv[5], wav())
