/*
 * Titles, subtitles and the action bar, from Gui.renderTitle and
 * Gui.renderOverlayMessage, plus the /title command that drives them.
 *
 * Geometry, in GUI pixels:
 *   title     drawn at 4x scale, centred, at y -10 of the scaled space
 *             around the screen centre, so its top sits 40 above centre
 *   subtitle  2x scale, y 5, so 10 below centre
 *   action    1x, centred, its baseline box at height - 68
 * Timing, in ticks: titles default to fade-in 10, stay 70, fade-out 20, and
 * the action bar lives 60 ticks with alpha = remaining * 255 / 20, so it is
 * solid until the last second and fades across it.
 *
 * The element sizes are in base-scale-2 CSS pixels and the containers carry
 * the GUI Scale zoom, the same as the HUD.
 */

const TITLE_DEFAULTS = { fadeIn: 10, stay: 70, fadeOut: 20 }
const ACTIONBAR_TICKS = 60
const TICK_MS = 50

/*
 * Titles may be plain words or a JSON text component, which is what vanilla
 * takes. Only `text`, `extra` and string arrays are flattened, and `color`
 * on the root is kept.
 */
function parseComponent(raw) {
  const s = String(raw ?? '').trim()
  if (!s) return { text: '', color: null }
  if (/^[[{"]/.test(s)) {
    try {
      const j = JSON.parse(s)
      const flat = (c) => (typeof c === 'string' ? c
        : Array.isArray(c) ? c.map(flat).join('')
          : (c?.text ?? '') + (c?.extra ? c.extra.map(flat).join('') : ''))
      return { text: flat(j), color: (j && typeof j === 'object' && !Array.isArray(j)) ? j.color ?? null : null }
    } catch { /* plain text that happens to start with a quote */ }
  }
  return { text: s, color: null }
}

const NAMED = {
  black: '#000000', dark_blue: '#0000AA', dark_green: '#00AA00', dark_aqua: '#00AAAA',
  dark_red: '#AA0000', dark_purple: '#AA00AA', gold: '#FFAA00', gray: '#AAAAAA',
  dark_gray: '#555555', blue: '#5555FF', green: '#55FF55', aqua: '#55FFFF', red: '#FF5555',
  light_purple: '#FF55FF', yellow: '#FFFF55', white: '#FFFFFF',
}
const colorOf = (c) => (c ? NAMED[c] ?? (/^#[0-9a-f]{6}$/i.test(c) ? c : null) : null)

/** Vanilla's time argument: a bare number is ticks, or 1t / 1s / 1d. */
function parseTicks(tok) {
  const m = /^(\d+(?:\.\d+)?)([tsd]?)$/.exec(String(tok ?? ''))
  if (!m) return null
  const n = Number(m[1]) * (m[2] === 's' ? 20 : m[2] === 'd' ? 24000 : 1)
  return Math.round(n)
}

export function installTitles(noa) {
  const box = document.createElement('div')
  box.id = 'title-overlay'
  const title = document.createElement('div')
  title.id = 'title-text'
  const subtitle = document.createElement('div')
  subtitle.id = 'subtitle-text'
  box.append(title, subtitle)
  const action = document.createElement('div')
  action.id = 'actionbar'
  document.body.append(box, action)

  let times = { ...TITLE_DEFAULTS }
  let pendingSub = null
  let shown = null     // { start, fadeIn, stay, fadeOut }
  let actionAt = null

  const paint = (el, comp) => {
    el.textContent = comp.text
    el.style.color = colorOf(comp.color) ?? '#ffffff'
  }

  function showTitle(raw) {
    paint(title, parseComponent(raw))
    paint(subtitle, pendingSub ?? { text: '', color: null })
    pendingSub = null
    shown = { start: performance.now(), ...times }
  }
  function setSubtitle(raw) { pendingSub = parseComponent(raw) }
  function showActionBar(raw) {
    paint(action, parseComponent(raw))
    actionAt = performance.now()
  }
  function clear() { shown = null; box.style.opacity = '0' }
  function reset() { clear(); pendingSub = null; times = { ...TITLE_DEFAULTS } }
  function setTimes(fadeIn, stay, fadeOut) { times = { fadeIn, stay, fadeOut } }

  /** Alpha for a title `ticks` in, vanilla's ramp: up, hold, down. */
  function titleAlpha(t, s) {
    const total = s.fadeIn + s.stay + s.fadeOut
    if (t >= total) return 0
    if (t < s.fadeIn) return t / s.fadeIn
    if (t > s.fadeIn + s.stay) return (total - t) / s.fadeOut
    return 1
  }

  /* Per frame, and per tick as well so a stalled render loop (a hidden
     tab, a slow software-GL frame) cannot leave a title stuck. */
  const update = () => {
    const now = performance.now()
    if (shown) {
      const a = titleAlpha((now - shown.start) / TICK_MS, shown)
      box.style.opacity = String(Math.max(0, Math.min(1, a)))
      if (a <= 0) shown = null
    } else {
      box.style.opacity = '0'
    }
    if (actionAt !== null) {
      const left = ACTIONBAR_TICKS - (now - actionAt) / TICK_MS
      action.style.opacity = String(Math.max(0, Math.min(1, left / 20)))
      if (left <= 0) actionAt = null
    } else {
      action.style.opacity = '0'
    }
  }
  noa.on('beforeRender', update)
  noa.on('tick', update)

  return {
    showTitle, setSubtitle, showActionBar, clear, reset, setTimes,
    get times() { return { ...times } },
    get title() { return shown ? title.textContent : '' },
    get subtitle() { return shown ? subtitle.textContent : '' },
    get actionBar() { return actionAt !== null ? action.textContent : '' },
    titleAlpha,
  }
}

/*
 * /title <targets> clear | reset | title <text> | subtitle <text> |
 * actionbar <text> | times <fadeIn> <stay> <fadeOut>. Single player, so a
 * self selector or the player's own name are the only targets, and the
 * feedback strings are vanilla's.
 */
export function installTitleCommand(chat, titles, { playerName, isOperator = () => true }) {
  const SELF = new Set(['@s', '@p', '@a', '@r'])
  chat.command('title', 'Shows a title: /title <targets> (title|subtitle|actionbar|times|clear|reset) ...',
    async (args) => {
      const say = (text) => chat.addMessage({ text, kind: 'system' })
      const fail = (text) => chat.addMessage({ text, kind: 'error' })
      const [target, mode, ...rest] = args
      const name = String(playerName())
      if (!target || !(SELF.has(target.split('[')[0]) || target.toLowerCase() === name.toLowerCase())) {
        return fail('No player was found')
      }
      const text = rest.join(' ')
      switch (mode) {
        case 'title': titles.showTitle(text); return say(`Showing new title for ${name}`)
        case 'subtitle': titles.setSubtitle(text); return say(`Showing new subtitle for ${name}`)
        case 'actionbar': titles.showActionBar(text); return say(`Showing new actionbar title for ${name}`)
        case 'clear': titles.clear(); return say(`Clearing titles for ${name}`)
        case 'reset': titles.reset(); return say(`Resetting title options for ${name}`)
        case 'times': {
          const t = rest.map(parseTicks)
          if (t.length !== 3 || t.some(v => v === null)) return fail('Expected fadeIn stay fadeOut')
          titles.setTimes(...t)
          return say(`Changing title display times for ${name}`)
        }
        default: return fail('Unknown or incomplete command, see below for error')
      }
    }, { permission: isOperator, args: [
      { name: 'targets', options: () => ['@s'] },
      { name: 'title|subtitle|actionbar|times|clear|reset', literal: true,
        options: () => ['title', 'subtitle', 'actionbar', 'times', 'clear', 'reset'] },
    ] })
}
