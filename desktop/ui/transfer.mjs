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
