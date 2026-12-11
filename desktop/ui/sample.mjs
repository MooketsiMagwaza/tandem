export function samplePhone() {
  const at = Date.now()
  const person = { name: 'Mira Ellis', number: '+1 202 555 0142' }
  const notes = [
    {
      app: 'Chat',
      title: person.name,
      conversation: 'Weekend walks',
      text: 'Meet by the old pier at six?',
      messages: [{ sender: 'Jon', text: 'I’ll bring the camera.', at: at - 90000 }],
      actions: [
        { id: 'r', label: 'Reply', reply: true },
        { id: 'read', label: 'Mark read' },
      ],
    },
    {
      app: 'Gallery',
      title: 'Along the coast',
      text: 'A new memory from June',
      picture: { drawing: 2 },
    },
    {
      app: 'Maps',
      title: 'Offline maps',
      text: 'North coast · 68%',
      progress: { value: 68, max: 100 },
    },
    { app: 'Chat', title: 'Sam Rivera', text: 'The prints are ready. I saved you a copy.' },
    { app: 'Weather', title: 'Rain after eight', text: 'A light shower is moving inland.' },
    { app: 'Calendar', title: 'Studio visit', text: 'Tomorrow · 10:30 · Oak Lane' },
    { app: 'Mail', title: 'Your rail ticket', text: 'Return journey · Saturday afternoon' },
  ].map((n, i) => ({
    ...n,
    id: String(i),
    at: at - i * 60000,
    dismissable: true,
    app_icon: { drawing: i },
    actions: n.actions ?? [],
  }))
  const messages = [
    { id: 'a', text: 'Meet by the old pier at six?', status: 'received', at },
    { id: 'b', from_me: true, text: 'How about a walk tonight?', status: 'sent', at: at - 120000 },
  ]
  const people = [
    person,
    ...['Jon Hall', 'Lina Grey', 'Ben Quinn', 'Sam Rivera', 'Nina Lake'].map((name, i) => ({
      name,
      number: '+1 202 555 010' + i,
    })),
  ]
  const logs = people.map((p, i) => [
    ...(i ? [] : messages),
    ...[
      'The light is perfect now.',
      'I’ll bring the camera.',
      'See you there!',
      'Does the pier work for you?',
      'I’m free after work.',
      'Coffee tomorrow?',
      'Are you around?',
    ].map((text, j) => ({
      id: i + '-' + j,
      text:
        i && j === 0
          ? [
              '',
              'I found the tickets.',
              'Just outside.',
              'See you on Monday',
              'The prints are ready.',
              'Lunch at one?',
            ][i]
          : text,
      from_me: j % 3 === 1,
      status: j % 3 === 1 ? 'sent' : 'received',
      at: at - i * 240000 - j * 160000 - (i ? 0 : 240000) - (j > 3 ? 86400000 : 0),
    })),
  ])
  const events = [
    {
      type: 'capabilities',
      features: Object.fromEntries(
        'notifications messages calls photos clipboard files media volume dnd'
          .split(' ')
          .map((k) => [k, 'on']),
      ),
    },
    { type: 'controls', source: 'phone', volume_media: 42, volume_ring: 75, dnd: false },
    {
      type: 'media',
      source: 'phone',
      media: {
        title: 'Tidal pools',
        artist: 'Nora Vale',
        playing: true,
        art: { drawing: 4 },
        position_ms: 74000,
        duration_ms: 201000,
      },
    },
    { type: 'call', call: { ...person, state: 'ringing' } },
  ]
  function act(m, emit) {
    const data = {
      threads: people.map((p, i) => ({
        id: i ? String(i) : 't',
        name: p.name,
        address: p.number,
        photo: i % 2 ? null : { drawing: i + 3 },
        snippet: logs[i][0].text,
        at: logs[i][0].at,
      })),
      messages: logs[Number(m.thread_id) || 0],
      call_log: Array.from({ length: 9 }, (_, i) => ({
        ...people[i % 6],
        kind: ['missed', 'out', 'in', 'in'][i % 4],
        seconds: i % 4 ? 61 + i * 33 : null,
        at: at - i * 3720000,
      })),
      photos: Array.from({ length: 18 }, (_, i) => ({
        id: String(i),
        thumb: { drawing: i },
        at: at - i * 60000,
      })),
      photo: { blob: { drawing: Number(m.id) }, name: 'Coast.png' },
    }
    if (m.action === 'notification_action') {
      const n = notes.find((n) => n.id === m.id)
      if (n && m.reply) n.messages.push({ sender: 'You', text: m.reply, at: Date.now() })
      else if (n) n.actions = n.actions.filter((a) => a.id !== m.action_id)
    }
    if (m.action === 'volume') {
      events[1]['volume_' + m.stream] = m.level
      emit(events[1])
    }
    if (m.action === 'send_message')
      logs[
        Math.max(
          0,
          people.findIndex((p) => p.number === m.address),
        )
      ].unshift({
        id: crypto.randomUUID(),
        text: m.text,
        at: Date.now(),
        status: 'sent',
        from_me: true,
      })
    if (m.action === 'notification_dismiss') {
      const i = notes.findIndex((n) => n.id === m.id)
      if (i >= 0) notes.splice(i, 1)
    }
    if (m.action === 'call' && m.do === 'silence') {
      emit({ type: 'call', call: { ...person, state: 'ringing', quiet: true } })
      return null
    }
    if (m.action === 'call' || m.action === 'dial')
      emit({
        type: 'call',
        call: {
          ...person,
          number: m.number ?? person.number,
          state: ['decline', 'hang_up'].includes(m.do) ? 'ended' : 'active',
        },
      })
    if (m.action === 'media') {
      const media = events[2].media
      if (m.do === 'pause' || m.do === 'play') media.playing = m.do === 'play'
      else if (m.do === 'seek') media.position_ms = m.position_ms
      else media.title = media.title === 'Tidal pools' ? 'Glass harbour' : 'Tidal pools'
      emit(events[2])
    }
    if (m.action === 'dnd') {
      events[1].dnd = m.on
      emit(events[1])
    }
    return data[m.action] ?? null
  }
  return { notes, events, act }
}
