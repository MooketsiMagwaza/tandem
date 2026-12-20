import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const ui = new URL('../ui/', import.meta.url)
const read = (f) => fs.readFileSync(new URL(f, ui), 'utf8')
// Without a bundler nothing complains when an import is removed too early, until the page breaks.
test('a shared name is imported wherever it is used', () => {
  const files = fs.readdirSync(ui).filter((f) => f.endsWith('.mjs'))
  const names = new Set()
  for (const f of ['store.mjs', 'figures.mjs', 'transfer.mjs'])
    for (const m of read(f).matchAll(/^export (?:const|function|async function) (\w+)/gm)) names.add(m[1])
  assert.ok(names.has('dash'))
  for (const f of files) {
    const code = read(f).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')
    for (const name of names) {
      // Used by itself: not a property, a key, or part of a string.
      const used = new RegExp(`(?:\\?\\?|=|\\?|:|\\(|,)\\s*${name}\\b(?!['"\\w:])`).test(code)
      const known = new RegExp(`(?:import|const|let|function|export)[^;=]*?\\b${name}\\b|[({,]\\s*${name}\\s*[,)}=]`).test(code)
      assert.ok(!used || known, `${f} uses ${name} without importing it`)
    }
  }
})
