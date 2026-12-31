/*
 * TRAVEL between the hub and the POIs: the one API every way of travelling
 * goes through -- a hub sign, /tp <poi>, /hub, and AI Evan's movement agent.
 *
 *   import { teleportToPoi, teleportToHub } from './travel.js'
 *   await teleportToPoi('harvard')   // -> { ok, poi } or { ok: false, error }
 *   await teleportToHub()
 *
 * Both are no-ops returning { ok: false } until main.js has called
 * installTravel, so a module can import them at the top without caring
 * about boot order.
 *
 * The move itself is a dimension switch (src/poi.js explains why each POI
 * is its own world): fade to black, play a short teleport whoosh, switch,
 * set the facing, fade back. The fade hides the frame where the old chunks
 * are gone and the new ones are not meshed yet.
 */
import { POI_BY_ID, dimensionOf, poiOfDimension, markVisited, visitedPois, HUB, poiGeometry, POI_GROUND_Y } from './poi.js'
import { spawnFor, isLoaded } from './island.js'
import { prepare } from './dimensions.js'
import { TRAVEL_SIGNS, travelSignLines } from './builds/hub.js'
import { setSignText } from './signText.js'
import { boost, BOOST_MS } from './chunkBudget.js'

let ctx = null
let busy = false
const listeners = new Set()

/* Snappy on purpose (Evan: the black between places lasted "sooo long"):
 * 120 ms out, at most HOLD_MAX_MS held, 120 ms back in. */
const FADE_MS = 120
/* The fade's hard ceiling. A trip normally lifts it within ~0.6 s; if any
 * step of the trip (a world build, a dimension switch) never settles, the
 * fade is lifted here anyway and the stall is logged for /bug, rather than
 * leaving the visitor in front of a black screen with the game running. */
const FADE_GUARD_MS = 6000
/* Steps of a trip awaited with a ceiling, so a promise that never settles
 * cannot hold the trip (and every later one queued behind it) forever. */
const STEP_MAX_MS = 5000
const withCeiling = (p, what) => Promise.race([p, new Promise((_, rej) =>
  setTimeout(() => rej(new Error(`${what} took over ${STEP_MAX_MS} ms`)), STEP_MAX_MS))])
/* The longest the fade is held black waiting for the ground to mesh. Past
 * this the visitor would rather see a half built world than a black screen,
 * and the floor hold (src/floorHold.js) keeps them safe in the air until
 * the chunk under them is live, so the fade no longer has to cover that.
 * Was 1000 ms; trips measured ~1.2 s of black headless. */
const HOLD_MAX_MS = 300
/* Chunks around the player that must be meshed before the fade lifts: the
 * one you stand in and the one under it, plus their horizontal neighbours
 * NEAR_RING chunks out. That is the ground and the build in front of you;
 * the sky above and the far ring stream in behind. Rejected: the full
 * 3x3x3 block, which needs the whole 5x5x5 neighbourhood to have arrived
 * and held the fade past 1.5 s at every POI. */
const NEAR_RING = 1

function overlay() {
  let el = document.getElementById('travel-fade')
  if (!el) {
    el = document.createElement('div')
    el.id = 'travel-fade'
    Object.assign(el.style, {
      position: 'fixed', inset: '0', background: '#000', opacity: '0', visibility: 'hidden',
      pointerEvents: 'none', transition: `opacity ${FADE_MS}ms linear`, zIndex: '50',
    })
    document.body.appendChild(el)
  }
  return el
}

/*
 * THE FADE ENDS ON A TIMER, NOT ON THE CSS TRANSITION. Evan's Chrome (M4,
 * live site) left the fade black after a trip with style.opacity already
 * back at '0': the opacity transition out never finished until the tab was
 * hidden and shown again, which is what made the picture come back on a tab
 * switch. The overlay covers chat and the HUD too (z 50 over chat's 6), so
 * lines said during the trip looked dropped. A transition is only the look
 * of the fade; the end state is forced FADE_MS later with the transition
 * switched off, and a lifted overlay is visibility: hidden, so a compositor
 * that never finishes animating it cannot keep it on screen.
 */
let settleTimer = null
export function setFade(el, on) {
  clearTimeout(settleTimer)
  el.style.transition = `opacity ${FADE_MS}ms linear`
  el.style.visibility = 'visible'
  el.style.opacity = on ? '1' : '0'
  settleTimer = setTimeout(() => {
    settleTimer = null
    el.style.transition = 'none'
    el.style.opacity = on ? '1' : '0'
    if (!on) el.style.visibility = 'hidden'
  }, FADE_MS + 40)
}

