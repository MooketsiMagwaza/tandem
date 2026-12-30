// The tall film's sound, laid on the beats of the song it is cut to. node tools/wall-sound.mjs <bpm> <first> <drop> <file> [two]
// Everything is touch: a dial that turns, a finger on glass, and the wheel's clicks. When things happen is in src/wall.json, the same as for the picture.
// Where the recordings come from: foley/README.md
import { readFileSync, writeFileSync } from 'node:fs'
import { mixer } from './mixer.mjs'

const cut = JSON.parse(readFileSync(new URL('../src/wall.json', import.meta.url)))
const [bpm, first, drop] = process.argv.slice(2, 5).map(Number),
  two = process.argv[6] === 'two',
  late = drop + (two ? cut.two.later : 0)
const at = (b) => (first + (b * 60) / bpm) * 60,
  { play, click, wav } = mixer(first + ((drop + (two ? cut.two.tail : cut.tail)) * 60) / bpm)
const { marks } = JSON.parse(readFileSync(new URL('../public/film/take.json', import.meta.url)))

// The first words come up on the same dial, turned slowly: single notches out of the same recording, at the same pitch, one for every fifth of the way a line rises.
const NOTCHES = [0, 0.019, 0.034, 0.054, 0.074, 0.094, 0.114, 0.138, 0.184, 0.22],
  [from, , rows, gap] = cut.words[0]
rows.forEach((_, row) => {
  // A line takes 2.1 beats and slows down all the way, as in src/Wall.tsx, and so does the dial.
  for (let i = 0; i < 5; i++) {
    const n = row * 4 + i
    play('ratchet', at(from + row * gap + 2.1 * (1 - (1 - i / 5) ** 0.25)), 0.17, { speed: 0.68, pan: row ? -0.2 : 0.2, soft: 0.25, part: [NOTCHES[n], NOTCHES[n + 1]] })
  }
})
// On every second beat the wall moves on, like a dial that is turned by a notch.
for (let b = drop - 17; b >= 8; b -= 2) play('ratchet', at(b) + 6, 0.17, { speed: 0.62 + 0.06 * (b % 4), pan: b % 4 < 2 ? 0.3 : -0.3, soft: 0.25 })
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
// The clicks stop just before the camera pulls back, or the last of them would sound like part of that.
for (let i = 0; i < 16; i++) click(moment('hold') + 3 + 56 * (1 - (1 - i / 20) ** 1.7), 0.1 + 0.16 * (i / 20), { speed: 0.75 + 0.25 * (i / 20), pan: -0.4 + i * 0.04 })
// Yes. In the first cut there is only the song from here, until the phones turn away and one turns round to stand under the name.
if (two) {
  const { spin, pairs, ground } = cut.two
  // The wheel is let go: it spins fast, slows down, and stops.
  for (let i = 0; i < spin.clicks; i++) click(at(drop + 0.1 + spin.beats * (1 - Math.sqrt(1 - i / spin.clicks))), 0.2 * (1 - i / (spin.clicks * 1.7)), { speed: 1.08 - 0.25 * (i / spin.clicks), pan: 0.4 * Math.sin(i * 0.5) })
  // The dial turns by a notch for every new pair and every new colour, and each phone's touch is heard on its own side.
  for (const [b] of ground) play('ratchet', at(drop + b) + 4, 0.17, { speed: 0.68, pan: b % 4 < 2 ? 0.2 : -0.2, soft: 0.25 })
  pairs.touches.forEach((pair, k) => pair.forEach((frame, side) => play(side ? 'tap3' : 'tap1', at(drop + pairs.from + pairs.every * k) + frame, 0.34, { speed: side ? 1 : 0.92, pan: side ? 0.35 : -0.35, soft: 0.2 })))
}
for (let i = 0; i < 18; i++) click(at(late + cut.drop.away + 0.2 + i * 0.09), 0.13 * (1 - i / 26), { speed: 0.85, pan: -0.5 + i * 0.06 })
// The name comes in a column at a time.
for (let i = 0; i < 20; i++) click(at(late + cut.drop.end.name + 0.1 + i * 0.105), 0.14 * (1 - i / 34), { speed: 0.95, pan: -0.7 + i * 0.07 })
writeFileSync(process.argv[5], wav())
