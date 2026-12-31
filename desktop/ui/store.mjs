export const dash = '—'
export const fmt = (v, suffix = '', digits = 0) =>
  Number.isFinite(v) ? v.toFixed(digits) + suffix : dash
export const gb = (v) => (v == null ? null : v / 2 ** 30)
export const ratio = (v, total) => (v == null || !total ? null : v / total)
export const ago = (time, now = Date.now()) => {
  if (time == null) return dash
  const m = Math.max(0, Math.floor((now - time) / 60000))
  return m < 1 ? 'Now' : m < 60 ? m + ' min' : Math.floor(m / 60) + ' h'
}
/** Minutes the way a person says them. */
export const lasting = (n) =>
  n == null ? dash : n < 60 ? n + ' min' : n < 2880 ? Math.floor(n / 60) + ' h ' + (n % 60) + ' min' : Math.round(n / 1440) + ' days'
export function readings(s = {}, phone = false) {
  s ??= {}
  const b = s.battery
  return {
    batt: b?.level ?? null,
    charging: phone ? b?.charging : b?.state === 'charging',
    state: b?.state,
    minutes: b?.minutes,
    cpu: s.cpu ?? null,
    cores: (s.cores ?? []).map((x) => (x == null ? null : x / 100)),
    mem: gb(s.mem_used),
    total: gb(s.mem_total),
    temp: (phone ? b?.temp : s.temp) ?? null,
    disk:
      ratio(s.disk_used, s.disk_total) * 100 || (ratio(s.disk_used, s.disk_total) === 0 ? 0 : null),
    capacity: gb(s.disk_total),
    free: s.disk_used == null || !s.disk_total ? null : gb(s.disk_total - s.disk_used),
    net: s.net_down == null ? null : s.net_down / 1e6,
    up: s.net_up == null ? null : s.net_up / 1e6,
  }
}

export function metrics(s, phone = false) {
  const percent = (n, get, c) => ({
    n,
    u: '%',
    v: () => fmt(get()),
    f: () => (get() == null ? null : get() / 100),
    c,
  })
  const m = {
    batt: percent(
      'Battery',
      () => s.batt,
      () => {
        const time = lasting(s.minutes)
        if (phone) {
          if (s.charging == null) return ['Battery', dash]
          if (s.charging)
            return ['Charging', s.batt >= 100 ? 'Full' : time === dash ? 'Working out how long' : time + ' to full']
          return ['On battery', time === dash ? dash : time + ' left']
        }
        switch (s.state) {
          case 'charging':
            return ['Plugged in', time === dash ? dash : time + ' to full']
          case 'discharging':
            return ['On battery', time === dash ? dash : time + ' left']
          case 'idle':
            return ['Battery', 'Idle']
          case 'full':
            return ['Plugged in', 'Full']
          default:
            return ['Battery', dash]
        }
      },
    ),
    cpu: percent(
      'CPU',
      () => s.cpu,
      () => [
        s.cpu == null ? dash : s.cpu > 70 ? 'Working hard' : s.cpu > 35 ? 'Busy' : 'Taking it easy',
        fmt(s.threads, ' threads'),
      ],
    ),
    mem: percent(
      'Memory',
      () => {
        const f = ratio(s.mem, s.total)
        return f == null ? null : f * 100
      },
      () => [fmt(s.mem, ' GB used', 1), s.total == null ? dash : 'of ' + fmt(s.total, ' GB', 1)],
    ),
    temp: {
      n: 'Temp',
      u: '°',
      v: () => fmt(s.temp),
      f: () => (s.temp == null ? null : Math.min(1, Math.max(0, (s.temp - 30) / 70))),
      c: () => [
        s.temp == null ? dash : s.temp > 80 ? 'Running hot' : 'Comfortable',
        phone ? 'Battery' : 'CPU package',
      ],
    },
    net: {
      n: 'Network',
      u: 'MB/s',
      v: () => fmt(s.net, '', 1),
      f: () => (s.net == null ? null : Math.min(1, s.net / 12)),
      c: () => ['Downloading', fmt(s.up, ' MB/s up', 1)],
    },
    disk: percent(
      phone ? 'Storage' : 'Disk',
      () => s.disk,
      () => [fmt(s.free, ' GB free'), s.capacity == null ? dash : 'of ' + fmt(s.capacity, ' GB')],
    ),
  }
  if (phone) {
    delete m.cpu
    delete m.net
  }
  return m
}

