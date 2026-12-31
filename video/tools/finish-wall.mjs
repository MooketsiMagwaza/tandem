// Joins the pieces of the tall film, adds its sound and writes one file for Reels, TikTok, Shorts, X and LinkedIn, with a cover beside it.
// node tools/finish-wall.mjs <folder> <sound.wav> <out.mp4> [--song file] [--gain=-8] [--cover 31]
// The song is not in this repository, and neither may be a film with a song in it.
import { execFileSync, spawnSync } from 'node:child_process'
import { readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

const { values: o, positionals: [folder, sound, out] } = parseArgs({ allowPositionals: true, options: { song: { type: 'string' }, gain: { type: 'string', default: '0' }, cover: { type: 'string', default: '31' } } }),
  ffmpeg = (...a) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...a], { stdio: ['ignore', 'inherit', 'inherit'] }),
  pieces = readdirSync(folder).filter((f) => /^\d{5}-\d{5}\.mp4$/.test(f)).sort()
let next = 0
for (const p of pieces) {
  const [a, b] = p.slice(0, 11).split('-').map(Number)
  if (a !== next) throw Error(`Frames ${next} to ${a - 1} are missing or there twice`)
  next = b + 1
}
const seconds = next / 60,
  list = join(folder, 'list.txt'),
  mix = join(folder, 'mix.wav')
writeFileSync(list, pieces.map((p) => `file '${resolve(folder, p)}'`).join('\n'))
const end = `atrim=0:${seconds},asetpts=N/SR/TB`
if (o.song)
  // The song steps back a little for every touch, and is gone when the picture is.
  ffmpeg('-i', sound, '-i', o.song, '-filter_complex', `[0:a]${end},asplit[f1][f2];[1:a]aresample=48000,${end},volume=${o.gain}dB,afade=t=out:st=${seconds - 2.4}:d=2.4[m];[m][f1]sidechaincompress=threshold=0.05:ratio=2.2:attack=3:release=120[d];[d][f2]amix=inputs=2:normalize=0`, '-c:a', 'pcm_f32le', mix)
else ffmpeg('-i', sound, '-af', end, '-c:a', 'pcm_f32le', mix)
// The loudness the apps aim for themselves, so that none of them turns it up or down. Touches alone stay quieter, or they would be blown up into bangs.
const said = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', mix, '-af', 'ebur128=peak=true', '-f', 'null', '-'], { encoding: 'utf8' }).stderr,
  loud = Number(said.slice(said.lastIndexOf('Summary:')).match(/I:\s+(-?[\d.]+)/)[1]),
  lift = (o.song ? -14 : -24) - loud
ffmpeg('-f', 'concat', '-safe', '0', '-i', list, '-i', mix,
  '-af', `volume=${lift}dB,aresample=192000,alimiter=limit=0.84:level=false:attack=2:release=60,aresample=48000`,
  '-map', '0:v', '-map', '1:a', '-r', '60', '-c:v', 'libx264', '-preset', 'slow', '-profile:v', 'high', '-level', '4.2', '-crf', '17', '-maxrate', '16M', '-bufsize', '24M', '-g', '60', '-flags', '+cgop', '-pix_fmt', 'yuv420p',
  '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-c:a', 'aac', '-b:a', '256k', '-ar', '48000', '-map_metadata', '-1', '-movflags', '+faststart', '-t', String(seconds), out)
ffmpeg('-ss', o.cover, '-i', out, '-frames:v', '1', '-q:v', '2', out.replace(/\.mp4$/, '.jpg'))
rmSync(list)
rmSync(mix)
console.log(`${out}: ${seconds.toFixed(2)} s, lifted ${lift.toFixed(1)} dB`)
