import { ticketHeaders, dropTicket } from './evanTicket.js'
import { isLegalName, MAX_NAME_LENGTH } from './identity.js'
import { CLIENT_TOOL_DEFS, PLACE_IDS, TOUR_PLACES } from './evanToolDefs.js'

// AI Evan: real tools (createEvanTools) and a deterministic stub brain (stubBackend). See agent.js for the swap.

/**
 * @param {object} world
 * @param {() => string} world.playerId      whose name a rename applies to
 * @param {(id: string, name: string) => boolean} world.setName
 * @param {(id: string) => string} world.nameOf
 * @param {() => object} world.playerState   position, facing, target block
 */
export function createEvanTools(world) {
  return [
    // The model parses the name; the tool refuses on identity.js's rule and says why.
    [CLIENT_TOOL_DEFS.set_player_name, ({ name }) => {
      if (typeof name !== 'string' || !name.trim()) throw new Error('name is required')
      const trimmed = name.trim()
      if (!isLegalName(trimmed)) {
        throw new Error(
          `"${trimmed}" is not a usable name: 1-${MAX_NAME_LENGTH} characters, `
          + 'letters, digits and underscores only. Ask them for another.')
      }
      const id = world.playerId()
      const changed = world.setName(id, trimmed)
      return changed
        ? { ok: true, name: trimmed }
        : { ok: true, name: trimmed, note: 'they were already called that' }
    }],

    [CLIENT_TOOL_DEFS.get_player_state, () => world.playerState()],

    // Coordinates, not a direction, and no y: the ground picks the height.
    [CLIENT_TOOL_DEFS.walk_to, async ({ x, z }) => {
      if (!Number.isFinite(x) || !Number.isFinite(z)) {
        throw new Error('walk_to needs a numeric x and z')
      }
      // Throws on failure; agent.js turns that into is_error for the model.
      const arrived = await world.walkTo({ x, z })
      return { ok: true, ...arrived }
    }],

    ...(world.leadTo ? [[CLIENT_TOOL_DEFS.take_to_place, async ({ place, feature }, ctx) => {
      if (!PLACE_IDS.includes(place)) {
        throw new Error(`no place called ${JSON.stringify(place)} -- pick one of ${PLACE_IDS.join(', ')}`)
      }
      if (feature != null && typeof feature !== 'string') throw new Error('feature must be a feature id string')
      return world.leadTo(place, feature ?? null, { signal: ctx?.signal })
    }]] : []),
  ]
}

export const LINES = {
  // Same words as worker/agent/frame.js, so the two hellos agree.
  greet: 'Hey, I\'m an AI version of Evan, built from things he wrote and said. '
    + 'Explore on your own, or I can show you around. What should I call you?',
  reask: 'Didn\'t catch a name in there. What should I call you?',
  welcome: (name) => `${name}! Good to meet you. Wander wherever you like, or say "tour" and I'll show you around.`,
  rejected: (why) => `Hm, ${why}`,
  booking:
    'Booking time with the real me isn\'t wired up yet. That\'s the next thing '
    + 'I get a tool for. For now, email me at contact@evanjolley.com.',
  work:
    'I build things that talk to models for a living, and I built this place '
    + 'so the resume would be somewhere you could stand.',
  // Says there is no model, rather than answering with something confidently wrong.
  fallback:
    'That one is past me. There is no model behind this Evan yet, just a short '
    + 'script. Ask me where you are, what I do, or about booking time, and '
    + 'the script has an answer.',
  located: (s) =>
    `You're at ${s.position.map(Math.round).join(', ')}, ${Math.round(s.distanceToEvan)} `
    + `blocks from me, looking at ${s.lookingAt ?? 'thin air'}.`,
  onMyWay: 'On my way.',
  tourStart: 'Follow me.',
  arrivedAt: (label) => `Here we are: ${label}. Want the next one?`,
  lostYou: 'Lost you back there. Say "tour" when you want to carry on.',
  toured: 'That is every place. Thanks for coming along.',
  arrived: 'Here I am.',
  cantWalk: (why) => `I can't get there, ${why}`,
}

// Throwaway name extraction for the stub. Do not extend it.

const FILLER = new RegExp(
  '^(?:(?:hi|hey|hello|yo|sup|ok|okay|well|so|um|uh|just|sure|please|thanks)\\b[\\s,.!-]*)+'
  + '|[\\s,.!]*(?:thanks|thank you|please|mate|man|dude)[\\s.!]*$', 'gi')

