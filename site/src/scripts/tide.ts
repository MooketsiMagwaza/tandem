/** The page takes on the theme of the part you are reading. The new colour comes in as dots that grow until they touch. */
type Wave = { field: string; up: boolean; start: number }
const LENGTH = 750
export function tide(canvas: HTMLCanvasElement, parts: HTMLElement[]) {
  const root = document.documentElement,
    g = canvas.getContext('2d')!,
    calm = matchMedia('(prefers-reduced-motion: reduce)'),
    tint = document.querySelector<HTMLMetaElement>('meta[name=theme-color]')
  let here: HTMLElement | undefined,
    now = '',
    base = '',
    top = 0,
    waves: Wave[] = [],
    frame = 0
  function paint(t: number) {
    const w = canvas.width,
      h = canvas.height,
      cell = Math.max(18, w / 56),
      done = waves.findLastIndex((v) => t - v.start >= LENGTH)
    if (done >= 0) {
      base = waves[done].field
      waves = waves.slice(done + 1)
    }
    g.clearRect(0, 0, w, h)
    if (!waves.length) return
    g.fillStyle = base
    g.fillRect(0, 0, w, h)
    for (const v of waves) {
      const part = (t - v.start) / LENGTH
      g.fillStyle = v.field
      g.beginPath()
      for (let y = 0; y * cell < h; y++) {
        const away = v.up ? 1 - (y * cell) / h : (y * cell) / h,
          // Two rows of dots touch in the corners at 0.71 of a cell.
          r = cell * 0.74 * Math.min(1, Math.max(0, part * 2 - away))
        if (r <= 0) continue
        for (let x = 0; x * cell < w; x++) {
          const cx = (x + 0.5) * cell,
            cy = (y + 0.5) * cell
          g.moveTo(cx + r, cy)
          g.arc(cx, cy, r, 0, 7)
        }
      }
      g.fill()
    }
    frame = requestAnimationFrame(paint)
  }
  function look() {
    const line = innerHeight * 0.55,
      part = parts.findLast((p) => p.getBoundingClientRect().top <= line) ?? parts[0],
      theme = part.dataset.theme!,
      up = scrollY >= top
    top = scrollY
    if (part !== here) {
      here = part
      for (const a of document.querySelectorAll<HTMLAnchorElement>('.rail a')) {
        if (a.hash === '#' + part.id) a.setAttribute('aria-current', 'true')
        else a.removeAttribute('aria-current')
      }
    }
    // Two parts can share a theme, and then only the dot moves.
    if (theme === now) return
    const field = part.dataset.field!
    if (now && !calm.matches) {
      waves.push({ field, up, start: performance.now() })
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(paint)
    } else {
      base = field
      waves = []
    }
    now = root.dataset.theme = theme
    if (tint) tint.content = field
  }
  const size = () => {
    canvas.width = innerWidth
    canvas.height = innerHeight
    look()
  }
  addEventListener('scroll', look, { passive: true })
  addEventListener('resize', size)
  size()
  root.classList.add('live')
}
