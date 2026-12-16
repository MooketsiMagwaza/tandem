import { phoneLink } from './link.mjs'
import { $, $$, clamp, rnd, reduce, ic, I, T, L, an, flip, say, fit, dot, orb } from './common.mjs'
import {
  agent,
  ago,
  canApprove,
  dash,
  fmt,
  gb,
  history as samples,
  metrics,
  readings,
  store,
  uses,
  bytes,
  thousands,
} from './store.mjs'
import { panel } from './panel.mjs'
import { simulation } from './demo.mjs'
import { connect } from './socket.mjs'
import { settings } from './settings.mjs'
import { orbFor } from './orbs.mjs'
import { terminal } from './terminal.mjs'
import { refresh as rates } from './refresh.mjs'
import { conversation } from './talk.mjs'

const demo = new URLSearchParams(location.search).has('demo')
const state = store()
const hash = (n) => {
  const s = Math.sin(n * 127.1) * 43758.5
  return s - Math.floor(s)
}

const sim = demo ? simulation({ clamp, rnd, hash }) : null
function device(phone) {
  const S = readings(null, phone),
    M = metrics(S, phone)
  return { S, M, H: Object.fromEntries(Object.keys(M).map((k) => [k, Array(48).fill(null)])) }
}
const laptop = sim ?? device(false),
  mobile = device(true)
const { S, H, M } = laptop
let A = sim?.A ?? [],
  P = sim?.P ?? [],
  runs = sim?.runs ?? [],
  D = sim?.D ?? Array(48).fill(null),
  sel = demo ? 37 : 47,
  tab = 'home'
const pc = panel($('#laptop'), laptop),
  cell = panel($('#mobile'), mobile, true)
const live = () => {
  if (
    ['home', 'link'].includes(tab) &&
    !document.hidden &&
    !$('#detail').classList.contains('on')
  ) {
    pc.live()
    cell.live()
  }
}
const calm = () => reduce || L.speed == '0'
const still = () => {
  if (calm()) paint(1, true)
}
const left = sim?.left
const orbName = (a) => orbFor({ state: a.s, doing: a.doing, subagents: a.kids })
const lab = { needs: 'Needs you', work: 'Working', idle: 'Idle', done: 'Done', failed: 'Failed' }

