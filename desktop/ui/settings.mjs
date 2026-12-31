import { $, $$, L, T, an, say } from './common.mjs'
import { ago } from './store.mjs'
import { fresh, stage, versions } from './figures.mjs'

/** Drawing the code takes a big module, so it is fetched when there is a code to draw. */
async function showQR(uri) {
  const { default: qr } = await import('./qrcode.mjs')
  const code = qr(0, 'M')
  code.addData(uri)
  code.make()
  const n = code.getModuleCount(),
    canvas = $('#qr'),
    g = canvas.getContext('2d')
  canvas.width = canvas.height = (n + 8) * 4
  g.fillStyle = 'white'
  g.fillRect(0, 0, canvas.width, canvas.height)
  g.fillStyle = 'black'
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) if (code.isDark(y, x)) g.fillRect(16 + 4 * x, 16 + 4 * y, 4, 4)
}

export function settings(state, demo, send, look, home) {
  const invoke = window.__TAURI__?.core.invoke
  const reload = (simulate) => location.replace(location.pathname + (simulate ? '?demo' : ''))
  const parts = {
    style: 'Style',
    phone: 'Phone',
    refresh: 'Refresh',
    agents: 'Agents',
    app: 'App',
  }
  function part(name) {
    if (!Object.hasOwn(parts, name)) return
    for (const e of $$('#look [data-part]')) e.hidden = e.dataset.part !== name
    for (const b of $('#parts').children) b.setAttribute('aria-selected', b.dataset.to === name)
    $('#look').scrollTop = 0
    const shown = $$('#look [data-part]:not([hidden]) > *')
    shown.forEach((e, i) =>
      an(e, [{ translate: '0 26px', opacity: 0 }, { translate: '0 0', opacity: 1 }], { delay: i * 40 }),
    )
  }
  for (const [k, name] of Object.entries(parts)) {
    const b = document.createElement('button')
    b.setAttribute('role', 'tab')
    b.dataset.to = k
    b.textContent = name
    b.onclick = () => part(k)
    $('#parts').append(b)
  }
  part('style')
  document.addEventListener('part', (e) => part(e.detail))
  if (demo) state.sharing = 'read'
  const notes = {
    off: 'Your phone sees names and progress, not what is said or run. Requests are answered here',
    read: 'Your phone can also read what is said and run',
    reply: 'Anyone holding your unlocked phone can tell an agent what to do on this laptop',
  }
  function share() {
    for (const b of $$('#sharing button')) {
      b.disabled = !demo && !state.online
      b.setAttribute('aria-pressed', b.dataset.share === state.sharing)
    }
    $('#sharenote').textContent = notes[state.sharing] ?? ''
  }
  $('#sharing').onclick = (e) => {
    const agents = e.target.dataset.share
    if (!agents) return
    if (demo) {
      state.sharing = agents
      share()
    } else send('set_sharing', { agents })
  }
  $('#demo').textContent = demo ? 'Return to live' : 'Try the demo'
  $('#demo').onclick = () => reload(!demo)
  $('#try').onclick = () => reload(true)
  $('#badge').onclick = () => {
    home('look')
    part('app')
    $('#demo').focus()
  }
  $('#keys').onclick = () => $('dialog').showModal()
  $('dialog button').onclick = () => $('dialog').close()
  $('.inapp').hidden = !demo
  let canvasOK = false
  let beforePair = new Set(), pairing = false,
    lastDevices
  function pair(limited = false) {
    if (!state.online) return say('Service offline')
    $('#home').classList.add('pairing')
    if (!state.pairing) {
      beforePair = new Set(state.devices?.map((d) => d.id))
      send(limited ? 'pair_guest' : 'pair_start')
    }
    home('home')
    $('#home').scrollTop = 0
  }
  $('#pairb').onclick = () => pair()
  $('#pair-first-limited').onclick = $('#pair-limited').onclick = $('#net-phone').onclick = () => pair(true)
  $('#pair').onclick = () => {
    if (!state.pairing) return pair()
    if (send('pair_cancel')) {
      state.pairing = null
      update('cancel')
      $('#home').classList.remove('pairing')
      if (!pairing) $('#editb').focus()
    }
  }
  function pairView() {
    const p = state.pairing
    $('#qr').hidden = !p || !canvasOK
    $('#code').textContent = p?.code ?? ''
    $('#expiry').textContent = !p
      ? ''
      : new Date(Math.max(0, p.expires_at - Date.now() + 999)).toISOString().slice(14, 19) + ' left'
    $('#pair').textContent = p ? 'Cancel' : 'Get a code'
    // Without Tailscale nothing can reach this laptop, so a code would only waste the person's time.
    const blocked = p?.tailscale === false
    $('#pair-first-limited').hidden = demo || !!p
    $('#pair-first-limited').disabled = $('#pair-limited').disabled = $('#net-phone').disabled = demo || !state.online || !!p
    $('.pair h2').textContent = blocked ? 'Turn on Tailscale first' : p?.network_only ? 'Messages only' : 'Pair a phone'
    $('.pair h2 + p').textContent = blocked
      ? 'Phone and laptop find each other through Tailscale. Turn it on here, then try again.'
      : p
        ? p.network_only ? 'No readings, files or remote controls. Scan or enter the code.' : 'Full pairing · Scan with Tandem or type the code'
        : 'You will need Tandem on the phone, and Tailscale on both'
    $('#code').hidden = $('#expiry').hidden = blocked || !p
    if (blocked) $('#qr').hidden = true
  }
  $('#ring').onclick = () => {
    if (send('ring_phone', state.phone?.device_id && { device_id: state.phone.device_id })) say('Ring requested')
  }
  $('#away').onclick = (e) => {
    const mode = e.target.dataset.away
    if (mode) send('set_away', { mode })
  }
  async function accent() {
    if (!L.follow) return
    const color = await invoke?.('accent').catch(() => null)
    if (!/^#[a-f0-9]{6}$/i.test(color ?? '')) {
      L.follow = false
      say('Theme accent unavailable')
    } else {
      const [r, g, b] = color
        .slice(1)
        .match(/../g)
        .map((x) => parseInt(x, 16))
      T.accent = {
        f: color,
        i: r * 0.299 + g * 0.587 + b * 0.114 > 150 ? '#12100e' : '#fff',
        a: color,
      }
    }
    look()
  }
  // Only Omarchy has a theme accent to follow.
  invoke?.('accent')
    .then((c) => ($('#follow').parentElement.hidden = !c))
    .catch(() => 0)
  $('#follow').onclick = () => {
    L.follow = !L.follow
    if (L.follow) accent()
    else look()
  }
  addEventListener('focus', accent)
  accent()
  if (invoke)
    invoke('hooks')
      .then((v) => ($('#hooks').textContent = v ?? 'Status unavailable'))
      .catch(() => {})
  function update(type) {
    share()
    $('#badge').hidden = !(demo || state.demo)
    $('#status').textContent = demo
      ? 'Demo'
      : state.online
        ? (state.laptop?.name ?? 'This laptop') + ' · Connected'
        : 'Service offline · tandemd run'
    const vpn = {
      listening: 'This PC is listening on Tailscale.',
      missing: 'No active Tailscale address on this PC. Check tailscale status.',
      bind_failed: 'Tailscale address detected. Tandem could not open its port.',
      local_only: 'This service accepts local connections only.',
      checking: 'Checking the Tailscale interface…',
    }[state.vpn]
    for (const id of ['#net-vpn', '#host-vpn']) {
      $(id).hidden = demo || !state.online || !vpn
      $(id).textContent = vpn || ''
    }
    const seen = state.phone?.online && state.phone.phone
    const v = versions({ online: state.online, version: state.laptop?.version }, { online: !!seen, version: seen?.version })
    $('#versions').textContent = v.text
    $('#versions').hidden = !v.text
    $('#mismatch').textContent = v.note
    $('#mismatch').hidden = !v.note
    $('#live').textContent = demo
      ? 'Laptop, live'
      : state.online
        ? 'Laptop, live'
        : state.stats
          ? 'Last seen ' + ago(state.stats.at) + ' ago'
          : stage(state) === 'offline'
            ? 'Laptop, offline'
            : 'Connecting'
    $('#laptop').classList.toggle('offline', !demo && !state.online && state.stats != null)
    $('#pairb').disabled = $('#pair').disabled = !state.online

    $('#alerts').hidden = !state.phone?.notifications?.length || !state.online
    $('#away').hidden = demo
    $('#active').textContent = demo
      ? 'Unavailable in demo'
      : !state.online
        ? 'Offline'
        : state.away?.active == null
          ? 'Not known yet'
          : state.away.active
            ? 'Active'
            : 'Inactive'
    for (const b of $$('#away button')) {
      b.disabled = !state.online
      b.setAttribute('aria-pressed', b.dataset.away === state.away?.mode)
    }
    const devices = state.devices ?? []
    // The time changes all the time. Drawing the list again for it would undo a removal that waits to be confirmed.
    const shape = JSON.stringify(devices.map((d) => ({ ...d, seen_at: null })))
    if (type === 'devices' && shape === lastDevices) type = 'refresh'
    if (['devices', 'offline', 'welcome', 'init'].includes(type)) {
      lastDevices = type === 'devices' ? shape : null
      $('#devices').replaceChildren()
      for (const d of devices) {
        const row = document.createElement('div')
        row.className = 'device'
        const remove = document.createElement('button')
        remove.className = 'chip'
        remove.textContent = 'Remove'
        remove.disabled = !state.online
        remove.onclick = () => {
          if (remove.textContent === 'Remove') {
            remove.textContent = 'Confirm removal'
            return
          }
          if (send('forget', { device_id: d.id })) send('devices')
        }
        row.append(document.createElement('span'), remove)
        $('#devices').append(row)
      }
    }
    devices.forEach((d, i) => {
      const line = $('#devices').children[i]?.firstChild
      if (line) line.textContent = `${d.name ?? 'Phone'} · ${state.online ? fresh(d) : 'Not known while the service is offline'}`
    })
    if (type === 'devices' && !devices.some((d) => d.kind === 'phone')) state.phone = null
    const phone = state.phone
    const paired = demo || devices.some((d) => d.kind === 'phone') || state.devices == null
    if (type === 'devices' && paired && state.pairing && !state.pairing.network_only && devices.some((d) => d.kind === 'phone' && !beforePair.has(d.id))) {
      send('pair_cancel')
      state.pairing = null
    }
    pairing = !paired
    $('.pair').hidden = paired && !state.pairing
    if ($('.pair').hidden) $('#home').classList.remove('pairing')
    $('#paired').hidden = !paired || !!state.pairing
    $('#mobile').hidden = !demo && !state.online && !phone
    $('#mobile').classList.toggle('offline', !demo && (!phone?.online || !state.online))
    $('#p-live').textContent =
      'Phone' +
      (demo || (phone?.online && state.online)
        ? ', live'
        : phone?.seen_at
          ? ', last seen ' + ago(phone.seen_at) + ' ago'
          : state.vpn === 'missing' ? ', offline · Check Tailscale here' : ', offline')
    $('#ring').disabled = !phone?.online || !state.online
    $('#ring').hidden = demo
    $('#ringholder').hidden = true
    if (state.demo && !demo) $('#status').textContent += ' · Demo'
    if (type === 'phone' && state.pairing && phone?.online) send('devices')
    if (type === 'phone' || type === 'devices' || type === 'offline') {
      document.dispatchEvent(new Event('alerts'))
    }
    if (!state.pairing) {
      $('#qr').width = 0
      canvasOK = false
      $('#code').textContent = ''
    }
    if (type === 'pairing') canvasOK = false
    if (type === 'pairing')
      showQR(state.pairing.uri).then(
        () => {
          canvasOK = true
          pairView()
        },
        () => say('QR unavailable. Type the code.'),
      )
    pairView()
  }
  setInterval(() => {
    if (state.pairing?.expires_at <= Date.now()) {
      state.pairing = null
      update('expired')
      say('Code expired')
    } else if (state.pairing) pairView()
  }, 1000)
  update('init')
  return update
}
