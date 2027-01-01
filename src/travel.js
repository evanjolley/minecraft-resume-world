// The one travel API (hub signs, /tp, /hub, AI Evan). Each POI is its own dimension; the fade hides the remesh.
import { POI_BY_ID, dimensionOf, poiOfDimension, markVisited, visitedPois, HUB, poiGeometry, POI_GROUND_Y } from './poi.js'
import { spawnFor, isLoaded } from './island.js'
import { prepare } from './dimensions.js'
import { TRAVEL_SIGNS } from './builds/hub.js'
import { boost, BOOST_MS } from './chunkBudget.js'
import { LAYER_COLORS } from './blackScreen.js'
import { crumb } from './freezeLog.js'

let ctx = null
let busy = false
const listeners = new Set()

const FADE_MS = 120
// Hard ceiling: past it the fade lifts anyway and the stall is logged for /bug.
const FADE_GUARD_MS = 6000
// Steps awaited with a ceiling so a stuck promise cannot block every later trip.
const STEP_MAX_MS = 5000
const withCeiling = (p, what) => Promise.race([p, new Promise((_, rej) =>
  setTimeout(() => rej(new Error(`${what} took over ${STEP_MAX_MS} ms`)), STEP_MAX_MS))])
// The floor hold (src/floorHold.js) keeps the player safe, so the fade need not wait long.
const HOLD_MAX_MS = 300
// Rejected: the full 3x3x3 block, which held the fade past 1.5 s at every POI.
const NEAR_RING = 1

function overlay() {
  let el = document.getElementById('travel-fade')
  if (!el) {
    el = document.createElement('div')
    el.id = 'travel-fade'
    Object.assign(el.style, {
      position: 'fixed', inset: '0', background: LAYER_COLORS.travelFade, opacity: '0', visibility: 'hidden',
      pointerEvents: 'none', transition: `opacity ${FADE_MS}ms linear`, zIndex: '50',
    })
    document.body.appendChild(el)
  }
  return el
}

// Ends on a timer, not the CSS transition: Chrome on the live site left the fade black until a tab switch.
let settleTimer = null
export function setFade(el, on) {
  clearTimeout(settleTimer)
  crumb(`fade ${on ? 'on' : 'off'}`)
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

// Synthesised: the shipped sounds have no teleport.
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

// Reads noa's private chunk fields; if they are renamed the hold ends at HOLD_MAX_MS.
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
        if (ch.isEmpty) continue
        if (ch._timesMeshed > 0) {
          if (meshPending(ch)) ready = false
          continue
        }
        // blockLight.js defers a chunk until its neighbours land; queue these now (noa pops newest first).
        w._queueChunkForRemesh?.(ch)
        ready = false
      }
    }
  }
  return ready
}

function landed() {
  if (ctx.floorHold?.holding) return false
  const { noa } = ctx
  return !!ctx.flying?.() || noa.ents.getPhysics(noa.playerEntity).body.atRestY() < 0
}
const LAND_MAX_MS = 1500

async function holdUntilBuilt() {
  const t0 = performance.now()
  const done = () => { try { return nearRingReady() && landed() } catch { return true } }
  let over = false
  boost(BOOST_MS, () => over || done())
  while (!done() && performance.now() - t0 < HOLD_MAX_MS) await wait(16)
  over = true
}

// One trip at a time; a second waits, a repeat joins the one under way.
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
  crumb(`travel start ${dimName}`)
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
    noa.camera.pitch = (pitchDeg ?? 0) * Math.PI / 180
    setFade(el, false)
    const t1 = performance.now()
    const down = () => { try { return landed() } catch { return true } }
    while (!down() && performance.now() - t1 < LAND_MAX_MS) await wait(16)
    if (poiId) markVisited(poiId)
    for (const fn of listeners) { try { fn({ to: poiId ?? 'hub' }) } catch { /* a listener's problem */ } }
    return { ok: true, poi: poiId ?? 'hub' }
  } finally {
    clearTimeout(guard)
    crumb(`travel end ${dimName}`)
    if (el.style.opacity !== '0') setFade(el, false)
    busy = false
  }
}

// prepare() is pure, so building a POI world early is safe; one in flight per dimension.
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

function teleportToPoi(id) {
  const poi = POI_BY_ID[String(id ?? '').toLowerCase()]
  if (!poi) return Promise.resolve({ ok: false, error: `Unknown place '${id}'` })
  const dim = dimensionOf(poi.id)
  return go(dim, poi.spawn.facing ?? 0, poi.id, poi.spawn.pitch ?? 0)
}

function teleportToHub() {
  return go('overworld', HUB.facing, null, HUB.pitch ?? 0)
}

function currentPlace() {
  const name = ctx?.dimensions?.active
  if (!name) return null
  if (name === 'overworld') return 'hub'
  return poiOfDimension(name)?.id ?? name
}

function onTravel(fn) { listeners.add(fn); return () => listeners.delete(fn) }

export function useTravelSign(pos) {
  if (!ctx || ctx.dimensions.active !== 'overworld') return false
  const id = TRAVEL_SIGNS.get(pos.map(Math.floor).join(','))
  if (!id) return false
  teleportToPoi(id)
  return true
}

// meta.links: trigger boxes in plot-local coordinates, checked every tick.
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

export function installTravel({ noa, dimensions, teleport, sounds = null, floorHold = null, flying = null }) {
  ctx = { noa, dimensions, teleport, sounds, floorHold, flying }
  noa.on('tick', checkLinks)
  noa.on('tick', warmTargetedSign)
  const api = { teleportToPoi, prewarm, teleportToHub, currentPlace, onTravel, visitedPois, useTravelSign,
    signs: () => [...TRAVEL_SIGNS].map(([k, id]) => ({ id, at: k.split(',').map(Number) })),
    get busy() { return busy } }
  return api
}