function drawAgents() {
  const q = A.find((a) => a.s === 'needs')
  const focused = document.activeElement?.dataset.ag
  // A new canvas is blank until its first frame, so cards stay and only what they say changes.
  if (!q) $('#needbox').replaceChildren()
  else if (!$('.need'))
    $('#needbox').innerHTML = `<button class="need"><canvas data-orb="needs"></canvas><div><strong></strong><small></small></div>${ic(I.go)}</button>`
  if (q) {
    $('.need').dataset.ag = q.id
    Object.assign($('.need canvas').dataset, { orb: orbName(q), key: 'need' + q.id })
    $('.need strong').textContent = q.t
    $('.need small').textContent = q.request ? 'Needs your OK' : 'Answer at the laptop'
  }
  const order = ['needs', 'work', 'idle', 'done', 'failed']
  flip($('#aglist'), () => {
    const box = $('#aglist'),
      old = new Map([...box.children].map((e) => [e.dataset.id, e])),
      cards = []
    for (const a of [...A].sort((a, b) => order.indexOf(a.s) - order.indexOf(b.s))) {
      const kept = old.get(String(a.id)),
        card = kept ?? document.createElement('button')
      card.className = 'ag ' + a.s + (order.indexOf(a.s) > 1 ? ' quiet' : '')
      card.dataset.ag = card.dataset.id = a.id
      if (!kept) card.innerHTML = '<canvas></canvas><div><em></em><strong></strong><p></p><div class="uses"></div><code class="running"></code></div>'
      Object.assign(card.firstChild.dataset, { orb: orbName(a), key: a.id })
      card.querySelector('em').textContent = lab[a.s] + (a.tool === 'codex' ? ' · Codex' : '')
      card.querySelector('.uses').replaceChildren(...uses(a).map(word))
      card.querySelector('.running').textContent = a.command?.text.split('\n')[0] ?? ''
      card.querySelector('.running').hidden = !a.command || a.s === 'needs'
      card.querySelector('strong').textContent = a.t
      card.querySelector('p').textContent = a.d
      cards.push(card)
    }
    for (const e of old.values()) if (!cards.includes(e)) e.remove()
    // Moving a card that is already in place would restart whatever it is doing.
    cards.forEach((e, i) => box.children[i] !== e && box.insertBefore(e, box.children[i] ?? null))
  })
  if (focused)
    $$('[data-ag]')
      .find((e) => e.dataset.ag === focused && e.closest('.screen.on'))
      ?.focus({ preventScroll: true })
  $('#agsum').textContent =
    !demo && !state.agents ? dash : A.filter((a) => a.s == 'work').length + ' working'
  $('#aglist').dataset.empty = A.length ? '' : state.agents
    ? 'No agents are running'
    : state.online
      ? 'Nothing from Claude Code or Codex yet. Start one and it shows up here.'
      : dash
  drawLimits()
  live()
  still()
}
const word = (text) => Object.assign(document.createElement('span'), { textContent: text })
const tools = { codex: 'Codex', claude: 'Claude' }
function drawLimits() {
  const box = $('#limits'),
    list = state.limits ?? []
  while (box.children.length > list.length) box.lastChild.remove()
  while (box.children.length < list.length) {
    const e = document.createElement('div')
    e.className = 'limit'
    e.innerHTML = '<b></b><strong></strong><i></i><i></i><span></span>'
    box.append(e)
  }
  list.forEach((l, i) => {
    const e = box.children[i],
      left = l.resets_at == null ? null : Math.max(0, l.resets_at - Date.now()) / 60000
    e.children[0].textContent = l.used == null ? count(l.tokens) : fmt(l.used, '%')
    e.children[2].hidden = e.children[3].hidden = l.used == null
    e.children[1].textContent = (tools[l.tool] ?? l.tool) + ', ' + l.name.toLowerCase()
    // Whole dots only
    e.children[3].style.width = `round(up, ${clamp(l.used, 0, 100)}%, 8px)`
    e.children[4].textContent =
      left == null
        ? l.used == null
          ? 'new tokens'
          : 'of your plan used'
        : 'New in ' +
          (left >= 2880
            ? Math.round(left / 1440) + ' days'
            : left >= 60
              ? Math.round(left / 60) + ' h'
              : Math.ceil(left) + ' min')
  })
}
const count = (n) => (n == null ? dash : Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n))
let sort = 'cpu'
function drawProcs() {
  const v = (p) => (sort == 'cpu' ? p.c : p.m),
    l = P.filter((p) => !demo || p.c > 0.3).sort((a, b) => (v(b) ?? -1) - (v(a) ?? -1)),
    mx = l.length ? v(l[0]) : null,
    box = $('#prlist')
  flip(box, () => {
    const old = new Map([...box.children].map((e) => [e.dataset.id, e]))
    for (const p of l) {
      let e = old.get(p.n)
      if (!e) {
        e = document.createElement('div')
        e.className = 'pr'
        e.dataset.id = p.n
        e.innerHTML = `<i></i><span><small></small></span><b></b>`
      }
      e.children[1].replaceChildren(document.createTextNode(p.n), document.createElement('small'))
      e.children[1].lastChild.textContent = p.d
      old.delete(p.n)
      box.append(e)
      e.firstChild.style.transform = `scaleX(${mx ? (v(p) / mx) * 0.7 : 0})`
      e.lastChild.textContent = sort == 'cpu' ? fmt(p.c, '%', 1) : fmt(p.m, ' GB', 1)
    }
    old.forEach((e) => e.remove())
  })

  box.dataset.empty = l.length ? '' : state.procs ? 'No processes' : dash
  procSummary()
}
function procSummary() {
  $('#prsum').textContent =
    sort == 'cpu'
      ? fmt(S.cpu, '% CPU in use')
      : fmt(S.mem, '', 1) + ' of ' + fmt(demo ? 15 : S.total, ' GB')
}
/* day */
const base = new Date()
base.setMinutes(base.getMinutes() < 30 ? 0 : 30, 0, 0)
const at = (i) =>
  !demo && !state.history
    ? dash
    : new Date(
        state.history ? state.history.start + i * state.history.step_ms : +base - (47 - i) * 18e5,
      ).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