export function agent(a, now = Date.now()) {
  const request = a.state === 'needs' ? a.approval : null
  const duration =
    a.started_at == null
      ? null
      : Math.max(
          0,
          ((['done', 'failed'].includes(a.state) ? a.updated_at : now) ?? now) - a.started_at,
        )
  return {
    id: a.id,
    s: { needs: 'needs', work: 'work', done: 'done', failed: 'failed' }[a.state] ?? 'idle',
    t: a.title ?? dash,
    p: a.project ?? dash,
    d: request?.summary ?? (a.state === 'needs' ? 'Answer at the laptop' : (a.activity ?? dash)),
    run:
      duration == null
        ? dash
        : duration < 3600000
          ? Math.floor(duration / 60000) + ' min'
          : Math.floor(duration / 3600000) + ' h',
    tok:
      a.tokens == null
        ? dash
        : a.tokens >= 1000
          ? Math.round(a.tokens / 1000) + 'k'
          : String(a.tokens),
    sub: a.subagents ?? dash,
    kids: a.subagents,
    doing: a.doing,
    tool: a.tool ?? 'claude',
    at: a.updated_at ?? 0,
    model: a.model,
    cpu: a.cpu ?? null,
    mem: a.mem ?? null,
    context: a.context ?? null,
    window: a.window ?? null,
    command: a.command ?? null,
    reach: a.reach ?? null,
    log: (a.log ?? []).map((l) => [ago(l.at, now), l.text ?? dash]),
    request,
  }
}
export function canApprove(a, now = Date.now()) {
  return !!(
    a?.id &&
    typeof a.command === 'string' &&
    a.command.trim() &&
    a.command.length <= 4000 &&
    !a.truncated &&
    a.expires_at > now
  )
}
export function store() {
  return {
    online: false,
    devices: null,
    stats: null,
    agents: null,
    phone: null,
    away: null,
    pairing: null,
    history: null,
    phoneHistory: null,
    procs: null,
    tools: null,
    limits: null,
    // When the link was lost, or when trying began to fail.
    lost: null,
  }
}
export function receive(state, m) {
  switch (m?.type) {
    case 'welcome':
      if (m.protocol !== 1) return false
      Object.assign(state, { online: true, vpn: m.vpn ?? null, lost: null, laptop: m.laptop, away: m.away, demo: m.demo === true })
      break
    case 'vpn':
      state.vpn = m.vpn
      break
    case 'pair_cancelled':
      state.pairing = null
      break
    case 'agents':
      state.agents = m.agents
      state.limits = m.limits ?? []
      state.tools = m.tools ?? {}
      break
    case 'rates':
    case 'stats':
    case 'procs':
    case 'devices':
      state[m.type] = m[m.type]
      break
    case 'sharing':
      state.sharing = m.agents
      break
    case 'terminals':
      state.terminals = m.open ?? []
      break
    case 'history':
      state[m.device_id ? 'phoneHistory' : 'history'] = m
      break
    case 'phone':
    case 'pairing':
    case 'away':
      state[m.type] = m
      break
    case 'decided':
      state.agents = state.agents?.map((a) =>
        a.approval?.id === m.approval_id ? { ...a, approval: null } : a,
      )
      break
    case 'offline':
      Object.assign(state, {
        online: false,
        vpn: null,
        lost: state.lost ?? Date.now(),
        pairing: null,
        terminals: [],
        phone: state.phone && { ...state.phone, online: false, notifications: [] },
      })
      break
    case 'error':
    case 'capabilities':
    case 'result':
    case 'message':
    case 'call':
    case 'media':
    case 'controls':
    case 'transfer':
    case 'pong':
    case 'delay':
    case 'thread':
    case 'said':
    case 'network':
    case 'clipboard':
      break
    default:
      return false
  }
  return true
}
export const bytes = (n) =>
  n == null ? null : n >= 1e9 ? (n / 2 ** 30).toFixed(1) + ' GB' : Math.round(n / 2 ** 20) + ' MB'
export const thousands = (n) =>
  n == null ? null : n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1000 ? Math.round(n / 1000) + 'k' : String(n)
/** Memory, processor and how full the conversation is, leaving out what is not known. */
export const uses = (a) =>
  [
    bytes(a.mem),
    a.cpu == null ? null : Math.round(a.cpu) + '% CPU',
    a.context == null
      ? null
      : a.window
        ? Math.round((a.context / a.window) * 100) + '% context'
        : thousands(a.context) + ' context',
  ].filter(Boolean)
export const backoff = (n) => Math.min(30000, 500 * 2 ** Math.max(0, n))
