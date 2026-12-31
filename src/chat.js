import { SCALE, px } from './hud.js'
import { MC } from './physics.js'
import { deathMessage } from './deathMessages.js'
// Imported rather than injected: the persistent lock loop has exactly one off switch.
import { cancelPersistentLock } from './menu.js'

// Minecraft chat (ChatComponent, ChatScreen), in GUI pixels times hud.js's SCALE. The world does not
// pause; inputLock only detaches input. send defaults to local echo; a network transport would call
// addMessage().

const WIDTH = 320             // default "Chat Width" setting
const LINE = 9                // one line of Minecraft's font
const PAD_L = 4, PAD_R = 8    // ChatComponent fills -4 .. width+8 around the text
const LINES_UNFOCUSED = 10    // default "Chat Line Count"
const LINES_FOCUSED = 20
const BAR_H = 12              // ChatScreen's EditBox height
const BAR_INSET = 2           // it fills 2 .. width-2, 2 above the screen bottom
const BAR_TEXT_INSET = 4      // the EditBox itself sits at x = 4, borderless
const FONT_PX = 18            // Monocraft's advance is 2/3 em, so 18px = 6 GUI px

// Vanilla parks the log 40 GUI px up; this HUD is 4 px taller.
const BOTTOM = 44

const MAX_LENGTH = 256
const SCROLLBACK = 100        // ChatComponent trims allMessages to 100
const FADE_TICKS = 200        // 10 seconds at 20 tps, of which the last 1s fades
const BLINK_MS = 300          // EditBox blinks on `frame / 6 % 2`, i.e. 6 ticks

// Vanilla formatting codes.
const COLORS = {
  chat: 0xffffff,
  system: 0xffffff,
  join: 0xffff55,   // §e
  error: 0xff5555,  // §c
  hint: 0xaaaaaa,   // §7, the usage line under a parse failure
}

// Vanilla's shadow is the text colour times 0.25, offset one font pixel.
const hex = (n) => `#${n.toString(16).padStart(6, '0')}`
const shadowOf = (n) =>
  hex(((n >> 2) & 0x3f0000) | ((n >> 2) & 0x3f00) | ((n >> 2) & 0x3f))

// ChatComponent.getTimeFactor: opaque for 180 ticks, then a squared ramp over the last 20.
function timeFactor(ticks) {
  const d = Math.min(1, Math.max(0, (1 - ticks / FADE_TICKS) * 10))
  return d * d
}

// ChatScreen.normalizeChatMessage. Enter on an empty box just closes chat.
const normalize = (s) => s.trim().replace(/\s+/g, ' ')

