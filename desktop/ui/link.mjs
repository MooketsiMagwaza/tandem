import { retryQueue, checkpoint } from './transfer.mjs'
import { local } from './socket.mjs'
import { views, icon } from './phone-view.mjs'
import { filesPage } from './files.mjs'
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
const words = (name, about) => {
  const e = el('div', '')
  e.append(el('strong', name), el('small', about))
  return e
}
const features = {
  notifications: ['Notifications', 'Alerts and replies'],
  messages: ['SMS', 'Read and send SMS'],
  calls: ['Calls', 'Answer or decline'],
  photos: ['Photos', 'Recent pictures'],
  clipboard: ['Clipboard', 'Copied text and images'],
  files: ['Messages and files', 'Files go to Downloads'],
  media: ['Media', 'What’s playing'],
  volume: ['Volume', 'Media and ringer'],
  dnd: ['Do not disturb', 'Turn it on or off'],
}
export function phoneLink(state, demo, send, go) {
  const invoke = window.__TAURI__?.core.invoke
  const sim = demo ? samplePhone() : null,
    pending = new Map(),
    list = $('#list'),
    quick = $('#quick'),
    pcbox = $('#pcplay'),
    /** Pictures already fetched, so drawing something again does not make them blink. */
    pictures = new Map()
  let caps = {},
    // Which phone the page shows. A request names it, so it cannot reach another.
    phone = null,
    pcMedia,
    pcDrawn,
    shape,
    call,
    media,
    controls = {},
    page = 'notifications',
    version = 0,
    thread,
    ring = false
  const disabled = new Set(JSON.parse(localStorage.disabled ?? '[]'))
  const phoneNames = { messages: 'Text messages', files: 'Files' }
  function explain(k) {
    const name = phoneNames[k] ?? features[k][0]
    if (disabled.has(k)) return 'On this PC, open Look → Phone and enable ' + features[k][0] + '.'
    if (!demo && !state.online) return 'Start the Tandem service on this PC, then reconnect.'
    if (!demo && !state.phone?.online)
      return state.devices?.some(d => d.kind === 'phone')
        ? 'Open Tandem on the paired phone and check Tailscale on both devices.'
        : 'Pair a phone under Look → Phone. Messages-only devices use Connect → Devices.'
    const path = 'On Android, open Tandem → Look → What this phone shares → ' + name + '.'
    if (caps[k] === 'unsupported') return 'This phone does not support ' + name + '.'
    if (caps[k] === 'off') return path + ' Turn sharing on there.'
    if (caps[k] === 'needs_permission') {
      const permission = {
        messages: 'SMS',
        calls: 'Phone and Call logs',
        photos: 'Photos and videos',
      }[k]
      return path + (permission
        ? ' Tap Allow. If Android no longer asks, open App info → Permissions → ' + permission + '.'
        : ' Tap Allow and grant Tandem notification access.')
    }
    return 'Waiting for the phone to report access. Open Tandem on the phone or reconnect it.'
  }
  function reason(k) {
    if (disabled.has(k)) return 'Off in Look'
    if (!demo && !state.online) return 'Service offline'
    if (!demo && !state.phone?.online)
      return state.devices?.some(d => d.kind === 'phone') ? 'Phone offline' : 'Full phone pairing needed'
    return (
      {
        on: '',
        needs_permission: 'Permission needed on Android',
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
    const requestedPhone = phone
    const feature = {
      threads: 'messages', messages: 'messages', send_message: 'messages',
      call_log: 'calls', call: 'calls', dial: 'calls',
      photos: 'photos', photo: 'photos', notification_action: 'notifications',
      notification_dismiss: 'notifications', chat_text: 'files', offer_file: 'files',
    }[action] ?? action
    return new Promise((resolve, reject) => {
      if (!send('phone_do', { req, action, ...(phone && { device_id: phone }), ...args })) return reject(Error('Phone offline'))
      const timer = setTimeout(() => {
        pending.delete(req)
        reject(Error('Phone timed out'))
      }, 15000)
      pending.set(req, (m) => {
        clearTimeout(timer)
        pending.delete(req)
        if (!m.ok && m.code === 'needs_permission' && requestedPhone === phone && features[feature] && !reason(feature)) {
          caps = { ...caps, [feature]: 'needs_permission' }
          refresh()
          reject(Error(reason(feature)))
        } else m.ok ? resolve(m.data) : reject(Error(m.message ?? 'Request failed'))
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
    if (pictures.has(blob.hash)) {
      img.src = pictures.get(blob.hash)
      return [img]
    }
    const load = () =>
      (invoke ? invoke('blob', { hash: blob.hash }) : mockBytes('blob/' + blob.hash))
        .then((bytes) => {
          const reader = new FileReader()
          reader.onload = () => {
            img.src = reader.result
            pictures.set(blob.hash, reader.result)
            if (pictures.size > 300) pictures.delete(pictures.keys().next().value)
          }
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
  const drawn = new WeakMap()
  function notices(box, max) {
    box.hidden = false
    const notes = [...(sim?.notes ?? state.phone?.notifications ?? [])]
      .sort((a, b) => b.at - a.at)
      .slice(0, max)
    const canDismiss = demo || caps.dismiss === 'on'
    const now = JSON.stringify([notes, opened, canDismiss, reason('notifications'), max, Math.floor(Date.now() / 60000)])
    if (drawn.get(box) === now && box.children.length) return
    drawn.set(box, now)
    flip(box, () => {
      box.replaceChildren()
      if (reason('notifications') || !notes.length) {
        box.append(el('p', reason('notifications') || 'No notifications'))
        return
      }
      if (max > 3 && !canDismiss)
        box.append(el('p', 'Notifications stay on the phone. To clear them here, enable dismissal in Tandem → Look on Android.'))
      if (max > 3 && canDismiss) {
        const target = phone
        const clear = button('Clear on phone', async () => {
          if (clear.textContent !== 'Confirm clear') {
            clear.textContent = 'Confirm clear'
            return
          }
          for (const n of notes.filter((n) => n.dismissable)) {
            if (phone !== target || (!demo && caps.dismiss !== 'on')) break
            if (await run('notification_dismiss', { id: n.id, explicit: true }))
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
          if (canDismiss && n.dismissable) {
            const target = phone
            const dismiss = async () => {
              if (phone !== target || (!demo && caps.dismiss !== 'on')) return
              if (await run('notification_dismiss', { id: n.id, explicit: true })) {
                const a = an(row, [{ translate: '0 0' }, { translate: '110% 0', opacity: 0 }])
                const done = () => {
                  row.remove()
                  home()
                }
                if (a) a.onfinish = done
                else done()
              }
            }
            row.append(round('close', 'Dismiss on phone', dismiss))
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
    for (const b of $('#channels').children) b.setAttribute('aria-pressed', b.dataset.key === page)
    document.dispatchEvent(new CustomEvent('part', { detail: page }))
    // Coming back to a page keeps what it showed until the new rows are here.
    const again = list.dataset.page === page && !list.dataset.access && list.children.length > 0 &&
      (page !== 'photos' || list.dataset.selection === (caps.photos_selected ?? ''))
    if (!again) list.replaceChildren()
    list.dataset.page = page
    const blocked = reason(page)
    list.dataset.access = blocked
    list.dataset.selection = caps.photos_selected ?? ''
    if (blocked) {
      thread = null
      drawn.delete(list)
      list.replaceChildren(
        card(
          el('strong', features[page][0] + ' · ' + blocked),
          el('p', explain(page)),
          button('Phone settings on this PC', () => {
            go('look')
            document.dispatchEvent(new CustomEvent('part', { detail: 'phone' }))
          }),
        ),
      )
      list.firstElementChild.classList.add('access-note')
      list.firstElementChild.setAttribute('role', 'status')
      $('#feed').scrollTop = 0
      return
    }
    if (page === 'notifications') {
      notices(list, 200)
      return expand()
    }

    if (!again) list.textContent = 'Loading…'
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
        if (thread && innerWidth < 760 && id === version) {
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
      if (page === 'photos' && caps.photos_selected === 'on')
        list.append(card(el('strong', 'Selected photos only'), el('p',
          'To change the selection, open Android Settings → Apps → Tandem → Permissions → Photos and videos.')))
      else if (!rows.length) list.append(card(el('p', 'No ' + page + ' yet')))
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
              list.dataset.page = 'photo'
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
    if ($('#channels').children.length < 4) {
      const b = button(features[k][0], () => {
        thread = null
        page = k
        if (!$('#link').classList.contains('on')) go('link')
        else show(b)
      })
      b.dataset.key = k
      $('#channels').append(b)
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
    label.append(words(...features[k]), check)
    $('#features').append(label)
  }
  for (const [key, label] of [['files', 'Messages'], ['network', 'Devices']]) {
    const b = button(label, () => go(key))
    b.dataset.tab = b.dataset.key = key
    $('#channels').append(b)
  }
  function refresh(opening = false) {
    for (const [i, k] of Object.keys(features).entries()) {
      const why = reason(k)
      const detail = $('#features').children[i].querySelector('small')
      detail.textContent = why || (k === 'photos' && caps.photos_selected === 'on' ? 'Selected photos only' : features[k][1])
      detail.title = why ? explain(k) : ''
      const channel = $('#channels [data-key=' + k + ']')
      if (channel) {
        channel.toggleAttribute('data-blocked', !!why && !demo && !!state.phone?.online && (disabled.has(k) || !!caps[k]))
        channel.title = why ? why + '. ' + explain(k) : ''
        channel.setAttribute('aria-label', channel.textContent + (why ? ', ' + why : ''))
      }
    }
    home()
    page2.draw()
    // A permission may arrive after the tab opened, or disappear mid-request.
    // Repaint only on scope changes so ordinary phone updates preserve drafts.
    const visible = !opening && $('#link').classList.contains('on') && list.dataset.page === page
    const changed = visible && (list.dataset.access !== reason(page) ||
      (page === 'photos' && list.dataset.selection !== (caps.photos_selected ?? '')))
    if (changed) show()
    else if (visible && page === 'notifications' && !reason(page) && !list.contains(document.activeElement)) notices(list, 200)
    if (pcbox) {
      pcbox.hidden = !pcMedia
      const now = JSON.stringify([pcMedia && [pcMedia.title, pcMedia.artist, pcMedia.playing, pcMedia.art?.hash, pcMedia.playing ? Math.round((pcMedia.at - pcMedia.position_ms) / 3000) : pcMedia.position_ms], state.online])
      if (pcMedia && now !== pcDrawn && !pcbox.querySelector('input:active')) {
        pcbox.replaceChildren(player(pcMedia, laptop))
        pcDrawn = now
      }
    }
    // Volume, music and battery arrive all the time. Only a real change is worth new elements.
    // A song that simply plays on is no change; one that was moved starts at another moment.
    const song = (m) => m && [m.app, m.title, m.artist, m.playing, m.art?.hash, m.duration_ms, m.playing ? Math.round((m.at - m.position_ms) / 3000) : m.position_ms]
    const next = JSON.stringify([call, song(media), { ...controls, at: 0 }, ring, demo, state.online, state.phone?.online, state.demo, caps, [...disabled]])
    if (next === shape && quick.children.length) return
    // Never take a slider away from under the pointer. The next update catches up.
    if (quick.querySelector('input:active')) return
    shape = next
    const scrollers = [$('#link'), $('#home'), $('#dock'), $('#panels'), $('#mobile')].filter(Boolean).map((e) => [e, e.scrollTop])
    queueMicrotask(() => scrollers.forEach(([e, y]) => e.scrollTop !== y && (e.scrollTop = y)))
    $('#ringholder').append($('#ring'))
    quick.replaceChildren()
    const incoming = $('#incoming')
    incoming.hidden = !call || call.state === 'ended' || !!reason('calls')
    if (!incoming.hidden) {
      incoming.replaceChildren(
        ...image(call.photo),
        el('strong', call.name ?? 'Unknown caller'),
        el('p', (call.number ?? 'No number') + ' · Audio stays on your phone'),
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
    ]) {
      if (!b) continue
      if (k === 'ring' && !demo && (!state.online || !state.phone?.online)) continue
      const label =
        k === 'ring'
          ? ring
            ? 'Stop ringing'
            : 'Ring phone'
          : 'Do not disturb'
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
  }
  const waiting = retryQueue()
  /** Presses a button of whatever this laptop plays. */
  const laptop = (action, args) => send('laptop_do', { req: crypto.randomUUID(), action, ...args })
  const page2 = filesPage({
    reason: () => reason('files'),
    explain: () => explain('files'),
    phone: () => state.phone?.phone ?? (sim ? { model: 'Demo phone' } : null),
    upload,
    cancel(id) {
      stops.get(id)?.()
      waiting.forget(id)
      send('transfer_cancel', { id })
      board({ id, state: 'cancelled' })
    },
    text: async (text) => {
      const peer = phone
      const ok = await run('chat_text', { text })
      if (ok && peer === phone && (demo || state.phone?.online)) page2.message(text, true)
      return ok
    },
    clipboard: () => sync(),
    open: () => (invoke ? invoke('open_folder').catch((e) => say(String(e))) : say('Files land in Downloads/Tandem')),
  })
  const stops = new Map(),
    /** What is known about each transfer. Files on their way out of this window are followed here, not by the service. */
    known = new Map()
  function board(m) {
    const now = { ...known.get(m.id), ...m }
    known.set(m.id, now)
    if (now.name && (!now.device_id || !phone || now.device_id === phone)) page2.show(now)
  }
  async function upload(file) {
    if (file.size > 4294967296) return say(file.name + ' is larger than 4 GB')
    if (reason('files')) return say(reason('files'))
    const id = crypto.randomUUID()
    let at = 0,
      active = false,
      stopped = false,
      offered = false,
      receipt = false
    stops.set(id, () => (stopped = true))
    board({ id, device_id: phone, name: file.name, size: file.size, sent: 0, state: 'active', direction: 'outgoing', local: true })
    async function resume() {
      if (active || stopped) return
      active = true
      waiting.forget(id)
      try {
        if (!offered) {
          const answer = await request('offer_file', { transfer_id: id, name: file.name, size: file.size, mime: file.type })
          receipt = answer?.receipt === true
          offered = true
        }
        while (at < file.size && !stopped) {
          const end = Math.min(file.size, at + 1048576)
          let told
          if (!demo && !state.online) throw Error('Offline')
          if (demo) await new Promise((r) => setTimeout(r, 90))
          else if (invoke)
            told = await invoke('upload', {
              id,
              start: at,
              size: file.size,
              bytes: Array.from(new Uint8Array(await file.slice(at, end).arrayBuffer())),
            })
          else
            told = await mockBytes('file/' + id, {
              method: 'PUT',
              headers: { 'Content-Range': 'bytes ' + at + '-' + (end - 1) + '/' + file.size },
              body: file.slice(at, end),
            })
          // When an answer got lost on the way, the service knows better how much it has.
          at = Number.isSafeInteger(told) ? checkpoint(at, told, file.size) : end
          if (!stopped && !['done', 'failed'].includes(known.get(id)?.state)) board({ id, sent: at, state: 'active' })
        }
        // The service has all of it. From here its own messages say how far the phone is. An early phone app says nothing about an empty file.
        if (!stopped && !['done', 'failed'].includes(known.get(id)?.state)) board({ id, state: demo || (!file.size && !receipt) ? 'done' : 'waiting', local: false })
      } catch (e) {
        if (stopped) return
        if (!offered) return board({ id, state: 'failed', local: false })
        const again = (offset) => {
          at = checkpoint(at, offset, file.size)
          resume()
        }
        waiting.pause(id, again)
        board({ id, state: 'paused', again })
      } finally {
        active = false
      }
    }
    resume()
  }
  // Holding a file over the window says that it can be let go anywhere.
  let away
  const over = (on) => $('#phone').classList.toggle('over', on)
  window.ondragover = (e) => {
    e.preventDefault()
    if (!e.dataTransfer?.types.includes('Files')) return
    over(true)
    clearTimeout(away)
    away = setTimeout(over, 250, false)
  }
  window.ondrop = (e) => {
    e.preventDefault()
    over(false)
    // A folder looks like an empty file here, and empty files are fine to send.
    const entries = [...e.dataTransfer.items].filter((i) => i.kind === 'file').map((i) => i.webkitGetAsEntry?.()),
      files = [...e.dataTransfer.files].filter((_, i) => !entries[i]?.isDirectory)
    if (files.length < e.dataTransfer.files.length) say('To send a folder, press + and choose Folder')
    if (!files.length) return
    page2.add(files)
    go('files')
  }
  document.addEventListener('page', (e) => {
    if (['link', 'files', 'network'].includes(e.detail)) {
      const root = $('#' + e.detail)
      root.prepend($('#channels'))
      root.scrollTop = 0
      for (const b of $('#channels').children)
        b.setAttribute('aria-pressed', b.dataset.key === (e.detail === 'link' ? page : e.detail))
    }
    if (e.detail === 'link') {
      refresh(true)
      show()
    } else version++
  })
  document.addEventListener('alerts', home)

  // The service does the copying, so it works with this window closed, and there is one setting for it.
  const auto = el('input', '')
  auto.type = 'checkbox'
  const line = el('label', '', 'device')
  line.append(words('Send what I copy', 'Straight to the phone, without asking'), auto)
  $('#features').append(line)
  auto.disabled = !demo
  auto.onchange = () => {
    if (demo) return
    // It shows as on only once the service says so.
    const want = auto.checked
    auto.checked = !want
    if (!send('set_clipboard', { auto: want })) say('Tandem’s service isn’t running')
  }
  async function sync() {
    if (reason('clipboard')) return say(reason('clipboard'))
    // Reading the clipboard takes a moment. If another phone takes over meanwhile, this was not meant for it.
    const whose = phone
    try {
      const copied = demo ? { text: 'A walk at six' } : await invoke('clipboard')
      await request('clipboard', { ...copied, ...(whose && { device_id: whose }) })
      say('Clipboard sent')
    } catch (e) {
      say(typeof e === 'string' ? e : 'Clipboard unavailable')
    }
  }
  /** A phone's name, but only when there is more than one it could be. */
  function named(id) {
    const phones = (state.devices ?? []).filter((d) => d.kind === 'phone')
    return phones.length > 1 ? phones.find((d) => d.id === id)?.name : undefined
  }
  function progress(m) {
    // While this window is still sending, only the end of it is news. A small file can be saved before the last answer is in.
    const over = ['done', 'failed'].includes(m.state)
    if (reason('files') || !m.id || (known.get(m.id)?.local && !over)) return
    board({ id: m.id, device_id: m.device_id, local: false, name: m.name, size: m.size, sent: m.sent, state: m.state, direction: m.direction, saved: m.saved, code: m.code, phone: named(m.device_id) })
  }
  function update(m) {
    if (m.type === 'chat_text') {
      const ok = m.device_id === phone && !reason('files') && typeof m.text === 'string'
      if (ok) page2.message(m.text, false)
      send('result', { req: m.req, ok, ...(!ok && { code: 'offline' }) })
      return
    }
    if (m.type === 'clipboard') {
      // The switch used to be kept here. Whoever had turned it on keeps it.
      if (localStorage.autoClip === 'true' && !m.auto) send('set_clipboard', { auto: true })
      localStorage.removeItem('autoClip')
      auto.checked = m.auto === true
      auto.disabled = false
      return
    }
    if (m.type === 'offline') auto.disabled = true
    if (m.type === 'transfer' && m.state === 'active') waiting.retry(m.id, m.sent)
    if (m.type === 'transfer' && ['cancelled', 'done'].includes(m.state)) waiting.forget(m.id)
    if (m.type === 'transfer') return progress(m)
    if (m.type === 'phone' && m.online && !disabled.has('files')) waiting.reconnect()
    if (m.type === 'result') return pending.get(m.req)?.(m)
    // Said by a phone that is no longer the one on screen.
    if (phone && m.device_id && m.device_id !== phone && ['capabilities', 'media', 'call', 'controls', 'message'].includes(m.type)) return
    // Another phone took over: what is on screen was said by the one before.
    const other = m.type === 'phone' && m.device_id && phone && m.device_id !== phone
    if (m.type === 'phone' && m.device_id) phone = m.device_id
    if (other || m.type === 'offline' || (m.type === 'phone' && !m.online)) page2.clear(other)
    if (other || m.type === 'offline' || (m.type === 'phone' && !m.online)) {
      caps = {}
      pictures.clear()
    }
    if (m.type === 'phone' && (!m.online || other)) {
      delete list.dataset.access
      thread = media = call = null
      controls = {}
      list.replaceChildren()
      version++
    }
    if (m.type === 'capabilities') {
      caps = m.features ?? {}
      if (caps.photos !== 'on' || caps.photos_selected === 'on') pictures.clear()
    } else if (m.type === 'media' && m.source === 'laptop') pcMedia = m.media
    else if (m.type === 'call') call = m.call
    else if (m.type === 'media' && m.source === 'phone') media = m.media
    else if (m.type === 'controls' && m.source === 'phone') controls = m
    else if (m.type === 'offline') {
      delete list.dataset.access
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
      const draft = list.querySelector('textarea')?.value,
        whose = phone,
        open = thread.id
      return show().then(() => {
        // Another phone or conversation may have come up while this one was fetched. What was typed is not for them.
        if (draft && phone === whose && thread?.id === open && list.querySelector('textarea')) list.querySelector('textarea').value = draft
      })
    } else if (!['phone', 'devices', 'welcome'].includes(m.type)) return
    refresh()
  }
  if (sim) sim.events.slice(0, 3).forEach(update)
  update.notes = () => (sim?.notes ?? state.phone?.notifications ?? []).length
  /** Opens one part of the phone from anywhere. */
  update.open = (k) => {
    thread = null
    page = k
    go('link')
    show()
  }
  return update
}
