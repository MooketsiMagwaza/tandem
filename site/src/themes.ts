import fs from 'node:fs'
/** The app's own themes, read from the laptop window, so the page can't show a colour the app does not have. */
const source = fs.readFileSync(`${process.cwd()}/../desktop/ui/common.mjs`, 'utf8')
export const themes: Record<string, { name: string; field: string; ink: string }> = Object.fromEntries(
  [...source.matchAll(/^ {2}(\w+): \{ n: '(\w+)', f: '(#\w{6})', i: '(#\w{6})'/gm)].map(([, id, name, field, ink]) => [id, { name, field, ink }]),
)
export const css = Object.entries(themes)
  .map(([id, t]) => `html:not(.live) [data-theme=${id}],html[data-theme=${id}]{--field:${t.field};--fink:${t.ink}}`)
  .join('')
