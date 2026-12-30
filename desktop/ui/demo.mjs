export function simulation({ clamp, rnd, hash }) {
  const S = {
    batt: 87,
    charging: true,
    cpu: 24,
    mem: 12.6,
    temp: 54,
    net: 3.2,
    disk: 75,
    heavy: 0,
    watt: 18,
    cores: Array(16).fill(0.2),
    core2: Array(16).fill(0.2),
  }
  const H = {}
  const M = {
    batt: {
      n: 'Battery',
      v: () => Math.round(S.batt),
      u: '%',
      f: () => S.batt / 100,
      c: () =>
        S.charging
          ? [
              'Plugged in',
              S.batt >= 100
                ? 'Full'
                : 'Charging, ' + Math.round((100 - S.batt) * 1.4) + ' min to full',
            ]
          : ['On battery', left() + ' left'],
    },
    cpu: {
      n: 'CPU',
      v: () => Math.round(S.cpu),
      u: '%',
      f: () => S.cpu / 100,
      c: () => [S.cpu > 70 ? 'Working hard' : S.cpu > 35 ? 'Busy' : 'Taking it easy', '16 threads'],
    },
    mem: {
      n: 'Memory',
      v: () => Math.round((S.mem / 15) * 100),
      u: '%',
      f: () => S.mem / 15,
      c: () => [S.mem.toFixed(1) + ' GB used', 'of 15 GB'],
    },
    temp: {
      n: 'Temp',
      v: () => Math.round(S.temp),
      u: '°',
      f: () => clamp((S.temp - 30) / 70),
      c: () => [S.temp > 80 ? 'Running hot' : 'Comfortable', 'CPU package'],
    },
    net: {
      n: 'Network',
      v: () => S.net.toFixed(1),
      u: 'MB/s',
      f: () => clamp(S.net / 12),
      c: () => ['Downloading', (S.net / 8).toFixed(1) + ' MB/s up'],
    },
    disk: {
      n: 'Disk',
      v: () => S.disk,
      u: '%',
      f: () => S.disk / 100,
      c: () => ['118 GB free', 'of 464 GB'],
    },
  }
  const left = () => {
    const m = Math.round(((55.6 * S.batt) / 100 / S.watt) * 60)
    return Math.floor(m / 60) + ' h ' + (m % 60) + ' min'
  }
  for (const k in M) {
    const b = M[k].f()
    H[k] = Array.from({ length: 48 }, (_, i) =>
      k == 'batt'
        ? clamp(b - (47 - i) * 0.006)
        : k == 'disk'
          ? b
          : clamp(b + Math.sin(i * 0.7 + k.length) * 0.1 * rnd(0.3, 1.3), 0.05),
    )
  }
  const A = [
    {
      id: 0,
      mem: 5.6e8, cpu: 0, context: 48000, reach: null,
      s: 'needs',
      t: 'Fix login redirect',
      p: 'web-shop',
      d: 'Wants to run a database migration',
      run: '12 min',
      tok: '48k',
      sub: 0,
      log: [
        ['Now', 'Asked to run a command'],
        ['1 min', 'Edited session.ts'],
        ['4 min', 'Found the redirect loop'],
        ['12 min', 'Started'],
      ],
    },
    {
      id: 1,
      mem: 1.9e9, cpu: 21, context: 126000, reach: 'tmux', command: { text: 'npm test -- auth', note: 'Run the sign-in tests', since: Date.now() - 65000, others: 1 },
      s: 'work',
      t: 'Write API tests',
      p: 'web-shop',
      d: 'Editing auth.test.ts',
      doing: 'edit',
      run: '31 min',
      tok: '126k',
      sub: 2,
      log: [
        ['Now', 'Editing auth.test.ts'],
        ['2 min', 'Ran 34 tests, 2 failed'],
        ['9 min', 'Started 2 subagents'],
        ['31 min', 'Started'],
      ],
    },
    {
      id: 2,
      tool: 'codex', mem: 4.1e8, cpu: 3, context: 88000, window: 272000, reach: 'queue', command: { text: 'rg -l "TODO" docs', note: null, since: Date.now(), others: 0 },
      s: 'work',
      t: 'Tidy up the docs',
      p: 'notes-app',
      d: 'Reading 14 files',
      doing: 'read',
      run: '6 min',
      tok: '22k',
      sub: 0,
      log: [
        ['Now', 'Reading 14 files'],
        ['3 min', 'Listed broken links'],
        ['6 min', 'Started'],
      ],
    },
    {
      id: 3,
      mem: 3.9e8, cpu: 0, context: 91000, reach: null,
      s: 'idle',
      t: 'Portfolio animations',
      p: 'portfolio',
      d: 'Ready for your next message',
      run: '1 h',
      tok: '91k',
      sub: 0,
      log: [
        ['20 min', 'Finished its reply'],
        ['1 h', 'Started'],
      ],
    },
    {
      id: 4,
      reach: 'resume', context: 64000,
      s: 'done',
      t: 'Refactor the parser',
      p: 'compiler',
      d: 'Finished 14 min ago',
      run: '52 min',
      tok: '203k',
      sub: 0,
      log: [
        ['14 min', 'All 212 tests passed'],
        ['1 h', 'Started'],
      ],
    },
  ]
  const P = [
    ['Claude', '4 sessions', 0.27, 2.1],
    ['Chromium', '31 processes', 0.2, 3.4],
    ['rust-analyzer', 'argument checks', 0.14, 1.9],
    ['Node', 'dev server', 0.11, 1.2],
    ['Docker', '3 containers', 0.08, 1.4],
    ['Hyprland', 'desktop', 0.06, 0.3],
    ['Codex', '1 session', 0.05, 0.6],
    ['Terminal', '6 windows', 0.03, 0.2],
  ].map(([n, d, w, m]) => ({
    n,
    d: n == 'rust-analyzer' ? 'code editor helper' : d,
    w,
    m,
    c: w * 24,
  }))
  P.push({ n: 'cargo build', d: 'compiling', w: 0, m: 0.1, c: 0 })
  /** The laptop slept for a while, so there is a gap. */
  function history(hours, phone) {
    const step_ms = hours * 75000,
      start = Math.floor(Date.now() / step_ms) * step_ms - 47 * step_ms,
      runs = [[3, 9, 4], [20, 27, 3], [33, 41, 1], [38.5, 43, 2], [44, null, 0]]
    const line = (k, value) =>
      Array.from({ length: 48 }, (_, i) =>
        i > 12 && i < 16 ? null : value(runs.some(([a, b]) => i >= a && i < (b ?? 48)), hash(i + 2 + k * 31), i),
      )
    if (phone)
      return {
        type: 'history', device_id: 'demo', start, step_ms, hours, runs: [],
        mem: line(7, (_, n) => 46 + n * 14),
        temp: line(8, (busy, n) => 28 + (busy ? 4 : 0) + n * 3),
        // Charged overnight, and 68% now.
        battery: line(9, (_, n, i) => (i < 13 ? 62 - i * 2.4 : i < 24 ? Math.min(100, 38 + (i - 13) * 7) : 100 - ((i - 24) * 32) / 23)),
        disk: line(10, (_, n, i) => 53 + i / 48),
      }
    return {
      type: 'history', start, step_ms, hours,
      cpu: line(0, (busy, n) => (busy ? 50 + n * 38 : 12 + n * 14)),
      mem: line(1, (busy, n) => 48 + (busy ? 24 : 0) + n * 7),
      temp: line(2, (busy, n) => 44 + (busy ? 26 : 0) + n * 8),
      battery: line(3, (_, n, i) => 100 - Math.abs(((i * 4.3) % 130) - 65) - n * 2),
      net: line(4, (busy, n) => (busy ? 2.4e6 : 2e5) + n * n * 4e6),
      power: line(5, (busy, n) => (busy ? 24 : 7) + n * 9),
      runs: runs.map(([a, b, i]) => ({
        tool: A[i].tool ?? 'claude', title: A[i].t, start: start + a * step_ms, end: b == null ? null : start + b * step_ms,
      })),
    }
  }
  A[0].request = { command: 'npm run db:migrate', id: 'demo', expires_at: Infinity }
  const min = 60000,
    at = (m) => Date.now() - m * min
  const talks = {
    0: [
      { at: at(12), who: 'you', text: 'People get stuck in a loop after signing in. Can you fix it?' },
      { at: at(4), who: 'agent', text: 'Found it. `session.ts` saves the page **after** it redirects, so it always goes back to sign-in.' },
      { at: at(1), who: 'tool', text: 'Editing session.ts' },
      { at: at(0), who: 'agent', text: 'The fix needs one new column, so I’d like to run the migration.' },
    ],
    1: [
      { at: at(31), who: 'you', text: 'Write tests for the sign-in API' },
      { at: at(12), who: 'tool', text: 'Reading 6 files' },
      { at: at(9), who: 'agent', text: 'I’ll cover signing in, a wrong password and an expired session. Two helpers are writing the last two.' },
      { at: at(3), who: 'tool', text: 'Editing auth.test.ts' },
      { at: at(1), who: 'tool', text: 'Running tests', note: 'npm test -- auth' },
      { at: at(0), who: 'agent', text: '32 of 34 pass. The other two fail because the clock isn’t frozen:\n\n```\nvi.setSystemTime(start)\n```\n\nAdding that now.' },
    ],
    2: [
      { at: at(6), who: 'you', text: 'Tidy up the docs and fix broken links' },
      { at: at(3), who: 'tool', text: 'Searching files', note: 'rg -l "TODO" docs' },
      { at: at(0), who: 'agent', text: 'Nine links are broken. Seven only moved, so I can fix those myself.' },
    ],
    3: [
      { at: at(60), who: 'you', text: 'Make the cards spring when they appear' },
      { at: at(20), who: 'agent', text: 'Done. They now land one after another, and stay still when motion is off.' },
    ],
    4: [
      { at: at(66), who: 'you', text: 'Split the parser into smaller files' },
      { at: at(14), who: 'agent', text: 'Finished. All 212 tests pass and nothing outside the parser changed.' },
    ],
  }
  const limits = [
    { tool: 'claude', name: '5 hours', used: 48, at: Date.now(), resets_at: Date.now() + 131 * min },
    { tool: 'claude', name: 'Week', used: 27, at: Date.now(), resets_at: Date.now() + 6900 * min },
    { tool: 'codex', name: '5 hours', used: 34, at: Date.now(), resets_at: Date.now() + 97 * min },
    { tool: 'codex', name: 'Week', used: 61, at: Date.now(), resets_at: Date.now() + 5200 * min },
  ]
  let n = 0
  function tick() {
    n++
    const tg = S.heavy ? 91 : 26
    S.cpu = clamp(S.cpu + (tg - S.cpu) * 0.4 + rnd(-5, 5), 4, 99)
    S.watt = S.heavy ? 34 : 18
    S.temp += ((S.heavy ? 88 : 54) - S.temp) * 0.18 + rnd(-0.8, 0.8)
    S.mem = clamp(S.mem + rnd(-0.12, 0.12) + (S.heavy ? 0.05 : -0.01), 11.8, 14.2)
    S.net = clamp(S.net + rnd(-1.2, 1.2), 0.3, 11)
    if (n % 5 == 0) S.batt = clamp(S.batt + (S.charging ? 1 : -1), 5, 100)
    S.cores = S.cores.map(() => clamp((S.cpu / 100) * rnd(0.45, 1.5), 0.04, 1))
    const o = S.heavy ? 0.36 : 1
    P.forEach((p) => (p.c = p.w * S.cpu * (p.n == 'cargo build' ? 1 : o) * rnd(0.75, 1.12)))
    if (P[8].w) P[8].m = 1.6
    for (const k in M) {
      H[k].push(clamp(M[k].f(), 0.03))
      H[k].shift()
    }
  }
  return { S, H, M, A, P, history, talks, limits, left, tick }
}
