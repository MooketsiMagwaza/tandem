import qr from './qrcode.mjs'
import { $, $$, L, T, say } from './common.mjs'
import { ago, dash } from './store.mjs'

function showQR(uri) {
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
  $('#demo').textContent = demo ? 'Return to live' : 'Try the demo'
  $('#demo').onclick = () => reload(!demo)
  $('#try').onclick = () => reload(true)
  $('#badge').onclick = () => {
    home('look')
    $('#demo').focus()
  }
  $('#keys').onclick = () => $('dialog').showModal()
  $('dialog button').onclick = () => $('dialog').close()
  $('.inapp').hidden = !demo
  $('#show-phone').onclick = () => {
    $('#home').classList.add('show-phone')
    home('home')
    $('#home').scrollTop = 0
    $('#laptop-back').focus({ preventScroll: true })
  }
  $('#laptop-back').onclick = () => {
    $('#home').classList.remove('show-phone')
    $('#editb').focus()
  }
  let canvasOK = false
  let pairing = false,
    lastDevices
  function pair() {
    if (!state.online) return say('Service offline')
    $('#home').classList.add('pairing')
    if (!state.pairing) send('pair_start')
    home('home')
    $('#home').scrollTop = 0
  }
  $('#pairb').onclick = pair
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
    $('#code').textContent = p?.code ?? dash
    $('#expiry').textContent = !p
      ? ''
      : Math.max(0, Math.ceil((p.expires_at - Date.now()) / 1000)) + ' s left'
    $('#pair').textContent = p ? 'Cancel' : 'Get a code'
  }
  $('#ring').onclick = () => {
    if (send('ring_phone')) say('Ring requested')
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
    $('#badge').hidden = !(demo || state.demo)
    $('#disconnected').hidden = demo || state.online
    $('#status').textContent = demo
      ? 'Demo'
      : state.online
        ? (state.laptop?.name ?? dash) + ' · Connected'
        : 'Service offline · tandemd run'
    $('#live').textContent = demo
      ? 'Laptop, live'
      : state.online
        ? 'Laptop, live'
        : state.stats
          ? 'Last seen ' + ago(state.stats.at) + ' ago'
          : 'Laptop, offline'
    $('#laptop').classList.toggle('offline', !demo && !state.online)
    $('#pairb').disabled = $('#pair').disabled = !state.online

    $('#alerts').hidden = !state.phone?.notifications?.length || !state.online
    $('#away').hidden = demo
    $('#active').textContent = demo
      ? 'Unavailable in demo'
      : !state.online
        ? 'Offline'
        : state.away?.active == null
          ? dash
          : state.away.active
            ? 'Active'
            : 'Inactive'
    for (const b of $$('#away button')) {
      b.disabled = !state.online
      b.setAttribute('aria-pressed', b.dataset.away === state.away?.mode)
    }
    const devices = state.devices ?? []
    if (type === 'devices' && JSON.stringify(devices) === lastDevices) type = 'refresh'
    if (['devices', 'offline', 'welcome', 'init'].includes(type)) {
      lastDevices = type === 'devices' ? JSON.stringify(devices) : null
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
        row.append(
          document.createTextNode(
            (d.name ?? dash) + ' · ' + (d.online ? 'Online' : ago(d.seen_at)),
          ),
          remove,
        )
        $('#devices').append(row)
      }
    }
    if (type === 'devices' && !devices.some((d) => d.kind === 'phone')) state.phone = null
    const phone = state.phone
    const paired = demo || devices.some((d) => d.kind === 'phone') || state.devices == null
    if (type === 'devices' && paired && pairing && state.pairing) {
      send('pair_cancel')
      state.pairing = null
    }
    pairing = !paired
    $('.pair').hidden = paired && !state.pairing
    if ($('.pair').hidden) $('#home').classList.remove('pairing')
    $('#paired').hidden = !paired || !!state.pairing
    $('#show-phone').hidden = $('#paired').hidden
    if (!paired) $('#home').classList.remove('show-phone')
    $('#mobile').hidden = !demo && !state.online && !phone
    $('#mobile').classList.toggle('offline', !demo && (!phone?.online || !state.online))
    $('#p-live').textContent =
      'Phone' + (demo || (phone?.online && state.online) ? '' : ', offline')
    $('#ring').disabled = !phone?.online || !state.online
    $('#ring').hidden = demo
    $('#ring').closest('.chips').hidden = demo
    if (state.demo && !demo) $('#status').textContent += ' · Demo'
    if (type === 'phone' && state.pairing && phone?.online) send('devices')
    if (type === 'phone' || type === 'devices' || type === 'offline') {
      $('#alerts').replaceChildren()
      if (paired && state.online)
        for (const m of phone?.notifications ?? []) {
          const item = document.createElement('div')
          item.className = 'alert'
          const title = document.createElement('strong')
          title.textContent = (m.app ?? dash) + ' · ' + (m.title ?? dash)
          item.append(title, document.createElement('br'), document.createTextNode(m.text ?? dash))
          $('#alerts').append(item)
        }
    }
    if (!state.pairing) {
      $('#qr').width = 0
      canvasOK = false
      $('#code').textContent = dash
    }
    if (type === 'pairing') canvasOK = false
    if (type === 'pairing')
      try {
        showQR(state.pairing.uri)
        canvasOK = true
      } catch {
        say('QR unavailable. Type the code.')
      }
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