const INTRO =
  /(?:(?:my|the)?\s*name'?s?(?:\s+is)?|i\s*am|i'?m|call me|it'?s|it is|this is)\s+([A-Za-z0-9_]{1,16})/i

// "plop is my name", "plop here"
const OUTRO = /^([A-Za-z0-9_]{1,16})\s+(?:is\s+my\s+name|here)\b/i

// Only words that actually come back as a whole answer; a longer list excludes real names.
const NOT_A_NAME = new Set([
  'hi', 'hey', 'hello', 'yo', 'sup', 'yes', 'no', 'yeah', 'nope', 'ok', 'okay',
  'what', 'who', 'why', 'nothing', 'none', 'nevermind', 'nah', 'sure', 'thanks',
])

// Never touch "McKay".
const titleCase = (s) => (s === s.toLowerCase() ? s[0].toUpperCase() + s.slice(1) : s)

const BARE = /^([A-Za-z0-9_]{1,16})[.!?]*$/

function parseName(text) {
  // FILLER is /g, so `replace` runs it from 0 and leaves lastIndex reset --
  // the trap that makes a shared global regex return alternate answers.
  const said = String(text ?? '').trim().replace(FILLER, '').trim()
  const named = (m) => (m && !NOT_A_NAME.has(m[1].toLowerCase()) ? titleCase(m[1]) : null)
  return named(INTRO.exec(said)) ?? named(OUTRO.exec(said)) ?? named(BARE.exec(said))
}

// Second person only: `\bwhere\b` once answered "where does Evan work" with coordinates.
const ASKS_LOCATION =
  /\b(where\s+(?:am|are)\s+(?:i|we)|where\s+i\s+am|my\s+(?:position|coord\w*|location)|am\s+i\s+standing|(?:what|which)\s+(?:block\s+)?am\s+i\s+looking\s+at|what\s+is\s+this\s+block|what's\s+this\s+block)\b/i
// Two chained tool calls: the stub may not peek at the world, so it reads the position from get_player_state.
const ASKS_COME =
  /\b(come\s+(?:here|over|to\s+me)|walk\s+(?:to|over)\s+(?:to\s+)?me|follow\s+me|over\s+here)\b/i
const ASKS_TOUR =
  /\b(tour|show\s+me\s+around|next\s+(?:one|stop|chapter)|keep\s+going|lead\s+the\s+way)\b|^\s*next\b/i
const ASKS_BOOKING = /\b(book|meet|meeting|schedule|call|calendar|chat|talk to|hire|time with)\b/i
const ASKS_WORK = /\b(work|job|resume|cv|career|do you do|built|experience|portfolio)\b/i

let nextId = 0
const toolUse = (name, input) =>
  ({ type: 'tool_use', id: `stub_${++nextId}`, name, input })

// Stands in for real model latency, inside the stub so the swap deletes it. A range, not a constant.
const LATENCY_MS = { min: 900, max: 2100 }

const stubLatency = (random = Math.random) =>
  LATENCY_MS.min + random() * (LATENCY_MS.max - LATENCY_MS.min)

// A pure function of `messages`: a stub reading world state would hide what a real model cannot see.
export async function stubBackend(request) {
  await sleepUnless(stubLatency(), request.signal)
  return replyTo(request)
}

function replyTo(request) {
  const { messages } = request
  const last = messages[messages.length - 1]

  if (Array.isArray(last?.content)) {
    const say = []
    for (const result of last.content) {
      if (result.type !== 'tool_result') continue
      const which = toolCallNamed(messages, result.tool_use_id)
      if (result.is_error) {
        if (which === 'set_player_name') say.push(LINES.rejected(result.content))
        else if (which === 'walk_to' || which === 'take_to_place') say.push(LINES.cantWalk(result.content))
        else say.push(LINES.fallback)
        continue
      }
      const data = JSON.parse(result.content)
      if (which === 'set_player_name') say.push(LINES.welcome(data.name))
      else if (which === 'walk_to') say.push(LINES.arrived)
      else if (which === 'take_to_place') say.push(data.arrived ? LINES.arrivedAt(data.label) : LINES.lostYou)
      else if (which === 'get_player_state') {
        if (ASKS_COME.test(lastPlayerSaid(messages))) {
          return {
            content: [
              { type: 'text', text: LINES.onMyWay },
              toolUse('walk_to', { x: data.position[0], z: data.position[2] }),
            ],
            stop_reason: 'tool_use',
          }
        }
        say.push(LINES.located(data))
      }
    }
    return { content: say.map((text) => ({ type: 'text', text })), stop_reason: 'end_turn' }
  }

  const said = String(last?.content ?? '')

  if (!nameIsKnown(messages)) {
    const name = parseName(said)
    if (!name) return { content: [{ type: 'text', text: LINES.reask }], stop_reason: 'end_turn' }
    return {
      content: [toolUse('set_player_name', { name })],
      stop_reason: 'tool_use',
    }
  }

  if (ASKS_TOUR.test(said) && offersTour(request)) {
    const reached = placesReached(messages)
    const next = TOUR_PLACES.find((p) => !reached.has(p.id))
    if (!next) return { content: [{ type: 'text', text: LINES.toured }], stop_reason: 'end_turn' }
    return {
      content: [{ type: 'text', text: LINES.tourStart }, toolUse('take_to_place', { place: next.id })],
      stop_reason: 'tool_use',
    }
  }

  if (ASKS_COME.test(said) || ASKS_LOCATION.test(said)) {
    return { content: [toolUse('get_player_state', {})], stop_reason: 'tool_use' }
  }
  const text = ASKS_BOOKING.test(said) ? LINES.booking
    : ASKS_WORK.test(said) ? LINES.work
      : LINES.fallback
  return { content: [{ type: 'text', text }], stop_reason: 'end_turn' }
}

const offersTour = (request) => (request.tools ?? []).some((t) => t.name === 'take_to_place')

function placesReached(messages) {
  const out = new Set()
  for (const msg of messages) {
    if (msg.role !== 'user' || !Array.isArray(msg.content)) continue
    for (const b of msg.content) {
      if (b.type !== 'tool_result' || b.is_error) continue
      if (toolCallNamed(messages, b.tool_use_id) !== 'take_to_place') continue
      try {
        const d = JSON.parse(b.content)
        if (d.arrived) out.add(d.place)
      } catch { /* not ours */ }
    }
  }
  return out
}

function lastPlayerSaid(messages) {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === 'user' && typeof messages[i].content === 'string') {
      return messages[i].content
    }
  }
  return ''
}

