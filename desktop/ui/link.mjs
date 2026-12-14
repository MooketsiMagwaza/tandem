import { retryQueue, checkpoint } from './transfer.mjs'
import { local } from './socket.mjs'
import { views, icon } from './phone-view.mjs'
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
    if (sim) {
      const data = sim.act({ action, ...args }, update)
      if (action.startsWith('notification_'))
        queueMicrotask(() => {
          if (page === 'notifications' && action === 'notification_action') show()
          home()
        })
      return Promise.resolve(data)
    }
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
  async function mockBytes(path, opts = {}) {
    if (!state.demo || location.hostname !== '127.0.0.1' || window.__TAURI__)
      throw Error('Desktop required')
    const [_, token] = await local()
    const res = await fetch('/v1/' + path, {
      ...opts,
      headers: { ...opts.headers, Authorization: 'Bearer ' + token },
    })
    if (!res.ok) throw Error('Transfer failed')
    return res.arrayBuffer()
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
    if (!window.__TAURI__ && !state.demo) return [img]
    img.loading = 'lazy'
    const load = () =>
      (invoke ? invoke('blob', { hash: blob.hash }) : mockBytes('blob/' + blob.hash))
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
  const { player, dots, calls, chat, avatar, round } = views({
    el,
    button,
    image,
    run,
    request,
    say,
    ago,
  })
  let opened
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
      if (max > 3) {
        const clear = button('Clear all', async () => {
          for (const n of notes.filter((n) => n.dismissable)) {
            if (await run('notification_dismiss', { id: n.id }))
              box.querySelectorAll('.notice').forEach((r) => {
                if (r.dataset.id === String(n.id)) r.remove()
              })
          }
          home()
          if (sim && page === 'notifications') show()
        })
        clear.id = 'clear'
        $('#clear')?.remove()
        if (notes.some((n) => n.dismissable)) box.append(clear)
      }
      const groups = new Map()
      for (const n of notes) {
        if (!groups.has(n.app)) groups.set(n.app, [])
        groups.get(n.app).push(n)
      }
      for (const group of max === 3 ? [notes] : groups.values()) {
        if (max > 3 && group.length > 1)
          box.append(el('small', group[0].app + ' · ' + group.length, 'group'))
        for (const n of group) {
          const row = card(
            ...image(n.app_icon),
            el('small', n.app + ' · ' + ago(n.at)),
            el('h3', n.title),
            el('p', n.text),
          )
          row.dataset.id = n.id
          row.classList.add('notice')
          row.tabIndex = 0
          const detail = el('div', '', 'expanded')
          detail.hidden = opened !== n.id || max === 3
          row.classList.toggle('expandedNote', !detail.hidden)
          const toggle = () => {
            if (max === 3) {
              page = 'notifications'
              opened = n.id
              go('link')
              return
            }
            const from = row.getBoundingClientRect().height
            detail.hidden = !detail.hidden
            opened = detail.hidden ? null : n.id
            row.classList.toggle('expandedNote', !detail.hidden)
            row.setAttribute('aria-expanded', !detail.hidden)
            an(row, [{ height: from + 'px' }, { height: row.offsetHeight + 'px' }], {
              duration: 480,
              easing: 'cubic-bezier(.2,.9,.25,1)',
            })
          }
          row.onclick = (e) => {
            if (!e.target.closest('input,button')) {
              row.dataset.height = row.offsetHeight
              toggle()
            }
          }
          row.onkeydown = (e) => {
            if (e.target === row && ['Enter', ' '].includes(e.key)) {
              e.preventDefault()
              row.click()
            }
          }
          if (n.dismissable) {
            const dismiss = async () => {
              if (await run('notification_dismiss', { id: n.id })) {
                const a = an(row, [{ translate: '0 0' }, { translate: '110% 0', opacity: 0 }])
                const done = () => {
                  row.remove()
                  home()
                }
                if (a) a.onfinish = done
                else done()
              }
            }
            row.append(round('close', 'Dismiss', dismiss))
            let x
            row.onpointerdown = (e) => {
              if (!e.target.closest('button,input')) x = e.clientX
            }
            row.onpointerup = (e) => {
              if (x != null && Math.abs(e.clientX - x) > 86) dismiss()
              x = null
            }
          }
          if (max === 3) {
            row.setAttribute('aria-label', n.title ?? n.app)
          } else {
            if (n.conversation) detail.append(el('strong', n.conversation))
            detail.append(...image(n.large_icon), ...image(n.picture))
            for (const m of n.messages ?? [])
              detail.append(
                el('p', m.sender + ' · ' + m.text + ' · ' + ago(m.at)),
                ...image(m.image),
              )
            if (n.progress && n.progress.max > 0) {
              const p = el('progress', '')
              p.max = n.progress.max
              if (!n.progress.indeterminate && n.progress.value != null) p.value = n.progress.value
              detail.append(p)
            }
            for (const a of n.actions ?? []) {
              const input = el('input', '')
              input.placeholder = 'Reply'

              const actionButton = button(a.label, async () => {
                if (a.reply && !input.value.trim()) return
                if (
                  await run('notification_action', {
                    id: n.id,
                    action_id: a.id,
                    reply: a.reply ? input.value : null,
                  })
                ) {
                  input.value = ''
                  if (a.reply) actionButton.hidden = true
                  say('Action sent')
                }
              })
              if (a.reply) {
                const line = el('div', '', 'replyLine')
                line.append(input, actionButton)
                detail.append(line)
                actionButton.hidden = true
                input.oninput = () => (actionButton.hidden = !input.value.trim())
                input.onkeydown = (e) => {
                  if (e.key === 'Enter' && !e.isComposing) actionButton.click()
                }
              } else detail.append(actionButton)
            }
            if (n.messages?.length || n.picture) {
              const more = el('small', n.messages?.length ? 'Conversation' : 'Photo', 'more')
              more.hidden = !detail.hidden
              row.append(more)
              row.addEventListener('click', () => {
                more.hidden = !detail.hidden
              })
            }
            row.append(detail)
          }
          box.append(row)
        }
      }
    })
  }
  function home() {
    notices($('#alerts'), 3)
  }
  async function show(origin) {
    const id = ++version
    list.onkeydown = null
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
      const action = page === 'messages' ? 'threads' : page === 'calls' ? 'call_log' : 'photos'
      const rows = await request(action, {
        before: null,
        limit: page === 'photos' ? 200 : 50,
      })
      if (id !== version) return
      list.replaceChildren()
      if (!Array.isArray(rows)) throw Error('Phone returned no list')
      if (page === 'messages') {
        if (!thread && innerWidth >= 1050 && rows.length) thread = rows[0]
        await chat(
          list,
          rows,
          thread,
          (t, b) => {
            thread = t
            show(b)
          },
          () => id === version,
        )
        if (innerWidth < 760 && id === version) {
          const screen = $('#link')
          screen.scrollTop += $('#feed').getBoundingClientRect().top - screen.getBoundingClientRect().top
        }
        expand()
        return
      }
      if (page === 'calls' && rows.length) {
        list.append(calls(rows))
        expand()
        return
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
              const start = b.getBoundingClientRect()
              const [pic] = image(data.blob)
              if (!pic) throw Error('Photo unavailable')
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
              const close = round('close', 'Close', () => show())
              list.replaceChildren(
                card(
                  round('save', 'Save', () => exportPhoto(false)),
                  round('copy', 'Copy', () => exportPhoto(true)),
                  close,
                ),
                pic,
              )
              close.focus()
              list.onkeydown = (e) => {
                if (!list.contains(pic)) return
                if (e.key === 'Escape') {
                  e.stopPropagation()
                  show()
                }
                const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
                if (step) grid.children[rows.indexOf(r) + step]?.click()
              }
              const dest = list.getBoundingClientRect()
              const inset = [
                start.top - dest.top,
                dest.right - start.right,
                dest.bottom - start.bottom,
                start.left - dest.left,
              ]
                .map((v) => Math.max(0, v) + 'px')
                .join(' ')
              an(
                list,
                [
                  { clipPath: 'inset(' + inset + ' round 24px)' },
                  { clipPath: 'inset(0 round 0px)' },
                ],
                { duration: 480, easing: 'cubic-bezier(.2,.9,.25,1)' },
              )
            } catch (e) {
              say(e.message)
            }
          }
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
    $('#ringholder').append($('#ring'))
    quick.replaceChildren()
    const incoming = $('#incoming')
    incoming.hidden = !call || call.state === 'ended' || !!reason('calls')
    if (!incoming.hidden) {
      incoming.replaceChildren(
        ...image(call.photo),
        el('strong', call.name ?? '—'),
        el('p', (call.number ?? '—') + ' · Audio stays on your phone'),
      )
      if (call.quiet && (demo || state.demo)) incoming.append(el('small', 'Ringer silenced'))
      for (const op of call.state === 'ringing' ? ['answer', 'decline', 'silence'] : ['hang_up'])
        incoming.append(
          round(
            op === 'answer' ? 'answer' : op === 'silence' ? 'ring' : 'decline',
            op[0].toUpperCase() + op.slice(1).replace('_', ' '),
            () => run('call', { do: op }),
          ),
        )
      const face = avatar(call)
      face.classList.add('halo')
      incoming.prepend(face)
      incoming.querySelectorAll(':scope>img,:scope>canvas').forEach((e) => e.remove())
      incoming.querySelectorAll('button').forEach((b) => b.append(el('span', b.title)))
    }
    if (media && !reason('media')) {
      quick.append(player(media, run))
    }
    if (!reason('volume'))
      for (const stream of ['media', 'ring']) {
        const level = controls['volume_' + stream]
        if (level != null)
          quick.append(
            dots(stream === 'ring' ? 'Ring' : 'Media', level, 100, (level) =>
              run('volume', { stream, level }),
            ),
          )
      }
    if (!reason('dnd')) {
      const b = button('Do not disturb', () => run('dnd', { on: !controls.dnd }))
      b.id = 'do-not-disturb'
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
    $('#ring').hidden = $('#ring').disabled = !demo && (!state.online || !state.phone?.online)
    $('#ring').onclick = async () => {
      if (await run('ring', { on: !ring })) {
        ring = !ring
        refresh()
      }
    }
    const tiles = el('div', '', 'actions')
    for (const [k, b] of [
      ['ring', $('#ring')],
      ['dnd', quick.querySelector('[aria-pressed]')],
      ['clip', $('#send-clip')],
      ['file', [...quick.children].find((e) => e.textContent === 'Send file')],
    ]) {
      if (!b) continue
      if (k === 'ring' && !demo && (!state.online || !state.phone?.online)) continue
      const label =
        k === 'ring'
          ? ring
            ? 'Stop ringing'
            : 'Ring phone'
          : k === 'dnd'
            ? 'Do not disturb'
            : b.textContent
      icon(b, k, label)
      b.append(el('span', label))
      if (k === 'ring') b.setAttribute('aria-pressed', ring)
      tiles.append(b)
    }
    const mix = el('div', '', 'mix')
    mix.append(...quick.querySelectorAll(':scope > .rail'))
    if (mix.children.length) quick.append(mix)
    quick.append(tiles)
    $('#ringholder').hidden = true
    if (
      $('#link').classList.contains('on') &&
      (reason(page) || (page === 'notifications' && !list.contains(document.activeElement)))
    )
      show()
  }
  const waiting = retryQueue()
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
    let active = false
    let stopped = false,
      offered = false
    async function resume() {
      if (active || stopped) return
      active = true
      row.querySelector('small')?.remove()
      for (const control of row.querySelectorAll('button')) control.remove()
      row.append(
        button('Cancel', () => {
          waiting.forget(transfer_id)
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
          if (!demo && !state.online) throw Error('Offline')
          if (demo) await new Promise((r) => setTimeout(r, 250))
          else if (window.__TAURI__)
            await invoke('upload', {
              id: transfer_id,
              start: p.value,
              size: file.size,
              bytes: Array.from(new Uint8Array(await file.slice(p.value, end).arrayBuffer())),
            })
          else
            await mockBytes('file/' + transfer_id, {
              method: 'PUT',
              headers: { 'Content-Range': 'bytes ' + p.value + '-' + (end - 1) + '/' + file.size },
              body: file.slice(p.value, end),
            })
          p.value = end
        }
        if (!stopped) row.replaceChildren(el('strong', file.name + ' · Uploaded'))
      } catch {
        if (stopped) return
        waiting.pause(transfer_id, (offset) => {
          p.value = checkpoint(p.value, offset, file.size)
          retry.remove()
          waiting.forget(transfer_id)
          resume()
        })
        const retry = button('Resume', () => {
          waiting.forget(transfer_id)
          retry.remove()
          resume()
        })
        row.append(retry)
        row.append(el('small', 'Transfer interrupted'))
      } finally {
        active = false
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
  let lastDigest,
    busy = false,
    queued = false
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
  async function sync(automatic) {
    if (busy) {
      queued = automatic
      return
    }
    if (reason('clipboard')) return
    busy = true
    try {
      const payload = demo ? { text: 'A walk at six' } : await invoke('clipboard')
      const digest = await crypto.subtle.digest(
        'SHA-256',
        new TextEncoder().encode(JSON.stringify(payload)),
      )
      const key = Array.from(new Uint8Array(digest)).join('-')
      if (automatic && lastDigest === key) {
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
      if (queued) {
        queued = false
        sync(true)
      }
    }
  }
  if (invoke && !demo)
    window.addEventListener('clipboard-change', () => {
      if (auto.checked && !reason('clipboard')) sync(true)
    })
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
    if (m.type === 'transfer' && m.state === 'active') waiting.retry(m.id, m.sent)
    if (m.type === 'transfer' && ['cancelled', 'done'].includes(m.state)) waiting.forget(m.id)
    if (m.type === 'transfer') return progress(m)
    if (m.type === 'phone' && m.online && !disabled.has('files')) waiting.reconnect()
    if (m.type === 'result') return pending.get(m.req)?.(m)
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
    } else if (
      m.type === 'message' &&
      page === 'messages' &&
      $('#link').classList.contains('on') &&
      thread?.id === m.thread_id
    ) {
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
