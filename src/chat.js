import { SCALE, px } from './hud.js'
import { MC } from './physics.js'
import { deathMessage } from './deathMessages.js'
/*
 * The retry loop's OFF switch, imported the same way inventory.js and
 * respawn.js import it. The loop itself still arrives as the injected
 * `requestPointerLock` below, which looks inconsistent and is deliberate:
 * main.js chooses what asking for the lock MEANS, and that seam is what lets
 * a test or a future transport swap it. Cancelling is not a choice -- it is
 * "stop the timer that menu.js owns" -- and the one module-level timer has
 * exactly one off switch.
 *
 * Rejected: a second injected option, `cancelPointerLock`. It would have kept
 * this file free of a menu.js import, and it would also have been possible to
 * forget at the wiring site -- which is precisely the bug being fixed here,
 * just moved from chat.js into main.js.
 */
import { cancelPersistentLock } from './menu.js'

/*
 * Minecraft's chat: the message log that floats above the hotbar and fades on
 * its own, plus the input line you get from T or /.
 *
 * Every number here is a real one out of Java Edition's ChatComponent and
 * ChatScreen, in GUI pixels, multiplied by hud.js's SCALE -- same convention
 * as the rest of the HUD. Approximating chat by eye is exactly the sort of
 * thing that reads as "Minecraft-ish" instead of Minecraft.
 *
 * The world does NOT pause while chat is open. Only your input is detached,
 * via inputLock -- see inputLock.js for why that distinction matters.
 *
 * There is no multiplayer yet, so `send` defaults to a loopback that echoes
 * your own message back at you. That is the seam for the Durable Object
 * transport in docs/FUTURE.md: swap `send` for a socket write, and have the
 * socket's onmessage call `addMessage()`. Nothing in the UI writes to the log
 * directly, so nothing else has to change.
 */

/* ---- geometry, in Minecraft GUI pixels ---- */
const WIDTH = 320             // default "Chat Width" setting
const LINE = 9                // one line of Minecraft's font
const PAD_L = 4, PAD_R = 8    // ChatComponent fills -4 .. width+8 around the text
const LINES_UNFOCUSED = 10    // default "Chat Line Count"
const LINES_FOCUSED = 20
const BAR_H = 12              // ChatScreen's EditBox height
const BAR_INSET = 2           // it fills 2 .. width-2, 2 above the screen bottom
const BAR_TEXT_INSET = 4      // the EditBox itself sits at x = 4, borderless
const FONT_PX = 18            // Monocraft's advance is 2/3 em, so 18px = 6 GUI px

/*
 * Minecraft parks the chat log 40 GUI px above the bottom of the screen,
 * which lands it one pixel clear of the hearts. This HUD is four pixels
 * taller than Minecraft's (index.html gives #hud a bottom margin, and the XP
 * row leaves room for the level number), so the log is lifted to match.
 */
const BOTTOM = 44

/* ---- behaviour ---- */
const MAX_LENGTH = 256        // Minecraft's cap since 1.11; it was 100 before
const SCROLLBACK = 100        // ChatComponent trims allMessages to 100
const FADE_TICKS = 200        // 10 seconds at 20 tps, of which the last 1s fades
const BLINK_MS = 300          // EditBox blinks on `frame / 6 % 2`, i.e. 6 ticks

/*
 * Chat colours are Minecraft's formatting codes. Join and leave notices are
 * yellow (§e) in vanilla; command errors are red (§c).
 */
const COLORS = {
  chat: 0xffffff,
  system: 0xffffff,
  join: 0xffff55,   // §e
  error: 0xff5555,  // §c
  hint: 0xaaaaaa,   // §7, the usage line under a parse failure
}

/*
 * Minecraft's drop shadow is not a fixed grey -- it is the text colour with
 * every channel multiplied by 0.25, offset one font pixel down and right.
 * White gives the #3f3f3f the rest of this HUD hardcodes; yellow gives
 * #3f3f15, which is why Minecraft's shadows look tinted rather than muddy.
 */
const hex = (n) => `#${n.toString(16).padStart(6, '0')}`
const shadowOf = (n) =>
  hex(((n >> 2) & 0x3f0000) | ((n >> 2) & 0x3f00) | ((n >> 2) & 0x3f))

/*
 * ChatComponent.getTimeFactor. Fully opaque for 180 ticks, then a squared
 * ramp to nothing over the last 20. Squared, not linear: the message holds
 * its brightness and then drops away, which is what makes chat readable right
 * up to the moment it vanishes.
 */
