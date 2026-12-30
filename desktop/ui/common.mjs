import { drawOrb } from './orbs.mjs'
const $ = (s) => document.querySelector(s),
  $$ = (s) => [...document.querySelectorAll(s)],
  clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)),
  rnd = (a, b) => a + Math.random() * (b - a)
const media = matchMedia('(prefers-reduced-motion:reduce)')
let reduce = matchMedia('(prefers-reduced-motion:reduce)').matches
const ic = (d) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`
const I = {
  files: '<path d="M4 5h16v11H11l-4 4v-4H4zM8 9h8M8 12h5"/>',
  link: '<rect x="6" y="2" width="12" height="20" rx="4"/><path d="M11 18h2"/>',
  home: '<rect x="4" y="5" width="16" height="11" rx="2"/><path d="M2 20h20"/>',
  agents: '<circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="9" stroke-dasharray="1 4.6"/>',
  processes: '<path d="M4 6h16M4 12h11M4 18h6"/>',
  day: '<path d="M4 19v-5M9 19V9M14 19v-8M19 19V5"/>',
  look: '<path d="M4 8h9M19 8h1M4 16h1M11 16h9"/><circle cx="16" cy="8" r="2.6"/><circle cx="8" cy="16" r="2.6"/>',
  notifications: '<path d="M6 17V11a6 6 0 0112 0v6l2 2H4ZM10 22h4"/>',
  messages: '<path d="M3 6h18v13H3ZM3 7l9 7 9-7"/>',
  calls: '<path d="M6 3h4l2 5-3 2a12 12 0 005 5l2-3 5 2v4a3 3 0 01-3 3A15 15 0 013 6a3 3 0 013-3Z"/>',
  photos: '<path d="M4 5h16v14H4ZM4 16l5-5 4 4 3-3 4 4M15.5 9h.01"/>',
  go: '<path d="M9 5l7 7-7 7"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  wide: '<path d="M8 8l-4 4 4 4M16 8l4 4-4 4M4 12h16"/>',
}

/* look */
const T = {
  vermilion: { n: 'Vermilion', f: '#ff4b2b', i: '#1b0703', a: '#ff6a4d' },
  cobalt: { n: 'Cobalt', f: '#2f4bff', i: '#f4f2ff', a: '#93a3ff' },
  lime: { n: 'Lime', f: '#c9f03a', i: '#151a02', a: '#c9f03a' },
  rose: { n: 'Rose', f: '#ff9fc8', i: '#2d0619', a: '#ff9fc8' },
  bone: { n: 'Bone', f: '#e8e2d8', i: '#171310', a: '#e8e2d8' },
  ember: { n: 'Ember', f: '#2a1511', i: '#ff7657', a: '#ff7657' },
}
let L = {
  theme: 'vermilion',
  ground: 'night',
  shape: 'round',
  cols: '54',
  speed: reduce ? '0' : '1',
}
try {
  Object.assign(L, JSON.parse(localStorage.look || '{}'))
} catch {}
if (![40, 54, 72].includes(+L.cols)) L.cols = '54'
if (!['0', '0.5', '1'].includes(String(L.speed))) L.speed = '1'
if (!Object.hasOwn(T, L.theme)) L.theme = 'vermilion'
/* helpers */
const spring = 'cubic-bezier(.3,1.35,.4,1)'
const an = (e, k, o) =>
  document.hidden ||
  !e.closest('.screen.on,#detail.on,nav') ||
  reduce ||
  L.speed == 0 ||
  L.speed == '0'
    ? null
    : e.animate(k, { duration: 520, easing: spring, fill: 'backwards', ...o })
function flip(box, fn, skip) {
  const m = new Map([...box.children].map((e) => [e.dataset.id, e.getBoundingClientRect()]))
  fn()
  for (const e of box.children) {
    if (e === skip) continue
    const a = m.get(e.dataset.id),
      b = e.getBoundingClientRect()
    if (!a)
      an(e, [
        { scale: 0.6, opacity: 0 },
        { scale: 1, opacity: 1 },
      ])
    else if (a.x != b.x || a.y != b.y)
      an(e, [{ translate: `${a.x - b.x}px ${a.y - b.y}px` }, { translate: '0 0' }])
  }
}
function roll(el, str) {
  str = String(str)
  if (el._s === str) return
  if (!el._s || el._s.replace(/\d/g, '#') !== str.replace(/\d/g, '#')) {
    el.innerHTML = [...str]
      .map((c) =>
        /\d/.test(c)
          ? `<span class="dg"><i>${[...'0123456789'].map((d) => `<b>${d}</b>`).join('')}</i></span>`
          : `<span>${c === ' ' ? '\u00a0' : c}</span>`, // a plain space alone in its box has no width
      )
      .join('')
  }
  el._s = str
  ;[...str].forEach((c, i) => {
    const q = el.children[i].firstElementChild
    if (q) q.style.transform = `translateY(${-c * 10}%)`
  })
}
let isleT
function say(t) {
  $('#isle span').textContent = t
  $('#isle').classList.add('on')
  clearTimeout(isleT)
  isleT = setTimeout(() => $('#isle').classList.remove('on'), 3000)
  navigator.vibrate?.(12)
}
function fit(c) {
  const d = Math.min(devicePixelRatio || 1, 2),
    w = c.clientWidth,
    h = c.clientHeight
  if (!w) return null
  if (c.width != Math.round(w * d) || c.height != Math.round(h * d)) {
    c.width = Math.round(w * d)
    c.height = Math.round(h * d)
  }
  const g = c.getContext('2d')
  g.setTransform(d, 0, 0, d, 0, 0)
  g.clearRect(0, 0, w, h)
  return [g, w, h]
}
function dot(g, x, y, r) {
  if (r < 0.25) return
  if (L.shape == 'square') g.rect(x - r * 0.9, y - r * 0.9, r * 1.8, r * 1.8)
  else if (L.shape == 'diamond') {
    g.moveTo(x, y - r * 1.15)
    g.lineTo(x + r * 1.15, y)
    g.lineTo(x, y + r * 1.15)
    g.lineTo(x - r * 1.15, y)
    g.closePath()
  } else {
    g.moveTo(x + r, y)
    g.arc(x, y, r, 0, 6.284)
  }
}
/* orbs */
function orb(c, t, still = false) {
  const F = fit(c)
  if (F) drawOrb(F[0], F[1], c.dataset.orb, c.dataset.key ?? c.dataset.orb, t, still)
}

media.onchange = () => {
  reduce = media.matches
  dispatchEvent(new Event('resize'))
}
export { $, $$, clamp, rnd, reduce, ic, I, T, L, an, flip, roll, say, fit, dot, orb }
