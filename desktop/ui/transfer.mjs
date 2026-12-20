// A partially acknowledged PUT can be replayed. Keep the id and the last
// confirmed byte in memory for the lifetime of this file handle.
export function checkpoint(previous, offset, size) {
  if (offset == null) return previous
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > size)
    throw Error('Invalid transfer offset')
  return offset
}
export function retryQueue() {
  const suspended = new Map()
  return {
    pause(id, resume) {
      suspended.set(id, resume)
    },
    forget(id) {
      suspended.delete(id)
    },
    retry(id, offset) {
      const fn = suspended.get(id)
      if (!fn) return false
      suspended.delete(id)
      fn(offset)
      return true
    },
    reconnect() {
      for (const id of [...suspended.keys()]) this.retry(id)
    },
  }
}

export const bytes = (n) => {
  if (n == null) return '—'
  if (n < 1000) return n + ' B'
  const i = Math.min(3, Math.floor(Math.log10(n) / 3))
  const v = n / 1000 ** i
  return (v < 10 ? v.toFixed(1) : Math.round(v)) + ' ' + ['B', 'KB', 'MB', 'GB'][i]
}
export const kind = (name = '') => {
  const end = name.split('.').pop().toLowerCase()
  if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'heic', 'svg', 'avif'].includes(end)) return 'photo'
  if (['mp4', 'mkv', 'mov', 'webm', 'avi'].includes(end)) return 'video'
  if (['mp3', 'flac', 'wav', 'ogg', 'm4a', 'opus'].includes(end)) return 'music'
  if (['zip', '7z', 'gz', 'xz', 'zst', 'rar', 'tar', 'apk', 'deb'].includes(end)) return 'box'
  return 'page'
}
/** Bytes a second over the last few updates, so the figure is steady but still follows the network. */
export function meter() {
  let points = []
  return (sent, now = performance.now()) => {
    if (points.length && sent < points.at(-1)[1]) points = []
    points.push([now, sent])
    while (points.length > 2 && now - points[0][0] > 4000) points.shift()
    const [t, b] = points[0]
    return now - t < 250 ? null : ((sent - b) / (now - t)) * 1000
  }
}
