import { backoff, receive } from './store.mjs'

const invoke = window.__TAURI__?.core.invoke
let mockCredentials
export const local = async () => {
  if (invoke) return invoke('local')
  if (location.hostname !== '127.0.0.1') return null
  const token = new URLSearchParams(location.hash.slice(1)).get('token')
  if (token) {
    history.replaceState(null, '', location.pathname + location.search)
    mockCredentials = ['ws://127.0.0.1:' + location.port + '/v1/ws', token]
  }
  return mockCredentials
}

/** Working out what every program uses costs the laptop something, so it is only asked for while it is shown. */
export const topics = (state) => ['stats', 'agents', 'phone', ...(state.page === 'processes' ? ['procs'] : [])]

export function connect(state, update) {
  let ws,
    attempt = 0,
    received,
    credentials
  const send = (type, fields = {}) => {
    if (!state.online || ws?.readyState !== 1) return false
    ws.send(JSON.stringify({ type, ...fields }))
    return true
  }
  function retry() {
    receive(state, { type: 'offline' })
    update({ type: 'offline' })
    setTimeout(start, backoff(attempt++))
  }
  async function start() {
    try {
      if (invoke || !credentials) credentials = await local()
      if (!credentials) return retry()
      const [url, token] = credentials
      ws = new WebSocket(url)
      ws.onopen = () =>
        ws.send(
          JSON.stringify({
            type: 'hello',
            token,
            client: 'desktop',
            protocol: 1,
            can_approve: true,
          }),
        )
      received = Date.now()
      const timer = setInterval(() => {
        if (Date.now() - received >= 45000) ws.close()
        else send('ping')
      }, 15000)
      ws.onclose = () => {
        clearInterval(timer)
        retry()
      }
      ws.onmessage = ({ data }) => {
        if (typeof data !== 'string' || new TextEncoder().encode(data).length > 262144)
          return ws.close()
        let m
        try {
          m = JSON.parse(data)
        } catch {
          return
        }
        received = Date.now()
        if (!state.online && m?.type !== 'welcome') return ws.close()
        if (!receive(state, m)) {
          if (m.type === 'welcome') ws.close()
          return
        }
        if (m.type === 'welcome') {
          attempt = 0
          send('subscribe', { topics: topics(state) })
          send('devices')
          send('get_history', { hours: 24 })
        }
        update(m)
      }
    } catch {
      retry()
    }
  }
  start()
  return send
}
