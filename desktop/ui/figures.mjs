/** Rules that decide what the pages say. No page is needed to check them. */
import { fmt, thousands } from './store.mjs'

/** A lost link gets this long to come back before it is called offline. */
export const PATIENCE = 15000
export const stage = (state, now = Date.now()) =>
  state.online ? 'live' : state.lost == null || now - state.lost < PATIENCE ? 'connecting' : 'offline'
export const names = { claude: 'Claude', codex: 'Codex' }
export const toolName = (tool) => names[tool] ?? tool ?? 'Agent'

export function shortly(ms) {
  const m = Math.floor(Math.max(0, ms) / 60000)
  if (m < 1) return 'less than a minute'
  if (m < 60) return m + ' min'
  if (m < 1440) return Math.floor(m / 60) + ' h' + (m % 60 ? ` ${m % 60} min` : '')
  return Math.floor(m / 1440) + ' d' + (m % 1440 >= 60 ? ` ${Math.floor((m % 1440) / 60)} h` : '')
}
/** Each account of a tool with its two windows, always in the same order and always both there. */
export function shares(limits, tool, now = Date.now()) {
  const mine = (limits ?? []).filter((l) => (l.tool ?? 'claude') === tool)
  // Tokens come over other spans than the plan's windows, so they keep their own names.
  const counted = mine.filter((l) => l.used == null && l.tokens != null)
  if (counted.length && !mine.some((l) => l.used != null))
    return [
      {
        account: null,
        windows: counted
          .slice(0, 2)
          .map((l) => ({ name: l.name, used: null, line: thousands(l.tokens) + ' tokens', note: 'Share of the plan unknown' })),
      },
    ]
  const accounts = [...new Set(mine.map((l) => l.account ?? null))]
  return (accounts.length ? accounts : [null]).map((account) => ({
    account,
    windows: ['5 hours', 'Week'].map((name) => {
      const l = mine.find((l) => (l.account ?? null) === account && l.name === name)
      if (!l) return { name, used: null, line: '—', note: 'No report yet' }
      if (l.used == null || (l.resets_at != null && l.resets_at <= now))
        return { name, used: null, line: 'New', note: 'Waiting for the first report' }
      return {
        name,
        used: l.used,
        line: fmt(l.used, '%'),
        note:
          l.resets_at != null
            ? 'Resets in ' + shortly(l.resets_at - now)
            : l.used === 0
              ? 'Not started'
              : 'Reset time unknown',
      }
    }),
  }))
}
/** How old the oldest report of a tool is, once that is old enough to matter. */
export function reported(limits, tool, now = Date.now()) {
  const at = (limits ?? []).filter((l) => l.tool === tool && l.used != null && l.at != null).map((l) => l.at)
  const age = at.length ? now - Math.min(...at) : 0
  return age > 1800000 ? age : null
}

/** The top of a chart. Network and power have no natural end, so their own highest value is it. */
export const ceiling = (k, values) => (k < 2 || k === 3 || k === 6 ? 100 : Math.max(k === 2 ? 100 : 1, ...values.filter((v) => v != null)))
/** One figure on the Day page. Small amounts of network traffic are not rounded away. */
export const figure = (k, v) => (k === 4 && v < 10 ? v.toFixed(1) : String(Math.round(v)))

