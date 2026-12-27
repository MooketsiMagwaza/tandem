// Makes the silent loop at the top of the README out of the finished film: node tools/loop.mjs [film] [picture]
// ffmpeg's own animated WebP leaves out blocks that hardly change, and that piles up into ghosts.
// The film is in HD colour and WebP is not, so it is converted, or the red would be another red.
// So every frame is a whole picture here, and this puts them in one file.
import {execFileSync} from 'node:child_process'
import {mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs'

const [film = 'out/tandem.mp4', target = '../docs/images/reveal.webp'] = process.argv.slice(2)
const WIDTH = 880,
	HEIGHT = 494,
	EACH = 60, // milliseconds
	FADE = 0.3
// Seconds of the film: the name and the battery, the approval, the colours, the laptop, and home again.
const cuts = [[1.2, 7.8], [12.6, 15.4], [20, 22.4], [23.2, 28.8], [30, 32.2]]

const folder = mkdtempSync('out/loop-')
try {
	let graph = cuts.map(([a, b], i) => `[0:v]trim=${a}:${b},setpts=PTS-STARTPTS[c${i}]`).join(';'),
		last = 'c0',
		length = cuts[0][1] - cuts[0][0]
	for (let i = 1; i < cuts.length; i++) {
		graph += `;[${last}][c${i}]xfade=duration=${FADE}:offset=${(length - FADE).toFixed(3)}[x${i}]`
		last = 'x' + i
		length += cuts[i][1] - cuts[i][0] - FADE
	}
	graph += `;[${last}]fps=1000/${EACH},scale=${WIDTH}:${HEIGHT}:flags=lanczos:in_color_matrix=bt709:out_color_matrix=bt601,hqdn3d=2:2:5:5`
	execFileSync('ffmpeg', ['-v', 'error', '-i', film, '-an', '-filter_complex', graph, '-c:v', 'libwebp', '-quality', '50', '-compression_level', '5', '-f', 'image2', `${folder}/%04d.webp`], {stdio: 'inherit'})

	const u24 = (n) => [n & 255, (n >> 8) & 255, (n >> 16) & 255]
	const chunk = (name, body) => {
		const head = Buffer.alloc(8)
		head.write(name)
		head.writeUInt32LE(body.length, 4)
		return Buffer.concat([head, body, Buffer.alloc(body.length % 2)])
	}
	const picture = (file) => {
		const data = readFileSync(file)
		for (let at = 12; at < data.length; ) {
			const size = data.readUInt32LE(at + 4)
			if (data.toString('latin1', at, at + 4) === 'VP8 ') return data.subarray(at + 8, at + 8 + size)
			at += 8 + size + (size % 2)
		}
		throw new Error('No picture in ' + file)
	}
	const size = [...u24(WIDTH - 1), ...u24(HEIGHT - 1)]
	const frames = readdirSync(folder).sort().map((name) =>
		// At the corner, full size, shown for EACH, drawn over the last one without blending.
		chunk('ANMF', Buffer.concat([Buffer.from([0, 0, 0, 0, 0, 0, ...size, ...u24(EACH), 2]), chunk('VP8 ', picture(`${folder}/${name}`))])),
	)
	const body = Buffer.concat([Buffer.from('WEBP'), chunk('VP8X', Buffer.from([2, 0, 0, 0, ...size])), chunk('ANIM', Buffer.from([0, 0, 0, 255, 0, 0])), ...frames])
	const file = chunk('RIFF', body)
	writeFileSync(target, file)
	console.log(`${target}: ${frames.length} frames, ${(file.length / 1e6).toFixed(1)} MB`)
} finally {
	rmSync(folder, {recursive: true})
}
