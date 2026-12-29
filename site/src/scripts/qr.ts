import jsQR from 'jsqr'
// The encoder the window uses.
import qrcode from '../../../desktop/ui/qrcode.mjs'

export function draw(canvas: HTMLCanvasElement, text: string) {
  const code = qrcode(0, 'L')
  code.addData(text)
  code.make()
  const n = code.getModuleCount(),
    k = 6,
    g = canvas.getContext('2d')!
  canvas.width = canvas.height = (n + 8) * k
  g.fillStyle = '#fff'
  g.fillRect(0, 0, canvas.width, canvas.height)
  g.fillStyle = '#000'
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (code.isDark(y, x)) g.fillRect((x + 4) * k, (y + 4) * k, k, k)
}
/** Looks at the camera a few times a second. The pictures stay on this page. Gives back a way to stop. */
export function scan(video: HTMLVideoElement, found: (text: string) => void) {
  const canvas = document.createElement('canvas'),
    g = canvas.getContext('2d', { willReadFrequently: true })!
  const timer = setInterval(() => {
    if (!video.videoWidth) return
    const k = Math.min(1, 800 / video.videoWidth)
    canvas.width = video.videoWidth * k
    canvas.height = video.videoHeight * k
    g.drawImage(video, 0, 0, canvas.width, canvas.height)
    const seen = jsQR(g.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height)
    if (seen?.data) found(seen.data)
  }, 160)
  return () => clearInterval(timer)
}