const wait = (ms) => new Promise(r => setTimeout(r, ms))

/*
 * The teleport sound, synthesised: a falling filtered-noise whoosh with a
 * pitched sweep under it, close to the enderman/chorus teleport. Synthesised
 * rather than a sample because public/sounds holds only what the asset
 * pipeline ships and none of it is a teleport.
 */
function whoosh() {
  const ac = ctx?.sounds?.context
  if (!ac || ac.state !== 'running') return false
  const t = ac.currentTime
  const len = 0.5
  const noise = ac.createBuffer(1, Math.floor(ac.sampleRate * len), ac.sampleRate)
  const d = noise.getChannelData(0)
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  const src = ac.createBufferSource(); src.buffer = noise
  const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 6
  bp.frequency.setValueAtTime(2400, t); bp.frequency.exponentialRampToValueAtTime(300, t + len)
  const osc = ac.createOscillator(); osc.type = 'triangle'
  osc.frequency.setValueAtTime(880, t); osc.frequency.exponentialRampToValueAtTime(110, t + len)
  const g = ac.createGain()
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.35, t + 0.04)
  g.gain.exponentialRampToValueAtTime(0.0001, t + len)
  const og = ac.createGain(); og.gain.value = 0.15
  src.connect(bp).connect(g)
  osc.connect(og).connect(g)
  g.connect(ac.destination)
  src.start(t); src.stop(t + len); osc.start(t); osc.stop(t + len)
  return true
}

/*
 * IS THE GROUND IN FRONT OF YOU BUILT. True once every chunk within
 * NEAR_RING of the player (at its level and below) has been meshed.
 * Reads noa's private chunk fields like chunkBudget.js does; if a noa
 * upgrade renames them the hold ends at HOLD_MAX_MS rather than never.
 */
function nearRingReady() {
  const { noa } = ctx
  const w = noa.world
  const size = w._chunkSize
  if (!size || !w._storage) return true
  const meshPending = (ch) => noa._terrainMesher.meshPending?.(ch) ?? false
  const p = noa.ents.getPosition(noa.playerEntity)
  const ci = Math.floor(p[0] / size), cj = Math.floor(p[1] / size), ck = Math.floor(p[2] / size)
  let ready = true
  for (let a = -NEAR_RING; a <= NEAR_RING; a++) {
    for (let b = -NEAR_RING; b <= NEAR_RING; b++) {
      for (let c = -NEAR_RING; c <= NEAR_RING; c++) {
        const i = ci + a, j = cj + b, k = ck + c
        if (b > 0) continue
        const ch = w._storage.getChunkByIndexes(i, j, k)
        if (!ch || w._chunksInvalidated?.includes(i, j, k)) return false
        /* Meshed once is enough to lift the fade; a later remesh is not seen.
         * A first mesh still waiting on its light pass is hidden (blockLight.js
         * meshChunk contract), so it is not ready yet, but it needs no queueing. */
        if (ch.isEmpty) continue
        if (ch._timesMeshed > 0) {
          if (meshPending(ch)) ready = false
          continue
        }
        /*
         * Arrived but never meshed. blockLight.js holds a chunk back until its
         * whole neighbourhood has landed, so it is meshed once rather than
         * once per late neighbour; for the few chunks seen first that wait is
         * the black screen, so queue them now (noa pops the newest entry
         * first) and pay one extra mesh each later.
         */
        w._queueChunkForRemesh?.(ch)
        ready = false
      }
    }
  }
  return ready
}

/* Standing on the ground (or flying): the trip is not over before this. */
function landed() {
  if (ctx.floorHold?.holding) return false
  const { noa } = ctx
  return !!ctx.flying?.() || noa.ents.getPhysics(noa.playerEntity).body.atRestY() < 0
}
/* After the fade lifts, the most a trip waits for the landing. */
const LAND_MAX_MS = 1500

/* Hold the fade until nearRingReady or HOLD_MAX_MS, with the chunk budget
 * raised meanwhile: nobody sees these frames, so they may be long. */
async function holdUntilBuilt() {
  const t0 = performance.now()
  /* And until the player stands on it, when that is quick: the floor hold
   * (src/floorHold.js) keeps them in the air until the ground chunk is live,
   * and the spawn's short drop is best behind the fade. Past HOLD_MAX_MS the
   * picture comes first and the trip waits for the landing (travel). */
  const done = () => { try { return nearRingReady() && landed() } catch { return true } }
  let over = false
  boost(BOOST_MS, () => over || done())
  while (!done() && performance.now() - t0 < HOLD_MAX_MS) await wait(16)
  over = true
}