function hours() {
  $('#hrs').replaceChildren(
    ...[0, 16, 32, 47].map((i) => {
      const span = document.createElement('span')
      span.textContent = i === 47 && demo ? 'Now' : at(i)
      return span
    }),
  )
}
function drawDay() {
  const r = runs.find((r) => sel >= r[0] && sel < r[1])
  $('#rt').textContent = at(sel)
  $('#rv').textContent = D[sel] == null ? dash : fmt(D[sel] * 100, '%')
  $('#rw').textContent =
    D[sel] == null
      ? 'CPU · No sample'
      : r
        ? `CPU, while “${r[2]}” was running`
        : 'CPU, with no agents running'
  $('#plot').setAttribute('aria-valuenow', sel)
  $('#plot').setAttribute('aria-valuetext', `${at(sel)}, ${$('#rv').textContent} CPU`)
  const F = fit($('#hist'))
  if (!F) return
  const [g, W, Hh] = F,
    s = W / 48,
    rows = Math.floor((Hh - 24) / s),
    cs = getComputedStyle($('#phone')),
    ink = cs.getPropertyValue('--ink'),
    acc = cs.getPropertyValue('--acc')
  for (let c = 0; c < 48; c++) {
    const rr = runs.some((r) => c >= r[0] && c < r[1])
    g.fillStyle = c == sel ? ink : rr ? acc : ink
    for (let j = 0; D[c] != null && j < rows; j++) {
      const on = D[c] * rows > j,
        lens = 1 + 0.35 * Math.exp(-((c - sel) ** 2) / 5)
      g.globalAlpha = c == sel ? 1 : on ? (rr ? 1 : 0.55) : 0.14
      g.beginPath()
      dot(g, (c + 0.5) * s, Hh - 24 - (j + 0.5) * s, s * (on ? 0.4 : 0.14) * lens)
      g.fill()
    }
    if (rr) {
      g.globalAlpha = 1
      g.fillStyle = acc
      g.fillRect(c * s, Hh - 10, s + 0.5, 8)
    }
  }
  g.globalAlpha = 1
}
const scrub = (x) => {
  const b = $('#hist').getBoundingClientRect(),
    n = clamp(Math.floor(((x - b.x) / b.width) * 48), 0, 47)
  if (n != sel) {
    sel = n
    navigator.vibrate?.(4)
    drawDay()
  }
}
$('#plot').addEventListener('pointerdown', (e) => {
  $('#plot').setPointerCapture(e.pointerId)
  scrub(e.clientX)
})
$('#plot').addEventListener('pointermove', (e) => {
  if (e.pointerType == 'mouse' && !e.buttons) return
  scrub(e.clientX)
})
$('#plot').addEventListener('keydown', (e) => {
  const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
  if (d) {
    e.preventDefault()
    sel = clamp(sel + d, 0, 47)
    drawDay()
  }
})
/* look */
for (const [key, t] of Object.entries(T)) {
  const b = document.createElement('button')
  b.dataset.t = key
  b.textContent = t.n
  b.style.backgroundColor = t.f
  b.style.color = t.i
  b.style.backgroundImage = 'radial-gradient(' + t.i + '40 22%,transparent 26%)'
  $('#themes').append(b)
}
function look() {
  $('#follow').setAttribute('aria-pressed', !!L.follow)
  document.body.classList.toggle('still', L.speed == 0)
  document.documentElement.style.setProperty(
    '--original',
    (L.follow && T.accent ? T.accent : T[L.theme]).f,
  )
  const t = L.follow && T.accent ? T.accent : T[L.theme],
    r = document.documentElement.style
  r.setProperty('--original-ink', t.i)
  r.setProperty('--field', t.f)
  r.setProperty('--fink', t.i)
  r.setProperty('--accn', t.a)
  $('#phone').style.setProperty(
    '--acc',
    L.ground == 'day'
      ? ['lime', 'rose', 'bone'].includes(L.theme)
        ? '#7a6f64'
        : t.f == '#2a1511'
          ? '#d9472a'
          : t.f
      : t.a,
  )
  $('#phone').dataset.ground = L.ground
  $$('#themes button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.t == L.theme))
  $$('#look [data-k]').forEach((d) =>
    [...d.children].forEach((b) => b.setAttribute('aria-pressed', L[d.dataset.k] == b.dataset.v)),
  )
  try {
    localStorage.look = JSON.stringify(L)
  } catch {}
  live()
  drawDay()
  still()
}
$('#look').addEventListener('click', (e) => {
  const b = e.target.closest('button')
  if (!b) return
  if (b.dataset.t) {
    L.follow = false
    L.theme = b.dataset.t
  } else if (b.dataset.v) L[b.parentNode.dataset.k] = b.dataset.v
  else return
  navigator.vibrate?.(8)
  look()
  refresh()
})

/* tabs */
const wide = matchMedia('(min-width:760px)')
const tabs = ['home', 'link', 'files', 'agents', 'processes', 'day', 'look'],
  tn = {
    link: 'Phone',
    files: 'Files',
    home: 'Home',
    agents: 'Agents',
    processes: 'Running',
    day: 'Day',
    look: 'Look',
  }
$('nav').insertAdjacentHTML(
  'beforeend',
  tabs.map((k) => `<button data-tab="${k}">${ic(I[k])}${tn[k]}</button>`).join(''),
)
function place(snap = false) {
  const pill = $('#pill')
  if (snap) pill.style.transition = 'none'
  pill.style.transform = `translateX(${tabs.indexOf(tab) * 100}%)`
  if (snap) {
    pill.getBoundingClientRect()
    pill.style.transition = ''
  }
}
function go(k) {
  if (tab !== k) cancelScreenAnimations($('#' + tab))
  if (k === 'day' && state.online && tab !== k) send('get_history', { hours: 24 })
  const d = Math.sign(tabs.indexOf(k) - tabs.indexOf(tab))
  if (k != 'home') {
    $('#home').classList.remove('show-phone')
    if (pc.editing) pc.setEdit(false)
    if (cell.editing) cell.setEdit(false)
  }
  const a = $('#' + tab),
    b = $('#' + k)
  a.classList.remove('on')
  b.classList.add('on')
  tab = k
  if (k === 'link') $('#dock').prepend($('#mobile'))
  if (k === 'home' && !$('#panels').contains($('#mobile'))) $('#panels').append($('#mobile'))
  document.dispatchEvent(new CustomEvent('page', { detail: k }))
  place()
  $$('nav button').forEach((e) =>
    e.dataset.tab == k ? e.setAttribute('aria-current', 'page') : e.removeAttribute('aria-current'),
  )
  if (d) {
    ;[...b.querySelectorAll('.top,.hero,.need,.tile,.ag,.pr,.read,.plot,.sw>*,.chips,.target,.picks,.drop,.moves')]
      .slice(0, 14)
      .forEach((e, i) =>
        an(
          e,
          [
            // Nothing starts invisible: a page that is empty for a moment looks like a flash.
            { translate: `${d * 34}px 0` },
            { translate: '0 0' },
          ],
          { delay: i * 10, duration: 320, easing: 'cubic-bezier(.22,.9,.25,1)' },
        ),
      )
  }
  if (k == 'processes') drawProcs()
  if (k == 'day') drawDay()
  live()
  still()
}
$('nav').addEventListener('click', (e) => {
  const b = e.target.closest('button')
  if (b) {
    navigator.vibrate?.(8)
    go(b.dataset.tab)
  }
})
/* agent detail */
let from = null,
  cur = null
const det = $('#detail'),
  about = document.createElement('div')
about.className = 'about'
function fill(a) {
  cancel()
  cur = a
  if (!about.isConnected) det.replaceChildren(about, talk.box)
  const scrolled = about.scrollTop
  const n = a.s == 'needs'
  det.style.setProperty('--dbg', n ? 'var(--field)' : 'var(--c)')
  det.style.setProperty('--dfg', n ? 'var(--fink)' : 'var(--ink)')

  about.innerHTML = `<div class="dh"><button class="back" aria-label="Back">${ic(I.back)}</button><canvas></canvas><h2></h2><p></p></div><div class="pad">${n ? '<div class="ask"><strong></strong><code></code><p></p><div class="two"><button class="hold"><i></i><span>Hold to approve</span></button><button class="deny">Deny</button></div></div>' : ''}<div class="facts"><div><b></b>running</div><div><b></b>tokens used</div><div><b></b>subagents</div><div><b></b>memory</div><div><b></b>CPU</div><div><b></b><span class="ctx">context</span></div></div><div class="running" hidden><small></small><span></span></div><h3>What it’s been doing</h3><ul class="log"></ul></div>`
  Object.assign($('.dh canvas').dataset, { orb: orbName(a), key: 'open' + a.id })
  $('.dh h2').textContent = a.t
  $('.dh p').textContent = lab[a.s] + ' in ' + a.p + (a.model ? ' · ' + a.model : '')
  const figures = [
    a.run.replace(' ', ''),
    a.tok,
    a.sub,
    bytes(a.mem)?.replace(' ', '') ?? dash,
    a.cpu == null ? dash : Math.round(a.cpu) + '%',
    a.context == null ? dash : a.window ? Math.round((a.context / a.window) * 100) + '%' : thousands(a.context),
  ]
  if (a.window) $('.ctx').textContent = 'of context'
  const run = about.querySelector('.running')
  run.hidden = !a.command || n
  if (a.command) {
    run.firstChild.textContent =
      (a.command.note ?? 'Running now') +
      (a.command.since ? ' · ' + ago(a.command.since) : '') +
      (a.command.others ? ` · ${a.command.others} more` : '')
    run.lastChild.textContent = a.command.text
  }
  $$('.facts b').forEach((e, i) => (e.textContent = figures[i]))
  for (const [time, text] of a.log) {
    const li = document.createElement('li')
    li.append(document.createElement('time'), document.createTextNode(text))
    li.firstChild.textContent = time
    $('.log').append(li)
  }
  if (!a.log.length) $('.log').textContent = dash
  if (n) {
    const req = a.request
    $('.ask strong').textContent = req ? a.d : 'Answer at the laptop'
    $('.ask code').textContent = req?.command ?? dash
    $('.ask code').hidden = !req
    $('.two').hidden = !req
    if (req) bindDecision(a)
  }
  about.scrollTop = scrolled
  talk.show(a)
  still()
}
const clip = (e) => {
  const p = $('#phone').getBoundingClientRect(),
    b = e.getBoundingClientRect(),
    w = $('#phone').clientLeft
  return `inset(${Math.max(0, b.y - p.y - w)}px ${p.right - b.right - w}px ${Math.max(0, p.bottom - b.bottom - w)}px ${b.x - p.x - w}px round 32px)`
}
function open(id, el) {
  from = el
  fill(A.find((a) => String(a.id) === String(id)))
  det.scrollTop = 0
  det.classList.add('on')
  modal(true)
  still()
  if (el) {
    an(det, [{ clipPath: clip(el) }, { clipPath: 'inset(0 0 0 0 round 0px)' }], {
      duration: 480,
      easing: 'cubic-bezier(.2,.9,.25,1)',
    })
    ;[...det.querySelectorAll('.dh canvas,.dh h2,.dh p,.ask,.facts div,.log li')].forEach((e, i) =>
      an(
        e,
        [
          { translate: '0 46px', opacity: 0 },
          { translate: '0 0', opacity: 1 },
        ],
        { delay: 70 + i * 32 },
      ),
    )
  }
  det.querySelector('.back').focus({ preventScroll: true })
}
function shut() {
  if (!cur) return
  cancel()
  const id = cur.id,
    el = $$('#' + tab + ' [data-ag]').find((b) => b.dataset.ag === String(id)),
    a =
      el &&
      an(det, [{ clipPath: 'inset(0 0 0 0 round 0px)' }, { clipPath: clip(el) }], {
        duration: 340,
        easing: 'cubic-bezier(.4,0,.2,1)',
      })
  const end = () => {
    det.classList.remove('on')
    talk.close()
    det.replaceChildren()
    cur = null
    refresh()
    modal(false)
    el?.focus({ preventScroll: true })
  }
  if (a) {
    a.onfinish = end
    a.oncancel = end
  } else end()
}
$('#phone').addEventListener('click', (e) => {
  const b = e.target.closest('[data-ag]')
  if (b) open(b.dataset.ag, b)
  else if (e.target.closest('.back')) shut()
})
addEventListener('keydown', (e) => {
  if (!$('dialog').open && e.key == 'Escape' && det.classList.contains('on')) shut()
})
$('#sort').onclick = (e) => {
  const s = e.target.dataset.s
  if (s) {
    sort = s
    $$('#sort button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.s == s))
    drawProcs()
  }
}

function modal(on) {
  for (const e of $$('.screen,nav,#badge')) e.inert = on
}
let cancel = () => {}
function bindDecision(a) {
  const req = a.request,
    h = $('.hold'),
    deny = $('.deny')
  let timer, animation
  function stop() {
    clearTimeout(timer)
    timer = null
    animation?.cancel()
    h.classList.remove('go')
  }
  cancel = stop
  function decide(decision) {
    stop()
    if (
      !det.classList.contains('on') ||
      cur !== a ||
      req.expires_at <= Date.now() ||
      (decision === 'allow' && !canApprove(req))
    )
      return
    if (demo) {
      a.s = decision === 'allow' ? 'work' : 'idle'
      a.doing = 'run'
      a.d = decision === 'allow' ? 'Running the migration' : 'You denied the command'
      a.log.unshift(['Now', decision === 'allow' ? 'You approved the command' : a.d])
      say(decision === 'allow' ? 'Approved. Back to work.' : 'Denied')
      fill(a)
      drawAgents()
    } else if (send('decide', { approval_id: req.id, decision })) {
      pending.add(req.id)
      checkRequest()
    } else say('Offline')
  }
  function start() {
    if (timer || h.disabled) return
    if (!reduce && L.speed != 0) h.classList.add('go')
    if (!reduce && L.speed != '0')
      animation = h.firstChild.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], {
        duration: 900,
        fill: 'forwards',
      })
    timer = setTimeout(() => {
      if (!document.hidden && document.hasFocus()) decide('allow')
      else stop()
    }, 900)
  }
  h.onpointerdown = (e) => {
    if (e.button === 0 && e.isPrimary) start()
  }
  h.onkeydown = (e) => {
    if ([' ', 'Enter'].includes(e.key)) {
      e.preventDefault()
      if (!e.repeat) start()
    }
  }
  for (const event of [
    'pointerup',
    'pointerleave',
    'pointercancel',
    'keyup',
    'blur',
    'lostpointercapture',
  ])
    h.addEventListener(event, stop)
  deny.onclick = () => decide('deny')
  checkRequest()
}
const pending = new Set()
function checkRequest() {
  if (!cur?.request || !$('.hold')) return
  const r = cur.request
  const reason =
    !demo && !state.online
      ? 'Offline'
      : r.expires_at <= Date.now()
        ? 'Expired'
        : pending.has(r.id)
          ? 'Waiting for a decision'
          : null
  $('.hold').disabled = !!reason || !canApprove(r)
  $('.deny').disabled = !!reason
  $('.ask p').textContent =
    reason ??
    (r.truncated
      ? 'Command cut short. Approve at the laptop.'
      : !canApprove(r)
        ? 'Approve at the laptop'
        : '')
}
addEventListener('blur', () => cancel())
/* events */
const evb = () => [
  ['incoming', 'Incoming call'],
  ['plug', S.charging ? 'Unplug the charger' : 'Plug the charger in'],
  ['load', S.heavy ? 'Stop the big build' : 'Start a big build'],
  ['ask', 'An agent asks for approval'],
  ['term', 'A phone asks for a terminal'],
  ['shell', 'A phone opens a terminal'],
]
function events() {
  const drawEv = () =>
    $$('.evs').forEach(
      (b) =>
        (b.innerHTML = evb()
          .map(
            ([k, n]) =>
              `<button data-e="${k}" class="${b.classList.contains('chips') ? 'chip' : ''}">${n}</button>`,
          )
          .join('')),
    )
  document.addEventListener('click', (e) => {
    const k = e.target.dataset?.e
    if (!k) return
    if (k === 'incoming')
      return link({
        type: 'call',
        call: { state: 'ringing', name: 'Mira Ellis', number: '+1 202 555 0142' },
      })
    if (det.classList.contains('on')) shut()
    if (k == 'term') Object.assign(state.devices[0], { terminal: 'asking', check: 'K7QM-2XRD-WN4T' })
    if (k == 'shell')
      state.terminals = [{ id: '1', device_id: 'demo', name: 'Pixel 8', since: Date.now() }]
    if (k == 'term' || k == 'shell') shell()
    if (k == 'plug') {
      S.charging = !S.charging
      pc.select('batt')
      go('home')
      say(S.charging ? 'Charger connected' : 'On battery, ' + left() + ' left')
    }
    if (k == 'load') {
      S.heavy = S.heavy ? 0 : 1
      P[8].w = S.heavy ? 0.62 : 0
      pc.select('cpu')
      go('home')
      say(S.heavy ? 'CPU is climbing: cargo build' : 'Build stopped')
    }
    if (k == 'ask') {
      const a = A.find((a) => a.s != 'needs' && a.id == 0) || A[0]
      a.s = 'needs'
      a.d = 'Wants to run a database migration'
      drawAgents()
      go('home')
      an($('.need'), [
        { scale: 0.7, opacity: 0 },
        { scale: 1, opacity: 1 },
      ])
      say(a.t + ' needs you')
    }
    $('#home').scrollTop = 0
    drawEv()
    tick()
  })

  drawEv()
}
function tick() {
  if (document.hidden) return
  sim.tick()
  live()
  if (tab === 'processes') drawProcs()
  still()
}

