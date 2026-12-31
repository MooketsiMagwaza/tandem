import test from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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
  for (const bad of ['0.3', 'v0.3.0', '0.3.0-rc.0', '0.100.0', '0.3.0-beta', '00.3.0', '0.03.0', '0.3.0-rc.01', '0.3.0-rc.99', '2100.0.0']) assert.throws(() => code(bad))
})

test('the tool moves every part along, and never back', () => {
  const root = mkdtempSync(join(tmpdir(), 'tandem-version-'))
  const run = (...args) => execFileSync('node', [repo + 'tools/version.mjs', ...args], { env: { ...process.env, TANDEM_ROOT: root }, encoding: 'utf8', stdio: 'pipe' }).trim()
  try {
    for (const f of files) cpSync(repo + f, join(root, f), { recursive: true })
    const log = () => readFileSync(join(root, 'CHANGELOG.md'), 'utf8')
    const changelog = join(root, 'CHANGELOG.md')
    // Use an open fixture even when CI runs on the day of publication.
    writeFileSync(changelog, log().replace(/^(## .*?) \(\d{4}-\d\d-\d\d\)$/m, '$1 (unreleased)'))
    const entries = log().match(/^## /gm).length
    const original = log()
    writeFileSync(changelog, '## Unexpected draft heading\n\n' + original)
    assert.throws(() => run(), /first changelog entry/)
    writeFileSync(changelog, original.replace('(unreleased)', '(2027-02-29)'))
    assert.throws(() => run(), /Invalid changelog date/)
    writeFileSync(changelog, original)
    assert.throws(() => run('0.7.0-rc.1', '--publish'), /says nothing/)
    assert.equal(log(), original)
    assert.equal(run('0.7.0-rc.1'), '0.7.0-rc.1')
    assert.match(log(), /^## 0\.7\.0-rc\.1 Gear, a candidate \(unreleased\)$/m)
    assert.equal(log().match(/^## /gm).length, entries)
    const pkg = () => readFileSync(join(root, 'packaging/arch/PKGBUILD'), 'utf8')
    assert.match(pkg(), /^pkgver=0\.7\.0_rc\.1$/m)
    run('0.7.0-rc.1', '--publish')
    assert.match(log(), /^## 0\.7\.0-rc\.1 Gear, a candidate \(\d{4}-\d\d-\d\d\)$/m)
    // What was published stays, and the next one gets an entry of its own.
    assert.throws(() => run('0.7.0', '--publish'), /says nothing/)
    run('0.7.0')
    assert.equal(log().match(/^## /gm).length, entries + 1)
    assert.match(pkg(), /^pkgver=0\.7\.0_stable$/m)
    assert.throws(() => run('0.7.0', '--publish'), /says nothing/)
    assert.throws(() => run('0.6.0'), /comes before/)
    assert.throws(() => run('0.9.0'), /no name/)
    writeFileSync(join(root, 'core/proto/Cargo.toml'), '[package]\nversion="0.1.0"\n')
    assert.throws(() => run(), /core\/proto\/Cargo\.toml says 0\.1\.0/)
  } finally {
    rmSync(root, { recursive: true })
  }
})

test('the Arch package orders the final build after existing candidates', () => {
  const arch = (v) => execFileSync('bash', ['-c', 'source "$1"; _tandem_version "$2"', 'test',
    repo + 'packaging/arch/PKGBUILD', v], { encoding: 'utf8' })
  const names = ['0.3.0-rc.1', '0.3.0-rc.10', '0.3.0', '0.3.1-rc.1'].map(arch)
  assert.deepEqual(names, ['0.3.0_rc.1', '0.3.0_rc.10', '0.3.0_stable', '0.3.1_rc.1'])
  // vercmp is part of pacman and only available on some development machines.
  if (existsSync('/usr/bin/vercmp')) {
    for (let i = 1; i < names.length; i++)
      assert.equal(execFileSync('/usr/bin/vercmp', [names[i-1] + '.r130.gabc', names[i] + '.r131.gdef'], {encoding:'utf8'}).trim(), '-1')
  }
})
