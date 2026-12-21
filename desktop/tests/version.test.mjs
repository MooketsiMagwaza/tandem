import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (name) => readFileSync(new URL('../../' + name, import.meta.url), 'utf8')
const version = (name) => read(name).match(/^version *= *"([^"]+)"/m)[1]

test('every part carries the same version, and the changelog knows it', () => {
  const all = ['core/proto/Cargo.toml', 'core/tandemd/Cargo.toml', 'desktop/src-tauri/Cargo.toml'].map(version)
  const gradle = read('android/app/build.gradle.kts')
  all.push(gradle.match(/versionName = "([^"]+)"/)[1])
  assert.equal(new Set(all).size, 1, all.join(', '))
  const [major, minor, patch] = all[0].split('-')[0].split('.').map(Number)
  assert.equal(Number(gradle.match(/versionCode = (\d+)/)[1]), major * 10000 + minor * 100 + patch)
  assert.match(read('CHANGELOG.md'), new RegExp(`^## ${all[0].replaceAll('.', '\\.')} [A-Z]`, 'm'))
})
