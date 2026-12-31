#!/usr/bin/env node
// One number for every part. See docs/VERSIONS.md.
//   node tools/version.mjs                       says the version, and fails when a part has another
//   node tools/version.mjs 0.4.0-rc.1            sets it everywhere, and opens its entry in the changelog
//   node tools/version.mjs 0.4.0-rc.1 --publish  also gives the entry today's date. Once main has that, GitHub publishes it
import { readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
const root = process.env.TANDEM_ROOT ?? fileURLToPath(new URL('../', import.meta.url))
const read = (name) => readFileSync(`${root}/${name}`, 'utf8')
const crate = (name) => new RegExp(`(\\[\\[package\\]\\]\\nname = "${name}"\\nversion = ")([^"]+)`)
const cargo = /^(version *= *")([^"]+)/m
/** Every place that carries the number: the first group stays, the second is replaced. */
const places = [
  ['core/proto/Cargo.toml', cargo],
  ['core/tandemd/Cargo.toml', cargo],
  ['desktop/src-tauri/Cargo.toml', cargo],
  ['core/Cargo.lock', crate('proto')],
  ['core/Cargo.lock', crate('tandemd')],
  ['desktop/src-tauri/Cargo.lock', crate('tandem-desktop')],
  ['android/app/build.gradle.kts', /(versionName = ")([^"]+)/],
  ['android/app/build.gradle.kts', /(versionCode = )(\d+)/, code],
  ['android/app/src/main/java/dev/tandem/app/Demo.kt', /("version",")([^"]+)/],
  ['desktop/tools/mock-server.mjs', /(\n +version: ')([^']+)/],
  ['desktop/tools/mock-server.mjs', /(name: 'Workshop', version: ')([^']+)/],
  ['packaging/arch/PKGBUILD', /^(pkgver=)(.+)/m, (v) => v.includes('-') ? v.replace('-', '_') : v + '_stable'],
  ['README.md', /(img\.shields\.io\/badge\/version-)([^?]+)/, (v) => `${v.replaceAll('-', '--')}_${name(v)}-ff4b2b`],
  ['README.md', /(alt="Version )([^"]+)/, (v) => `${v} ${name(v)}`],
]
function parse(version) {
  const m = version.match(/^(\d+)\.(\d+)\.(\d+)(?:-rc\.(\d+))?$/)
  if (!m || m.slice(1).some((part) => /^0\d/.test(part))) throw Error(`${version} is not a version like 0.3.0 or 0.3.0-rc.1`)
  const [major, minor, patch, candidate] = m.slice(1).map((n) => (n == null ? undefined : +n))
  if (minor > 99 || patch > 99 || candidate === 0 || candidate > 98) throw Error(`${version} does not fit in Android's number`)
  return { major, minor, patch, candidate }
}
export function code(version) {
  const { major, minor, patch, candidate = 99 } = parse(version)
  const value = major * 1000000 + minor * 10000 + patch * 100 + candidate
  if (!Number.isSafeInteger(value) || value > 2100000000) throw Error(`${version} exceeds Android's version code limit`)
  return String(value)
}
export function name(version) {
  const { major, minor } = parse(version)
  const found = read('docs/VERSIONS.md').match(new RegExp(`^\\| \\**${major}\\.${minor}\\** \\| \\**([^|*]+?)\\** \\|`, 'm'))
  if (!found) throw Error(`docs/VERSIONS.md has no name for ${major}.${minor}`)
  return found[1]
}
const title = (v) => `${v} ${name(v)}${parse(v).candidate ? ', a candidate' : ''}`
/** The newest entry of the changelog: its version, its date if it has one, and its text. */
export function entry() {
  const first = read('CHANGELOG.md').split(/^## /m, 3)[1]
  const m = first?.match(/^((\d\S*) .*?) \((unreleased|\d{4}-\d\d-\d\d)\)\n([\s\S]*)$/)
  if (!m) throw Error('The first changelog entry must look like "## 0.3.0 Cadence (unreleased)"')
  if (m[3] !== 'unreleased') {
    const date = new Date(m[3] + 'T00:00:00Z')
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== m[3])
      throw Error('Invalid changelog date ' + m[3])
    if (!m[4].trim()) throw Error('A dated release needs changelog notes')
  }
  return { title: m[1], version: m[2], date: m[3] === 'unreleased' ? null : m[3], text: m[4].trim() }
}
export function check() {
  const version = read('core/tandemd/Cargo.toml').match(cargo)[2],
    wrong = []
  for (const [file, where, as = String] of places) {
    const found = read(file).match(where)?.[2]
    if (found !== as(version)) wrong.push(`${file} says ${found}, not ${as(version)}`)
  }
  const top = entry()
  if (top.title !== title(version)) wrong.push(`CHANGELOG.md starts with "${top.title}", not "${title(version)}"`)
  if (wrong.length) throw Error(wrong.join('\n'))
  return version
}
export function set(version, publish = false) {
  const was = read('core/tandemd/Cargo.toml').match(cargo)[2]
  if (+code(version) < +code(was)) throw Error(`${version} comes before ${was}, and Android refuses to go back`)
  const text = new Map(),
    edit = (file, change) => text.set(file, change(text.get(file) ?? read(file)))
  for (const [file, where, as = String] of places)
    edit(file, (t) => {
      if (!where.test(t)) throw Error(`${file} has no version where one is expected`)
      return t.replace(where, (_, before) => before + as(version))
    })
  const top = entry(),
    date = new Date().toLocaleDateString('sv'),
    heading = `## ${title(version)} (${publish ? date : 'unreleased'})`
  if (top.date && top.version === version) throw Error(`${version} already has a date, ${top.date}`)
  if (publish && (top.date || top.version !== version || !top.text)) throw Error(`The changelog says nothing about ${version} yet`)
  // An entry with a date is history. What comes after it gets one of its own.
  edit('CHANGELOG.md', (t) => t.replace(/^## .*$/m, (old) => (top.date ? `${heading}\n\n${old}` : heading)))
  // Nothing is written until everything above has worked.
  for (const [file, t] of text) writeFileSync(`${root}/${file}`, t)
  return check()
}
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url))
  try {
    const [version, flag] = process.argv.slice(2)
    if (process.argv.length > 4 || (flag && flag !== '--publish')) throw Error('The only option is --publish')
    console.log(version ? set(version, !!flag) : check())
  } catch (e) {
    console.error(e.message)
    process.exitCode = 1
  }
