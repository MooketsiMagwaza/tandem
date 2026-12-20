import { createHash } from 'node:crypto'
const MiB = 2 ** 20
export function binaryStore(valid) {
  const images = new Map(),
    files = new Map()
  function expire() {
    for (const cache of [images, files])
      for (const [key, entry] of cache) if (entry.until <= Date.now()) cache.delete(key)
  }
  function offer({ transfer_id: id, size }) {
    expire()
    if (
      !/^[a-f0-9-]{32,64}$/i.test(id) ||
      !Number.isSafeInteger(size) ||
      size < 1 ||
      size > 4096 * MiB ||
      files.has(id)
    )
      return false
    files.set(id, { size, parts: [], offset: 0, until: Date.now() + 3600000 })
    return true
  }
  async function handle(req, res, path) {
    const stop = (n) => res.writeHead(n).end()
    const token = req.headers.authorization?.match(/^Bearer (\S+)$/)?.[1]
    if (!token || !valid(token)) return stop(401)
    expire()
    const [, , kind, id] = path.split('/')
    const put = req.method === 'PUT'
    if (!put && !['GET', 'HEAD'].includes(req.method)) return stop(405)
    const blob = kind === 'blob'
    if (blob && !/^[a-f0-9]{64}$/.test(id)) return stop(400)
    const file = files.get(id)
    if (!blob && !file) return stop(404)
    if (put) {
      const mime = req.headers['content-type']?.split(';')[0]
      if (blob && !/^image\/[a-zA-Z0-9.+-]+$/.test(mime)) return stop(415)
      const range = req.headers['content-range']?.match(/^bytes (\d+)-(\d+)\/(\d+)$/)
      if (
        !blob &&
        (!range ||
          +range[3] !== file.size ||
          +range[2] >= file.size ||
          +range[1] > +range[2] ||
          +range[1] > file.offset)
      )
        return stop(416)
      const limit = blob ? 20 * MiB : +range[2] - range[1] + 1
      if (+req.headers['content-length'] > limit) return stop(413)
      let n = 0
      const chunks = []
      for await (const chunk of req) {
        n += chunk.length
        if (n > limit) return stop(413)
        chunks.push(chunk)
      }
      if (blob) {
        const data = Buffer.concat(chunks)
        if (!n || createHash('sha256').update(data).digest('hex') !== id) return stop(400)
        images.delete(id)
        images.set(id, { mime, data, until: Date.now() + 3600000 })
        let total = 0
        for (const item of images.values()) total += item.data.length
        while (total > 128 * MiB) {
          const k = images.keys().next().value
          total -= images.get(k).data.length
          images.delete(k)
        }
      } else {
        if (n !== limit) return stop(400)
        if (+range[1] !== file.offset) {
          if (file.parts.some((p) => p.start === +range[1] && p.data.equals(Buffer.concat(chunks))))
            return stop(204)
          return stop(409)
        }
        file.parts.push({ start: file.offset, data: Buffer.concat(chunks) })
        file.offset += n
      }
      return stop(204)
    }
    if (blob) {
      const entry = images.get(id)
      if (!entry) return stop(404)
      images.delete(id)
      images.set(id, entry)
      res.writeHead(200, {
        'Content-Type': entry.mime,
        'Content-Length': entry.data.length,
        'X-Content-Type-Options': 'nosniff',
      })
      return res.end(entry.data)
    }
    const r = req.headers.range?.match(/^bytes=(\d+)-(\d*)$/)
    if (req.headers.range && !r) return stop(416)
    const start = +(r?.[1] ?? 0),
      end = Math.min(file.offset - 1, r?.[2] ? +r[2] : Infinity)
    if (start > end) return stop(416)
    res.setHeader('Accept-Ranges', 'bytes')
    if (r) res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + file.size)
    res.writeHead(r ? 206 : 200, {
      'Content-Length': end - start + 1,
      'Content-Type': 'application/octet-stream',
    })
    for (const p of file.parts) {
      if (p.start > end) break
      if (p.start + p.data.length <= start) continue
      res.write(p.data.subarray(Math.max(0, start - p.start), end + 1 - p.start))
    }
    res.end()
  }
  return {
    handle,
    offer,
    remove: (id) => files.delete(id),
    clear: () => {
      images.clear()
      files.clear()
    },
  }
}
