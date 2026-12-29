import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const script = fileURLToPath(new URL('../uninstall.sh', import.meta.url))
/** A home of its own, with stand-ins for the service and systemctl that write down what they were asked. */
function home(t, exec) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tandem-uninstall-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const at = (...p) => path.join(dir, ...p)
  const bin = at('.local/bin'),
    unit = at('.config/systemd/user/tandemd.service'),
    log = at('asked')
  for (const d of [bin, path.dirname(unit), at('fake'), at('.local/state/tandem')]) fs.mkdirSync(d, { recursive: true })
  const program = (file, name) => fs.writeFileSync(file, `#!/bin/sh\necho "${name} $*" >> "${log}"\n`, { mode: 0o755 })
  program(path.join(bin, 'tandemd'), 'tandemd')
  program(path.join(bin, 'tandem-desktop'), 'desktop')
  program(at('fake/systemctl'), 'systemctl')
  fs.writeFileSync(unit, `[Service]\nExecStart="${exec ?? path.join(bin, 'tandemd')}" run --port 8737\n`)
  fs.writeFileSync(at('.local/state/tandem/devices.json'), '[]')
  const run = spawnSync('sh', [script], { env: { HOME: dir, PATH: at('fake') + ':/usr/bin:/bin' }, encoding: 'utf8' })
  assert.equal(run.status, 0, run.stderr)
  return { at, bin, unit, asked: fs.readFileSync(log, 'utf8').trim().split('\n') }
}
test('uninstall takes the unit and the hooks along and keeps the pairings', (t) => {
  const { at, bin, unit, asked } = home(t)
  assert.equal(asked[0], 'tandemd hooks remove')
  assert.ok(asked.includes('systemctl --user stop tandemd'))
  assert.ok(asked.includes('systemctl --user disable tandemd'))
  assert.ok(!fs.existsSync(unit))
  assert.deepEqual(fs.readdirSync(bin), [])
  assert.ok(fs.existsSync(at('.local/state/tandem/devices.json')))
})
test('uninstall leaves a unit for another copy of the service', (t) => {
  const { unit, asked } = home(t, '/usr/bin/tandemd')
  assert.ok(fs.existsSync(unit))
  assert.ok(!asked.includes('systemctl --user disable tandemd'))
})
