// Usage: node tools/phone-frames.mjs Home  (or Swipe, Widget, Day)
// Sample the foreground activity only. No screenshot, UI content, or device serial is collected.
import { execFileSync } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'

export function summarize(dump) {
  const frames = new Map()
  for (const block of dump.split('---PROFILEDATA---').filter((_, i) => i % 2)) {
    const [header, ...rows] = block.trim().split(/\r?\n/)
    const fields = header.split(',')
    for (const row of rows) {
      const values = row.split(',')
      const get = name => Number(values[fields.indexOf(name)])
      const start = get('IntendedVsync'), finish = get('FrameCompleted')
      if (get('Flags') !== 0 || !(start > 0 && finish > start && finish < 9e18)) continue
      // Multiple surfaces can contribute to one display refresh.
      frames.set(start, Math.max(finish, frames.get(start) ?? 0))
    }
  }
  const times = [...frames.keys()].sort((a, b) => a - b)
  if (times.length < 2) throw Error('Too few frames. Keep Tandem visible and moving throughout the capture.')
  const ms = times.map(t => (frames.get(t) - t) / 1e6).sort((a, b) => a - b)
  const elapsed = (times.at(-1) - times[0]) / 1e9
  const round = n => Number(n.toFixed(2))
  return { frames: times.length, seconds: round(elapsed), fps: round((times.length - 1) / elapsed),
    p95ms: round(ms[Math.ceil(ms.length * .95) - 1]), over120HzBudget: ms.filter(n => n > 1000 / 120).length }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const scene = process.argv[2]
  if (!['Home', 'Swipe', 'Widget', 'Day'].includes(scene)) throw Error('Choose Home, Swipe, Widget or Day')
  const adb = process.env.ADB ?? (process.env.ANDROID_HOME ? process.env.ANDROID_HOME + '/platform-tools/adb' : 'adb')
  const shell = (...args) => execFileSync(adb, ['shell', ...args], { encoding: 'utf8', timeout: 15000, maxBuffer: 8 << 20 }).trim()
  const pkg = 'dev.tandem.app'
  const model = shell('getprop', 'ro.product.model'), android = shell('getprop', 'ro.build.version.release')
  const build = shell('dumpsys', 'package', pkg).match(/versionName=(\S+)/)?.[1]
  if (!build) throw Error('Tandem is not installed')
  console.error('Start ' + scene + ' now and continue until the result appears.')
  await delay(2000)
  shell('dumpsys', 'gfxinfo', pkg, 'reset')
  await delay(3000)
  console.log(JSON.stringify({ model, android, build, scene, ...summarize(shell('dumpsys', 'gfxinfo', pkg, 'framestats')) }))
}