function timeFactor(ticks) {
  const d = Math.min(1, Math.max(0, (1 - ticks / FADE_TICKS) * 10))
  return d * d
}

/*
 * ChatScreen.normalizeChatMessage: trim, then collapse runs of whitespace.
 * Sending is refused outright when nothing is left, but the screen still
 * closes -- pressing Enter on an empty box is how you dismiss chat.
 */
const normalize = (s) => s.trim().replace(/\s+/g, ' ')

/*
 * `inventory`, `menu` and `survival` used to be taken here, purely so this
 * file could ask whether one of them was up. That is inputLock's question
 * now, and dropping the three parameters is the part of the change worth
 * noticing: a chat overlay that holds references to the inventory, the pause
 * menu and the survival model knows about three things it has no business
 * knowing about, and the next screen would have made it four.
 */
export function installChat(noa, {
  inputLock,
  requestPointerLock,
  /*
   * WHO YOU ARE, read at send time rather than captured at install time.
   *
   * It used to be a `name` string, and that was already the bug: the whole
   * point of the NPC conversation is that your name CHANGES while the page is
   * open, and a string closed over here would keep echoing the name you had
   * when the module loaded. A function, so the roster stays the owner --
   * chat.js has no business holding a copy (see identity.js).
   *
   * Returns a roster entry, not a string, so the team prefix travels with it
   * and `<[Admin] Evan>` is formatted in one place for every speaker.
   */
  speaker = () => ({ name: 'Player' }),
  send = null,
  /* Called each time the chat bar opens: main.js warms the chat ticket here. */
  onOpen = null,
} = {}) {

  const root = document.getElementById('chat')
  const lines = document.getElementById('chat-lines')
  const bar = document.getElementById('chat-bar')
  const input = document.getElementById('chat-input')
  const caret = document.getElementById('chat-caret')

  /* ---- static layout ---- */
  root.style.bottom = px(BOTTOM)
  root.style.width = px(PAD_L + WIDTH + PAD_R)
  root.style.maxHeight = px(LINES_UNFOCUSED * LINE)

  bar.style.height = px(BAR_H)
  bar.style.bottom = px(BAR_INSET)
  bar.style.left = bar.style.right = px(BAR_INSET)
  input.style.fontSize = caret.style.fontSize = px(FONT_PX / SCALE)
  input.style.lineHeight = caret.style.lineHeight = px(BAR_H)
  // The EditBox is at screen x = 4 while its background starts at x = 2.
  input.style.paddingLeft = px(BAR_TEXT_INSET - BAR_INSET)
  input.maxLength = MAX_LENGTH
  // EditBox draws the mid-string cursor as fill(x, y-1, x+1, y+10): one GUI
  // pixel wide, eleven tall, starting one pixel above the glyph box.
  caret.style.setProperty('--caret-w', px(1))
  caret.style.setProperty('--caret-h', px(11))
  caret.style.setProperty('--caret-top', px((BAR_H - 8) / 2 - 1))

  let open = false
  const log = []       // { el, addedAt, alpha }
  const history = []   // messages you have sent, oldest first
  let historyPos = -1  // -1 = not browsing
  let draft = ''       // what you were typing before you started browsing

  /* ------------------------------------------------------------------ *
   * The log
   * ------------------------------------------------------------------ */

  /*
   * A run of text in its own colour, with Minecraft's derived shadow. Only
   * needed because a team prefix is a different colour from the message it
   * sits in front of; everything else inherits from the line.
   */
  const styled = (text, color) => {
    const span = document.createElement('span')
    span.textContent = text
    span.style.color = hex(color)
    span.style.textShadow = `${SCALE}px ${SCALE}px 0 ${shadowOf(color)}`
    return span
  }

  /**
   * The one way anything gets into chat. A network transport calls this with
   * whatever the server sent; `send` below calls it for local echo.
   *
   * `from` is a roster entry, and passing one switches the line to the
   * player-chat format below.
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
      /*
       * THE CHAT FORMAT: `[Admin] <Evan> hi`, `<Bob> hi there`.
       *
       * Vanilla is `chat.type.text`, literally `<%s> %s`, and the brackets
       * stay. A rank goes in FRONT of them, in its own colour, and ordinary
       * speakers simply have no rank -- so `<Bob> hi there` is byte for byte
       * what singleplayer Minecraft renders, which is the point.
       *
       * REJECTED, and actually written and reverted rather than argued
       * about: `[Admin] Evan: message`. That is EssentialsX's convention --
       * its shipped config.yml defaults to `<{DISPLAYNAME}> {MESSAGE}` and
       * its commented prefix examples switch to `{PREFIX} {NICKNAME}: ...`,
       * so real ranked servers do drop the brackets. The evidence is right
       * and the conclusion was wrong for THIS world: that format makes a
       * world look like a plugin stack, and this one is meant to look like
       * Minecraft. A rank in front of vanilla's brackets gets "there is an
       * op here" across without reformatting everyone else's chat.
       *
       * WHAT THE BRACKETS ARE, which is the rule worth keeping: they belong
       * to the CHAT LINE, not to the name. That is why a death message reads
       * `Bob was slain by Evan` -- no brackets, no rank -- and why the rank
       * is not concatenated into the name in identity.js. Decoration lives
       * with the thing doing the decorating; system messages take the bare
       * name and get one.
       */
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
    /*
     * A line that runs a command when clicked: vanilla's ClickEvent
     * RUN_COMMAND. Like vanilla, it only answers while chat is open (the CSS
     * gives it pointer events under #chat.focused). It closes chat first, so
     * a /tp lands you in the world rather than behind the chat box.
     */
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
    /* A retracted AI Evan line is taken back out (npc.js). */
    entry.remove = () => {
      const i = log.indexOf(entry)
      if (i >= 0) log.splice(i, 1)
      el.remove()
      paint()
    }
    log.push(entry)
    // Trimming the DOM as well as the array: 100 lines is Minecraft's cap and
    // also roughly where keeping dead nodes around stops being free.
    while (log.length > SCROLLBACK) log.shift().el.remove()
    paint()
    return entry
  }

  /*
   * Per-frame alpha. Both the text and its background get multiplied by the
   * fade factor, which is why an old message's dark box fades out with it
   * rather than leaving a row of empty rectangles behind.
   *
   * Rejected: a CSS transition per line. It cannot express Minecraft's
   * hold-then-square-ramp curve, and it drifts from the game clock.
   */
  const paint = () => {
    const now = performance.now()
    for (const entry of log) {
      const a = open ? 1 : timeFactor((now - entry.addedAt) / MC.TICK_MS)
      // Writing style.opacity every tick for every line forces style
      // recalculation on lines that are sitting at a flat 0 or 1.
      if (Math.abs(a - entry.alpha) < 0.004) continue
      entry.alpha = a
      entry.el.style.opacity = a
    }
  }


  /* ------------------------------------------------------------------ *
   * Commands
   * ------------------------------------------------------------------ */

  const commands = new Map()

  /**
   * Register a command. Deliberately a one-liner:
   *   chat.command('time', 'Sets the time of day', (args) => ...)
   *
   * `permission` is a predicate evaluated at call time, not at registration:
   * whether you may run /gamemode changes the moment you type /op, and a
   * boolean captured here would be stale forever. chat.js deliberately does
   * not know what the predicate tests -- that is authority.js's business, and
   * keeping chat ignorant of it is what stops the chat overlay from growing an
   * opinion about who you are.
   *
   * @param {(args: string[], chat: object) => void | Promise<void>} run
   * `args` is the command's argument list, and the ONE place its shape is
   * written down. Autocomplete reads it, the usage line under a parse failure
   * reads it, and the "incomplete" check reads it, so the three cannot drift.
   * Each entry:
   *   name      string, or (done) => string, shown as <name>
   *   optional  boolean, or (done) => boolean; shown as [<name>]
   *   options   (done) => string[], a closed set: suggested while typing and
   *             listed (clickable) when the argument is missing
   *   describe  (option) => string, the text after the option in that list
   *   literal   boolean or (done) => boolean: the options are keywords, shown
   *             as (a|b|c) the way Brigadier prints literal branches
   * `done` is the arguments already typed before this one.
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

  /** `/tp <place>`, `/time set <time>`: what is typed so far, then what is still owed. */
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

  /** The first required argument that was not typed, or -1. */
  const missingArg = (cmd, done) => {
    if (!cmd.args) return -1
    /* A typed keyword that is not one of the keywords is a wrong command,
     * not a short one: leave it to the command's own error. */
    for (let j = 0; j < done.length && j < cmd.args.length; j++) {
      const sofar = done.slice(0, j)
      if (argLiteral(cmd.args[j], sofar) && !(cmd.args[j].options?.(sofar) ?? []).includes(done[j])) return -1
    }
    const i = done.length
    return i < cmd.args.length && !argOptional(cmd.args[i], done) ? i : -1
  }

  /**
   * Vanilla's rejection for a command that stops short, then the usage line,
   * then (when the next argument is a closed set) every option, each one a
   * line you can click to run it.
   */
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

  /** Vanilla's exact two-line rejection, including the caret line that points
   *  at where the parser gave up. */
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
    /*
     * A command you may not run is reported as a command that does not exist,
     * which is what vanilla does: the server never registers it into your
     * dispatcher, so /gamemode from a non-op is an ordinary parse failure. It
     * is also the better answer here -- "you lack permission" advertises that
     * a permission system is worth attacking.
     */
    if (!cmd || !cmd.permission()) return parseError(raw)
    if (missingArg(cmd, args) >= 0) return incomplete(cmdName, args)

    // Commands are allowed to be async, because authority.js's answers are.
    // Wrapping rather than awaiting: submit() is called from a keydown, and a
    // command that throws must not take the chat box down with it.
    Promise.resolve(cmd.run(args, api)).catch((err) => {
      addMessage({ text: `Command failed: ${err?.message ?? err}`, kind: 'error' })
    })
  }

  /* ------------------------------------------------------------------ *
   * Sending
   * ------------------------------------------------------------------ */

  // The default transport. Local only, so your message comes straight back to
  // you; a socket write goes here instead once there is one.
  const transport = send ?? ((text) => addMessage({ text, from: speaker(), kind: 'chat' }))

  const submit = () => {
    const text = normalize(input.value)
    setOpen(false)
    if (!text) return

    // Commands go in the recall history too, which is how Minecraft behaves
    // and is most of what makes repeating a long /tp bearable. Vanilla's
    // recentChat has no size cap and skips only an immediate repeat, so
    // hammering Enter on the same message does not fill the history with it.
    if (history[history.length - 1] !== text) history.push(text)

    if (text.startsWith('/')) runCommand(text)
    else transport(text)
  }

  /* ------------------------------------------------------------------ *
   * Open / close
   * ------------------------------------------------------------------ */

  const setOpen = (next, prefill = '') => {
    if (next === open) return
    // `open` is set BEFORE pointer lock is touched, because releasing the
    // lock fires lostPointerLock and main.js reads this flag to decide
    // whether that event should open the pause menu. Same ordering trap as
    // inventory.js.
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
      /*
       * Pointer lock and a text field are mutually exclusive: you cannot see
       * what you are typing with the cursor captured.
       *
       * Cancel FIRST, for the reason inventory.js gives at the same line.
       * Closing any screen starts a ~2.1 s loop that re-asks for the lock
       * every 150 ms, to get past the browser's post-Escape cooldown. Close
       * the inventory, press T inside that window, and the loop is still
       * running -- it grabs the cursor back out from under the chat bar you
       * just opened, mid-sentence. setPointerLock(false) alone does not save
       * you: the loop simply asks again 150 ms later.
       *
       * This was chat's half of a two-screen asymmetry. The inventory had the
       * cancel from the day the loop was written; chat released the lock and
       * never cancelled, and did not even import the function.
       */
      cancelPersistentLock()
      noa.container.setPointerLock(false)
      input.focus()
      // Chrome puts the caret at index 0 on focus() for a programmatically
      // filled field, which lands you *before* the slash after pressing /.
      input.setSelectionRange(input.value.length, input.value.length)
      computeSuggestions()
    } else {
      suggestions = []; renderSuggestions()
      input.blur()
      input.value = ''
      inputLock.unlock('chat')
      document.getElementById('game').focus()
      // Take the cursor back only if nothing else still wants it. Asked of
      // inputLock rather than of three named peers -- see the note on
      // `screens` there. 'chat' is already unlocked two lines up, so this is
      // "is anything open", written so it stays right if the order changes.
      if (!inputLock.otherScreenOpen('chat')) requestPointerLock?.()
    }
    paint()
  }

  /* ------------------------------------------------------------------ *
   * Keys
   * ------------------------------------------------------------------ */

  /*
   * This runs in the CAPTURE phase on document, which is the whole trick.
   *
   * noa's key handling (game-inputs) listens on `window` in the bubble phase,
   * and interact.js / perspective.js / menu.js all listen on `document`, also
   * bubbling. A capture-phase listener on document sees the event before any
   * of them, so one stopPropagation here is enough to keep W from walking,
   * E from placing a block, the number row from switching hotbar slots and
   * Escape from opening the pause menu -- while still letting the character
   * reach the input, because stopPropagation does not cancel default actions.
   *
   * Rejected: noa.inputs.disabled. It suppresses the binding *events* but
   * still tracks key state, so noa would think W was held, and it does
   * nothing at all about the plain document listeners in the other modules.
   */
  /*
   * COMMAND SUGGESTIONS, the way vanilla's CommandSuggestions draws them: a
   * list above the input of what the token under the caret could become,
   * the selected one in yellow, Tab to cycle through them (Shift+Tab back).
   * Typing anything recomputes the list; Tab only cycles, so cycling never
   * narrows the list it is cycling through.
   *
   * Command names complete in the first token; after that a command's own
   * `suggest(args)` answers, if it has one (/tp lists the POIs).
   */
  const suggestEl = document.createElement('div')
  suggestEl.id = 'chat-suggest'
  Object.assign(suggestEl.style, {
    position: 'absolute', bottom: '100%', left: '0', marginBottom: px(1),
    background: 'rgba(0, 0, 0, 0.82)', pointerEvents: 'none', display: 'none',
    fontSize: px(FONT_PX / SCALE), lineHeight: px(LINE), whiteSpace: 'pre',
  })
  bar.appendChild(suggestEl)
  let suggestions = []   // full replacement strings for the token
  let suggestSel = -1
  let suggestStart = 0   // where the token being completed starts in the input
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
  /* A command may look at its arguments while they are typed, before Enter:
   * /tp uses it to start building the POI it names (travel.js prewarm). Runs
   * on every edit and on every Tab, so a selected suggestion counts too. */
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
      // Never steal the browser's own chords: Ctrl+T is a new tab.
      if (e.ctrlKey || e.metaKey || e.altKey) return
      // T and / do nothing while another screen owns the view.
      if (inputLock.otherScreenOpen('chat')) return
      // Matching on e.key, not e.code: "/" is Shift+7 on a German layout and
      // the key is what Minecraft binds.
      if (e.key === 't' || e.key === 'T') { e.preventDefault(); setOpen(true, '') }
      else if (e.key === '/') { e.preventDefault(); setOpen(true, '/') }
      return
    }

    // Everything below is chat's, whether or not it is a key chat uses.
    e.stopPropagation()

    if (e.key === 'Escape') { e.preventDefault(); setOpen(false) }
    else if (e.key === 'Enter') { e.preventDefault(); submit() }
    else if (e.key === 'Tab') { e.preventDefault(); cycleSuggestion(e.shiftKey ? -1 : 1) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); recall(-1) }
    else if (e.key === 'ArrowDown') { e.preventDefault(); recall(1) }
  }, true)

  /*
   * keyup is deliberately NOT stopped.
   *
   * Hold W, press T: noa already saw the keydown and has `forward` latched
   * on. If the keyup were swallowed too, that latch would survive until the
   * next press, and closing chat would hand you a player already running.
   * Letting keyup through clears it. A keyup for a key noa never saw pressed
   * is a no-op inside game-inputs, so nothing leaks the other way.
   */

  /*
   * Up and Down walk the sent-message history. Minecraft stashes whatever you
   * had half-typed on the way up and gives it back when you come back past
   * the newest entry, which is the difference between the history being
   * useful and it eating your sentence.
   */
  const recall = (dir) => {
    if (!history.length) return
    if (historyPos === -1) {
      if (dir > 0) return   // already at the draft; nothing newer to go to
      draft = input.value
      historyPos = history.length
    }
    historyPos = Math.min(history.length, Math.max(0, historyPos + dir))
    input.value = historyPos === history.length ? draft : history[historyPos]
    if (historyPos === history.length) historyPos = -1
    input.setSelectionRange(input.value.length, input.value.length)
  }

  /* ------------------------------------------------------------------ *
   * The caret
   * ------------------------------------------------------------------ */

  /*
   * Minecraft draws its own caret, and it changes shape: an underscore when
   * you are at the end of the line, a thin vertical bar when you are inside
   * it. The browser's native caret is hidden (caret-color: transparent) and
   * this is drawn instead.
   *
   * Positioning by character index only works because Monocraft is
   * monospaced, which is also why FONT_PX above lands on a whole number of
   * GUI pixels. Measuring text would be the general answer and is not needed.
   */
  const ADVANCE = FONT_PX * (2 / 3)

  const paintCaret = () => {
    if (!open) return
    const i = input.selectionStart ?? input.value.length
    // Vanilla shows the underscore only when there is still room to type;
    // a full 256-character line gets the mid-string bar instead.
    const atEnd = i >= input.value.length && input.value.length < MAX_LENGTH
    caret.textContent = atEnd ? '_' : ''
    caret.classList.toggle('bar', !atEnd)
    // Relative to #chat-bar, which already starts at BAR_INSET, so only the
    // difference counts -- the same offset the input's padding uses.
    caret.style.left = `${(BAR_TEXT_INSET - BAR_INSET) * SCALE + i * ADVANCE - input.scrollLeft}px`
    // 6 ticks on, 6 ticks off, against Minecraft's 20 tps clock.
    caret.style.visibility =
      Math.floor(performance.now() / BLINK_MS) % 2 === 0 ? 'visible' : 'hidden'
  }

  /*
   * One tick listener for both, not two: noa's emitter warns past ten
   * listeners and this HUD is already close to it. Driven off the tick rather
   * than rAF so the fade stops with the rest of the world when the tab is
   * backgrounded.
   */
  noa.on('tick', () => { paint(); paintCaret() })

  /* ------------------------------------------------------------------ *
   * API
   * ------------------------------------------------------------------ */

  const api = {
    addMessage,
    command,
    open: (prefill = '') => setOpen(true, prefill),
    close: () => setOpen(false),
    get isOpen() { return open },
    /** Who chat thinks you are right now -- the roster entry, live. */
    get speaker() { return speaker() },
    // multiplayer.player.joined / .left, both yellow in vanilla.
    announceJoin: (who) => addMessage({ text: `${who} joined the game`, kind: 'join' }),
    announceLeave: (who) => addMessage({ text: `${who} left the game`, kind: 'join' }),

    /**
     * Somebody died.
     *
     * Takes a NAME, not "the player", for the same reason announceJoin does:
     * on a server this is called from the socket handler once per death, and
     * most of those deaths are not yours. Nothing here reaches for the local
     * roster entry, so the multiplayer version is the same call with a
     * different argument.
     *
     * kind 'system', which is WHITE -- deliberately not 'join'. Join and leave
     * are yellow because vanilla wraps them in §e; a death message carries no
     * formatting code at all and renders in plain chat white. Two different
     * flavours of system message, and collapsing them would have tinted this
     * line yellow for no reason other than that it is also not player chat.
     *
     * @param {string} who  the bare name off the roster -- no rank, no `<>`.
     * @param {{ cause?: string, fallDistance?: number }} [detail]  straight off
     *   survival.js's death event.
     */
    announceDeath: (who, detail) =>
      addMessage({ text: deathMessage(who, detail), kind: 'system' }),
    /** Vanilla's parse failure, for a command that wants to reject its args. */
    parseError,
    /** parseError plus the usage line and the options, for a missing argument. */
    incomplete,
    /** The usage line for a command, from its `args`. */
    usage: (cmdName, done = []) => {
      const cmd = commands.get(cmdName)
      return cmd ? usageOf(cmd, done) : null
    },
    // For the transport that does not exist yet: read-only views of state a
    // network layer will want.
    get history() { return history.slice() },
    /** The newest `n` lines of the log as plain text, oldest first (/bug). */
    recentLines: (n = 10) => log.slice(-n).map((e) => e.el.textContent),
    /**
     * Empty the scrollback, as vanilla's F3+D does (ChatComponent.clearMessages
     * with history kept). The sent-message history survives, the same as
     * there. The test harness calls it between specs: a full 100-line
     * scrollback trims one line for every line it adds, so a "wait for two
     * more lines" counted on the DOM never comes true once earlier files
     * have filled it.
     */
    clearMessages() {
      while (log.length) log.pop().el.remove()
      paint()
    },
    get commands() { return [...commands.keys()] },
    /** Only what the caller may actually run -- same filter /help uses. */
    get suggestions() { return suggestions.slice() },
    get suggestionIndex() { return suggestSel },
    get visibleCommands() {
      return [...commands.values()].filter(c => c.permission()).map(c => c.name)
    },
  }
  return api
}
