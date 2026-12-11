import { $, $$, clamp, reduce, ic, I, T, L, an, flip, roll, fit, dot } from './common.mjs'
import { ago } from './store.mjs'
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
    mask = null,
    maskKey = '',
    rip = []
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
  function hero(t, snap) {
    const display = get('#dots')
    if (display.getBoundingClientRect().bottom <= 0) return
    const F = fit(display)
    if (!F) return
    const [g, W, Hh] = F,
      cols = +L.cols,
      s = W / cols,
      rows = Math.ceil(Hh / s),
      n = cols * rows
    if (!grid || grid.length != n) grid = new Float32Array(n * 1)
    const txt = M[mode].v() == '—' ? '—' : mode == 'net' ? M.net.v() : M[mode].v() + M[mode].u,
      key = txt + cols + rows
    if (key != maskKey) {
      maskKey = key
      grid.signature = null
      off.width = cols
      off.height = rows
      const o = off.getContext('2d', { willReadFrequently: true })
      let z = rows * 0.6
      o.font = `800 ${z}px Inter,sans-serif`
      z = Math.min(z, (z * cols * 0.86) / o.measureText(txt).width)
      o.font = `800 ${z}px Inter,sans-serif`
      o.textAlign = 'center'
      o.textBaseline = 'middle'
      o.fillText(txt, cols / 2, rows * 0.51)
      mask = o.getImageData(0, 0, cols, rows).data
    }
    if (!grid.m || grid.m.length != n) grid.m = new Float32Array(n)
    const now = performance.now() / 1000
    rip = rip.filter((q) => now - q.t < 1.6)
    const k = snap ? 1 : 0.13,
      R = s * 0.5,
      ink = getComputedStyle(root).getPropertyValue('--fink').trim()
    // WebKit rasterises every segment in a path, even when the field has
    // converged. Cache the stationary foreground separately after the blend.
    const signature = key + ':' + L.shape + ':' + s
    if (signature !== grid.signature) {
      grid.signature = signature
      grid.frames = 0
    }
    const moving = grid.frames < 80
    if (moving) grid.figures = new Path2D()
    grid.frames = snap ? 80 : grid.frames + 1
    const big = grid.figures,
      sm = new Path2D()
    // Once stable, the covered points only need updates during a ripple.
    const settled = !moving && !rip.length
    for (let j = 0, i = 0; j < rows; j++)
      for (let c = 0; c < cols; c++, i++) {
        if (settled && mask[i * 4 + 3] > 30) continue
        let v = field((c + 0.5) / cols, (j + 0.5) / rows, t, rows)
        for (const q of rip) {
          const a = now - q.t,
            d = Math.hypot(c * s - q.x, j * s - q.y)
          v += 1.1 * Math.exp(-Math.abs(d - a * 260) * 0.05) * (1 - a / 1.6)
        }
        const m = mask[i * 4 + 3] / 255
        grid[i] += (clamp(v, 0, 1.25) - grid[i]) * k
        grid.m[i] += (m - grid.m[i]) * k
        const a = grid.m[i],
          x = (c + 0.5) * s,
          y = (j + 0.5) * s
        if (a > 0.12) {
          if (moving) dot(big, x, y, R * (0.35 + 0.68 * a))
        } else dot(sm, x, y, R * 0.78 * grid[i])
      }
    g.fillStyle = ink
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
    get('#c1').textContent = phone ? (S.model ?? '—') : c[0]
    get('#c2').textContent = phone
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
  const poke = (e) => {
    if (reduce || L.speed == 0) return
    const b = get('#dots').getBoundingClientRect(),
      n = performance.now() / 1000
    if (rip.length && n - rip[rip.length - 1].t < 0.09) return
    rip.push({ x: e.clientX - b.x, y: e.clientY - b.y, t: n })
    if (rip.length > 7) rip.shift()
  }
  get('#dots').addEventListener('pointerdown', poke)
  get('#dots').addEventListener('pointermove', poke)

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
  return {
    live,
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
