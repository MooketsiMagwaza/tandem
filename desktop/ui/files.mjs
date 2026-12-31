// The Messages page: one conversation with the phone. Texts and files stand in it in the order they came.
import { $, ic, reduce, L } from './common.mjs'
import { fmt } from './store.mjs'
import { bytes, kind, meter } from './transfer.mjs'

const shapes = {
  page: 'M6 3h8l5 5v13H6ZM14 3v5h5',
  photo: 'M4 5h16v14H4ZM4 16l5-5 4 4 3-3 4 4M15.5 9h.01',
  video: 'M4 6h12v12H4ZM16 10l5-3v10l-5-3',
  music: 'M9 18V5l10-2v13M9 18a3 3 0 11-3-3 3 3 0 013 3M19 16a3 3 0 11-3-3 3 3 0 013 3',
  box: 'M4 8h16v12H4ZM4 8l2-4h12l2 4M12 8v5',
  folder: 'M3 6h7l2 2h9v11H3Z',
  text: 'M5 6h14M5 11h14M5 16h9',
  clip: 'M8 5H5v16h14V5h-3M9 3h6v4H9Z',
}
const path = (k) => ic(`<path d="${shapes[k]}"/>`)
const make = (tag, cls, text) => Object.assign(document.createElement(tag), { className: cls ?? '', textContent: text ?? '' })

