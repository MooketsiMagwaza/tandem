import { $, $$, clamp, reduce, ic, I, T, L, an, flip, roll, fit, dot } from './common.mjs'
import { ago } from './store.mjs'
import { Fluid } from './fluid.mjs'
import { mend, swap } from './figures.mjs'
/** How far the dots go along with the pointer. More than this and the number under it cannot be read. */
const GIVE = 0.4
const first = {
  laptop: { v: 2, hero: 'batt', items: [['cpu', 0], ['mem', 0], ['plans', 1], ['temp', 0], ['files', 0]] },
  phone: { v: 2, hero: 'batt', items: [['mem', 0], ['disk', 0], ['temp', 1]] },
}
/** `extra` are tiles that are not readings, `why` words a missing one, and `coming` says if there is hope of it. */
export function panel(root, { M, H, S }, phone, { extra = {}, why, coming }) {
  const key = phone ? 'phoneTiles' : 'laptopTiles'
  const get = (selector) => root.querySelector(selector.replace('#', phone ? '#p-' : '#'))
  const all = (selector) => [...root.querySelectorAll(selector.replace('#', phone ? '#p-' : '#'))]
  const known = [...Object.keys(M), ...Object.keys(extra)],
    start = first[phone ? 'phone' : 'laptop'],
    name = (k) => (M[k] ?? extra[k]).n,
    none = (k) => M[k].v() === '—' || M[k].f() == null
  let stored = null
  try {
    stored = JSON.parse(localStorage[key])
  } catch {}
  // Every change makes a new layout, so going back is only a matter of keeping the old ones.
  let layout = mend(stored, known, Object.keys(M), start),
    past = [],
    edit = false
  function set(next, keep = true) {
    if (keep && next !== layout) past = [...past, layout].slice(-10)
    layout = next
    try {
      localStorage[key] = JSON.stringify(layout)
    } catch {}
  }
  /* the display */
  let grid = null,
    maskKey = '',
    rip = [],
    unit = 10,
    sized = 0,
    before = 0,
    clock = 0
  const fluid = new Fluid(),
    shift = [0, 0]
  const off = document.createElement('canvas')
  const hash = (n) => {
    const s = Math.sin(n * 127.1) * 43758.5
    return s - Math.floor(s)
  }
  let lev = {}
  for (const k in M) lev[k] = M[k].f()
  function field(x, y, t, r) {
    const f = lev[layout.hero]
    // Nothing to draw yet: a light passes over the empty field while there is hope of a reading.
    if (f == null) return coming() ? 0.2 + 0.6 * Math.exp(-(((x + y * 0.4) / 1.4 - ((t * 0.42) % 1.5) + 0.25) ** 2) * 70) : 0.2
    if (layout.hero == 'batt') {
      const s =
        1 - f * 0.98 + Math.sin(x * 7 + t * 1.6) * 0.022 + Math.sin(x * 13 - t * 2.3) * 0.012
      if (y < s) return 0.14
      let v = 0.62 + 0.2 * Math.sin(y * 20 - t * 2 + x * 5)
      if (S.charging) {
        const c = hash(Math.floor(x * 18)),
          b = (c * 9 + t * (0.12 + c * 0.2)) % 1
        if (Math.abs(1 - y - b) < 0.03) v = 1.05
      }
      return v
    }
    if (layout.hero == 'cpu') {
      if (!S.core2?.length) return 0.13
      const p = x * S.core2.length,
        i = Math.min(S.core2.length - 1, Math.floor(p)),
        e = p - i
      if (e < 0.12) return 0
      return 1 - y < S.core2[i] ? 0.85 : 0.13
    }
    if (layout.hero == 'mem') {
      const q = (Math.floor((1 - y) * 12) + x) / 12
      return q < f ? 0.6 + 0.25 * Math.sin(x * 14 + y * 9 - t * 1.5) : 0.13
    }
    if (layout.hero == 'temp') {
      const d = Math.hypot((x - 0.5) * 1.1, y - 1.05)
      return clamp(f * 1.75 - d + Math.sin(d * 22 - t * 3) * 0.13, 0.1, 1)
    }
    if (layout.hero == 'net') {
      const l = Math.floor((y * r) / 2),
        h = hash(l + 3),
        q = x * 0.8 - t * (0.12 + f * 0.5) * (0.5 + h) + h * 7
      return q - Math.floor(q) < 0.2 + f * 0.3
        ? (0.85 * (q - Math.floor(q))) / (0.2 + f * 0.3) + 0.15
        : 0.1
    }
    const a = (Math.atan2(x - 0.5, -(y - 0.5)) / 6.283 + 1) % 1,
      d = Math.hypot(x - 0.5, y - 0.5)
    return d > 0.33 && d < 0.52 ? (a < f ? 0.8 : 0.22) : 0.08
  }
  // Keeps the picture when the window changes shape: the old dots are resampled into the new grid.
  function regrid(cols, rows) {
    const n = cols * rows,
      next = { cols, rows, v: new Float32Array(n), m: new Float32Array(n), mask: new Float32Array(n) }
    if (grid)
      for (let j = 0, i = 0; j < rows; j++) {
        const from = Math.min(grid.rows - 1, Math.floor(((j + 0.5) * grid.rows) / rows)) * grid.cols
        for (let c = 0; c < cols; c++, i++) {
          const k = from + Math.min(grid.cols - 1, Math.floor(((c + 0.5) * grid.cols) / cols))
          next.v[i] = grid.v[k]
          next.m[i] = grid.m[k]
        }
      }
    if (grid) sized = performance.now()
    grid = next
    maskKey = ''
    fluid.size(cols, rows)
  }
  function hero(t, snap) {
    const display = get('#dots'),
      place = display.getBoundingClientRect()
    if (place.bottom <= 0 || place.top >= innerHeight) return
    const F = fit(display)
    if (!F) return
    const [g, W, Hh] = F
    // Short windows get smaller dots, so the figure always has enough of them to be read.
    const s = (unit = Math.min(W / +L.cols, (Hh * 54) / (+L.cols * 26))),
      cols = Math.ceil(W / s - 0.01),
      rows = Math.ceil(Hh / s - 0.01)
    if (!grid || grid.cols !== cols || grid.rows !== rows) regrid(cols, rows)
    const mode = layout.hero,
      txt = none(mode) ? '' : layout.hero == 'net' ? M.net.v() : M[mode].v() + M[mode].u,
      top = get('#dots').nextElementSibling,
      cap = top.nextElementSibling
    // The figure sits in the space the caption and Edit leave free.
    const y0 = top.offsetTop + top.offsetHeight,
      y1 = cap.offsetTop,
      room = Math.max(40, y1 - y0) / s,
      middle = (y0 + y1) / 2 / s,
      key = [txt, cols, rows, room | 0, middle | 0].join()
    if (key != maskKey) {
      maskKey = key
      off.width = cols
      off.height = rows
      const o = off.getContext('2d', { willReadFrequently: true })
      let z = Math.min(rows * 0.6, room * 1.2)
      o.font = `800 ${z}px Inter,sans-serif`
      z = Math.min(z, (z * cols * 0.86) / (o.measureText(txt).width || 1))
      o.font = `800 ${z}px Inter,sans-serif`
      o.textAlign = 'center'
      o.textBaseline = 'alphabetic'
      o.fillText(txt, cols / 2, middle + z * 0.364)
      const px = o.getImageData(0, 0, cols, rows).data
      for (let i = 0; i < grid.mask.length; i++) grid.mask[i] = px[i * 4 + 3] / 255
    }
    const now = performance.now(),
      sec = now / 1000
    if (!snap) fluid.advance((now - before) / 1000)
    else if (fluid.awake) fluid.stop()
    before = now
    rip = rip.filter((q) => sec - q.t < 1.6)
    const k = snap ? 1 : 0.13,
      km = snap || now - sized < 160 ? 1 : 0.13,
      R = s * 0.5,
      life = snap ? 0 : Math.min(1, +L.speed),
      flow = fluid.awake,
      big = new Path2D(),
      sm = new Path2D(),
      { v: V, m: Mk, mask } = grid
    for (let j = 0, i = 0; j < rows; j++) {
      // At rest: a slow current, under half a dot wide. Split by row and column so it costs nothing.
      const swayX = life * 0.26 * Math.sin(t * 0.7 + j * 0.24),
        liftY = life * 0.12 * Math.sin(t * 0.43 - j * 0.17)
      for (let c = 0; c < cols; c++, i++) {
        let v = field((c + 0.5) / cols, (j + 0.5) / rows, t, rows),
          x = c + 0.5 + swayX,
          y = j + 0.5 + liftY + life * 0.24 * Math.sin(t * 0.55 + c * 0.2),
          swell = 1
        if (flow) {
          fluid.at(c + 0.5, j + 0.5, shift)
          const a = shift[0] * life * GIVE,
            b = shift[1] * life * GIVE
          x += a
          y += b
          swell += Math.min(0.32, Math.hypot(a, b) * 0.11)
        }
        for (const q of rip) {
          const a = sec - q.t,
            X = c + 0.5 - q.x,
            Y = j + 0.5 - q.y,
            d = Math.hypot(X, Y) + 0.01,
            e = Math.exp(-(((d - a * 27) / 3.2) ** 2)) * (1 - a / 1.6)
          if (e < 0.01) continue
          v += 0.8 * e
          x += (X / d) * e * 0.5 * life
          y += (Y / d) * e * 0.5 * life
        }
        V[i] += (clamp(v, 0, 1.25) - V[i]) * k
        const a = (Mk[i] += (mask[i] - Mk[i]) * km)
        if (a > 0.12) dot(big, x * s, y * s, R * (0.35 + 0.68 * a) * swell)
        else dot(sm, x * s, y * s, R * 0.78 * V[i] * swell)
      }
    }
    g.fillStyle = getComputedStyle(shown).getPropertyValue('--fink').trim()
    g.globalAlpha = L.theme == 'ember' ? 0.36 : 0.34
    g.fill(sm)
    g.globalAlpha = 1
    g.fill(big)
  }
  /* renderers */
  function spark(e, k) {
    const F = fit(e)
    if (!F) return
    const [g, W, Hh] = F,
      n = Math.floor(W / 7),
      h = H[k].slice(-n),
      off = n - h.length,
      rows = Math.max(4, Math.floor(Hh / 7.3))
    g.fillStyle = getComputedStyle(e).color
    const lo = new Path2D()
    g.beginPath()
    for (let c = 0; c < n; c++)
      for (let j = 0; j < rows; j++) {
        const v = c < off ? (S.heavy != null ? h[0] : null) : h[c - off]
        const y = Hh - 4 - j * 7.3
        if (v == null) {
          dot(lo, c * 7 + 3.5, y, 1)
          continue
        }
        v * rows > j + 0.35 || j == 0 ? dot(g, c * 7 + 3.5, y, 2.5) : dot(lo, c * 7 + 3.5, y, 1)
      }
    g.fill()
    g.globalAlpha = 0.4
    g.fill(lo)
    g.globalAlpha = 1
  }
  /** Small, wide, and for a reading also large. */
  const sizes = (k) => (extra[k] ? [0, 1] : [0, 1, 2])
  const tileHTML = ([k, w]) =>
    `<div class="tile${w || extra[k]?.wide ? ' wide' : ''}${w === 2 && !extra[k] ? ' tall' : ''}${extra[k] ? ' extra' : ''}" data-id="${k}"><button class="m" aria-label="${name(k)}">${
      extra[k] ? `<span class="n">${name(k)}</span></button><div class="what"></div>` : `<span class="n">${name(k)}</span><span class="v"><span class="num"></span><small>${M[k].u}</small></span><canvas></canvas></button>`
    }<button class="x hide" aria-label="Remove ${name(k)}">${ic(I.x)}</button>${extra[k]?.wide ? '' : `<button class="x size" aria-label="Resize ${name(k)}">${ic(I.corner)}</button>`}</div>`
  function drawTiles() {
    get('#tiles').innerHTML = layout.items.map(tileHTML).join('')
    const left = known.filter((k) => k !== layout.hero && !layout.items.some((t) => t[0] === k)),
      add = get('#add')
    add.className = edit ? 'shelf' : ''
    add.replaceChildren()
    if (edit) {
      const bar = document.createElement('div')
      bar.className = 'chips'
      for (const [text, off, act] of [
        ['Undo', !past.length, () => ((layout = past.at(-1)), (past = past.slice(0, -1)), set(layout, false))],
        ['Reset', JSON.stringify(layout) === JSON.stringify(start), () => set(structuredClone(start))],
      ]) {
        const b = document.createElement('button')
        b.className = 'chip'
        b.textContent = text
        b.disabled = off
        b.onclick = () => flip(box, () => (act(), drawTiles()))
        bar.append(b)
      }
      const title = document.createElement('strong')
      title.textContent = left.length ? 'Add a widget' : 'Every widget is on this page'
      const hint = document.createElement('p')
      hint.textContent = 'Drag a widget to move it. Pull its corner to resize it.'
      add.append(title, bar)
      const offers = document.createElement('div')
      offers.className = 'offers'
      for (const k of left) {
        const b = document.createElement('button')
        b.className = 'offer'
        b.dataset.add = k
        b.textContent = '+ ' + name(k)
        offers.append(b)
      }
      if (left.length) add.append(offers)
      add.append(hint)
    }
    live()
  }
  function live() {
    if (!root.offsetWidth || !get('#dots').offsetWidth) return
    for (const e of all('#tiles .tile')) {
      const k = e.dataset.id
      if (extra[k]) {
        extra[k].draw(e.querySelector('.what'))
        continue
      }
      const b = e.querySelector('.num'),
        gap = none(k)
      b.style.display = 'flex'
      e.classList.toggle('none', gap)
      roll(b, gap ? why(k) : M[k].v())
      e.querySelector('small').hidden = gap
      e.querySelector('.m').setAttribute('aria-label', `${M[k].n} ${gap ? why(k) : M[k].v() + M[k].u}. Show on the big display`)
      spark(e.querySelector('canvas'), k)
    }
    const mode = layout.hero
    const gap = none(mode),
      c = (gap ? [M[mode].n + ': ' + why(mode).toLowerCase(), ''] : M[mode].c()).map((t) => (t === '—' ? '' : t))
    const network = { wifi: 'Wi-Fi', mobile: 'Mobile', none: 'No network', other: 'Other network' }[S.network],
      seen = S.seen == null ? null : ago(S.seen).replace('Now', 'Just now')
    if (phone) get('#live').title = [S.model, network, seen].filter(Boolean).join(' · ')
    const power = phone && mode === 'batt' && S.charging != null
    get('#c1').textContent = phone && !power && !gap ? (S.model ?? M[mode].n) : c[0]
    get('#c2').textContent = phone && !power && !gap ? [network, seen].filter(Boolean).join(' · ') : c[1]
    get('#dots').setAttribute('aria-label', `${M[mode].n} ${gap ? why(mode) : M[mode].v() + M[mode].u}`)
  }
  /* tiles: tap, hold, drag */
  function setEdit(v) {
    edit = v
    dr = rs = null
    if (!v) past = []
    try {
      if (v) localStorage[key + 'Kept'] = 1
    } catch {}
    root.classList.toggle('edit', v)
    get('#editb').setAttribute('aria-pressed', v)
    get('#editb').textContent = v ? 'Done' : 'Edit'
    drawTiles()
  }
  get('#editb').onclick = () => setEdit(!edit)
  let hold,
    /** The tile being moved, and the one being resized. */
    dr = null,
    rs = null,
    skipClick = false
  const box = get('#tiles'),
    page = root.closest('.screen')
  /** From here the tile hangs on the pointer. `x` and `y` are where the pointer took it. */
  function lift(el, id, x, y) {
    dr = { el, x, y, cx: x, cy: y, scrolled: page.scrollTop, over: null, end: page.scrollHeight - page.clientHeight + 40 }
    el.classList.add('drag')
    box.setPointerCapture(id)
    requestAnimationFrame(along)
  }
  /** Near the top or the bottom of the window the page comes along. */
  function along() {
    if (!dr) return
    const b = page.getBoundingClientRect(),
      zone = 80,
      up = clamp((b.top + zone - dr.cy) / zone),
      down = clamp((dr.cy - b.bottom + zone + parseFloat(getComputedStyle(page).paddingBottom)) / zone),
      before = page.scrollTop
    // The tile itself hangs out below the page. Following it down there would never end.
    page.scrollTop = Math.min(before + Math.round((down - up) * 14), Math.max(before, dr.end))
    if (page.scrollTop !== before) carry()
    requestAnimationFrame(along)
  }
  /** Puts the tile under the pointer, and lets the others make room. */
  function carry() {
    const { el } = dr,
      put = () => (el.style.translate = `${dr.cx - dr.x}px ${dr.cy - dr.y + page.scrollTop - dr.scrolled}px`)
    put()
    const b = box.getBoundingClientRect(),
      x = dr.cx - b.x + box.offsetLeft,
      y = dr.cy - b.y + box.offsetTop,
      others = [...box.children].filter((c) => c !== el),
      last = others.at(-1),
      over = others.find((c) => x > c.offsetLeft && x < c.offsetLeft + c.offsetWidth && y > c.offsetTop && y < c.offsetTop + c.offsetHeight)
    // Two tiles trade places once. Only after the pointer has left the other one can they trade back.
    if (over ? over === dr.over : !last || y < last.offsetTop + last.offsetHeight || box.lastElementChild === el) {
      if (!over) dr.over = null
      return
    }
    dr.over = over ?? null
    const l0 = el.offsetLeft,
      t0 = el.offsetTop,
      K = [...box.children]
    flip(box, () => (!over ? box.append(el) : K.indexOf(el) < K.indexOf(over) ? over.after(el) : over.before(el)), el)
    dr.x += el.offsetLeft - l0
    dr.y += el.offsetTop - t0
    put()
    // It may have slid under the pointer again, and that is no wish to trade back.
    dr.items = [...box.children].map((c) => layout.items.find((t) => t[0] === c.dataset.id))
    navigator.vibrate?.(6)
  }
  const reshape = (el, w) => {
    el.classList.toggle('wide', w > 0)
    el.classList.toggle('tall', w === 2)
  }
  /** The size whose corner is closest to the pointer. */
  function pull(e) {
    const dx = e.clientX - rs.x,
      dy = e.clientY - rs.y
    if (Math.hypot(dx, dy) > 5) rs.moved = true
    if (!rs.moved) return
    const cell = (box.clientWidth + 10) / 2,
      // A tile on the right has no room to its right, so there pulling either way makes it wider.
      w = (rs.w ? 2 : 1) + (rs.w ? dx : Math.abs(dx)) / cell,
      h = (rs.w === 2 ? 2 : 1) + dy / 158,
      far = (s) => Math.hypot((s ? 2 : 1) - w, (s === 2 ? 2 : 1) - h),
      next = sizes(rs.k).reduce((a, b) => (far(b) < far(a) ? b : a))
    if (next === rs.now) return
    rs.now = next
    flip(box, () => reshape(rs.el, next), rs.el)
    if (!extra[rs.k]) spark(rs.el.querySelector('canvas'), rs.k)
  }
  const resize = (k, w) => set({ ...layout, items: layout.items.map((t) => (t[0] === k ? [k, w] : t)) })
  box.addEventListener('pointerdown', (e) => {
    const el = e.target.closest('.tile')
    if (!el || e.button || e.target.closest('.hide')) return
    skipClick = false
    if (e.target.closest('.size')) {
      const k = el.dataset.id,
        w = layout.items.find((t) => t[0] === k)[1]
      rs = { el, k, w, now: w, x: e.clientX, y: e.clientY }
      box.setPointerCapture(e.pointerId)
      return
    }
    if (edit) return lift(el, e.pointerId, e.clientX, e.clientY)
    const { clientX: x, clientY: y, pointerId } = e
    hold = setTimeout(() => {
      skipClick = true
      setEdit(true)
      navigator.vibrate?.(25)
      // Still held, so it can be moved right away.
      const now = box.querySelector(`[data-id="${el.dataset.id}"]`)
      if (now) lift(now, pointerId, x, y)
    }, 400)
    held = [x, y]
  })
  const stop = () => {
    clearTimeout(hold)
    if (rs) {
      const { k, w, now, moved } = rs
      rs = null
      skipClick = true
      // A click on the corner, without pulling, takes the next size.
      const all = sizes(k),
        next = moved ? now : all[(all.indexOf(w) + 1) % all.length]
      if (next !== w)
        flip(box, () => {
          resize(k, next)
          drawTiles()
        })
      return
    }
    if (!dr) return
    const { el, items } = dr,
      from = el.getBoundingClientRect(),
      id = el.dataset.id
    dr = null
    skipClick = true
    el.style.translate = ''
    el.classList.remove('drag')
    if (items) {
      set({ ...layout, items })
      drawTiles()
    }
    const now = box.querySelector(`[data-id="${id}"]`),
      to = now?.getBoundingClientRect()
    if (now) an(now, [{ translate: `${from.x - to.x}px ${from.y - to.y}px` }, { translate: '0 0' }], { duration: 260, easing: 'cubic-bezier(.2,.9,.25,1)' })
  }
  let held = [0, 0]
  box.addEventListener('pointermove', (e) => {
    if (Math.hypot(e.clientX - held[0], e.clientY - held[1]) > 8) clearTimeout(hold)
    if (rs) return pull(e)
    if (!dr) return
    dr.cx = e.clientX
    dr.cy = e.clientY
    carry()
  })
  addEventListener('pointerup', stop)
  addEventListener('pointercancel', stop)
  document.querySelector('#home').addEventListener('scroll', () => clearTimeout(hold))
  box.addEventListener('contextmenu', (e) => e.preventDefault())
  box.addEventListener('click', (e) => {
    const el = e.target.closest('.tile')
    if (!el) return
    const k = el.dataset.id
    if (e.target.closest('.hide')) {
      flip(box, () => {
        set({ ...layout, items: layout.items.filter((t) => t[0] !== k) })
        drawTiles()
      })
      return
    }
    // The pointer is dealt with where it lets go. This is for the keyboard.
    if (e.target.closest('.size')) {
      if (e.detail) return
      const all = sizes(k)
      flip(box, () => {
        resize(k, all[(all.indexOf(layout.items.find((t) => t[0] === k)[1]) + 1) % all.length])
        drawTiles()
      })
      box.querySelector(`[data-id="${k}"] .size`)?.focus()
      return
    }
    if ((skipClick && e.detail) || edit) {
      skipClick = false
      return
    }
    const i = layout.items.findIndex((t) => t[0] === k)
    if (extra[k]) return extra[k].open()
    select(k)
    navigator.vibrate?.(10)
    const now = box.querySelector(`[data-id="${layout.items[i]?.[0]}"]`)
    if (now) an(now, [{ scale: 0.93 }, { scale: 1 }])
    root
      .closest('.screen')
      .scrollTo({ top: 0, behavior: reduce || L.speed == '0' ? 'auto' : 'smooth' })
    if (reduce || L.speed == 0) paint(1, true)
  })
  box.addEventListener('keydown', (e) => {
    if (!edit) return
    const d = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -1, ArrowDown: 1 }[e.key],
      el = e.target.closest('.tile')
    if (!d || !el) return
    e.preventDefault()
    const items = [...layout.items],
      i = items.findIndex((t) => t[0] === el.dataset.id),
      j = clamp(i + d, 0, items.length - 1)
    flip(box, () => {
      ;[items[i], items[j]] = [items[j], items[i]]
      set({ ...layout, items })
      drawTiles()
    })
    box.children[j].querySelector('.m').focus()
  })
  /** A new widget comes first, right below the list it was picked from. */
  function bring(k) {
    set({ ...layout, items: [[k, extra[k]?.wide ? 1 : 0], ...layout.items] })
    drawTiles()
    return box.firstElementChild
  }
  get('#add').addEventListener('click', (e) => {
    const k = e.target.closest('[data-add]')?.dataset.add
    if (!k) return
    flip(box, () => bring(k))
    box.firstElementChild.classList.add('new')
  })
  // Or pull it out of the list, straight to where it should go.
  get('#add').addEventListener('pointerdown', (e) => {
    const k = e.target.closest('[data-add]')?.dataset.add
    if (!k || e.button) return
    const move = (m) => {
      if (m.pointerId !== e.pointerId || Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) < 8) return
      end()
      const el = bring(k),
        b = el.getBoundingClientRect()
      lift(el, m.pointerId, b.x + b.width / 2, b.y + b.height / 2)
      dr.cx = m.clientX
      dr.cy = m.clientY
      carry()
    }
    const end = () => {
      removeEventListener('pointermove', move)
      removeEventListener('pointerup', end)
      removeEventListener('pointercancel', end)
    }
    addEventListener('pointermove', move)
    addEventListener('pointerup', end)
    addEventListener('pointercancel', end)
  })
  /* the display: press and drag stir it, a flick changes what it shows */
  const shown = get('#dots'),
    quiet = () => reduce || L.speed == 0,
    spot = (e) => {
      const b = shown.getBoundingClientRect()
      return [(e.clientX - b.x) / unit, (e.clientY - b.y) / unit]
    }
  let flick = null
  function wave(e) {
    const [x, y] = spot(e)
    rip.push({ x, y, t: performance.now() / 1000 })
    if (rip.length > 4) rip.shift()
  }
  shown.addEventListener('pointerdown', (e) => {
    if (e.button) return
    flick = { id: e.pointerId, x: e.clientX, y: e.clientY, at: e.timeStamp }
    if (quiet()) return
    shown.setPointerCapture(e.pointerId)
    fluid.press(e.pointerId, ...spot(e))
    wave(e)
  })
  shown.addEventListener('pointermove', (e) => {
    if (quiet()) return
    // a mouse passing over stirs the dots lightly without pressing
    if (!fluid.hands.has(e.pointerId)) fluid.press(e.pointerId, ...spot(e), e.buttons > 0)
    fluid.move(e.pointerId, ...spot(e))
  })
  function letGo(e) {
    fluid.release(e.pointerId)
    if (flick?.id !== e.pointerId) return
    const dx = e.clientX - flick.x,
      fast = e.timeStamp - flick.at < 320
    if (e.type === 'pointerup' && fast && Math.abs(dx) > 50 && Math.abs(dx) > 2 * Math.abs(e.clientY - flick.y))
      cycle(dx < 0 ? 1 : -1)
    flick = null
  }
  for (const k of ['pointerup', 'pointercancel', 'pointerleave']) shown.addEventListener(k, letGo)
  function cycle(d) {
    // Only what is on the page, so a flick never brings in or drops a widget.
    const ks = Object.keys(M).filter((k) => k === layout.hero || layout.items.some((t) => t[0] === k))
    if (ks.length < 2) return
    select(ks[(ks.indexOf(layout.hero) + d + ks.length) % ks.length])
    navigator.vibrate?.(8)
    if (quiet()) paint(clock, true)
  }
  function select(k) {
    set(swap(layout, k), edit)
    drawTiles()
  }
  function paint(t, snap) {
    clock = t
    if (!get('#dots').offsetWidth) return
    for (const k in M) {
      const next = M[k].f()
      lev[k] = snap || next == null || lev[k] == null ? next : lev[k] + (next - lev[k]) * 0.06
    }
    S.core2 = S.cores.map((v, i) =>
      v == null ? null : snap || S.core2?.[i] == null ? v : S.core2[i] + (v - S.core2[i]) * 0.09,
    )
    hero(t, snap)
  }
  drawTiles()
  // A machine without a battery starts with its processor. A choice made by hand stays.
  let settled = false
  function withoutBattery() {
    if (settled) return
    settled = true
    try {
      if (localStorage[key + 'Kept']) return
    } catch {}
    if (layout.hero === 'batt') set(swap(layout, 'cpu'), false)
    set({ ...layout, items: layout.items.filter(([k]) => k !== 'batt') }, false)
    if (layout.items.some(([k]) => k === 'cpu') && layout.hero === 'cpu') set({ ...layout, items: layout.items.filter(([k]) => k !== 'cpu') }, false)
    drawTiles()
  }
  // Runs after layout and before the browser paints, so a cleared or stretched canvas is never seen.
  let shape = ''
  new ResizeObserver(() => {
    const next = shown.clientWidth + 'x' + shown.clientHeight + 'x' + box.clientWidth
    if (next === shape || !shown.clientWidth) return
    shape = next
    for (const e of all('#tiles .tile:not(.extra)')) spark(e.querySelector('canvas'), e.dataset.id)
    paint(clock, quiet())
  }).observe(root)
  return {
    live,
    withoutBattery,
    paint,
    setEdit,
    get editing() {
      return edit
    },
    select,
    reset() {
      maskKey = ''
    },
  }
}