// The first time nothing answers, the app starts the service itself.
let woken = false
function wake() {
  const invoke = window.__TAURI__?.core.invoke
  if (!invoke || woken) return
  woken = true
  const box = $('#why'),
    help = [...box.childNodes]
  box.textContent = 'Starting…'
  invoke('start_service').then(
    () => setTimeout(() => box.replaceChildren(...help), 4000),
    (e) => box.replaceChildren('Couldn’t start the service: ' + e + '. ', ...help),
  )
}
function sample({ S, M, H }, s, phone = false) {
  Object.assign(S, readings(s, phone))
  if (phone) Object.assign(S, { model: s?.model, network: s?.network, seen: state.phone?.seen_at })
  else S.threads = state.laptop?.threads
  for (const k in M) {
    H[k].push(M[k].f())
    H[k].shift()
  }
}
function update(m) {
  if (window.__TAURI__ && (m.type === 'welcome' || m.type === 'offline'))
    window.__TAURI__.core.invoke('service_tray', {
      available: m.type === 'welcome' && m.tray === true,
    })
  switch (m.type) {
    case 'stats':
      pace(m)
      sample(laptop, state.stats)
      if (state.stats.battery === null) pc.withoutBattery()
      if (tab === 'processes') procSummary()
      if (['home', 'link'].includes(tab)) {
        live()
        still()
      }
      return
    case 'phone':
      if (m.phone) sample(mobile, m.phone, true)
      mobile.S.seen = m.seen_at
      break
    case 'agents':
    case 'decided':
      if (m.type === 'decided') pending.delete(m.approval_id)
      A = (state.agents ?? []).map((a) => agent(a))
      if (det.classList.contains('on') && cur) {
        cancel()
        const next = A.find((a) => a.id === cur.id)
        if (next) {
          const same =
            cur.request?.id === next.request?.id &&
            cur.request?.command === next.request?.command &&
            cur.request?.truncated === next.request?.truncated
          const focus = det.contains(document.activeElement)
            ? document.activeElement.className
            : null
          fill(next)
          if (!same) $('.back').focus({ preventScroll: true })
          if (focus && same)
            det.querySelector('.' + focus.split(' ')[0])?.focus({ preventScroll: true })
        } else shut()
      }
      drawAgents()
      if (m.type === 'decided')
        say({ allow: 'Approved', deny: 'Denied', expired: 'Expired' }[m.decision] ?? dash)
      break
    case 'procs':
      pace(m)
      P = (m.procs ?? []).map((p) => ({
        n: p.name ?? dash,
        d: p.detail ?? dash,
        c: p.cpu,
        m: gb(p.mem),
      }))
      if (tab === 'processes') drawProcs()
      return
    case 'history': {
      const h = samples(m)
      D = h.cpu
      runs = h.runs
      hours()
      for (const [key, series] of Object.entries({
        batt: m.battery,
        cpu: m.cpu,
        mem: m.mem,
        temp: m.temp,
      })) {
        H[key] = Array.from({ length: 48 }, (_, i) =>
          series?.[i] == null
            ? null
            : key === 'temp'
              ? clamp((series[i] - 30) / 70)
              : series[i] / 100,
        )
      }
      if (tab === 'day') drawDay()
      break
    }
    case 'error':
      pending.clear()
      say(
        { not_allowed: 'Not allowed', gone: 'No longer available', offline: 'Phone offline' }[
          m.code
        ] ?? 'Request failed',
      )
      break
    case 'offline':
      cancel()
      break
    case 'welcome':
      pending.clear()
      break
    case 'pong':
    case 'delay':
    case 'rates':
      return pace(m)
    case 'thread':
    case 'said':
      return talk.update(m)
  }
  if (m.type === 'offline') wake()
  controls(m.type)
  if (['devices', 'terminals', 'offline', 'welcome'].includes(m.type)) shell()
  link(m)
  pace(m)
  talk.update(m)
  if (m.type === 'devices' && state.devices && !state.devices.some((d) => d.kind === 'phone')) {
    Object.assign(mobile.S, readings(null, true), { model: null, network: null, seen: null })
    for (const h of Object.values(mobile.H)) h.fill(null)
  }
  checkRequest()
  live()
  still()
}
const send = demo ? () => false : connect(state, update)
const controls = settings(state, demo, send, look, go)
const link = phoneLink(state, demo, send, go)
const pace = rates(state, demo, send),
  talk = conversation(demo, send, sim?.talks)
