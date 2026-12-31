import { $, say } from './common.mjs'

const element = (tag, text) => Object.assign(document.createElement(tag), { textContent: text })
const label = (peer) =>
  [peer.name || 'Device', peer.kind === 'pc' ? 'PC' : 'Phone', peer.id.slice(0, 4)].join(' · ')
const button = (text, onclick) => Object.assign(element('button', text), { className: 'chip', onclick })

export function deviceNetwork(demo, send, go) {
  const summary = $('#net-summary'),
    status = $('#net-status'),
    roster = $('#net-roster'),
    compose = $('#net-compose'),
    text = $('#net-text'),
    notes = $('#net-notes'),
    invite = $('#net-code'),
    join = $('#net-join'),
    dot = $('#channels [data-tab=network]')
  let me,
    selected,
    pending,
    timer,
    waiting,
    remote = false,
    active = false
  const issue = (message) => {
    status.textContent = message
  }
  function command(action, data = {}) {
    if (!demo && send('network', { action, ...data })) return true
    issue(demo ? 'Demo only' : 'Service offline')
    return false
  }
  function choose(peer) {
    if (pending) return
    if (!peer || selected?.id !== peer.id) text.value = ''
    selected = peer
    compose.hidden = !peer
    if (peer) compose.querySelector('label').textContent = 'To ' + label(peer)
    for (const b of roster.children) b.setAttribute('aria-pressed', b.dataset.id === peer?.id)
  }
  function clear() {
    clearTimeout(waiting)
    active = false
    me = pending = null
    choose(null)
    notes.replaceChildren()
    roster.replaceChildren()
    summary.textContent = 'Choose this PC as your host or join another PC.'
    compose.querySelector('button').disabled = text.readOnly = false
    $('#net-open').hidden = $('#net-invite').hidden = false
    $('#net-leave').hidden = true
    dot.classList.remove('fresh')
  }
  function open(action, data) {
    if (!command(action, data)) return
    if (!invite.hidden) invite.querySelector('button').click()
    clear()
    active = true
    remote = action === 'join'
    if (remote) localStorage.removeItem('network')
    issue('Connecting…')
    $('#net-leave').hidden = false
    waiting = setTimeout(() => {
      if (!me) issue('No response. Check the address and update Tandem on both PCs.')
    }, 12000)
  }
  function note(title, message) {
    const row = element('article', '')
    row.append(element('b', title), element('p', message))
    notes.prepend(row)
    if (notes.children.length > 40) notes.lastChild.remove()
  }
  function access(data) {
    const picker = $('#net-device')
    const previous = picker.value
    const rows = [...(data.phones ?? []).map((d) => ({ ...d, full: true })), ...data.pcs]
    const title = (d) => [d.name, d.kind === 'phone' ? 'Phone' : 'PC', d.id.slice(0, 8)].join(' · ')
    $('#net-access').hidden = !rows.length || !Array.isArray(data.links)
    picker.replaceChildren(...rows.map((d) => new Option(title(d), d.id)))
    if (rows.some((d) => d.id === previous)) picker.value = previous
    picker.onchange = () => {
      const current = rows.find((d) => d.id === picker.value)
      const list = $('#net-links')
      list.replaceChildren()
      if (!current) return
      $('#net-scope').textContent = current.full
        ? 'Full pairing · Phone controls are separate from these links.'
        : 'Messages only · No readings, files or remote controls.'
      for (const peer of rows.filter((d) => d !== current)) {
        const row = element('label', '')
        const check = document.createElement('input')
        check.type = 'checkbox'
        check.checked = (data.links ?? []).some((pair) => pair.includes(current.id) && pair.includes(peer.id))
        check.onchange = () => {
          const on = check.checked
          check.checked = !on
          if (command(on ? 'link' : 'unlink', { id: current.id, peer: peer.id })) check.disabled = true
        }
        row.append(check, element('span', title(peer)))
        list.append(row)
      }
      if (rows.length === 1) list.append(element('p', 'Enroll a second device to create a link.'))
    }
    picker.onchange()
  }
  function settings(data) {
    access(data)
    const saved = $('#net-saved'),
      grants = $('#net-grants')
    saved.replaceChildren()
    if (data.saved) {
      saved.append(
        element('p', 'Saved host · ' + data.saved),
        button('Reconnect', () => open('join')),
        button('Forget host', () => {
          if (remote) leave()
          command('forget')
        }),
      )
    }
    grants.replaceChildren()
    for (const pc of data.pcs) {
      grants.append(
        element('p', pc.name + ' · ' + pc.id.slice(0, 4) + (pc.online ? ' · Online' : ' · Offline')),
        button(pc.kind === 'phone' ? 'Remove phone' : 'Remove PC', (e) => {
          if (e.currentTarget.textContent !== 'Confirm removal')
            e.currentTarget.textContent = 'Confirm removal'
          else command('forget', { id: pc.id })
        }),
      )
    }
  }
  function leave() {
    localStorage.removeItem('network')
    if (!invite.hidden) invite.querySelector('button').click()
    command('leave')
    clear()
    issue('Left the network')
  }
  $('#net-settings').onclick = () => go('network')
  $('#net-leave').onclick = leave
  $('#net-open').onclick = () => open('open')
  $('#net-invite').onclick = () => {
    if (!me) open('open')
    command('invite')
  }
  function hideCode() {
    clearTimeout(timer)
    invite.hidden = true
    invite.querySelector('strong').textContent = invite.querySelector('p').textContent = ''
  }
  invite.querySelector('button').onclick = () => {
    hideCode()
    command('cancel')
  }
  join.onsubmit = (e) => {
    e.preventDefault()
    open('join', { address: $('#net-address').value.trim(), code: $('#net-input').value.trim() })
    $('#net-input').value = ''
  }
  compose.onsubmit = (e) => {
    e.preventDefault()
    if (pending || !selected || !text.value.trim()) return
    if (new TextEncoder().encode(text.value).length > 4096)
      return issue('Shorten your message to 4 KB or less.')
    if (!command('send', { to: selected.id, text: text.value })) return
    pending = selected
    compose.querySelector('button').disabled = text.readOnly = true
    issue('Sending…')
  }
  function update({ type, data }) {
    if (type === 'offline') {
      clear()
      hideCode()
      settings({ pcs: [] })
      issue('Service offline')
      return
    }
    if (type === 'welcome') {
      issue('')
      command('settings')
      if (localStorage.network === 'local') open('open')
      return
    }
    switch (data.event) {
      case 'settings':
        settings(data)
        break
      case 'changed':
        if (data.used) hideCode()
        command('settings')
        break
      case 'invite':
        hideCode()
        if (!data.address) {
          command('cancel')
          return issue('Connect Tailscale on this PC, then invite again.')
        }
        invite.hidden = false
        invite.querySelector('strong').textContent = data.code
        invite.querySelector('p').textContent = data.address + ' · One use, expires in 10 minutes'
        timer = setTimeout(hideCode, Math.max(0, data.expires - Date.now()))
        break
      case 'failed':
        if (!['save', 'device'].includes(data.reason)) clear()
        issue(
          {
            busy: 'Already open in another window or the network is full.',
            address: 'Enter the other PC’s Tailscale IP and port.',
            save: 'Could not save the network settings.',
            device: 'Choose two enrolled devices.',
          }[data.reason] ?? 'Could not stay connected. Check the host, code or saved pairing.',
        )
        command('settings')
        break
      case 'roster': {
        if (!active) return
        const entering = !me
        me = data.me
        clearTimeout(waiting)
        if (entering && !demo) {
          issue('')
          if (remote) localStorage.removeItem('network')
          else localStorage.network = 'local'
          command('settings')
          join.parentElement.open = false
        }
        summary.textContent =
          'This PC · ' +
          me.id.slice(0, 4) +
          '   /   ' +
          (data.peers.length ? data.peers.length + ' online' : 'Waiting for other devices')
        $('#net-open').hidden = !remote
        $('#net-invite').hidden = remote
        $('#net-leave').hidden = false
        roster.replaceChildren()
        for (const peer of data.peers) {
          const b = button(label(peer), () => {
            choose(peer)
            text.focus()
          })
          b.dataset.id = peer.id
          roster.append(b)
        }
        if (!pending) choose(data.peers.find((p) => p.id === selected?.id))
        break
      }
      case 'message':
        if (!active) return
        note(label(data.from), data.text)
        if (!$('#network').classList.contains('on')) {
          dot.classList.add('fresh')
          say('New message in Connect → Devices')
        }
        break
      case 'result':
        if (!pending) return
        if (data.ok) {
          note('To ' + label(pending), text.value)
          text.value = ''
        }
        issue(data.ok ? 'Sent to the network' : 'Couldn’t send. Check the device.')
        pending = null
        compose.querySelector('button').disabled = text.readOnly = false
        if (![...roster.children].some((b) => b.dataset.id === selected?.id)) choose(null)
        break
    }
  }
  document.addEventListener('page', (e) => {
    if (e.detail === 'network') {
      dot.classList.remove('fresh')
      if (!demo) command('settings')
    }
  })
  clear()
  if (demo) {
    $('#net-options').hidden = true
    active = true
    const peers = [
      { id: 'NW28', name: 'OnePlus', kind: 'phone' },
      { id: 'VC19', name: 'Studio', kind: 'pc' },
    ]
    update({ data: { event: 'roster', me: { id: 'HM72' }, peers } })
    choose(peers[0])
    note(label(peers[1]), 'The server is online. Can you send me the setup guide?')
    note(label(peers[0]), 'Here’s the guide for the server.\nhttps://example.org/setup')
    issue('Demo · Connect your devices to send messages.')
    compose.querySelector('button').disabled = true
  }
  return update
}
