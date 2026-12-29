/** Calls `done` once the button was held for as long as the app asks. Letting go early does nothing. */
export function hold(button: HTMLButtonElement, done: () => void, ms = 900) {
  let timer = 0
  const stop = () => {
    clearTimeout(timer)
    timer = 0
    button.classList.remove('holding')
  }
  const start = () => {
    if (timer || button.disabled) return
    button.classList.add('holding')
    timer = window.setTimeout(() => (stop(), done()), ms)
  }
  button.addEventListener('pointerdown', (e) => e.button === 0 && e.isPrimary && start())
  button.addEventListener('keydown', (e) => {
    if (e.key !== ' ' && e.key !== 'Enter') return
    e.preventDefault()
    if (!e.repeat) start()
  })
  for (const e of ['pointerup', 'pointerleave', 'pointercancel', 'keyup', 'blur']) button.addEventListener(e, stop)
  // A long press opens a menu on a phone.
  button.addEventListener('contextmenu', (e) => e.preventDefault())
}