/** @param {{reason:()=>string, explain?:()=>string, upload:Function, cancel:Function, text:Function, clipboard:Function, open:Function, phone:()=>object}} does */
export function filesPage(does) {
  const root = $('#files'),
    queue = [],
    rows = new Map()
  let sending = false
  root.innerHTML = `
    <div class="top"><h2>Messages</h2><p class="who" role="status"></p></div>
    <div class="thread" role="log" aria-label="Messages and files"></div>
    <div class="none"><canvas data-orb="breathing" data-key="target"></canvas><strong></strong><p>Write a message, or drop a file anywhere in this window.</p></div>
    <div class="queue"></div>
    <div class="chips picks" id="picks" hidden></div>
    <form class="words"><button type="button" class="chip attach" aria-label="Attach" aria-expanded="false" aria-controls="picks">+</button><textarea rows="1" aria-label="Message" placeholder="Message" maxlength="16000"></textarea><button class="chip go">Send</button></form>`
  const q = (s) => root.querySelector(s)
  function choose(folder) {
    const input = make('input')
    input.type = 'file'
    input.multiple = true
    input.webkitdirectory = folder
    input.onchange = () => add(input.files)
    input.click()
  }
  for (const [k, name, act] of [
    ['page', 'Files', () => choose(false)],
    ['folder', 'Folder', () => choose(true)],
    ['text', 'Checklist', () => {
      const box = q('textarea')
      box.value = box.value.split('\n').map(line => /^[☐☑] /.test(line) ? line : '☐ ' + line).join('\n')
      box.focus()
      fit()
    }],
    ['clip', 'Clipboard', () => does.clipboard()],
    ['box', 'Received files', () => does.open()],
  ]) {
    const b = make('button', 'chip pick')
    b.innerHTML = path(k)
    b.append(make('span', '', name))
    b.onclick = () => {
      q('.attach').click()
      act()
    }
    q('.picks').append(b)
  }
  const thread = q('.thread')
  /** Puts something at the end of the conversation. Whoever has scrolled up to read is left there. */
  function put(e, mine) {
    if (mine) end = true
    thread.append(e)
    empty()
    if (end) thread.scrollTop = thread.scrollHeight
    // Whoever is on another page still sees that something came.
    if (!mine && !root.classList.contains('on')) $('#channels [data-tab=files]')?.classList.add('fresh')
  }
  // Attachments and a longer text take room from the conversation. Its end stays in view.
  let end = true,
    height = 0
  thread.onscroll = () => {
    // A scroll that comes with a new height is the layout's doing, not somebody reading further up.
    if (thread.clientHeight === height) end = thread.scrollHeight - thread.scrollTop - height < 40
  }
  new ResizeObserver(() => {
    height = thread.clientHeight
    if (end) thread.scrollTop = thread.scrollHeight
  }).observe(thread)
  const empty = () => {
    q('.none').hidden = thread.childElementCount > 0
    thread.hidden = !thread.childElementCount
  }
  document.addEventListener('page', (e) => {
    if (e.detail !== 'files') return
    $('#channels [data-tab=files]')?.classList.remove('fresh')
    thread.scrollTop = thread.scrollHeight
  })
  function message(text, mine) {
    const bubble = make('div', mine ? 'bubble mine' : 'bubble')
    bubble.append(make('strong', '', mine ? 'You' : 'Phone'))
    for (const line of text.split('\n')) {
      if (/^[☐☑] /.test(line)) {
        const item = make('label'), mark = make('input')
        mark.type = 'checkbox'
        mark.checked = line.startsWith('☑')
        item.append(mark, document.createTextNode(line.slice(2)))
        bubble.append(item)
      } else bubble.append(make('div', '', line || ' '))
    }
    put(bubble, mine)
    const old = thread.querySelectorAll('.bubble')
    if (old.length > 60) old[0].remove()
  }
  /** Messages go when the phone does. What was still being written stays, unless another phone took over. */
  function clear(other) {
    thread.querySelectorAll('.bubble').forEach((e) => e.remove())
    empty()
    if (!other) return draw()
    for (const row of rows.values()) row.box.remove()
    rows.clear()
    empty()
    q('textarea').value = ''
    fit()
    q('.picks').hidden = true
    q('.attach').setAttribute('aria-expanded', 'false')
    queue.length = 0
    draw()
  }
  q('.attach').onclick = () => {
    q('.picks').hidden = !q('.picks').hidden
    q('.attach').setAttribute('aria-expanded',String(!q('.picks').hidden))
  }
  const box = q('textarea')
  function fit() {
    box.style.height = 'auto'
    box.style.height = Math.min(box.scrollHeight, 132) + 'px'
    draw()
  }
  box.oninput = fit
  box.onkeydown = (e) => {
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return
    e.preventDefault()
    // In a checklist Enter starts the next item, and on an empty item it sends.
    const line = box.value.slice(0, box.selectionStart).split('\n').pop()
    if (/^[☐☑] ./.test(line)) {
      box.setRangeText('\n☐ ', box.selectionStart, box.selectionEnd, 'end')
      fit()
    } else q('.words').requestSubmit()
  }
  q('.words').onsubmit = async (e) => {
    e.preventDefault()
    if (does.reason() || sending) return draw()
    for (const f of queue.splice(0)) does.upload(f)
    const text = box.value.replace(/^[☐☑] *(\n|$)/gm, '').trimEnd()
    if (!text.trim()) return draw()
    sending = box.readOnly = true
    draw()
    try {
      if (await does.text(text)) box.value = ''
    } finally {
      sending = box.readOnly = false
      fit()
      box.focus()
    }
  }
  function add(files) {
    for (const f of files) if (!queue.some((o) => o.name === f.name && o.size === f.size && o.lastModified === f.lastModified)) queue.push(f)
    draw()
  }
  function draw() {
    const p = does.phone(),
      why = does.reason()
    const name = p?.model ?? p?.name ?? 'Your phone'
    q('.who').textContent = why ? `${name}, ${why[0].toLowerCase()}${why.slice(1)}` : name
    q('.none strong').textContent = why || name
    q('.none p').textContent = why ? does.explain?.() ?? why : 'Write a message, or drop a file anywhere in this window.'
    q('.queue').replaceChildren(
      ...queue.map((f, i) => {
        const row = make('div', 'file')
        row.innerHTML = path(kind(f.name))
        const x = make('button', 'x', '×')
        x.setAttribute('aria-label', 'Leave out ' + f.name)
        x.onclick = () => (queue.splice(i, 1), draw())
        row.append(make('strong', '', f.name), make('small', '', bytes(f.size)), x)
        return row
      }),
    )
    q('.words .go').disabled = !!why || sending || !(queue.length || box.value.trim())
  }
  /** One transfer, new or changed: `{ id, name, size, sent, state, direction, again }`. */
  function show(m) {
    let r = rows.get(m.id)
    if (!r) {
      const box = make('div', 'file move')
      box.innerHTML = path(kind(m.name))
      if (m.direction !== 'incoming') box.classList.add('outgoing')
      const bar = make('i')
      r = { box, bar, name: make('strong', '', m.name), note: make('small'), act: make('button', 'chip'), speed: meter() }
      box.append(r.name, r.note, r.act, bar)
      rows.set(m.id, r)
      put(box, m.direction !== 'incoming')
      if (rows.size > 60) {
        const old = [...rows].find(([, v]) => v.over)
        if (old) (old[1].box.remove(), rows.delete(old[0]))
      }
    }
    Object.assign(r, { over: ['done', 'failed', 'cancelled'].includes(m.state) })
    const part = m.size ? Math.min(1, (m.sent ?? 0) / m.size) : 0,
      rate = r.speed(m.sent ?? 0),
      from = (m.direction === 'incoming' ? 'From ' : 'To ') + (m.phone ?? 'phone')
    r.bar.style.width = `round(up, ${(m.state === 'done' ? 1 : part) * 100}%, 8px)`
    const seconds = rate > 0 ? (m.size - m.sent) / rate : null
    r.note.textContent = {
      done: `${m.saved ? 'Saved on ' + (m.phone ?? 'your phone') : from}, ${bytes(m.size)}`,
      failed: m.code === 'storage' ? 'Your phone couldn’t save it. It may be full' : 'It didn’t arrive',
      cancelled: 'Cancelled',
      paused: 'Interrupted. It goes on by itself once your phone is back.',
      waiting: 'Waiting for your phone',
    }[m.state] ?? `${from}, ${fmt(part * 100, '%')} of ${bytes(m.size)}${rate ? ', ' + bytes(rate) + '/s' : ''}${seconds > 3 ? ', ' + (seconds < 90 ? Math.ceil(seconds) + ' s' : Math.ceil(seconds / 60) + ' min') + ' left' : ''}`
    r.box.dataset.state = m.state
    r.act.textContent = m.state === 'paused' ? 'Try now' : r.over ? '×' : 'Cancel'
    r.act.className = r.over ? 'x' : 'chip'
    if (r.over) r.act.setAttribute('aria-label', 'Clear ' + m.name)
    r.act.onclick = () => {
      if (m.state === 'paused') return m.again?.()
      if (!r.over) return does.cancel(m.id)
      const gone = () => (r.box.remove(), rows.delete(m.id), empty())
      const a = reduce || L.speed == 0 ? null : r.box.animate([{ translate: 0 }, { translate: '60px', opacity: 0 }], { duration: 220, easing: 'ease-in' })
      if (a) a.onfinish = gone
      else gone()
    }
    // Whoever is on another page still sees that something is moving.
    const busy = [...rows.values()].some((v) => !v.over)
    $('#channels [data-tab=files]')?.classList.toggle('busy', busy)
  }
  empty()
  draw()
  return { draw, show, add, message, clear }
}