function toolCallNamed(messages, toolUseId) {
  for (let i = messages.length - 1; i >= 0; i--) {
    const content = messages[i].content
    if (messages[i].role !== 'assistant' || !Array.isArray(content)) continue
    const call = content.find((b) => b.type === 'tool_use' && b.id === toolUseId)
    if (call) return call.name
  }
  return null
}

function nameIsKnown(messages) {
  for (const msg of messages) {
    if (!Array.isArray(msg.content)) continue
    for (const block of msg.content) {
      if (block.type !== 'tool_result' || block.is_error) continue
      if (toolCallNamed(messages, block.tool_use_id) === 'set_player_name') return true
    }
  }
  return false
}

const offline = (text) => ({ content: [{ type: 'text', text }], stop_reason: 'end_turn' })

// 144-bit random id in localStorage. Whoever holds it can talk to that memory, so it must be unguessable.
const VISITOR_KEY = 'world:v1:visitor-id'

export function localVisitorId(storage = globalThis.localStorage) {
  try {
    const have = storage?.getItem(VISITOR_KEY)
    if (have && /^[A-Za-z0-9_-]{22,64}$/.test(have)) return have
  } catch { /* private mode: fall through to a fresh id */ }
  const b = new Uint8Array(18)
  crypto.getRandomValues(b)
  const id = btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  try { storage?.setItem(VISITOR_KEY, id) } catch { /* not fatal: memory lasts one load */ }
  return id
}

/**
 * A backend for /api/evan. The server holds the transcript; only the last message and tool names are sent.
 * @param {object} [opts]
 * @param {() => string} [opts.visitorId]
 * @param {string} [opts.url]
 * @param {function} [opts.fetch]
 */
export function evanBackend({ visitorId = () => localVisitorId(), place = () => null, world = () => null, url = '/api/evan', fetch: f = globalThis.fetch, busyRetryMs = BUSY_RETRY_MS } = {}) {
  const once = oneRequest(visitorId, url, f, place, world)
  // A walked-away turn still holds the server's lease (docs/CONCURRENCY.md). Retry `busy` a few times;
  // the per-ticket limit is 12 a minute (worker/guard/config.js).
  return async (req) => {
    for (let i = 0; ; i++) {
      const reply = await once(req)
      if (!reply?.busy || req.signal?.aborted || i >= busyRetryMs.length) return reply
      await sleepUnless(busyRetryMs[i], req.signal)
    }
  }
}

