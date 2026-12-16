import { $, $$, clamp, reduce, ic, I, T, L, an, flip, roll, fit, dot } from './common.mjs'
import { ago } from './store.mjs'
import { Fluid } from './fluid.mjs'
export function panel(root, { M, H, S }, phone = false) {
  const key = phone ? 'phoneTiles' : 'laptopTiles'
  const get = (selector) => root.querySelector(selector.replace('#', phone ? '#p-' : '#'))
  const all = (selector) => [...root.querySelectorAll(selector.replace('#', phone ? '#p-' : '#'))]
  let mode = 'batt',
    tiles = [
      ['batt', 0],
      ['cpu', 0],
      ['mem', 1],
      ['temp', 0],
      ['net', 0],
    ],
    edit = false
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
    const f = lev[mode]
    if (f == null) return 0.13
    if (mode == 'batt') {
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
    if (mode == 'cpu') {
      if (!S.core2?.length) return 0.13
      const p = x * S.core2.length,
        i = Math.min(S.core2.length - 1, Math.floor(p)),
        e = p - i
      if (e < 0.12) return 0
      return 1 - y < S.core2[i] ? 0.85 : 0.13
    }
    if (mode == 'mem') {
      const q = (Math.floor((1 - y) * 12) + x) / 12
      return q < f ? 0.6 + 0.25 * Math.sin(x * 14 + y * 9 - t * 1.5) : 0.13
    }
    if (mode == 'temp') {
      const d = Math.hypot((x - 0.5) * 1.1, y - 1.05)
      return clamp(f * 1.75 - d + Math.sin(d * 22 - t * 3) * 0.13, 0.1, 1)
    }
    if (mode == 'net') {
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
    const txt = M[mode].v() == '—' ? '—' : mode == 'net' ? M.net.v() : M[mode].v() + M[mode].u,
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
      z = Math.min(z, (z * cols * 0.86) / o.measureText(txt).width)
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
          const a = shift[0] * life,
            b = shift[1] * life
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
          x += (X / d) * e * 0.9 * life
          y += (Y / d) * e * 0.9 * life
        }
        V[i] += (clamp(v, 0, 1.25) - V[i]) * k
        const a = (Mk[i] += (mask[i] - Mk[i]) * km)
        if (a > 0.12) dot(big, x * s, y * s, R * (0.35 + 0.68 * a) * swell)
        else dot(sm, x * s, y * s, R * 0.78 * V[i] * swell)
      }
    }
    g.fillStyle = getComputedStyle(root).getPropertyValue('--fink').trim()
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
      off = n - h.length
    g.fillStyle = getComputedStyle(e).color
    const lo = new Path2D()
    g.beginPath()
    for (let c = 0; c < n; c++)
      for (let j = 0; j < 4; j++) {
        const v = c < off ? (S.heavy != null ? h[0] : null) : h[c - off]
        if (v == null) continue
        const y = Hh - 4 - j * 7.3
        v * 4 > j + 0.35 || j == 0 ? dot(g, c * 7 + 3.5, y, 2.5) : dot(lo, c * 7 + 3.5, y, 1)
      }
    g.fill()
    g.globalAlpha = 0.4
    g.fill(lo)
    g.globalAlpha = 1
  }
  const tileHTML = ([k, w]) =>
    `<div class="tile${w ? ' wide' : ''}" data-id="${k}"><button class="m" aria-label="${M[k].n}"><span class="n">${M[k].n}</span><span class="v"><span class="num"></span><small>${M[k].u}</small></span><canvas></canvas></button><button class="x hide" aria-label="Hide ${M[k].n}">${ic(I.x)}</button><button class="x size" aria-label="Resize ${M[k].n}">${ic(I.wide)}</button></div>`
  function drawTiles() {
    if (!tiles.some(([k]) => k === mode) && tiles.length) mode = tiles[0][0]
    try {
      localStorage[key] = JSON.stringify(tiles)
    } catch {}
    get('#tiles').innerHTML = tiles.map(tileHTML).join('')
    const h = Object.keys(M).filter((k) => !tiles.some((t) => t[0] == k))
    get('#add').innerHTML = edit
      ? h.map((k) => `<button class="chip" data-add="${k}">Add ${M[k].n}</button>`).join('')
      : ''
    live()
  }
  function live() {
    if (!root.offsetWidth || !get('#dots').offsetWidth) return
    for (const e of all('#tiles .tile')) {
      const k = e.dataset.id
      e.classList.toggle('on', k == mode)
      const b = e.querySelector('.num')
      b.style.display = 'flex'
      roll(b, M[k].v())
      e.querySelector('small').hidden = M[k].v() == '—'
      e.querySelector('.m').setAttribute('aria-label', `${M[k].n} ${M[k].v()}${M[k].u}`)
      spark(e.querySelector('canvas'), k)
    }
    const c = M[mode].c()
    get('#live').title = phone
      ? (S.model ?? '—') + ' · ' + (S.network ?? '—') + ' · ' + ago(S.seen)
      : get('#live').textContent
    const power = phone && mode === 'batt' && S.charging != null
    get('#c1').textContent = phone && !power ? (S.model ?? '—') : c[0]
    get('#c2').textContent = phone && !power
      ? ({ wifi: 'Wi-Fi', mobile: 'Mobile', none: 'No network', other: 'Other' }[S.network] ??
          '—') +
        ' · ' +
        (S.seen == null ? '—' : ago(S.seen).replace('Now', 'Just now'))
      : c[1]
    get('#dots').setAttribute('aria-label', `${M[mode].n} ${M[mode].v()}${M[mode].u}`)
  }
  /* tiles: tap, hold, drag */
  function setEdit(v) {
    edit = v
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
    dr = null,
    skipClick = false
  const box = get('#tiles')
  box.addEventListener('pointerdown', (e) => {
    const el = e.target.closest('.tile')
    if (!el || e.target.closest('.x')) return
    skipClick = false
    if (!edit) {
      const x = e.clientX,
        y = e.clientY
      hold = setTimeout(() => {
        skipClick = true
        setEdit(true)
        navigator.vibrate?.(25)
      }, 480)
      hold.x = x
      hold.y = y
      return
    }
    dr = { el, x: e.clientX, y: e.clientY, ox: 0, oy: 0 }
    el.classList.add('drag')
    box.setPointerCapture(e.pointerId)
  })
  const stop = () => {
    clearTimeout(hold)
    if (!dr) return
    const el = dr.el
    const tr = el.style.translate
    el.style.translate = ''
    el.classList.remove('drag')
    an(el, [{ translate: tr || '0 0' }, { translate: '0 0' }])
    dr = null
    try {
      localStorage[key] = JSON.stringify(tiles)
    } catch {}
    skipClick = true
  }
  box.addEventListener('pointermove', (e) => {
    if (Math.abs(e.movementX) + Math.abs(e.movementY) > 4) clearTimeout(hold)
    if (!dr) return
    const { el } = dr
    el.style.translate = `${e.clientX - dr.x}px ${e.clientY - dr.y}px`
    const o = [...box.children].find((c) => {
      if (c === el) return false
      const l = c.offsetLeft,
        t = c.offsetTop,
        b = box.getBoundingClientRect(),
        x = e.clientX - b.x + box.offsetLeft,
        y = e.clientY - b.y + box.offsetTop
      return x > l + 20 && x < l + c.offsetWidth - 20 && y > t + 20 && y < t + c.offsetHeight - 20
    })
    if (o) {
      const l0 = el.offsetLeft,
        t0 = el.offsetTop,
        K = [...box.children],
        i = K.indexOf(el),
        j = K.indexOf(o)
      flip(box, () => (i < j ? o.after(el) : o.before(el)), el)
      dr.x += el.offsetLeft - l0
      dr.y += el.offsetTop - t0
      el.style.translate = `${e.clientX - dr.x}px ${e.clientY - dr.y}px`
      tiles = [...box.children].map((c) => tiles.find((t) => t[0] == c.dataset.id))
      navigator.vibrate?.(6)
    }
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
        tiles = tiles.filter((t) => t[0] != k)
        drawTiles()
      })
      return
    }
    if (e.target.closest('.size')) {
      flip(box, () => {
        const t = tiles.find((t) => t[0] == k)
        t[1] = t[1] ? 0 : 1
        drawTiles()
      })
      return
    }
    if ((skipClick && e.detail) || edit) {
      skipClick = false
      return
    }
    mode = k
    navigator.vibrate?.(10)
    an(el, [{ scale: 0.93 }, { scale: 1 }])
    live()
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
    const i = tiles.findIndex((t) => t[0] == el.dataset.id),
      j = clamp(i + d, 0, tiles.length - 1)
    flip(box, () => {
      ;[tiles[i], tiles[j]] = [tiles[j], tiles[i]]
      drawTiles()
    })
    box.children[j].querySelector('.m').focus()
  })
  get('#add').addEventListener('click', (e) => {
    const k = e.target.dataset.add
    if (k)
      flip(box, () => {
        tiles.push([k, 0])
        drawTiles()
      })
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
    const ks = tiles.map((q) => q[0])
    if (ks.length < 2) return
    mode = ks[(ks.indexOf(mode) + d + ks.length) % ks.length]
    navigator.vibrate?.(8)
    live()
    if (quiet()) paint(clock, true)
  }

  if (phone)
    tiles = [
      ['batt', 0],
      ['mem', 0],
      ['disk', 0],
      ['temp', 0],
    ]
  try {
    const saved = JSON.parse(localStorage[key])
    if (Array.isArray(saved) && saved.every(([k]) => Object.hasOwn(M, k))) tiles = saved
  } catch {}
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
    tiles = tiles.filter(([k]) => k !== 'batt')
    drawTiles()
  }
  // Runs after layout and before the browser paints, so a cleared or stretched canvas is never seen.
  let shape = ''
  new ResizeObserver(() => {
    const next = shown.clientWidth + 'x' + shown.clientHeight + 'x' + box.clientWidth
    if (next === shape || !shown.clientWidth) return
    shape = next
    for (const e of all('#tiles .tile')) spark(e.querySelector('canvas'), e.dataset.id)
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
    select(k) {
      mode = k
    },
    reset() {
      maskKey = ''
    },
  }
}
