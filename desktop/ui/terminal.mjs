import { $, an, say } from './common.mjs'
import { ago } from './store.mjs'

const el = (tag, text, cls) => {
  const e = document.createElement(tag)
  if (text != null) e.textContent = text
  if (cls) e.className = cls
  return e
}
const button = (text, onclick) => Object.assign(el('button', text, 'chip'), { onclick })

/** Says, on every page and for as long as it lasts, that a phone has a terminal open or is asking for one. */
export function terminal(state, demo, send, go) {
  const bar = $('#term')
  let shown = ''
  const devices = () => state.devices ?? []
  function set(device, on) {
    if (send('terminal_set', { device_id: device.id, on, check: device.check }) || !demo) return
    device.terminal = on ? 'on' : 'off'
    if (!on) state.terminals = (state.terminals ?? []).filter((t) => t.device_id !== device.id)
    update()
  }
  function banner() {
    const open = state.online || demo ? (state.terminals ?? []) : []
    const asking =
      !$('#look').classList.contains('on') && devices().find((d) => d.terminal === 'asking')
    const key = open.length ? 'open' + open.map((t) => t.id) : asking ? 'ask' + asking.check : ''
    if (key === shown) {
      if (open.length) bar.querySelector('small').textContent = ago(open[0].since)
      return
    }
    shown = key
    bar.hidden = !key
    if (!key) return
    bar.classList.toggle('open', !!open.length)
    if (open.length)
      bar.replaceChildren(
        el('i'),
        el('span', 'Terminal open on ' + open.map((t) => t.name ?? 'a phone').join(' and ')),
        el('small', ago(open[0].since)),
        // One button each: ending the wrong one could stop somebody's work.
        ...open.map((t) =>
          button(open.length > 1 ? 'End ' + (t.name ?? 'phone') : 'End', () => {
            if (!send('terminal_end', { id: t.id }) && demo) state.terminals = state.terminals.filter((o) => o !== t)
            if (demo) update()
          }),
        ),
      )
    else
      bar.replaceChildren(
        el('i'),
        el('span', (asking.name ?? 'A phone') + ' wants a terminal'),
        button('Decide', () => {
          go('look')
          document.dispatchEvent(new CustomEvent('part', { detail: 'phone' }))
          $('#terminals').scrollIntoView({ block: 'center' })
          $('#terminals button')?.focus({ preventScroll: true })
        }),
      )
    an(bar, [
      { translate: '-50% 80px', scale: '.8' },
      { translate: '-50% 0', scale: '1' },
    ])
  }
  function rows() {
    const box = $('#terminals')
    box.replaceChildren()
    const list = devices().filter((d) => d.kind === 'phone')
    for (const d of list) {
      const row = el('div', null, 'device term')
      if (d.terminal === 'asking') {
        row.classList.add('asking')
        row.append(
          el('span', 'Does ' + (d.name ?? 'the phone') + ' show this code?'),
          el('code', d.check),
          el('p', 'It could then do anything you can do on this laptop.'),
          button('Yes, allow', () => {
            set(d, true)
            say('Terminal allowed')
          }),
          button('No', () => set(d, false)),
        )
      } else if (d.terminal === 'on')
        row.append(
          el('span', d.name),
          button('Turn off', () => {
            set(d, false)
            say('Terminal turned off')
          }),
        )
      else row.append(el('span', d.name), el('small', 'Off. Open Terminal on the phone to ask'))
      box.append(row)
    }
    if (!list.length) box.append(el('p', 'Pair a phone first'))
  }
  let last
  function update() {
    banner()
    const now = JSON.stringify(devices().map((d) => [d.id, d.name, d.terminal, d.check]))
    if (now !== last) {
      last = now
      rows()
    }
  }
  setInterval(banner, 5000)
  document.addEventListener('page', banner)
  update()
  return update
}
