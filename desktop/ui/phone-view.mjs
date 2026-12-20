import { $, ic, an, L, reduce } from './common.mjs'
const icons = {
  sound: 'M4 9h4l5-4v14l-5-4H4ZM16 9q3 3 0 6M18.5 6q6 6 0 12',
  play: 'M7 4l12 8-12 8Z',
  pause: 'M8 5v14M16 5v14',
  previous: 'M5 5v14M19 5L8 12l11 7Z',
  next: 'M19 5v14M5 5l11 7-11 7Z',
  ring: 'M6 17h12l-1-3V9a5 5 0 00-10 0v5ZM10 20h4M3 6l-1 4M21 6l1 4',
  dnd: 'M8 12h8M21 12a9 9 0 11-18 0 9 9 0 0118 0',
  clip: 'M8 5H5v16h14V5h-3M9 3h6v4H9ZM9 13h6m-3-3 3 3-3 3',
  file: 'M3 7h7l2 2h9v11H3ZM12 17v-5m-3 3 3-3 3 3',
  add: 'M12 5v14M5 12h14',
  back: 'M15 5l-7 7 7 7',
  close: 'M6 6l12 12M6 18 18 6',
  send: 'M3 3l18 9-18 9 3-9ZM6 12h14',
  save: 'M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4',
  copy: 'M8 8h12v13H8ZM4 16V4h12',
  answer: 'M4 4h4l2 5-3 2q2 4 6 6l2-3 5 2v4Q5 22 4 4Z',
  decline: 'M2 13q10-9 20 0l-3 4-4-2v-3H9v3l-4 2Z',
  in: 'M19 5 5 19m0-10v10h10',
  out: 'M5 19 19 5M9 5h10v10',
  missed: 'M3 5l9 10 9-10M3 12V5h7',
}
export function icon(b, k, label) {
  b.setAttribute('aria-label', label)
  b.title = label
  b.className = 'round'
  b.innerHTML = ic('<path d="' + icons[k] + '"/>')
  return b
}
export function stamp(ms) {
  if (ms == null) return '—'
  const s = Math.floor(ms / 1000)
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0')
}
export function group(rows) {
  const groups = []
  for (const r of [...rows].reverse()) {
    const g = groups.at(-1)
    const day =
      r.at == null ? 'No date' : new Date(r.at).toLocaleDateString([], { month: 'short', day: 'numeric' })
    if (!g || g.mine !== r.from_me || g.day !== day || r.at == null || r.at - g.at > 300000)
      groups.push({ mine: r.from_me, day, items: [r], at: r.at })
    else {
      g.items.push(r)
      g.at = r.at
    }
  }
  return groups
}
export function views({ el, button, image, run, request, say, ago }) {
  const round = (k, label, fn) => icon(button(label, fn), k, label)
  function avatar(r) {
    const a = el('span', (r.name ?? r.number ?? r.address ?? '?')[0], 'avatar')
    if (r.photo) a.replaceChildren(...image(r.photo))
    return a
  }
  function dots(name, value, max, change, playing = false) {
    const wrap = el('div', '', 'rail')
    const mark = { Media: 'sound', Ring: 'ring' }[name]
    if (mark) wrap.innerHTML = ic('<path d="' + icons[mark] + '"/>')
    const input = el('input', '')
    input.type = 'range'
    input.step = max === 100 ? 1 : 1000
    input.max = max
    input.value = value
    input.setAttribute('aria-label', name)
    const points = Array.from({ length: 38 }, (_, i) => {
      const p = el('i', '')
      p.style.animationDelay = -i * 0.09 + 's'
      return p
    })
    const ticks = el('div', '', 'ticks')
    const time = el('small', name)
    const total = el('small', max === 100 ? '' : stamp(max))
    function draw() {
      time.textContent = max === 100 ? name + ' · ' + input.value + '%' : stamp(+input.value)
      points.forEach((p, i) =>
        p.classList.toggle('played', (i + 0.5) / points.length <= input.value / max),
      )
    }
    input.oninput = draw
    input.onchange = () => change(+input.value)
    // The wheel scrolls the page. It must never turn the volume or jump in a song on the way past.
    input.step = max === 100 ? 1 : 1000
    ticks.classList.toggle('playing', playing)
    ticks.append(...points)
    wrap.append(ticks, input, time, total)
    draw()
    return wrap
  }
  function player(m, run) {
    const box = el('div', '', 'player')
    const top = el('div', '', 'track'),
      info = el('div', ''),
      buttons = el('div', '', 'transport')
    for (const op of ['previous', m.playing ? 'pause' : 'play', 'next'])
      buttons.append(round(op, op[0].toUpperCase() + op.slice(1), () => run('media', { do: op })))
    info.append(el('strong', m.title), el('p', m.artist), buttons)
    const art = image(m.art)
    // Its place is kept while the cover loads, so the page below does not jump.
    art.forEach((e) => (e.className = 'art'))
    top.append(...art, info)
    box.append(top)
    if (m.duration_ms && m.position_ms != null) {
      const bar = dots(
        'Seek',
        m.position_ms,
        m.duration_ms,
        (position_ms) => run('media', { do: 'seek', position_ms }),
        m.playing,
      )
      box.append(bar)
      if (m.playing) {
        const input = bar.querySelector('input'),
          start = m.at ?? Date.now()
        let timer
        const observer = new IntersectionObserver(([e]) => {
          clearInterval(timer)
          if (!box.isConnected) return observer.disconnect()
          if (e.isIntersecting && !reduce && L.speed != 0) {
            timer = setInterval(() => {
              if (
                !box.isConnected ||
                !box.closest('.screen.on') ||
                reduce ||
                L.speed == 0 ||
                document.hidden
              ) {
                clearInterval(timer)
                return
              }
              if (input.matches(':active,:focus')) return
              input.value = m.position_ms + Math.max(0, Date.now() - start)
              input.oninput()
            }, 1000)
          }
        })
        observer.observe(box)
      }
    }
    return box
  }
  function calls(rows) {
    const box = el('div', '', 'calls')
    box.append(el('p', 'Audio stays on your phone.'))
    for (const r of rows) {
      const row = el('div', '', 'contact'),
        info = el('div', '')
      const desc = el(
        'small',
        { in: 'Incoming', out: 'Outgoing', missed: 'Missed' }[r.kind] +
          ' · ' +
          ago(r.at) +
          ' · ' +
          stamp(r.seconds == null ? null : r.seconds * 1000),
      )
      desc.insertAdjacentHTML('afterbegin', ic('<path d="' + (icons[r.kind] ?? icons.in) + '"/>'))
      info.append(el('strong', r.name ?? r.number), el('p', r.number), desc)
      row.classList.toggle('missed', r.kind === 'missed')
      row.append(
        avatar(r),
        info,
        round('answer', 'Call back', () => run('dial', { number: r.number })),
      )
      box.append(row)
    }
    return box
  }
  async function chat(box, threads, selected, choose, valid) {
    const root = el('div', '', 'chat'),
      left = el('div', '', 'threads'),
      right = el('div', '', 'talk')
    box.replaceChildren(root)
    root.append(left, right)
    const plus = round('add', 'New message', () => choose({ new: true }, plus))
    left.append(plus)
    for (const r of threads) {
      const b = button('', () => choose(r, b)),
        info = el('div', '')
      b.className = 'contact'
      b.setAttribute('aria-pressed', r.id === selected?.id)
      info.append(el('strong', r.name ?? r.address), el('p', r.snippet))
      b.append(avatar(r), info, el('small', ago(r.at)))
      left.append(b)
    }
    if (!threads.length) left.append(el('p', 'No conversations yet'))
    const wide = innerWidth >= 1050
    const t = selected ?? (wide ? threads[0] : null)
    right.hidden = !t
    left.hidden = !!selected && !wide
    if (!t) return
    const head = el('div', '', 'contact'),
      address = el('input', ''),
      body = el('div', '', 'history'),
      composer = el('form', '', 'compose'),
      input = el('textarea', '')
    address.type = 'tel'
    address.placeholder = 'Recipient'
    input.placeholder = 'Write a message'
    if (!wide) head.append(round('back', 'Back', () => choose(null)))
    if (t.new) head.append(address)
    else head.append(avatar(t), el('strong', t.name ?? t.address))
    const submit = round('send', 'Send', null)
    composer.append(input, submit)
    right.append(head, body, composer)
    composer.onsubmit = async (e) => {
      e.preventDefault()
      if (!input.value.trim() || !(t.address ?? address.value.trim())) return
      submit.disabled = true
      if (await run('send_message', { address: t.address ?? address.value, text: input.value }))
        choose(t.new ? null : t)
      else submit.disabled = false
    }
    input.onkeydown = (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault()
        composer.requestSubmit()
      }
    }
    if (t.new) {
      body.append(el('p', 'Enter a number to start a conversation.'))
      return address.focus()
    }
    const rows = await request('messages', { thread_id: t.id, before: null, limit: 50 })
    if (!valid()) return
    if (!Array.isArray(rows)) throw Error('Messages unavailable')
    if (rows.length === 50) {
      const earlier = button('Earlier messages', async () => {
        earlier.disabled = true
        try {
          const older = await request('messages', {
            thread_id: t.id,
            before: rows.at(-1).at,
            limit: 50,
          })
          if (!valid()) return
          for (const r of older) {
            const group = el('div', '', r.from_me ? 'mine' : 'theirs')
            group.append(el('p', r.text), el('small', ago(r.at)))
            earlier.after(group)
          }
          if (older.length < 50) earlier.remove()
          else rows.push(...older)
        } catch (e) {
          say(e.message)
        } finally {
          earlier.disabled = false
        }
      })
      body.append(earlier)
    }
    let date
    for (const g of group(rows)) {
      if (g.day !== date) body.append(el('small', (date = g.day), 'date'))
      const bunch = el('div', '', g.mine ? 'mine' : 'theirs')
      for (const m of g.items) bunch.append(el('p', m.text))
      bunch.append(el('small', ago(g.at) + (g.mine ? ' · ' + g.items.at(-1).status : '')))
      body.append(bunch)
    }
    if (!rows.length) body.append(el('p', 'No messages yet'))
    body.scrollTop = body.scrollHeight
    if (body.lastChild)
      an(body.lastChild, [
        { translate: '0 22px', opacity: 0 },
        { translate: '0 0', opacity: 1 },
      ])
  }
  return { dots, player, calls, chat, avatar, round }
}
