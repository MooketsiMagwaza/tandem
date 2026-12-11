import { $, say, flip, an } from './common.mjs'
import { samplePhone } from './sample.mjs'
import { ago } from './store.mjs'
const el = (tag, t, c) => {
  const e = document.createElement(tag)
  e.textContent = t ?? '—'
  e.className = c ?? ''
  return e
}
const button = (t, f) => {
  const b = el('button', t, 'chip')
  b.onclick = f
  return b
}
const card = (...items) => {
  const e = el('div', '', 'sheet')
  e.append(...items)
  return e
}
const features = {
  notifications: 'Notification access shows alerts and replies.',
  messages: 'SMS access shows conversations and sends texts.',
  calls: 'Phone access lets you manage calls.',
  photos: 'Photo access shows recent pictures.',
  clipboard: 'Share copied text and images.',
  files: 'Send files to Downloads.',
  media: 'Notification access enables playback controls.',
  volume: 'Adjust media and ring volume.',
  dnd: 'Policy access controls Do Not Disturb.',
}
export function phoneLink(state, demo, send, go) {
  const sim = demo ? samplePhone() : null,
    pending = new Map(),
    list = $('#list'),
    quick = $('#quick')
  let caps = {},
    call,
    media,
    controls = {},
    page = 'notifications',
    version = 0,
    thread,
    ring = false
  const disabled = new Set(JSON.parse(localStorage.disabled ?? '[]'))
  function reason(k) {
    if (disabled.has(k)) return 'Off in Look'
    if (!demo && (!state.online || !state.phone?.online)) return 'Phone offline'
    return (
      {
        on: '',
        needs_permission: 'Allow on your phone',
        off: 'Off on your phone',
        unsupported: 'Unsupported',
      }[caps[k]] ?? 'Waiting for phone permissions'
    )
  }
  function request(action, args = {}) {
    const req = crypto.randomUUID()
    if (sim) return Promise.resolve(sim.act({ action, ...args }, update))
    return new Promise((resolve, reject) => {
      if (!send('phone_do', { req, action, ...args })) return reject(Error('Phone offline'))
      const timer = setTimeout(() => {
        pending.delete(req)
        reject(Error('Phone timed out'))
      }, 15000)
      pending.set(req, (m) => {
        clearTimeout(timer)
        pending.delete(req)
        m.ok ? resolve(m.data) : reject(Error(m.message ?? 'Request failed'))
      })
    })
  }
  const run = async (action, args) => {
    try {
      await request(action, args)
      return true
    } catch (e) {
      say(e.message)
      return false
    }
  }
  function image(blob) {
    if (!blob) return []
    if (blob.drawing != null && (demo || state.demo)) {
      const c = el('canvas', '')
      c.width = c.height = 600
      const g = c.getContext('2d'),
        i = blob.drawing
      g.fillStyle = ['#ff9574', '#91a8ff', '#ead4a0', '#c8d3ad'][i % 4]
      g.fillRect(0, 0, 600, 600)
      g.fillStyle = '#fff2cb'
      g.beginPath()
      g.arc(130 + ((i * 43) % 340), 165, 85, 0, 7)
      g.fill()
      for (let j = 0; j < 4; j++) {
        g.fillStyle = ['#a45849', '#51354a', '#262335', '#14131f'][j]
        for (let x = 0; x < 600; x++)
          g.fillRect(x, 290 + j * 77 + 60 * Math.sin(x / 110 + i + j), 1, 600)
      }
      return [c]
    }
    const img = el('img', '')
    img.alt = 'Image unavailable'
    if (!window.__TAURI__) return [img]
    img.loading = 'lazy'
    const load = () =>
      window.__TAURI__.core
        .invoke('blob', { hash: blob.hash })
        .then((bytes) => {
          const reader = new FileReader()
          reader.onload = () => (img.src = reader.result)
          reader.readAsDataURL(new Blob([new Uint8Array(bytes)], { type: blob.mime }))
        })
        .catch(() => say('Image unavailable'))
    // A photo page may contain two hundred thumbnails. Defer IPC until each row approaches the viewport.
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          observer.disconnect()
          load()
        }
      },
      { rootMargin: '180px' },
    )
    observer.observe(img)
    return [img]
  }
  function notices(box, max) {
    box.hidden = false
    const notes = [...(sim?.notes ?? state.phone?.notifications ?? [])]
      .sort((a, b) => b.at - a.at)
      .slice(0, max)
    flip(box, () => {
      box.replaceChildren()
      if (reason('notifications') || !notes.length) {
        box.append(el('p', reason('notifications') || 'No notifications'))
        return
      }
      for (const n of notes) {
        const row = card(
          ...image(n.app_icon),
          el('small', n.app + ' · ' + ago(n.at)),
          el('h3', n.title),
          el('p', n.text),
        )
        row.dataset.id = n.id
        if (max === 3) {
          const b = button('Open', () => {
            page = 'notifications'
            go('link')
          })
          row.append(b)
        } else {
          if (n.conversation) row.prepend(el('strong', n.conversation))
          row.append(...image(n.large_icon), ...image(n.picture))
          for (const m of n.messages ?? [])
            row.append(el('p', m.sender + ' · ' + m.text + ' · ' + ago(m.at)), ...image(m.image))
          if (n.progress) {
            const p = el('progress', '')
            p.max = n.progress.max
            if (!n.progress.indeterminate) p.value = n.progress.value
            row.append(p)
          }
          for (const a of n.actions ?? []) {
            const input = el('input', '')
            input.placeholder = 'Reply'
            if (a.reply) row.append(input)
            row.append(
              button(a.label, async () => {
                if (a.reply && !input.value.trim()) return
                if (
                  await run('notification_action', {
                    id: n.id,
                    action_id: a.id,
                    reply: a.reply ? input.value : null,
                  })
                ) {
                  input.value = ''
                  say('Action sent')
                }
              }),
            )
          }
          if (n.dismissable)
            row.append(
              button('Dismiss', async () => {
                if (await run('notification_dismiss', { id: n.id })) {
                  row.remove()
                  home()
                }
              }),
            )
        }
        box.append(row)
      }
    })
  }
  function home() {
    notices($('#alerts'), 3)
  }
  async function show(origin) {
    const id = ++version
    const bounds = origin?.getBoundingClientRect()
    function expand() {
      if (!bounds) return
      const to = list.getBoundingClientRect()
      const clipPath =
        'inset(' +
        [
          bounds.top - to.top,
          to.right - bounds.right,
          to.bottom - bounds.bottom,
          bounds.left - to.left,
        ]
          .map((x) => Math.max(0, x) + 'px')
          .join(' ') +
        ' round 32px)'
      an(list, [{ clipPath }, { clipPath: 'inset(0 round 0px)' }], {
        duration: 480,
        easing: 'cubic-bezier(.2,.9,.25,1)',
      })
    }
    for (const b of $('#switches').children) b.setAttribute('aria-pressed', b.dataset.key === page)
    list.replaceChildren()
    if (reason(page)) {
      list.append(
        card(
          el('strong', reason(page)),
          el('p', features[page]),
          button('Settings', () => go('look')),
        ),
      )
      return
    }
    if (page === 'notifications') {
      notices(list, 200)
      return expand()
    }

    list.textContent = 'Loading…'
    try {
      const action =
        page === 'messages'
          ? thread
            ? 'messages'
            : 'threads'
          : page === 'calls'
            ? 'call_log'
            : 'photos'
      const rows =
        thread && !thread.id
          ? []
          : await request(action, {
              before: null,
              limit: page === 'photos' ? 200 : 50,
              ...(thread ? { thread_id: thread.id } : {}),
            })
      if (id !== version) return
      list.replaceChildren()
      if (!Array.isArray(rows)) throw Error('Phone returned no list')
      if (page === 'calls') list.append(el('p', 'Audio stays on your phone.'))
      if (page === 'messages' && !thread) {
        const address = el('input', '')
        address.type = 'tel'
        address.placeholder = 'Phone number'
        list.append(
          address,
          button('New message', () => {
            if (!address.value.trim()) return say('Enter a number')
            thread = { address: address.value.trim() }
            show()
          }),
        )
      }
      if (thread) {
        const input = el('textarea', '')
        input.placeholder = 'Write a message'
        list.append(
          button('Back', () => {
            thread = null
            show()
          }),
          el('h2', thread.name ?? thread.address),
          input,
          button('Send', async () => {
            if (
              input.value.trim() &&
              (await run('send_message', { address: thread.address, text: input.value }))
            ) {
              if (!thread?.id) thread = null
              show()
            } else say('Send failed')
          }),
        )
      }
      queueMicrotask(expand)
      if (!rows.length) list.append(card(el('p', 'No ' + page + ' yet')))
      const grid = el('div', '', 'gallery')
      if (page === 'photos') list.append(grid)
      for (const r of rows) {
        if (page === 'photos') {
          const b = el('button', '')
          b.setAttribute('aria-label', 'Open photo')
          b.append(...image(r.thumb))
          grid.append(b)
          b.onclick = async () => {
            try {
              const data = await request('photo', { id: r.id })
              if (id !== version) return
              const [pic] = image(data.blob)
              pic.draggable = true
              pic.ondragstart = (e) => {
                if (!pic.src && pic.tagName !== 'CANVAS') return e.preventDefault()
                e.dataTransfer.setData(
                  'DownloadURL',
                  'image/png:Tandem.png:' + (pic.src ?? pic.toDataURL()),
                )
              }
              list.replaceChildren(
                button('Back', () => show()),
                pic,
              )
              const canvas = () => {
                if (pic.tagName === 'CANVAS') return pic
                const c = el('canvas', '')
                c.width = pic.naturalWidth
                c.height = pic.naturalHeight
                c.getContext('2d').drawImage(pic, 0, 0)
                return c
              }
              async function exportPhoto(copy) {
                try {
                  if (pic.decode) await pic.decode()
                  const c = canvas()
                  if (!c.width || !c.height) throw Error('Photo unavailable')
                  if (invoke) {
                    say(await invoke('export_png', { png: c.toDataURL().split(',')[1], copy }))
                  } else if (copy) {
                    const blob = await new Promise((r) => c.toBlob(r))
                    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
                    say('Copied')
                  } else {
                    const a = el('a', '')
                    a.download = 'Tandem.png'
                    a.href = c.toDataURL()
                    a.click()
                  }
                } catch {
                  say(copy ? 'Copy unavailable' : 'Save unavailable')
                }
              }
              list.append(
                button('Save', () => exportPhoto(false)),
                button('Copy', () => exportPhoto(true)),
              )
              an(list, [
                { opacity: 0, scale: 0.8 },
                { opacity: 1, scale: 1 },
              ])
            } catch (e) {
              say(e.message)
            }
          }
        } else if (thread)
          list.append(card(el('p', r.text), el('small', r.status + ' · ' + ago(r.at))))
        else {
          const b = el('button', '', 'sheet')
          b.dataset.id = r.id ?? r.at
          b.append(
            ...image(r.photo),
            el('strong', r.name ?? r.address ?? r.number),
            el('small', ago(r.at)),
            el('p', r.snippet ?? r.kind + ' · ' + r.number),
          )
          b.onclick = () => {
            if (page === 'calls') run('dial', { number: r.number })
            else {
              thread = r
              show(b)
            }
          }
          list.append(b)
        }
      }
    } catch (e) {
      if (id === version) list.textContent = e.message
    }
  }
  for (const k of Object.keys(features)) {
    if ($('#switches').children.length < 4) {
      const b = button(k[0].toUpperCase() + k.slice(1), () => {
        thread = null
        page = k
        show(b)
      })
      b.dataset.key = k
      $('#switches').append(b)
    }
    const check = el('input', '')
    check.type = 'checkbox'
    check.checked = !disabled.has(k)
    check.onchange = () => {
      if (check.checked) disabled.delete(k)
      else disabled.add(k)
      localStorage.disabled = JSON.stringify([...disabled])
      refresh()
    }
    const label = el('label', '', 'device')
    label.append(el('span', features[k]), check)
    $('#features').append(label)
  }
  function refresh() {
    for (const [i, k] of Object.keys(features).entries()) {
      const span = $('#features').children[i].firstChild
      span.textContent = features[k] + (reason(k) ? ' · ' + reason(k) : '')
    }
    home()
    quick.replaceChildren()
    const incoming = $('#incoming')
    incoming.hidden = !call || call.state === 'ended' || !!reason('calls')
    if (!incoming.hidden) {
      incoming.replaceChildren(
        ...image(call.photo),
        el('strong', call.name ?? '—'),
        el('p', call.number + ' · Audio stays on your phone'),
      )
      if (call.quiet && (demo || state.demo)) incoming.append(el('small', 'Ringer silenced'))
      for (const op of call.state === 'ringing' ? ['answer', 'decline', 'silence'] : ['hang_up'])
        incoming.append(button(op.replace('_', ' '), () => run('call', { do: op })))
    }
    if (media && !reason('media')) {
      const m = card(...image(media.art), el('strong', media.title), el('p', media.artist))
      for (const op of ['previous', media.playing ? 'pause' : 'play', 'next'])
        m.append(button(op, () => run('media', { do: op })))
      if (media.duration_ms && media.position_ms != null)
        m.append(
          slider('Position', media.position_ms, media.duration_ms, (position_ms) =>
            run('media', { do: 'seek', position_ms }),
          ),
        )
      quick.append(m)
    }
    if (!reason('volume'))
      for (const stream of ['media', 'ring']) {
        const level = controls['volume_' + stream]
        if (level != null)
          quick.append(
            slider(stream === 'ring' ? 'Ring' : 'Media', level, 100, (level) =>
              run('volume', { stream, level }),
            ),
          )
      }
    if (!reason('dnd')) {
      const b = button('Do not disturb', () => run('dnd', { on: !controls.dnd }))
      b.setAttribute('aria-pressed', controls.dnd)
      quick.append(b)
    }
    if (!reason('clipboard')) {
      const clip = button('Send clipboard', () => sync(false))
      clip.id = 'send-clip'
      quick.append(clip)
    }
    if (!reason('files')) {
      const input = el('input', '')
      input.type = 'file'
      input.onchange = () => upload(input.files[0])
      quick.append(button('Send file', () => input.click()))
    }
    $('#ring').hidden = $('#ring').disabled = $('#ring').closest('.chips').hidden = false
    $('#ring').onclick = async () => {
      if (await run('ring', { on: !ring })) {
        ring = !ring
        $('#ring').textContent = ring ? 'Stop ringing' : 'Ring phone'
      }
    }
    if (
      $('#link').classList.contains('on') &&
      (reason(page) || (page === 'notifications' && !list.contains(document.activeElement)))
    )
      show()
  }
  function slider(name, value, max, change) {
    const label = el('label', name),
      input = el('input', '')
    input.type = 'range'
    input.max = max
    input.value = value
    input.onchange = () => change(+input.value)
    label.append(input)
    return label
  }
  async function upload(file) {
    if (file && (!file.size || file.size > 4294967296))
      return say('Choose a nonempty file up to 4 GiB')
    if (!file || reason('files')) return say(reason('files') || 'Choose a file')
    go('link')
    const transfer_id = crypto.randomUUID(),
      p = el('progress', ''),
      row = card(el('strong', file.name), p)
    $('#transfers').append(row)
    p.max = file.size
    let stopped = false,
      offered = false
    async function resume() {
      row.querySelector('button')?.remove()
      row.append(
        button('Cancel', () => {
          stopped = true
          send('transfer_cancel', { id: transfer_id })
          row.remove()
        }),
      )
      try {
        if (
          !offered &&
          !(await run('offer_file', {
            transfer_id,
            name: file.name,
            size: file.size,
            mime: file.type,
          }))
        )
          return row.remove()
        offered = true
        while (p.value < file.size && !stopped) {
          const end = Math.min(file.size, p.value + 1048576)
          if (demo) await new Promise((r) => setTimeout(r, 250))
          else
            await window.__TAURI__.core.invoke('upload', {
              id: transfer_id,
              start: p.value,
              size: file.size,
              bytes: Array.from(new Uint8Array(await file.slice(p.value, end).arrayBuffer())),
            })
          p.value = end
        }
        if (!stopped) row.replaceChildren(el('strong', file.name + ' · Uploaded'))
      } catch {
        if (stopped) return
        const retry = button('Resume', () => {
          retry.remove()
          resume()
        })
        row.append(retry)
      }
    }
    resume()
  }
  window.ondragover = (e) => e.preventDefault()
  window.ondrop = (e) => {
    e.preventDefault()
    for (const f of e.dataTransfer.files) upload(f)
  }
  document.addEventListener('page', (e) => {
    if (e.detail === 'link') {
      refresh()
      if (page !== 'notifications' || !list.children.length) show()
    } else version++
  })
  document.addEventListener('alerts', home)

  const invoke = window.__TAURI__?.core.invoke
  let hidden = false,
    lastDigest,
    busy = false,
    previous,
    disconnectTimer
  const sent = new Set()
  window.addEventListener('background', () => {
    hidden = true
  })
  window.addEventListener('foreground', () => {
    hidden = false
  })
  function option(name, label, initial = false) {
    const input = el('input', '')
    input.type = 'checkbox'
    input.checked = localStorage[name] == null ? initial : localStorage[name] === 'true'
    input.onchange = () => {
      localStorage[name] = input.checked
    }
    const line = el('label', '', 'device')
    line.append(el('span', label), input)
    $('#features').append(line)
    return input
  }
  const auto = option('autoClip', 'Send clipboard on copy')
  const pop = option('popups', 'Desktop notifications', true)
  const low = option('lowAlert', 'Phone at 20%', true)
  const full = option('fullAlert', 'Phone fully charged', true)
  const lost = option('lostAlert', 'Phone offline for 10 minutes')
  async function sync(automatic) {
    if (busy || reason('clipboard')) return
    busy = true
    try {
      const payload = demo ? { text: 'A walk at six' } : await invoke('clipboard')
      const digest = await crypto.subtle.digest(
        'SHA-256',
        new TextEncoder().encode(JSON.stringify(payload)),
      )
      const key = Array.from(new Uint8Array(digest)).join('-')
      if (automatic && (!lastDigest || lastDigest === key)) {
        lastDigest = key
        return
      }
      if (automatic && (!auto.checked || reason('clipboard'))) return
      lastDigest = key
      await request('clipboard', payload)
      if (!automatic) say('Clipboard sent')
    } catch (e) {
      if (!automatic) say(typeof e === 'string' ? e : 'Clipboard unavailable')
    } finally {
      busy = false
    }
  }
  if (invoke && !demo)
    setInterval(() => {
      if (auto.checked && !reason('clipboard')) sync(true)
      else lastDigest = null
    }, 1400)
  function notify(app, title, body = '', silent = false) {
    if (!invoke || demo || state.demo) return say(title)
    invoke('popup', { app, title, body, silent }).catch(() =>
      say('Desktop notifications unavailable'),
    )
  }
  function status() {
    const phone = state.phone
    const battery = phone?.phone?.battery
    const label = phone?.online
      ? 'Phone · ' +
        (battery?.level == null ? '—' : battery.level + '%') +
        (battery?.charging ? ' · Charging' : '') +
        ' · ' +
        (phone.phone?.network ?? '—')
      : 'Phone offline'
    if (invoke && !demo) invoke('status', { label }).catch(() => say('Tray unavailable'))
    if (phone?.online) {
      clearTimeout(disconnectTimer)
      disconnectTimer = null
      if (previous != null && battery?.level != null) {
        if (low.checked && previous > 20 && battery.level <= 20)
          notify('Tandem', 'Phone battery low')
        if (full.checked && previous < 100 && battery.level === 100)
          notify('Tandem', 'Phone fully charged')
      }
      previous = battery?.level
    } else if (previous != null && !disconnectTimer) {
      disconnectTimer = setTimeout(() => {
        if (lost.checked && !state.phone?.online) notify('Tandem', 'Phone disconnected')
      }, 600000)
    }
    const current = new Set()
    for (const n of phone?.notifications ?? []) {
      const key = JSON.stringify(n)
      current.add(key)
      if (hidden && pop.checked && !reason('notifications') && !sent.has(key))
        notify(
          n.app ?? '—',
          (phone.phone?.model ?? '—') + ' · ' + (n.title ?? '—'),
          n.text ?? '',
          !!n.silent,
        )
    }
    sent.clear()
    for (const key of current) sent.add(key)
  }
  const transfers = new Map()
  function progress(m) {
    if (reason('files') || !m.id) return
    if (!transfers.has(m.id)) {
      const p = el('progress', '')
      const status = el('small', '')
      const cancel = button('Cancel', () => send('transfer_cancel', { id: m.id }))
      const row = card(el('strong', m.name), p, status, cancel)
      $('#transfers').append(row)
      transfers.set(m.id, { row, p, status, cancel })
    }
    const { row, p, status, cancel } = transfers.get(m.id)
    if (m.size > 0 && m.sent != null) {
      p.max = m.size
      p.value = m.sent
    }
    status.textContent = m.state
    if (['done', 'failed', 'cancelled'].includes(m.state)) {
      cancel.remove()
      transfers.delete(m.id)
      row.append(button('Close', () => row.remove()))
    }
  }
  function update(m) {
    if (m.type === 'transfer') return progress(m)
    if (['offline', 'phone'].includes(m.type)) status()
    if (m.type === 'result') return pending.get(m.req)?.(m)
    if (m.type === 'call' && m.call?.state === 'ringing' && hidden && !reason('calls'))
      notify('Tandem', 'Incoming call', m.call.name ?? m.call.number ?? '—')
    if (m.type === 'phone' && !m.online) {
      thread = media = call = null
      controls = {}
      list.replaceChildren()
      version++
    }
    if (m.type === 'capabilities') caps = m.features
    else if (m.type === 'call') call = m.call
    else if (m.type === 'media' && m.source === 'phone') media = m.media
    else if (m.type === 'controls' && m.source === 'phone') controls = m
    else if (m.type === 'offline') {
      caps = {}
      media = call = thread = null
      controls = {}
      list.replaceChildren()
      version++
      for (const [req, finish] of pending) finish({ message: 'Offline' })
    } else if (m.type === 'message' && thread?.id === m.thread_id) {
      const draft = list.querySelector('textarea')?.value
      return show().then(() => {
        if (draft && list.querySelector('textarea')) list.querySelector('textarea').value = draft
      })
    } else if (m.type !== 'phone') return
    refresh()
  }
  if (sim) sim.events.slice(0, 3).forEach(update)
  return update
}
