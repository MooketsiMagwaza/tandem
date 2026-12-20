import { $, an } from './common.mjs'

const el = (tag, text, cls) => {
  const e = document.createElement(tag)
  if (text != null) e.textContent = text
  if (cls) e.className = cls
  return e
}
export const kinds = [
  ['stats', 'Laptop', 'Battery, CPU, memory', [500, 1000, 2000, 5000, 10000]],
  ['procs', 'Running apps', 'The Running page', [1000, 2000, 5000, 10000, 30000]],
  ['agents', 'Agents', 'What they do and use', [2000, 5000, 10000, 30000, 60000]],
  ['phone', 'Phone', 'Its battery and storage', [5000, 10000, 30000, 60000, 300000]],
  ['link', 'Link check', 'Is the phone still there', [5000, 10000, 20000]],
]
export const presets = {
  Fast: { stats: 500, procs: 1000, agents: 2000, phone: 5000, link: 5000 },
  Balanced: { stats: 1000, procs: 2000, agents: 5000, phone: 30000, link: 20000 },
  Saver: { stats: 5000, procs: 10000, agents: 30000, phone: 300000, link: 20000 },
}
export const span = (ms) => (ms >= 60000 ? ms / 60000 + ' min' : ms / 1000 + ' s')
/** Time between the last arrivals, evened out so one late message does not make the figure jump. */
export function rhythm() {
  let last, mean
  return (now) => {
    const gap = last == null ? null : now - last
    last = now
    // After a pause or a changed rate, start again instead of dragging the old average along.
    if (gap != null) mean = mean == null || gap > mean * 2.5 || gap < mean * 0.4 ? gap : mean * 0.7 + gap * 0.3
    return mean ?? null
  }
}

/** How often everything is read, with a dot that blinks each time something really arrives. */
export function refresh(state, demo, send) {
  const box = $('#rates')
  const rows = {}
  if (demo) state.rates = { ...presets.Balanced }
  function set(change) {
    const rates = { ...state.rates, ...change }
    if (demo) {
      state.rates = rates
      draw()
    } else send('set_rates', { rates })
  }
  const quick = el('div', null, 'chips')
  for (const name in presets) {
    const b = el('button', name, 'chip')
    b.onclick = () => set(presets[name])
    quick.append(b)
  }
  box.append(quick)
  for (const [key, name, about, steps] of kinds) {
    const row = el('div', null, 'rate'),
      words = el('div'),
      beat = el('i'),
      seen = el('small', '—'),
      choice = el('div', null, 'seg')
    choice.setAttribute('role', 'group')
    choice.setAttribute('aria-label', name)
    words.append(el('strong', name), el('small', about))
    for (const ms of steps) {
      const b = el('button', span(ms))
      b.dataset.ms = ms
      b.onclick = () => set({ [key]: ms })
      choice.append(b)
    }
    const now = el('span', null, 'beat')
    now.append(beat, seen)
    row.append(words, now, choice)
    box.append(row)
    rows[key] = { beat, seen, choice, note: rhythm() }
  }
  const shown = () => $('#look').classList.contains('on') && !$('[data-part="refresh"]').hidden
  function arrived(key, text) {
    const r = rows[key],
      mean = r.note(performance.now())
    if (!shown()) return
    if (text ?? mean) r.seen.textContent = text ?? 'every ' + (mean / 1000).toFixed(mean < 9950 ? 1 : 0) + ' s'
    an(r.beat, [{ scale: 2.1, opacity: 1 }, { scale: 1, opacity: 0.55 }], { duration: 420 })
  }
  function draw() {
    const rates = state.rates
    for (const [i, name] of Object.keys(presets).entries())
      quick.children[i].setAttribute(
        'aria-pressed',
        !!rates && Object.entries(presets[name]).every(([k, v]) => rates[k] === v),
      )
    for (const key in rows)
      for (const b of rows[key].choice.children) {
        b.disabled = !rates || (!demo && !state.online)
        b.setAttribute('aria-pressed', rates?.[key] == b.dataset.ms)
      }
  }
  let asked
  const delay = (id, ms) => ($(id).textContent = ms == null ? '—' : ms < 1 ? '<1' : Math.round(ms))
  function probe() {
    if (!shown() || document.hidden) return
    if (demo) {
      delay('#ms-here', 0.4)
      delay('#ms-phone', 24 + Math.random() * 14)
      arrived('link', Math.round(24 + Math.random() * 14) + ' ms')
      for (const k of ['stats', 'procs', 'agents', 'phone']) arrived(k, 'every ' + span(state.rates[k]))
      return
    }
    if (asked == null && send('ping')) asked = performance.now()
  }
  setInterval(probe, 2000)
  function update(m) {
    if (m.type === 'pong' && asked != null) {
      delay('#ms-here', performance.now() - asked)
      asked = null
    }
    if (m.type === 'delay') {
      delay('#ms-phone', m.ms)
      arrived('link', m.ms + ' ms')
    }
    if (rows[m.type] && !(m.type === 'phone' && !m.online)) arrived(m.type)
    if (m.type === 'phone' && !m.online) delay('#ms-phone', null)
    if (m.type === 'offline') {
      asked = null
      state.rates = null
      delay('#ms-here', null)
      delay('#ms-phone', null)
      for (const k in rows) rows[k].seen.textContent = '—'
    }
    if (['rates', 'offline'].includes(m.type)) draw()
  }
  draw()
  return update
}