/*
 * ONE TRIP AT A TIME, AND A SECOND ONE WAITS rather than being refused. The
 * fade now holds until the ground is meshed (up to HOLD_MAX_MS), long enough
 * that a /hub typed right after a /tp used to be dropped with "Already
 * travelling". A repeat of the trip already under way (a double click on a
 * sign) joins it instead of fading twice.
 */
let trip = null
let tripTo = null

async function go(dimName, facingDeg, poiId, pitchDeg = 0) {
  if (!ctx) return { ok: false, error: 'Travel is not installed yet' }
  while (trip) {
    if (tripTo === dimName) return trip
    await trip
  }
  tripTo = dimName
  trip = travel(dimName, facingDeg, poiId, pitchDeg)
  try { return await trip } finally { trip = null; tripTo = null }
}

async function travel(dimName, facingDeg, poiId, pitchDeg) {
  busy = true
  const el = overlay()
  const guard = setTimeout(() => {
    console.warn(`[travel] fade held over ${FADE_GUARD_MS} ms on the way to ${dimName}; lifted`)
    setFade(el, false)
  }, FADE_GUARD_MS)
  try {
    whoosh()
    setFade(el, true)
    await wait(FADE_MS)
    const { dimensions, teleport, noa } = ctx
    /* A prewarm already building this world: wait for it, not a second build. */
    await withCeiling(warming.get(dimName) ?? null, 'prewarm').catch(e => console.warn(`[travel] ${e.message}`))
    if (dimensions.active === dimName) {
      teleport(...spawnFor(dimName))
    } else {
      const res = await withCeiling(dimensions.enter(dimName), `entering ${dimName}`)
        .catch(e => { console.warn(`[travel] ${e.message}`); return { ok: false, error: e.message } })
      if (!res.ok) return res
    }
    await holdUntilBuilt()
    noa.camera.heading = (facingDeg ?? 0) * Math.PI / 180
    /* A row may tilt the arrival view up (negative pitch) so a tall build
     * reads on arrival instead of its bottom third. */
    noa.camera.pitch = (pitchDeg ?? 0) * Math.PI / 180
    /* The picture now; the trip (busy, arrival listeners, the promise) ends
     * once they stand on the ground, so nobody gets control mid-drop. */
    setFade(el, false)
    const t1 = performance.now()
    const down = () => { try { return landed() } catch { return true } }
    while (!down() && performance.now() - t1 < LAND_MAX_MS) await wait(16)
    if (poiId) markVisited(poiId)
    else refreshTravelSigns()
    for (const fn of listeners) { try { fn({ to: poiId ?? 'hub' }) } catch { /* a listener's problem */ } }
    return { ok: true, poi: poiId ?? 'hub' }
  } finally {
    /* Lifted above on success; here on every other way out. Calling it
     * twice only restarts the same lift. */
    clearTimeout(guard)
    if (el.style.opacity !== '0') setFade(el, false)
    busy = false
  }
}

/** Redraw every hub sign's visited line from the stored list. */
function refreshTravelSigns() {
  const seen = visitedPois()
  for (const [k, id] of TRAVEL_SIGNS) {
    setSignText(...k.split(',').map(Number), travelSignLines(POI_BY_ID[id], seen.includes(id)))
  }
}

/*
 * PREWARM: build a POI's world before anyone asks to go, so the trip skips
 * the 70 to 230 ms of generation behind the fade. prepare() is pure, so doing
 * it early is safe; it only costs the memory of one more patch. Called when
 * the crosshair rests on a travel sign (below) and by main.js while /tp is
 * typed. One in flight per dimension, and go() waits on it rather than
 * building the same world twice.
 */
const warming = new Map()
function prewarm(id) {
  const poi = POI_BY_ID[String(id ?? '').toLowerCase()]
  if (!poi) return Promise.resolve(false)
  const dim = dimensionOf(poi.id)
  if (isLoaded(dim)) return Promise.resolve(true)
  if (!warming.has(dim)) {
    const idle = globalThis.requestIdleCallback ?? ((fn) => setTimeout(fn, 0))
    warming.set(dim, new Promise(r => idle(r, { timeout: 500 }))
      .then(() => isLoaded(dim) || prepare(dim))
      .then(() => true, () => false)
      .finally(() => warming.delete(dim)))
  }
  return warming.get(dim)
}

