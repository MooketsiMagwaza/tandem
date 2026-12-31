import { $, I, clamp, dot, fit, ic } from './common.mjs'
import { ceiling, dayView, figure, names, shortly, stage, toolName } from './figures.mjs'
import { mark } from './plans.mjs'

const el = (tag, cls, text) => {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text != null) e.textContent = text
  return e
}
const series = ['CPU', 'Memory', 'Temp', 'Battery', 'Network', 'Power', 'Storage'],
  signs = ['%', '%', '°', '%', ' MB/s', ' W', '%'],
  short = (i) => signs[i].length < 2,
  spans = { 6: '6 hours', 24: '24 hours', 168: '7 days' }

/** Your phone or the laptop over the last hours: its readings under one cursor, and for the laptop what the agents did meanwhile. */
export function day(state, send, sample) {
  // Somebody at the laptop looks at the phone, as the phone shows the laptop.
  let device = 'phone',
    k = 3,
    hours = 24,
    // Follows the newest reading until a moment is picked.
    picked = null,
    view = dayView(null),
    from = null
  const reads = el('div', 'reads'),
    plot = el('div', 'plot'),
    edges = el('div', 'edges'),
    worked = el('div', 'worked'),
    wait = el('div', 'waiting')
  $('#day .pad').append(reads, plot, edges, worked, wait)
  const range = el('div', 'chips'),
    which = el('div', 'chips')
  $('#day .top').append(which, range)
  for (const d of ['phone', 'laptop']) {
    const b = el('button', 'chip', d === 'phone' ? 'Phone' : 'Laptop')
    b.dataset.d = d
    b.onclick = () => {
      device = d
      k = d === 'phone' ? 3 : 0
      picked = null
      ask()
      draw()
    }
    which.append(b)
  }
  /** Without a phone there is only the laptop to show. */
  const phone = () => sample ? 'demo' : (state.phone?.device_id ?? state.devices?.find((d) => d.kind === 'phone')?.id)
  const about = () => (device === 'phone' && phone() ? 'phone' : 'laptop')
  /** The history on screen. What is known about another phone is not about this one. */
  const known = () => {
    if (about() === 'laptop') return state.history
    return state.phoneHistory?.device_id === phone() ? state.phoneHistory : null
  }
  for (const [h, name] of Object.entries(spans)) {
    const b = el('button', 'chip', name)
    b.onclick = () => {
      hours = +h
      picked = null
      ask()
      draw()
    }
    b.dataset.h = h
    range.append(b)
  }
  series.forEach((name, i) => {
    const b = el('button')
    // Two short units fit beside the figure. These two do not, so they stand with the name.
    b.append(el('span', '', short(i) ? name : `${name},${signs[i]}`), el('b'))
    b.onclick = () => {
      k = i
      draw()
    }
    reads.append(b)
  })
  plot.innerHTML = `<div class="head"><strong></strong><span></span></div><canvas id="hist" tabindex="0" role="slider" aria-label="Time" aria-valuemin="0" aria-valuemax="47"></canvas><div class="hrs"></div><div class="steps"><button aria-label="Earlier">${ic(I.back)}</button><p></p><button aria-label="Later">${ic(I.go)}</button></div>`
  const canvas = plot.querySelector('canvas'),
    [back, on] = plot.querySelectorAll('.steps button')
  const sel = () => {
    const i = picked == null || !known() ? null : Math.floor((picked - known().start) / known().step_ms)
    return i != null && i >= 0 && i < 48 ? i : (view.last ?? 47)
  }
  const time = (ms) =>
    ms == null
      ? ''
      : new Date(ms).toLocaleString([], hours > 24 ? { weekday: 'short', hour: '2-digit', minute: '2-digit' } : { hour: '2-digit', minute: '2-digit' })
  function pick(i) {
    if (!known() || (i === sel() && picked != null)) return
    picked = view.at(clamp(i, 0, 47)) + known().step_ms / 2
    draw()
  }
  back.onclick = () => pick(sel() - 1)
  on.onclick = () => pick(sel() + 1)
  const scrub = (e) => {
    const b = canvas.getBoundingClientRect()
    pick(clamp(Math.floor(((e.clientX - b.x) / b.width) * 48), 0, 47))
  }
  canvas.onpointerdown = (e) => {
    canvas.setPointerCapture(e.pointerId)
    scrub(e)
  }
  canvas.onpointermove = (e) => {
    if (e.pointerType !== 'mouse' || e.buttons) scrub(e)
  }
  canvas.onkeydown = (e) => {
    const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
    if (!d) return
    e.preventDefault()
    pick(sel() + d)
  }
  function ask() {
    if (sample) state[about() === 'phone' ? 'phoneHistory' : 'history'] = sample(hours, about() === 'phone')
    else send('get_history', { hours, ...(about() === 'phone' && { device_id: phone() }) })
  }
  function chart(s, now) {
    const F = fit(canvas)
    if (!F) return
    const [g, W, H] = F,
      size = W / 48,
      high = H - 24,
      rows = Math.max(1, Math.floor(high / size)),
      css = getComputedStyle($('#phone')),
      ink = css.getPropertyValue('--ink'),
      acc = css.getPropertyValue('--acc'),
      values = view.series[k],
      top = ceiling(k, values)
    for (let c = 0; c < 48; c++) {
      if (values[c] == null) continue
      const v = values[c] / top,
        lens = 1 + 0.3 * Math.exp(-((c - s) ** 2) / 4),
        big = new Path2D(),
        small = new Path2D()
      for (let j = 0; j < rows; j++) {
        const lit = j === 0 || v * rows > j
        dot(lit ? big : small, (c + 0.5) * size, high - (j + 0.5) * size, size * (lit ? 0.4 : 0.13) * lens)
      }
      g.fillStyle = c === s ? ink : acc
      g.fill(big)
      g.fillStyle = ink
      g.globalAlpha = 0.2
      g.fill(small)
      g.globalAlpha = 1
    }
    g.fillStyle = ink
    g.globalAlpha = values[s] == null ? 0.6 : 0.25
    g.fillRect((s + 0.5) * size - 0.75, 0, 1.5, high)
    g.globalAlpha = 1
    // Runs that overlap get a line each, up to three.
    const ends = [0, 0, 0]
    for (const [r] of view.during(0, 47, now).sort((a, b) => a[0].start - b[0].start)) {
      const lane = ends.findIndex((e) => e <= r.start)
      if (lane < 0) continue
      ends[lane] = r.end ?? now
      const a = Math.max(0, ((r.start - known().start) / known().step_ms) * size),
        b = clamp(((ends[lane] - known().start) / known().step_ms) * size, a + 2, W)
      g.beginPath()
      g.roundRect(a, high + 5 + lane * 6, b - a, 3, 1.5)
      g.fill()
    }
  }
  function draw() {
    if (from !== known()) view = dayView((from = known()))
    const now = Date.now(),
      mobile = about() === 'phone',
      ready = !!known() && view.hours === hours,
      any = ready && view.last != null
    $('#day h2').textContent = 'Last ' + spans[hours]
    which.hidden = !phone()
    for (const b of which.children) b.setAttribute('aria-pressed', b.dataset.d === about())
    for (const b of range.children) b.setAttribute('aria-pressed', +b.dataset.h === hours)
    for (const e of [reads, plot, edges, worked]) e.hidden = !any || (mobile && e === worked)
    wait.hidden = any
    if (!any) {
      const now = stage(state)
      wait.dataset.moving = now !== 'offline' && !ready
      wait.replaceChildren(
        el('strong', '', ready ? 'Nothing recorded yet' : now === 'live' ? 'Fetching the last ' + spans[hours] : 'The chart goes here'),
        el(
          'p',
          '',
          ready
            ? mobile
              ? 'A reading is saved every 30 seconds while your phone is connected. The first ones appear within a minute.'
              : 'A reading is saved every 30 seconds while Tandem’s service runs. The first ones appear within a minute.'
            : now === 'live'
              ? ''
              : 'It comes from Tandem’s service on this laptop.',
        ),
      )
      return
    }
    if (!view.kept(k)) k = mobile ? 3 : 0
    const s = sel(),
      span = time(view.at(s)) + ' to ' + time(view.at(s + 1))
    ;[...reads.children].forEach((b, i) => {
      const v = view.series[i][s],
        n = b.lastChild
      b.setAttribute('aria-pressed', i === k)
      b.hidden = !view.kept(i)
      n.textContent = v != null ? figure(i, v) + (short(i) ? signs[i] : '') : view.covered(i) ? 'No reading' : 'No sensor'
      n.className = v == null ? 'words' : ''
    })
    plot.querySelector('.head strong').textContent = series[k]
    plot.querySelector('.head span').textContent = span
    canvas.setAttribute('aria-valuenow', s)
    canvas.setAttribute('aria-valuetext', `${span}, ${series[k]} ${reads.children[k].lastChild.textContent}${!short(k) && view.series[k][s] != null ? signs[k] : ''}`)
    plot.querySelector('.hrs').replaceChildren(...[0, 16, 32, 47].map((i) => el('span', '', i === 47 ? 'Now' : time(view.at(i)))))
    back.disabled = s === 0
    on.disabled = s === 47
    const totals = Object.keys(names).map((t) => [t, view.worked(t, now)])
    plot.querySelector('.steps p').textContent = mobile ? '' : totals.some(([, t]) => t) ? 'Lines show agents at work' : 'No agents worked in this time'
    chart(s, now)
    edges.replaceChildren(
      ...[
        ['Lowest', view.low(k)],
        ['Highest', view.high(k)],
      ].map(([name, i]) => {
        const b = el('button')
        b.append(el('span', '', name), el('b', '', i == null ? 'None' : figure(k, view.series[k][i]) + signs[k]), el('small', '', time(i == null ? null : view.at(i))))
        b.disabled = i == null
        b.onclick = () => pick(i)
        return b
      }),
    )
    const covered = view.covered(k)
    if (covered < 48) edges.append(el('p', '', `${covered} of 48 parts have readings. Gaps are when ${mobile ? 'your phone was not connected' : 'the laptop was off or asleep'}.`))
    const row = (tool, name, length) => {
      const e = el('div')
      e.append(mark(tool), el('span', '', name), el('b', '', length))
      return e
    }
    const here = view.during(s, s, now).sort((a, b) => b[1] - a[1])
    worked.replaceChildren(
      el('strong', '', 'Agents'),
      ...totals.map(([t, ms]) => row(t, names[t], ms ? shortly(ms) : 'Didn’t work')),
      el('small', '', span),
      ...(here.length
        ? here.slice(0, 5).map(([r, ms]) => row(r.tool, r.title ?? toolName(r.tool) + ' session', shortly(ms)))
        : [el('p', '', 'No agents at work')]),
    )
  }
  new ResizeObserver(() => $('#day').classList.contains('on') && draw()).observe(plot)
  return { ask, draw }
}
