import { reduce, L } from './common.mjs'
import { names, reported, shares, shortly, stage } from './figures.mjs'

const el = (tag, cls, text) => {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text != null) e.textContent = text
  return e
}
export const mark = (tool) => el('i', 'mark ' + (names[tool] ? tool : ''))
/** What each row of dots showed last, so none starts from nothing whenever its page comes back. */
const shown = new Map()
function meter(e, key, used) {
  const bar = e.firstChild,
    // Whole dots only, and any use at all lights the first one.
    width = used == null ? '0px' : `round(up, ${Math.min(100, Math.max(0, used))}%, 9px)`
  if (bar.style.width === width) return
  if (!bar.style.width && !reduce && L.speed != 0) {
    bar.style.width = shown.get(key) ?? '0px'
    bar.getBoundingClientRect()
  }
  bar.style.width = width
  shown.set(key, width)
}
/** Claude and Codex, each with its own mark, windows and reset times. */
export function plans(box, state, small = false) {
  const now = Date.now(),
    pending = state.tools == null && !state.limits?.length
  for (const tool of Object.keys(names)) {
    const all = shares(state.limits, tool, now)
    // In a tile there is room for one account: the one that reported last.
    const newest = (state.limits ?? []).filter((l) => l.tool === tool).sort((a, b) => (b.at ?? 0) - (a.at ?? 0))[0]
    const accounts = small ? [all.find((a) => a.account === (newest?.account ?? null)) ?? all[0]] : all
    const none = accounts.every((a) => a.windows.every((w) => w.used == null && w.note === 'No report yet'))
    const kind = pending ? 'pending' : none ? 'none' : accounts.map((a) => [a.account, ...a.windows.map((w) => w.name)]).join('|')
    let card = box.querySelector(`:scope > [data-tool="${tool}"]`)
    if (!card) {
      card = el('section', small ? 'planrow' : 'plan')
      card.dataset.tool = tool
      const head = el('header')
      head.append(mark(tool), el('strong', '', names[tool]), el('small'))
      card.append(head, el('div', 'accounts'))
      box.append(card)
    }
    const body = card.lastChild
    const old = reported(state.limits, tool, now)
    card.querySelector('header small').textContent = old
      ? 'As of ' + shortly(old) + ' ago'
      : (state.limits?.find((l) => l.tool === tool && l.plan)?.plan ?? '')
    if (body.dataset.kind !== kind) {
      body.dataset.kind = kind
      body.replaceChildren()
      if (pending || none) body.append(el('p', pending ? 'lattice' : ''))
      else
        for (const a of accounts) {
          const row = el('div', 'windows')
          if (accounts.length > 1) row.append(el('h4', '', a.account ?? 'Account'))
          for (const _ of a.windows) {
            const w = el('div', 'window'),
              line = el('div')
            line.append(el('span'), el('b'))
            const dots = el('div', 'meter')
            dots.append(el('i'))
            w.append(line, dots, el('small'))
            row.append(w)
          }
          body.append(row)
        }
    }
    if (pending || none) {
      const now = stage(state)
      body.firstChild.textContent = !pending
        ? state.tools?.[tool]?.installed === false
          ? names[tool] + ' isn’t installed on this laptop.'
          : `No report yet. It shows up after you use ${names[tool]}.`
        : now === 'live'
          ? 'Checking how much is used'
          : small
            ? 'No reading yet'
            : 'Shown once Tandem’s service answers'
      continue
    }
    accounts.forEach((a, i) =>
      a.windows.forEach((w, j) => {
        const e = body.children[i].querySelectorAll('.window')[j]
        e.querySelector('span').textContent = small && w.name === '5 hours' ? '5 h' : w.name
        e.querySelector('b').textContent = w.line
        e.querySelector('b').className = w.used == null ? 'words' : ''
        e.lastChild.textContent = w.note
        meter(e.children[1], [small, tool, a.account, w.name].join(), w.used)
      }),
    )
  }
}