if (demo) state.limits = sim.limits
if (demo) state.devices = [{ id: 'demo', name: 'Pixel 8', kind: 'phone', online: true, terminal: 'on' }]
const shell = terminal(state, demo, send, go)
if (demo) {
  events()
  Object.assign(mobile.S, {
    batt: 68,
    charging: false,
    model: 'Pixel 8',
    minutes: 612,
    network: 'wifi',
    seen: Date.now(),
    temp: 32,
    total: 8,
    mem: 4.3,
    disk: 54,
    capacity: 128,
    free: 59,
  })
  for (const k in mobile.M) mobile.H[k].fill(mobile.M[k].f())
  setInterval(tick, 1400)
}
function visible(e) {
  if (
    !e.offsetWidth ||
    (e.closest('.screen') && !e.closest('.screen.on')) ||
    (e.closest('#detail') && !det.classList.contains('on'))
  )
    return false
  const b = e.getBoundingClientRect()
  return b.bottom > 0 && b.top < innerHeight
}
function paint(t, snap) {
  if (document.hidden) return
  if (['home', 'link'].includes(tab) && !det.classList.contains('on')) {
    pc.paint(t, snap)
    cell.paint(t, snap)
  }
  for (const c of $$('canvas[data-orb]'))
    if (visible(c) && (!det.classList.contains('on') || det.contains(c))) orb(c, t, snap)
}
let clock = 0,
  last = 0,
  raf
