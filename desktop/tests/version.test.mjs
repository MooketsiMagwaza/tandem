import test from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { check, code } from '../../tools/version.mjs'

const repo = new URL('../../', import.meta.url).pathname
const files = ['core/proto/Cargo.toml', 'core/tandemd/Cargo.toml', 'core/Cargo.lock', 'desktop/src-tauri/Cargo.toml', 'desktop/src-tauri/Cargo.lock', 'desktop/tools/mock-server.mjs',
  'android/app/build.gradle.kts', 'android/app/src/main/java/dev/tandem/app/Demo.kt', 'packaging/arch/PKGBUILD', 'README.md', 'CHANGELOG.md', 'docs/VERSIONS.md']

test('every part carries the same version, and the changelog knows it', () => check())

test('a newer version always counts higher on Android', () => {
  const all = ['0.3.0-rc.1', '0.3.0-rc.2', '0.3.0', '0.3.1', '0.4.0-rc.1', '1.0.0'].map((v) => Number(code(v)))
  assert.deepEqual(all, [30001, 30002, 30099, 30199, 40001, 1000099])
  for (const bad of ['0.3', 'v0.3.0', '0.3.0-rc.0', '0.100.0', '0.3.0-beta']) assert.throws(() => code(bad))
})

test('the tool moves every part along, and never back', () => {
  const root = mkdtempSync(join(tmpdir(), 'tandem-version-'))
  const run = (...args) => execFileSync('node', [repo + 'tools/version.mjs', ...args], { env: { ...process.env, TANDEM_ROOT: root }, encoding: 'utf8', stdio: 'pipe' }).trim()
  try {
    for (const f of files) cpSync(repo + f, join(root, f), { recursive: true })
    const log = () => readFileSync(join(root, 'CHANGELOG.md'), 'utf8')
    const entries = log().match(/^## /gm).length
    assert.equal(run('0.7.0-rc.1'), '0.7.0-rc.1')
    assert.match(log(), /^## 0\.7\.0-rc\.1 Gear, a candidate \(unreleased\)$/m)
    assert.equal(log().match(/^## /gm).length, entries)
    run('0.7.0-rc.1', '--publish')
    assert.match(log(), /^## 0\.7\.0-rc\.1 Gear, a candidate \(\d{4}-\d\d-\d\d\)$/m)
    // What was published stays, and the next one gets an entry of its own.
    assert.throws(() => run('0.7.0', '--publish'), /says nothing/)
    run('0.7.0')
    assert.equal(log().match(/^## /gm).length, entries + 1)
    assert.throws(() => run('0.6.0'), /comes before/)
    assert.throws(() => run('0.9.0'), /no name/)
    writeFileSync(join(root, 'core/proto/Cargo.toml'), '[package]\nversion="0.1.0"\n')
    assert.throws(() => run(), /core\/proto\/Cargo\.toml says 0\.1\.0/)
  } finally {
    rmSync(root, { recursive: true })
  }
})
