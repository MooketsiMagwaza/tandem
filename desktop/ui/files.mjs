// The Files page: choose things, see who gets them, send, and watch each one arrive.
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

/** @param {{reason:()=>string, upload:Function, cancel:Function, text:Function, clipboard:Function, open:Function, phone:()=>object}} does */
export function filesPage(does) {
  const root = $('#files .pad'),
    queue = [],
    rows = new Map()
  root.innerHTML = `
    <div class="sendside">
      <div class="target"><canvas data-orb="breathing" data-key="target"></canvas><div><strong></strong><p></p></div></div>
      <div class="thread" role="log" aria-label="Messages between devices"></div>
      <div class="drop"><p>Drop files here</p></div>
      <div class="queue"></div>
      <div class="picks" hidden></div>
      <form class="words"><button type="button" class="chip attach" aria-label="Attachments" aria-expanded="false">+</button><textarea rows="2" placeholder="Message" maxlength="16000"></textarea><button class="chip go">Send</button></form>
      <button class="chip go sendall" hidden></button>
    </div>
    <div class="moves"><h3>Transfers</h3><div class="rows"></div><p class="none">Drop a file here or attach one with +.</p><button class="chip folder">Open the folder</button></div>`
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
    }],
    ['clip', 'Clipboard', () => does.clipboard()],
  ]) {
    const b = make('button', 'pick')
    b.innerHTML = path(k)
    b.append(make('span', '', name))
    b.onclick = () => {
      q('.attach').click()
      act()
    }
    q('.picks').append(b)
  }
  q('.drop').onclick = () => choose(false)
  q('.folder').onclick = () => does.open()
  const thread = q('.thread')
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
    thread.append(bubble)
    if (thread.childElementCount > 60) thread.firstElementChild.remove()
    thread.scrollTop = thread.scrollHeight
  }
  function clear() {
    thread.replaceChildren()
    q('textarea').value = ''
    q('.picks').hidden = true
    q('.attach').setAttribute('aria-expanded', 'false')
    queue.length = 0
    draw()
  }
  q('.attach').onclick = () => {
    q('.picks').hidden = !q('.picks').hidden
    q('.attach').setAttribute('aria-expanded',String(!q('.picks').hidden))
  }
  q('.words').onsubmit = async (e) => {
    e.preventDefault()
    const box = q('textarea'), text = box.value
    if (!text.trim() || box.disabled) return
    box.disabled = true
    try {
      if (await does.text(text)) box.value = ''
    } finally {
      box.disabled = false
      box.focus()
    }
  }
  q('.sendall').onclick = () => {
    if (does.reason()) return draw()
    for (const f of queue.splice(0)) does.upload(f)
    draw()
  }
  function add(files) {
    for (const f of files) if (!queue.some((o) => o.name === f.name && o.size === f.size && o.lastModified === f.lastModified)) queue.push(f)
    draw()
  }
  function draw() {
    const p = does.phone(),
      why = does.reason()
    q('.target strong').textContent = p?.model ?? p?.name ?? 'Your phone'
    q('.target p').textContent = why || 'Ready'
    q('.target').classList.toggle('off', !!why)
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
    const all = q('.sendall')
    all.hidden = !queue.length
    all.disabled = !!why
    all.textContent = `Send ${queue.length} ${queue.length === 1 ? 'file' : 'files'}, ${bytes(queue.reduce((n, f) => n + f.size, 0))}`
  }
  /** One transfer, new or changed: `{ id, name, size, sent, state, direction, again }`. */
  function show(m) {
    let r = rows.get(m.id)
    if (!r) {
      const box = make('div', 'file move')
      box.innerHTML = path(kind(m.name))
      const bar = make('i')
      r = { box, bar, name: make('strong', '', m.name), note: make('small'), act: make('button', 'chip'), speed: meter() }
      box.append(r.name, r.note, r.act, bar)
      rows.set(m.id, r)
      q('.rows').prepend(box)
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
    r.act.textContent = m.state === 'paused' ? 'Try now' : r.over ? 'Clear' : 'Cancel'
    r.act.onclick = () => {
      if (m.state === 'paused') return m.again?.()
      if (!r.over) return does.cancel(m.id)
      const gone = () => (r.box.remove(), rows.delete(m.id), (q('.none').hidden = rows.size > 0))
      const a = reduce || L.speed == 0 ? null : r.box.animate([{ translate: 0 }, { translate: '60px', opacity: 0 }], { duration: 220, easing: 'ease-in' })
      if (a) a.onfinish = gone
      else gone()
    }
    q('.none').hidden = true
    // Whoever is on another page still sees that something is moving.
    const busy = [...rows.values()].some((v) => !v.over)
    $('nav [data-tab=files]')?.classList.toggle('busy', busy)
  }
  draw()
  return { draw, show, add, message, clear }
}
