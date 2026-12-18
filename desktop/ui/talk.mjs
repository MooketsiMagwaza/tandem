import { $, an, say } from './common.mjs'

const el = (tag, text, cls) => {
  const e = document.createElement(tag)
  if (text != null) e.textContent = text
  if (cls) e.className = cls
  return e
}
/** `code`, **bold** and fenced blocks. Everything goes in as text, never as HTML. */
export function parts(text) {
  const out = []
  const inline = (s) => {
    for (const p of s.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/))
      if (/^`.+`$/.test(p)) out.push(['code', p.slice(1, -1)])
      else if (/^\*\*.+\*\*$/.test(p)) out.push(['strong', p.slice(2, -2)])
      else if (p) out.push(['span', p])
  }
  const blocks = text.split(/^```.*$/m)
  for (const [i, p] of blocks.entries())
    if (i % 2) out.push(['pre', p.replace(/^\n|\n$/g, '')])
    // The block brings its own space, so the empty lines around it go.
    else inline(p.replace(i ? /^\s+/ : /^$/, '').replace(i < blocks.length - 1 ? /\s+$/ : /^$/, ''))
  return out
}
const errors = {
  no_way_in: 'It can’t be reached from here',
  answer_first: 'Answer its question first',
  gone: 'This agent has ended',
  not_allowed: 'Not allowed',
  bad_request: 'That message is too long',
}
export const where = (a) =>
  a.reach
    ? null
    : a.s === 'needs'
      ? 'It is waiting for an answer in its own window.'
      : 'Read only. This one runs in a plain terminal window. Start Claude inside tmux to reply from here.'

/** One agent's conversation, followed live, with a place to write to it. */
export function conversation(demo, send, sample) {
  const box = el('section', null, 'talkbox'),
    list = el('div', null, 'said'),
    form = el('form', null, 'write'),
    text = el('textarea'),
    go = el('button', 'Send', 'chip'),
    note = el('p', null, 'why')
  text.placeholder = 'Message this agent'
  text.rows = 1
  text.maxLength = 8000
  text.setAttribute('aria-label', 'Message')
  list.setAttribute('role', 'log')
  list.tabIndex = 0
  form.append(text, go)
  box.append(list, note, form)
  let agent = null,
    waiting = null,
    timers = []
  const atEnd = () => list.scrollHeight - list.scrollTop - list.clientHeight < 60
  const toEnd = () => (list.scrollTop = list.scrollHeight)
  function row(i) {
    const e = el('div', null, 'line ' + (['you', 'agent', 'tool'].includes(i.who) ? i.who : 'agent'))
    if (i.who === 'tool') {
      e.append(el('span', i.text))
      if (i.note) {
        const c = el('code', i.note)
        c.title = i.note
        e.append(c)
      }
    } else for (const [tag, t] of parts(i.text ?? '')) e.append(el(tag, t))
    return e
  }
  function add(items, reset, more, gone) {
    const follow = reset || atEnd()
    if (reset) {
      list.replaceChildren()
      if (more) list.append(el('p', 'Earlier messages stay on the laptop', 'none'))
      if (!items.length) list.append(el('p', gone ? 'Tandem can’t read a conversation here yet. It appears after the first message.' : 'Nothing said yet', 'none'))
    } else if (items.length) list.querySelector('.none:only-child')?.remove()
    // Our own message is already shown. It is replaced by the real one when the agent has it.
    if (items.some((i) => i.who === 'you')) list.querySelector('.sending')?.remove()
    for (const i of items) {
      const e = row(i)
      list.append(e)
      if (!reset) an(e, [{ translate: '0 26px', opacity: 0 }, { translate: '0 0', opacity: 1 }])
    }
    while (list.children.length > 400) list.firstChild.remove()
    if (follow) toEnd()
  }
  const size = () => {
    text.style.height = 'auto'
    text.style.height = Math.min(text.scrollHeight, 140) + 'px'
  }
  /** Words not sent yet, by agent, for as long as the app is open. */
  const drafts = new Map()
  text.oninput = () => {
    size()
    if (agent) drafts.set(agent.id, text.value)
  }
  text.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault()
      form.requestSubmit()
    }
  }
  form.onsubmit = (e) => {
    e.preventDefault()
    const words = text.value.trim()
    if (!words || waiting || !agent) return
    if (!demo && !send('agent_say', { id: agent.id, text: words })) return say('Offline')
    list.querySelector('.none')?.remove()
    const e2 = row({ who: 'you', text: words })
    e2.classList.add('sending')
    list.append(e2)
    toEnd()
    an(e2, [{ translate: '60px 0', scale: 0.8, opacity: 0 }, { translate: '0 0', scale: 1, opacity: 1 }])
    waiting = { id: agent.id, words, row: e2 }
    text.value = ''
    drafts.delete(agent.id)
    size()
    go.disabled = true
    if (demo) {
      timers.push(setTimeout(() => update({ type: 'said', id: agent?.id, ok: true }), 500))
      timers.push(
        setTimeout(() => add([{ who: 'you', text: words }, { who: 'agent', text: 'On it. I’ll fold that into this run.' }]), 1900),
      )
    }
  }
  function update(m) {
    if (m.type === 'thread' && m.id === agent?.id) add(m.items ?? [], m.reset || m.gone, m.more, m.gone)
    if (m.type === 'offline' && waiting) m = { type: 'said', id: waiting.id, ok: false }
    if (m.type === 'said' && waiting && m.id === waiting.id) {
      if (!m.ok) {
        waiting.row.remove()
        // Give the words back, unless something new was typed meanwhile.
        if (agent?.id === waiting.id && !text.value) {
          text.value = waiting.words
          size()
        }
        say(errors[m.code] ?? 'Could not send it')
      }
      waiting = null
      go.disabled = false
    }
    if (m.type === 'welcome' && agent) send('thread_open', { id: agent.id })
  }
  function show(a) {
    const why = where(a)
    form.hidden = !!why
    note.hidden = !why
    note.textContent = why ?? ''
    if (agent?.id === a.id) return (agent = a)
    timers.forEach(clearTimeout)
    timers = []
    agent = a
    waiting = null
    go.disabled = false
    text.value = drafts.get(a.id) ?? ''
    size()
    list.replaceChildren(el('p', 'Opening the conversation', 'none'))
    if (demo) {
      const items = sample?.[a.id] ?? []
      add(items.slice(0, -1), true)
      if (items.length) timers.push(setTimeout(() => add(items.slice(-1)), 1600))
    } else if (!send('thread_open', { id: a.id })) list.firstChild.textContent = 'Shown once Tandem’s service answers'
  }
  function close() {
    timers.forEach(clearTimeout)
    timers = []
    if (agent && !demo) send('thread_close')
    agent = null
  }
  return { box, show, close, update }
}
