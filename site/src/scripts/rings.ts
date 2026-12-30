/** Rings of dots that go out from the phone, like a signal, and get fainter on their way. */
export function rings(canvas: HTMLCanvasElement, from: HTMLElement) {
  const g = canvas.getContext('2d')!,
    calm = matchMedia('(prefers-reduced-motion: reduce)'),
    CELL = 16
  let w = 0,
    h = 0,
    x = 0,
    y = 0,
    seen = false,
    frame = 0,
    last = -1e9
  function paint(t: number) {
    g.clearRect(0, 0, w, h)
    g.beginPath()
    for (let j = 0; j * CELL < h; j++)
      for (let i = 0; i * CELL < w; i++) {
        const px = (i + (j % 2 ? 0.75 : 0.25)) * CELL,
          py = (j + 0.5) * CELL,
          far = Math.hypot(px - x, py - y),
          // Quiet under the words, which are far from the phone.
          r = 4.6 * Math.max(0, Math.cos(far / 24 - t / 900)) * Math.max(0, 1 - far / Math.max(560, w * 0.52))
        if (r < 0.5) continue
        g.moveTo(px + r, py)
        g.arc(px, py, r, 0, 7)
      }
    g.fill()
  }
  function go(t: number) {
    frame = 0
    if (!seen || calm.matches) return
    // Every other frame is enough for something this slow.
    if (t - last > 30) paint((last = t))
    frame = requestAnimationFrame(go)
  }
  const start = () => {
    if (calm.matches) paint(0)
    else if (!frame) frame = requestAnimationFrame(go)
  }
  new ResizeObserver(() => {
    const k = Math.min(devicePixelRatio, 2),
      box = canvas.getBoundingClientRect(),
      at = from.getBoundingClientRect()
    w = box.width
    h = box.height
    x = at.x + at.width / 2 - box.x
    y = at.y + at.height / 2 - box.y
    canvas.width = Math.round(w * k)
    canvas.height = Math.round(h * k)
    g.scale(k, k)
    // Darker than whatever colour the page has at the moment.
    g.fillStyle = '#0005'
    paint(0)
  }).observe(canvas)
  new IntersectionObserver(([e]) => {
    seen = e.isIntersecting
    start()
  }).observe(canvas)
  calm.addEventListener('change', start)
}
