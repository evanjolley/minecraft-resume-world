import { recentConsole } from './consoleTap.js'
import { PRIVACY_LINES } from './privacy.js'
import { creditText } from './credits.js'

/*
 * /bug <text> and /privacy.
 *
 * /bug posts what the visitor wrote plus what Evan needs to reproduce it
 * (where they stood, which world, game mode, device, build, the last console
 * errors and chat lines) to POST /api/bug (worker/guard/bug.js), which stores
 * it for `npm run messages -- --bugs`. Everything is gathered at the moment
 * the command runs; nothing is collected in the background except the
 * console ring in consoleTap.js, which never leaves the page on its own.
 *
 * Both are ordinary chat commands, so they are in /help, Tab-complete, and
 * work from the touch chat button the same as from T.
 */

/** The renderer string, from a throwaway context, only when /bug runs. */
function gpuName() {
  try {
    const gl = document.createElement('canvas').getContext('webgl')
    const ext = gl?.getExtension('WEBGL_debug_renderer_info')
    const name = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl?.getParameter(gl.RENDERER)
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
    return typeof name === 'string' ? name : null
  } catch { return null }
}

/** The hashed bundle name (index-<hash>.js) says which deploy this is. */
function buildId() {
  const src = document.querySelector('script[type="module"][src]')?.getAttribute('src') ?? ''
  return src.split('/').pop() || 'dev'
}

const touchDevice = () => (navigator.maxTouchPoints ?? 0) > 0 || matchMedia?.('(pointer: coarse)').matches === true

/**
 * @param {object} chat     installChat's api
 * @param {object} o
 * @param {() => string} o.visitorId
 * @param {() => object} o.where   { position:[x,y,z], dimension, poi, gamemode }
 * @param {() => object} [o.perf]  a perf snapshot (main.js: perfSummary, else a quick sample)
 */
export function installBugReport(chat, { visitorId, where = () => ({}), perf = () => null, fetch: f = (...a) => globalThis.fetch(...a), url = '/api/bug' }) {
  const say = (text, kind = 'system') => chat.addMessage({ text, kind })

  /* What every report carries, gathered now. */
  function body(text) {
    let w = {}
    try { w = where() ?? {} } catch { /* report anyway */ }
    return {
      visitorId: visitorId(), text: text.slice(0, 1000),
      position: Array.isArray(w.position) ? w.position.map((v) => Math.round(v * 100) / 100) : null,
      dimension: w.dimension ?? null, poi: w.poi ?? null, gamemode: w.gamemode ?? null,
      device: {
        ua: navigator.userAgent, viewport: `${innerWidth}x${innerHeight}`, touch: touchDevice(),
        dpr: devicePixelRatio, gpu: gpuName(),
      },
      build: buildId(),
      errors: recentConsole(),
      chat: chat.recentLines(10),
      perf: (() => { try { return perf() ?? null } catch { return null } })(),
    }
  }
  /** POSTs a report; resolves to the Response, or null when offline. */
  async function send(text) {
    try {
      return await f(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body(text)) })
    } catch { return null }
  }

  chat.command('bug', 'Sends Evan a bug report: /bug <what happened>', async (args) => {
    const text = args.join(' ').trim()
    if (!text) return chat.parseError('/bug')
    const res = await send(text)
    if (!res) return say('Could not send the bug report. Check your connection and try again.', 'error')
    if (res.ok) return say('Bug report sent. Thanks!')
    if (res.status === 429) return say('Too many bug reports for now. Try again later.', 'error')
    return say('Could not send the bug report. Try again later.', 'error')
  }, { args: [{ name: 'what happened' }] })

  chat.command('privacy', 'Shows what this site saves', () => {
    for (const line of PRIVACY_LINES) say(line)
  })

  chat.command('credits', 'Shows who made the textures and sounds', () => {
    for (const line of creditText()) say(line)
  })

  return { send }
}

/*
 * AUTOMATIC REPORTS from src/renderWatchdog.js: a repair means something
 * went wrong that the visitor may never think to /bug (Evan, three black
 * screens, each needing him to type a report by hand). At most one report
 * per kind per page and MAX_AUTO in all, so a page that keeps stalling
 * cannot use up the visitor's /bug quota (worker/guard/config.js, 5 per
 * 10 min). Sent AUTO_DELAY_MS after the first repair of a kind, and not
 * while a stall is still under way (up to HOLD_MAX_MS), so the report
 * carries the recovery too (the watchdog's per-second counters cover
 * 15 s). Off under automation unless a spec turns it on: a suite that
 * counts /bug posts must not see one from a slow software frame.
 */
const MAX_AUTO = 3
const AUTO_DELAY_MS = 3000
const HOLD_MAX_MS = 12000
export function installAutoReport(bug, { enabled = !navigator.webdriver, holdWhile = () => false } = {}) {
  const sent = new Map()        // kind -> the repair that triggered it
  const api = {
    enabled,
    delayMs: AUTO_DELAY_MS,
    /** Every report queued this page: { kind, what, at, status }. */
    queued: [],
    repair(kind, what) {
      if (!api.enabled || sent.has(kind) || sent.size >= MAX_AUTO) return false
      sent.set(kind, what)
      const entry = { kind, what, at: Math.round(performance.now()), status: 'queued' }
      api.queued.push(entry)
      /* Wait out a stall still under way (up to HOLD_MAX_MS), so the report
       * says how it ended. */
      const t0 = performance.now()
      const go = async () => {
        let hold = false
        try { hold = holdWhile() } catch { /* send anyway */ }
        if (hold && performance.now() - t0 < HOLD_MAX_MS) { setTimeout(go, 1000); return }
        entry.status = 'sending'
        const res = await bug.send(`[auto] watchdog ${kind}: ${what}`)
        entry.status = res ? res.status : 'offline'
      }
      setTimeout(go, api.delayMs)
      return true
    },
  }
  return api
}