export function installChat(noa, {
  inputLock,
  requestPointerLock,
  // Read at send time; the name can change while the page is open. Returns a roster entry so the
  // team prefix travels with it.
  speaker = () => ({ name: 'Player' }),
  send = null,
  onOpen = null,
} = {}) {

  const root = document.getElementById('chat')
  const lines = document.getElementById('chat-lines')
  const bar = document.getElementById('chat-bar')
  const input = document.getElementById('chat-input')
  const caret = document.getElementById('chat-caret')

  root.style.bottom = px(BOTTOM)
  root.style.width = px(PAD_L + WIDTH + PAD_R)
  root.style.maxHeight = px(LINES_UNFOCUSED * LINE)

  bar.style.height = px(BAR_H)
  bar.style.bottom = px(BAR_INSET)
  bar.style.left = bar.style.right = px(BAR_INSET)
  input.style.fontSize = caret.style.fontSize = px(FONT_PX / SCALE)
  input.style.lineHeight = caret.style.lineHeight = px(BAR_H)
  input.style.paddingLeft = px(BAR_TEXT_INSET - BAR_INSET)
  input.maxLength = MAX_LENGTH
  // EditBox caret: fill(x, y-1, x+1, y+10).
  caret.style.setProperty('--caret-w', px(1))
  caret.style.setProperty('--caret-h', px(11))
  caret.style.setProperty('--caret-top', px((BAR_H - 8) / 2 - 1))

  let open = false
  const log = []
  const history = []
  let historyPos = -1  // -1 = not browsing
  let draft = ''

  const styled = (text, color) => {
    const span = document.createElement('span')
    span.textContent = text
    span.style.color = hex(color)
    span.style.textShadow = `${SCALE}px ${SCALE}px 0 ${shadowOf(color)}`
    return span
  }

  /**
   * The one way anything gets into chat.
   *
   * @param {{ text: string, kind?: 'chat'|'system'|'join'|'error',
   *           from?: { name: string, prefix?: { text: string, color: number } } }} msg
   */
  const addMessage = ({ text, kind = 'chat', from = null, run = null }) => {
    const color = COLORS[kind] ?? COLORS.chat
    const el = document.createElement('div')
    el.className = 'chat-line'
    el.dataset.kind = kind
    const body = String(text).slice(0, MAX_LENGTH)
    if (from) {
      // Vanilla chat.type.text is <%s> %s; a rank goes in front of the brackets in its own colour. Brackets
      // belong to the chat line, not the name, so system messages use the bare name.
      if (from.prefix) el.appendChild(styled(from.prefix.text, from.prefix.color))
      el.append(`<${from.name}> ${body}`)
    } else {
      el.textContent = body
    }
    el.style.color = hex(color)
    el.style.textShadow = `${SCALE}px ${SCALE}px 0 ${shadowOf(color)}`
    el.style.lineHeight = px(LINE)
    el.style.fontSize = px(FONT_PX / SCALE)
    el.style.paddingLeft = px(PAD_L)
    el.style.paddingRight = px(PAD_R)
    // Vanilla ClickEvent RUN_COMMAND, only clickable while chat is open. Closes chat first.
    if (run) {
      el.dataset.run = run
      el.addEventListener('mousedown', (e) => {
        if (!open) return
        e.preventDefault(); e.stopPropagation()
        setOpen(false)
        runCommand(run)
      })
    }
    lines.appendChild(el)

    const entry = { el, addedAt: performance.now(), alpha: -1 }
    entry.remove = () => {
      const i = log.indexOf(entry)
      if (i >= 0) log.splice(i, 1)
      el.remove()
      paint()
    }
    log.push(entry)
    while (log.length > SCROLLBACK) log.shift().el.remove()
    paint()
    return entry
  }

  // Per-frame alpha on text and background together. CSS transitions cannot express the curve and drift
  // from the game clock.
  const paint = () => {
    const now = performance.now()
    for (const entry of log) {
      const a = open ? 1 : timeFactor((now - entry.addedAt) / MC.TICK_MS)
      // Skip unchanged lines to avoid style recalculation.
      if (Math.abs(a - entry.alpha) < 0.004) continue
      entry.alpha = a
      entry.el.style.opacity = a
    }
  }


  const commands = new Map()

  /**
   * Register a command. permission is evaluated at call time, since /op changes it.
   *
   * @param {(args: string[], chat: object) => void | Promise<void>} run
   * args describes the arguments, read by autocomplete, the usage line and the incomplete check. Each entry:
   *   name      string, or (done) => string, shown as <name>
   *   optional  boolean, or (done) => boolean; shown as [<name>]
   *   options   (done) => string[], a closed set: suggested and listed when missing
   *   describe  (option) => string, the text after the option in that list
   *   literal   boolean or (done) => boolean: options are keywords, shown as (a|b|c)
   * done is the arguments already typed before this one.
   *
   * @param {{ permission?: () => boolean, args?: object[] }} [opts]
   */
  const command = (cmdName, description, run, { permission = () => true, suggest = null, preview = null, args = null } = {}) => {
    if (!suggest && args) suggest = (done) => args[done.length]?.options?.(done) ?? []
    commands.set(cmdName, { name: cmdName, description, run, permission, suggest, preview, args })
  }

  const argName = (a, done) => (typeof a.name === 'function' ? a.name(done) : a.name)
  const argOptional = (a, done) => (typeof a.optional === 'function' ? a.optional(done) : !!a.optional)
  const argLiteral = (a, done) => (typeof a.literal === 'function' ? a.literal(done) : !!a.literal)

  const usageOf = (cmd, done) => {
    const out = [`/${cmd.name}`, ...done]
    for (let i = done.length; i < (cmd.args?.length ?? 0); i++) {
      const a = cmd.args[i]
      const n = argLiteral(a, done) ? `(${(a.options?.(done) ?? []).join('|')})` : `<${argName(a, done)}>`
      out.push(argOptional(a, done) ? `[${n}]` : n)
      // What follows a keyword depends on which keyword, so stop at one.
      if (argLiteral(a, done)) break
    }
    return out.join(' ')
  }

  const missingArg = (cmd, done) => {
    if (!cmd.args) return -1
    for (let j = 0; j < done.length && j < cmd.args.length; j++) {
      const sofar = done.slice(0, j)
      if (argLiteral(cmd.args[j], sofar) && !(cmd.args[j].options?.(sofar) ?? []).includes(done[j])) return -1
    }
    const i = done.length
    return i < cmd.args.length && !argOptional(cmd.args[i], done) ? i : -1
  }

  const incomplete = (cmdName, done = []) => {
    const cmd = commands.get(cmdName)
    parseError(`/${[cmdName, ...done].join(' ')}`)
    if (!cmd?.args) return
    addMessage({ text: usageOf(cmd, done), kind: 'hint' })
    const a = cmd.args[done.length]
    const opts = a?.options?.(done) ?? []
    for (const o of opts) {
      const line = `/${[cmdName, ...done, o].join(' ')}`
      const more = a.describe?.(o)
      addMessage({ text: more ? `${line} - ${more}` : line, kind: 'system', run: line })
    }
  }

  const parseError = (raw) => {
    addMessage({ text: 'Unknown or incomplete command, see below for error', kind: 'error' })
    addMessage({ text: `${raw}<--[HERE]`, kind: 'error' })
  }

  command('help', 'Shows a list of commands', () => {
    for (const cmd of [...commands.values()].sort((a, b) => a.name < b.name ? -1 : 1)) {
      if (!cmd.permission()) continue
      addMessage({ text: `/${cmd.name} - ${cmd.description}`, kind: 'system' })
    }
  })

  const runCommand = (raw) => {
    const [cmdName, ...args] = raw.slice(1).split(' ').filter(Boolean)
    const cmd = commands.get(cmdName)
    // No permission reads as an unknown command, as in vanilla.
    if (!cmd || !cmd.permission()) return parseError(raw)
    if (missingArg(cmd, args) >= 0) return incomplete(cmdName, args)

    // Commands may be async; a throw must not take the chat box down.
    Promise.resolve(cmd.run(args, api)).catch((err) => {
      addMessage({ text: `Command failed: ${err?.message ?? err}`, kind: 'error' })
    })
  }

  const transport = send ?? ((text) => addMessage({ text, from: speaker(), kind: 'chat' }))

  const submit = () => {
    const text = normalize(input.value)
    setOpen(false)
    if (!text) return

    // Vanilla recentChat: commands included, no cap, immediate repeats skipped.
    if (history[history.length - 1] !== text) history.push(text)

    if (text.startsWith('/')) runCommand(text)
    else transport(text)
  }

  const setOpen = (next, prefill = '') => {
    if (next === open) return
    // Set before touching pointer lock: main.js reads it in lostPointerLock.
    open = next
    bar.classList.toggle('hidden', !open)
    root.style.maxHeight = px((open ? LINES_FOCUSED : LINES_UNFOCUSED) * LINE)
    root.classList.toggle('focused', open)

    if (open) {
      inputLock.lock('chat')
      onOpen?.()
      input.value = prefill
      historyPos = -1
      draft = ''
      // Cancel the persistent lock retry loop first, or it grabs the cursor back mid-sentence.
      cancelPersistentLock()
      noa.container.setPointerLock(false)
      input.focus()
      // Chrome puts the caret at 0 on focus() for a programmatically filled field.
      input.setSelectionRange(input.value.length, input.value.length)
      computeSuggestions()
    } else {
      suggestions = []; renderSuggestions()
      input.blur()
      input.value = ''
      inputLock.unlock('chat')
      document.getElementById('game').focus()
      if (!inputLock.otherScreenOpen('chat')) requestPointerLock?.()
    }
    paint()
  }

  // Capture phase on document runs before noa (window, bubble) and the other document listeners, so
  // stopPropagation keeps game keys out while the input still gets characters. noa.inputs.disabled
  // still tracks key state, so it is not used.
  // Suggestions follow vanilla CommandSuggestions: Tab cycles without narrowing.
  const suggestEl = document.createElement('div')
  suggestEl.id = 'chat-suggest'
  Object.assign(suggestEl.style, {
    position: 'absolute', bottom: '100%', left: '0', marginBottom: px(1),
    background: 'rgba(0, 0, 0, 0.82)', pointerEvents: 'none', display: 'none',
    fontSize: px(FONT_PX / SCALE), lineHeight: px(LINE), whiteSpace: 'pre',
  })
  bar.appendChild(suggestEl)
  let suggestions = []
  let suggestSel = -1
  let suggestStart = 0
  const computeSuggestions = () => {
    const v = input.value
    suggestions = []
    suggestSel = -1
    if (v.startsWith('/')) {
      const parts = v.slice(1).split(' ')
      const token = parts[parts.length - 1].toLowerCase()
      suggestStart = v.length - parts[parts.length - 1].length
      let pool = []
      if (parts.length === 1) {
        pool = [...commands.values()].filter(c => c.permission()).map(c => c.name).sort()
      } else {
        const cmd = commands.get(parts[0])
        if (cmd?.suggest && cmd.permission()) pool = cmd.suggest(parts.slice(1, -1)) ?? []
      }
      suggestions = pool.filter(x => x.toLowerCase().startsWith(token) && x.toLowerCase() !== token)
      if (parts.length === 1 && token === '') suggestions = []   // a bare "/" lists nothing, like vanilla until you type
    }
    renderSuggestions()
    previewTyped()
  }
  const previewTyped = () => {
    const v = input.value
    if (!v.startsWith('/')) return
    const parts = v.slice(1).split(' ')
    const cmd = commands.get(parts[0])
    if (parts.length > 1 && cmd?.preview && cmd.permission()) {
      try { cmd.preview(parts.slice(1)) } catch { /* a preview never blocks typing */ }
    }
  }
  const renderSuggestions = () => {
    suggestEl.replaceChildren()
    if (!open || suggestions.length === 0) { suggestEl.style.display = 'none'; return }
    const shown = suggestions.slice(0, 10)
    shown.forEach((text, i) => {
      const row = document.createElement('div')
      row.className = 'chat-suggestion'
      row.textContent = text
      row.style.color = i === suggestSel ? '#ffff55' : '#a8a8a8'
      row.style.padding = `0 ${px(1)}`
      suggestEl.appendChild(row)
    })
    suggestEl.style.left = px((BAR_TEXT_INSET - BAR_INSET) + suggestStart * (FONT_PX * (2 / 3)) / SCALE)
    suggestEl.style.display = 'block'
  }
  const cycleSuggestion = (dir) => {
    if (suggestions.length === 0) computeSuggestions()
    if (suggestions.length === 0) return
    const n = Math.min(10, suggestions.length)
    suggestSel = suggestSel === -1 ? (dir > 0 ? 0 : n - 1) : (suggestSel + dir + n) % n
    input.value = input.value.slice(0, suggestStart) + suggestions[suggestSel]
    input.setSelectionRange(input.value.length, input.value.length)
    renderSuggestions()
    previewTyped()
  }
  input.addEventListener('input', computeSuggestions)

  document.addEventListener('keydown', (e) => {
    if (!open) {
      if (e.ctrlKey || e.metaKey || e.altKey) return
      if (inputLock.otherScreenOpen('chat')) return
      // Match e.key, not e.code: "/" is Shift+7 on a German layout.
      if (e.key === 't' || e.key === 'T') { e.preventDefault(); setOpen(true, '') }
      else if (e.key === '/') { e.preventDefault(); setOpen(true, '/') }
      return
    }

    e.stopPropagation()

    if (e.key === 'Escape') { e.preventDefault(); setOpen(false) }
    else if (e.key === 'Enter') { e.preventDefault(); submit() }
    else if (e.key === 'Tab') { e.preventDefault(); cycleSuggestion(e.shiftKey ? -1 : 1) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); recall(-1) }
    else if (e.key === 'ArrowDown') { e.preventDefault(); recall(1) }
  }, true)

  // keyup is not stopped, so noa clears keys held when chat opened.

  // Vanilla stashes the half-typed draft while browsing history.
  const recall = (dir) => {
    if (!history.length) return
    if (historyPos === -1) {
      if (dir > 0) return
      draft = input.value
      historyPos = history.length
    }
    historyPos = Math.min(history.length, Math.max(0, historyPos + dir))
    input.value = historyPos === history.length ? draft : history[historyPos]
    if (historyPos === history.length) historyPos = -1
    input.setSelectionRange(input.value.length, input.value.length)
  }

  // Minecraft's own caret: underscore at the end, thin bar inside. Index positioning works because
  // Monocraft is monospaced.
  const ADVANCE = FONT_PX * (2 / 3)

  const paintCaret = () => {
    if (!open) return
    const i = input.selectionStart ?? input.value.length
    const atEnd = i >= input.value.length && input.value.length < MAX_LENGTH
    caret.textContent = atEnd ? '_' : ''
    caret.classList.toggle('bar', !atEnd)
    caret.style.left = `${(BAR_TEXT_INSET - BAR_INSET) * SCALE + i * ADVANCE - input.scrollLeft}px`
    caret.style.visibility =
      Math.floor(performance.now() / BLINK_MS) % 2 === 0 ? 'visible' : 'hidden'
  }

  // One tick listener (noa's emitter warns past ten), on tick so the fade stops when backgrounded.
  noa.on('tick', () => { paint(); paintCaret() })

  const api = {
    addMessage,
    command,
    open: (prefill = '') => setOpen(true, prefill),
    close: () => setOpen(false),
    get isOpen() { return open },
    get speaker() { return speaker() },
    announceJoin: (who) => addMessage({ text: `${who} joined the game`, kind: 'join' }),
    announceLeave: (who) => addMessage({ text: `${who} left the game`, kind: 'join' }),

    /**
     * Somebody died. Takes a name, not the local player. Plain white system text, since vanilla death
     * messages carry no formatting code.
     *
     * @param {string} who  the bare name off the roster -- no rank, no `<>`.
     * @param {{ cause?: string, fallDistance?: number }} [detail]  straight off
     *   survival.js's death event.
     */
    announceDeath: (who, detail) =>
      addMessage({ text: deathMessage(who, detail), kind: 'system' }),
    parseError,
    incomplete,
    usage: (cmdName, done = []) => {
      const cmd = commands.get(cmdName)
      return cmd ? usageOf(cmd, done) : null
    },
    get history() { return history.slice() },
    recentLines: (n = 10) => log.slice(-n).map((e) => e.el.textContent),
    // ChatComponent.clearMessages (F3+D). Tests call it so a full scrollback does not stall line counts.
    clearMessages() {
      while (log.length) log.pop().el.remove()
      paint()
    },
    get commands() { return [...commands.keys()] },
    get suggestions() { return suggestions.slice() },
    get suggestionIndex() { return suggestSel },
    get visibleCommands() {
      return [...commands.values()].filter(c => c.permission()).map(c => c.name)
    },
  }
  return api
}