function frame(ms) {
  raf = null
  if (document.hidden || reduce || L.speed == '0') return
  clock += Math.min(0.05, (ms - last) / 1000) * L.speed
  last = ms
  paint(clock, false)
  if (det.classList.contains('on') || ['home', 'link', 'files', 'agents'].includes(tab))
    raf = requestAnimationFrame(frame)
}
function cancelScreenAnimations(container) {
  for (const animation of container.getAnimations({ subtree: true })) animation.cancel()
}
function refresh() {
  if (document.hidden || reduce || L.speed == 0) {
    cancelScreenAnimations($('#phone'))
    if (det.classList.contains('on')) cancel()
  }

  if (raf) cancelAnimationFrame(raf)
  raf = null
  live()
  if (tab === 'day') drawDay()
  if (!document.hidden) {
    if (reduce || L.speed == '0') still()
    else raf = requestAnimationFrame(frame)
  }
}
document.addEventListener('click', () => queueMicrotask(refresh))
// The theme can also change when the native window regains focus.
addEventListener('focus', refresh)
// A tiling window manager resizes constantly. Nothing is restarted: the highlight is put in place and
// each canvas repaints itself through its own observer, before the browser shows the new size.
addEventListener('resize', () => {
  place()
  if (calm()) still()
})
new ResizeObserver(() => {
  if (tab === 'day') drawDay()
}).observe($('#plot'))
document.addEventListener('visibilitychange', refresh)
for (const e of $$('.screen,#detail')) e.addEventListener('scroll', still)
addEventListener('blur', () => cancel())
const motion = matchMedia('(prefers-reduced-motion:reduce)')
motion.addEventListener('change', refresh)
document.fonts.load('800 40px Inter').then(() => {
  pc.reset()
  cell.reset()
  refresh()
})
setInterval(() => {
  if (state.online) {
    send('devices')
    if (tab === 'day') send('get_history', { hours: 24 })
  }
  if (!demo && ['home', 'link'].includes(tab) && !state.online) controls('age')
}, 30000)
setInterval(() => {
  checkRequest()
  if (!demo && ['home', 'link'].includes(tab)) live()
}, 1000)
addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.altKey || e.metaKey || e.repeat || $('dialog').open) return
  if (e.target.matches('input,textarea,select')) return
  const k = e.key.toLowerCase()
  if (k === 'q') {
    cancel()
    if (window.__TAURI__) window.__TAURI__.core.invoke('quit')
    else {
      window.close()
      say('Close this tab with Ctrl + W')
    }
    return
  }
  if (k === '?') {
    cancel()
    return $('dialog').showModal()
  }
  if (det.classList.contains('on')) return
  if (/^[1-7]$/.test(k)) {
    go(tabs[+k - 1])
    refresh()
  }
  if (k === 'e') {
    const target =
      $('#home').classList.contains('show-phone') || (e.target.closest('#mobile') && wide.matches)
        ? cell
        : pc
    go('home')
    target.setEdit(!target.editing)
    refresh()
  }
  if (k === 'escape') {
    if ($('#home').classList.contains('show-phone') && !cell.editing)
      return $('#laptop-back').click()

    if (pc.editing || cell.editing) {
      pc.setEdit(false)
      cell.setEdit(false)
    } else go('home')
    refresh()
  }
})
document.addEventListener('visibilitychange', () => {
  if (document.hidden) cancel()
})
hours()
drawAgents()
look()
go('home')
refresh()
if (demo && location.hash === '#measure' && window.__TAURI__) {
  const surface = $('#phone')
  const info = () => [
    surface.clientWidth,
    surface.clientHeight,
    $('#dots').clientWidth,
    $('#p-dots').clientWidth,
    innerWidth,
    innerHeight,
  ]
  function report(fps) {
    window.__TAURI__.core.invoke('rate', { fps, info: info() })
  }
  let start,
    frames = 0
  function measure(t) {
    if (!start && (info()[0] !== 1180 || info()[1] !== 800 || !info()[3]))
      return requestAnimationFrame(measure)
    start ??= t
    frames++
    if (t - start >= 5000) report(((frames - 1) * 1000) / (t - start))
    else requestAnimationFrame(measure)
  }
  report(0)
  requestAnimationFrame(measure)
}