/** What the Day page shows, worked out from one history message. */
export function dayView(h) {
  const keys = ['cpu', 'mem', 'temp', 'battery', 'net', 'power', 'disk']
  const series = keys.map((k) => Array.from({ length: 48 }, (_, i) => h?.[k]?.[i] ?? null))
  series[4] = series[4].map((v) => (v == null ? null : v / 1e6))
  const runs = (h?.runs ?? []).filter((r) => r.start != null)
  const at = (i) => (h ? h.start + i * h.step_ms : null)
  const edge = (k, better) =>
    series[k].reduce((best, v, i) => (v != null && (best == null || better(v, series[k][best])) ? i : best), null)
  /** Every run that touches these parts, and for how long. */
  const during = (from, to, now) =>
    h
      ? runs
          .map((r) => [r, Math.min(r.end ?? now, at(to + 1), now) - Math.max(r.start, at(from))])
          .filter(([, length]) => length > 0)
      : []
  return {
    series,
    /** What is not kept is left out: a phone tells no processor, an early service no network. That is not the same as having no sensor. */
    kept: (k) => (!h?.device_id && k < 4) || Array.isArray(h?.[keys[k]]),
    runs,
    at,
    hours: h?.hours ?? (h ? h.step_ms / 75000 : null),
    last: series[0].reduce((last, _, i) => (series.some((s) => s[i] != null) ? i : last), null),
    covered: (k) => series[k].filter((v) => v != null).length,
    low: (k) => edge(k, (a, b) => a < b),
    high: (k) => edge(k, (a, b) => a > b),
    during,
    /** Time with at least one session of a tool at work, so two at once do not count double. */
    worked(tool, now) {
      let total = 0,
        until = at(0)
      for (const [r] of during(0, 47, now).filter(([r]) => r.tool === tool).sort((a, b) => a[0].start - b[0].start)) {
        const from = Math.max(r.start, until),
          to = Math.min(r.end ?? now, now)
        if (to > from) {
          total += to - from
          until = to
        }
      }
      return total
    },
  }
}

/**
 * One device's tiles: the reading on the big display, and at most one of everything else.
 * What the display shows is never a tile as well.
 */
export function mend(saved, known, metrics, first) {
  const list = Array.isArray(saved) ? saved : saved?.items
  if (!Array.isArray(list)) return structuredClone(first)
  const items = list.filter((t, i) => known.includes(t?.[0]) && list.findIndex((o) => o?.[0] === t[0]) === i).map(([k, w]) => [k, w === 2 ? 2 : w ? 1 : 0])
  // Homes from before had the display's reading among the tiles too.
  const hero = metrics.includes(saved.hero) ? saved.hero : (items.find(([k]) => k === first.hero) ?? items.find(([k]) => metrics.includes(k)) ?? [first.hero])[0]
  return { v: 2, hero, items: items.filter(([k]) => k !== hero) }
}
/** The tile and the display trade places, so nothing is shown twice and nothing disappears. */
export function swap(layout, k) {
  if (k === layout.hero) return layout
  const items = layout.items.map((t) => (t[0] === k ? [layout.hero, t[1]] : t))
  return { ...layout, hero: k, items: layout.items.some((t) => t[0] === k) ? items : [[layout.hero, 0], ...items] }
}
/** A candidate comes before its release, so 0.2.0-rc.1 is older than 0.2.0. */
const rank = (v) => {
  const [major = 0, minor = 0, patch = 0, candidate = 1e6] = String(v).match(/\d+/g)?.map(Number) ?? []
  return [major, minor, patch, candidate]
}
/** When a phone last told the laptop something. A phone can be connected and still be quiet. */
export function fresh(device, now = Date.now()) {
  const on = device.online ? 'Online' : 'Offline'
  if (device.seen_at == null) return device.online ? on : 'Not connected yet'
  const m = Math.floor((now - device.seen_at) / 60000)
  if (m < 2) return device.online ? 'Online, up to date' : 'Offline, up to date until just now'
  const age = m < 60 ? m + ' min' : m < 2880 ? Math.floor(m / 60) + ' h' : Math.floor(m / 1440) + ' days'
  return `${on}, last up to date ${age} ago`
}
/** What to say about the two versions. A phone that is away says nothing about its own. */
export function versions(laptop, phone) {
  if (!laptop.online) return { text: '', note: '' }
  const text = `Laptop ${laptop.version ?? 'unknown'}` + (phone.online ? `, phone ${phone.version ?? 'unknown'}` : '')
  if (!phone.online || laptop.version === phone.version) return { text, note: '' }
  const a = rank(laptop.version ?? 0),
    b = rank(phone.version ?? 0),
    at = a.findIndex((n, i) => n !== b[i])
  return { text, note: `Update the ${a[at] < b[at] ? 'laptop' : 'phone'}. It has the older version, and some things may not work.` }
}