/* The crosshair on a hub travel sign warms that POI. One Map lookup a tick. */
let lastTargetKey = null
function warmTargetedSign() {
  if (ctx.dimensions.active !== 'overworld') return
  const pos = ctx.noa.targetedBlock?.position
  if (!pos) { lastTargetKey = null; return }
  const key = pos.join(',')
  if (key === lastTargetKey) return
  lastTargetKey = key
  const id = TRAVEL_SIGNS.get(key)
  if (id) prewarm(id)
}

/** Travel to a POI by id (a row of src/poi.js). */
function teleportToPoi(id) {
  const poi = POI_BY_ID[String(id ?? '').toLowerCase()]
  if (!poi) return Promise.resolve({ ok: false, error: `Unknown place '${id}'` })
  const dim = dimensionOf(poi.id)
  /* Facing comes from the row; spawnFor does not carry it. */
  return go(dim, poi.spawn.facing ?? 0, poi.id, poi.spawn.pitch ?? 0)
}

/** Travel back to the spawn hub. */
function teleportToHub() {
  return go('overworld', HUB.facing, null)
}

/** Where the player is: a POI id, 'hub', or another dimension's name. */
function currentPlace() {
  const name = ctx?.dimensions?.active
  if (!name) return null
  if (name === 'overworld') return 'hub'
  return poiOfDimension(name)?.id ?? name
}

/** Subscribe to arrivals: fn({ to }) after every completed trip. */
function onTravel(fn) { listeners.add(fn); return () => listeners.delete(fn) }

/**
 * Right-click on a block: if it is a hub travel sign, go. Returns true when
 * it handled the click, so main.js can chain it in front of the sign editor.
 */
export function useTravelSign(pos) {
  if (!ctx || ctx.dimensions.active !== 'overworld') return false
  const id = TRAVEL_SIGNS.get(pos.map(Math.floor).join(','))
  if (!id) return false
  teleportToPoi(id)
  return true
}

/*
 * LINKS INSIDE A POI: a build module may export `meta.links`, trigger boxes
 * in plot-local coordinates that move the player somewhere else in the same
 * space (One Post's elevator, which deliberately has no shaft and no floor
 * numbers). Read from the module on arrival, checked every tick.
 */
let links = null
let linksFor = null
let linkCooldown = 0

async function loadLinks(dimName) {
  links = null
  linksFor = dimName
  const poi = poiOfDimension(dimName)
  if (!poi) return
  const mod = await poi.load()
  if (linksFor !== dimName) return
  const g = poiGeometry(poi)
  const w = ([x, y, z]) => [g.plot.x0 + x - g.originX, POI_GROUND_Y + y, g.plot.z0 + z - g.originZ]
  links = (mod.meta?.links ?? []).map(l => ({
    min: w(l.from.min), max: w(l.from.max).map(v => v + 1),
    to: w([l.to.x, l.to.y, l.to.z]), heading: l.to.heading ?? 0,
  }))
}

function checkLinks() {
  if (!ctx || busy) return
  const active = ctx.dimensions.active
  if (active !== linksFor) { loadLinks(active); return }
  if (!links?.length) return
  if (linkCooldown > 0) { linkCooldown--; return }
  const p = ctx.noa.ents.getPosition(ctx.noa.playerEntity)
  const hit = links.find(l => [0, 1, 2].every(i => p[i] >= l.min[i] && p[i] < l.max[i]))
  if (!hit) return
  linkCooldown = 40
  busy = true
  const el = overlay()
  setFade(el, true)
  setTimeout(() => {
    ctx.teleport(hit.to[0] + 0.5, hit.to[1], hit.to[2] + 0.5)
    ctx.noa.camera.heading = hit.heading
    setTimeout(() => { setFade(el, false); busy = false }, 120)
  }, FADE_MS)
}

/** Called once from main.js after dimensions and sounds exist. */
export function installTravel({ noa, dimensions, teleport, sounds = null, floorHold = null, flying = null }) {
  ctx = { noa, dimensions, teleport, sounds, floorHold, flying }
  noa.on('tick', checkLinks)
  noa.on('tick', warmTargetedSign)
  const api = { teleportToPoi, prewarm, teleportToHub, currentPlace, onTravel, visitedPois, useTravelSign,
    /** Every hub travel sign: { id, at: [x, y, z] } in world coordinates. */
    signs: () => [...TRAVEL_SIGNS].map(([k, id]) => ({ id, at: k.split(',').map(Number) })),
    get busy() { return busy } }
  return api
}