const BUSY_RETRY_MS = [1500, 2500, 4000, 6000]
const sleepUnless = (ms, signal) => new Promise((r) => {
  const t = setTimeout(r, ms)
  signal?.addEventListener('abort', () => { clearTimeout(t); r() }, { once: true })
})

function oneRequest(visitorId, url, f, place = () => null, world = () => null) {
  return async ({ messages, tools, stream, signal }) => {
    const last = messages[messages.length - 1]
    const body = { visitorId: visitorId(), tools: (tools ?? []).map((t) => t.name) }
    if (stream) body.stream = true
    try { const p = place(); if (p) body.poi = p } catch { /* optional */ }
    // For the prompt: without it he assumed the hub.
    try { const w = world(); if (w && typeof w === 'object') body.worldContext = w } catch { /* optional */ }
    if (typeof last?.content === 'string') body.message = last.content
    else body.toolResults = (last?.content ?? []).filter((b) => b.type === 'tool_result')
    let res
    try {
      // A 401 means the ticket expired: mint a fresh one and retry once.
      const send = async () => f(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(await ticketHeaders(body.visitorId, f)) },
        body: JSON.stringify(body),
        signal,
      })
      res = await send()
      if (res.status === 401) { dropTicket(); res = await send() }
    } catch {
      return offline('I lost my connection there. Say that again?')
    }
    // 503 carries a sentence, so it is read, not replaced.
    if (!res.ok && res.status >= 500 && res.status !== 503) return offline('Something broke on my end. One more time?')
    if (stream && res.ok && res.body && /text\/event-stream/.test(res.headers.get('content-type') ?? '')) {
      return readEvanStream(res, stream)
    }
    try {
      return await res.json()
    } catch {
      return offline('That came back garbled. Try again?')
    }
  }
}

/**
 * Read /api/evan's SSE (worker/guard/evan.js): text, retract, reply. EventSource cannot POST.
 * @param {Response} res
 * @param {{ text: (t: string) => void, retract: () => void }} cb
 */
async function readEvanStream(res, cb) {
  const reader = res.body.getReader()
  const dec = new TextDecoder()
  let buf = ''
  let reply = null
  const handle = (block) => {
    let ev = 'message'
    const data = []
    for (const line of block.split('\n')) {
      if (line.startsWith('event:')) ev = line.slice(6).trim()
      else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''))
    }
    if (!data.length) return
    let d
    try { d = JSON.parse(data.join('\n')) } catch { return }
    if ((ev === 'text' || ev === 'delta') && typeof d?.text === 'string') cb.text?.(d.text)
    else if (ev === 'retract') cb.retract?.()
    else if (ev === 'reply') reply = d
  }
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      buf += dec.decode(value, { stream: true }).replace(/\r\n/g, '\n')
      let i
      while ((i = buf.indexOf('\n\n')) >= 0) {
        handle(buf.slice(0, i))
        buf = buf.slice(i + 2)
      }
    }
    if (buf.trim()) handle(buf)
  } catch { /* fall through: no reply */ }
  if (reply) return reply
  cb.retract?.()
  return offline('I lost my connection there. Say that again?')
}

export async function forgetVisitor({ visitorId = () => localVisitorId(), url = '/api/evan', fetch: f = globalThis.fetch } = {}) {
  const res = await f(url, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ visitorId: visitorId(), forget: true }),
  })
  return res.ok
}

/**
 * Answers 'present' on any failure; the server still refuses someone he left.
 * @returns {Promise<'present'|'left'>}
 */
export async function evanPresence(opts) {
  return (await evanStatus(opts)).evan
}

/**
 * 'ready' only for a Worker that answered in its own shape and did not say 'none'.
 * @returns {Promise<{ brain: 'ready'|'none', evan: 'present'|'left' }>}
 */
export async function evanStatus({
  visitorId = () => localVisitorId(), url = '/api/evan', fetch: f = globalThis.fetch, timeoutMs = 5000,
} = {}) {
  const none = { brain: 'none', evan: 'present' }
  const ask = (async () => {
    try {
      const res = await f(url, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ visitorId: visitorId(), status: true }),
      })
      if (!res.ok) return none
      const j = await res.json()
      if (typeof j?.evan !== 'string') return none
      return { brain: j.brain === 'none' ? 'none' : 'ready', evan: j.evan === 'left' ? 'left' : 'present' }
    } catch {
      return none
    }
  })()
  let timer
  const late = new Promise((resolve) => { timer = setTimeout(() => resolve(none), timeoutMs) })
  try {
    return await Promise.race([ask, late])
  } finally {
    clearTimeout(timer)
  }
}
