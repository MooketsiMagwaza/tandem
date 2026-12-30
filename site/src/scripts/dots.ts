/** Words made of dots on a field that never quite stands still, as on the app's own display. */
export class Dots {
  #g: CanvasRenderingContext2D
  #mask: Float32Array = new Float32Array()
  #old: Float32Array = new Float32Array()
  #cols = 0
  #rows = 0
  #changed = -1e9
  #seen = false
  #frame = 0
  #calm = matchMedia('(prefers-reduced-motion: reduce)')
  constructor(
    private canvas: HTMLCanvasElement,
    private word: string,
    /** Where a change starts to spread from, 0 is left and 1 is right. */
    private from = 0,
    /** Where the word stands and how much of the width it may take, when something covers a part. */
    private middle = 0.5,
    private room = 0.82,
  ) {
    this.#g = canvas.getContext('2d')!
    new ResizeObserver(() => this.#measure()).observe(canvas)
    new IntersectionObserver(([e]) => {
      this.#seen = e.isIntersecting
      this.#go()
    }).observe(canvas)
    this.#calm.addEventListener('change', () => this.#go())
    // The word is drawn with the page's font, which may come later than the first picture.
    document.fonts.load('900 40px Inter').then(() => this.#measure())
  }
  say(word: string) {
    if (word === this.word) return
    this.word = word
    this.#old = this.#mask
    this.#mask = this.#draw()
    this.#changed = performance.now()
    this.#go()
  }
  #measure() {
    const { clientWidth: w, clientHeight: h } = this.canvas,
      d = Math.min(devicePixelRatio, 2)
    if (!w || !h) return
    this.canvas.width = w * d
    this.canvas.height = h * d
    this.#cols = Math.round(Math.min(64, Math.max(46, w / 10)))
    this.#rows = Math.ceil(h / (w / this.#cols))
    this.#mask = this.#old = this.#draw()
    this.#go()
  }
  /** How much of each cell the word covers. */
  #draw() {
    const k = 4,
      c = new OffscreenCanvas(this.#cols * k || 1, this.#rows * k || 1),
      g = c.getContext('2d', { willReadFrequently: true })!
    let size = c.height * 0.5
    g.font = `900 ${size}px Inter`
    size *= Math.min(1, (c.width * this.room) / g.measureText(this.word).width)
    g.font = `900 ${size}px Inter`
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText(this.word, c.width * this.middle, c.height * 0.45)
    const from = g.getImageData(0, 0, c.width, c.height).data,
      out = new Float32Array(this.#cols * this.#rows)
    for (let y = 0; y < c.height; y++)
      for (let x = 0; x < c.width; x++) out[((y / k) | 0) * this.#cols + ((x / k) | 0)] += from[(y * c.width + x) * 4 + 3] / 255 / k / k
    return out
  }
  #go() {
    cancelAnimationFrame(this.#frame)
    this.#frame = requestAnimationFrame((t) => this.#paint(t))
  }
  #paint(now: number) {
    const calm = this.#calm.matches,
      g = this.#g,
      cell = this.canvas.width / this.#cols,
      t = calm ? 4 : now / 1000,
      since = calm ? 9 : (now - this.#changed) / 1000
    g.clearRect(0, 0, this.canvas.width, this.canvas.height)
    g.fillStyle = getComputedStyle(this.canvas).getPropertyValue('--dots')
    for (const word of [false, true]) {
      g.globalAlpha = word ? 1 : 0.42
      g.beginPath()
      for (let y = 0; y < this.#rows; y++)
        for (let x = 0; x < this.#cols; x++) {
          const i = y * this.#cols + x,
            away = Math.hypot(x - this.from * this.#cols, y - this.#rows / 2) / 60,
            part = Math.min(1, Math.max(0, (since - away) * 3)),
            ink = this.#old[i] + (this.#mask[i] - this.#old[i]) * part,
            ring = part > 0 && part < 1 ? Math.sin(part * Math.PI) * 0.25 : 0
          if (ink > 0.4 !== word) continue
          const wave = 0.16 + 0.1 * Math.sin(x / 7 + t * 0.7 + Math.sin(y / 5 - t * 0.4) * 1.6) + ring
          // Hardly any dots behind the label at the top.
          const r = cell * (word ? 0.3 + 0.17 * ink : Math.max(0.05, wave * Math.min(1, y / 6)))
          const cx = (x + 0.5) * cell,
            cy = (y + 0.5) * cell
          g.moveTo(cx + r, cy)
          g.arc(cx, cy, r, 0, 7)
        }
      g.fill()
    }
    if (this.#seen && !calm) this.#go()
  }
}
