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
import { spawnFor } from './island.js'
import { TRAVEL_SIGNS, travelSignLines } from './builds/hub.js'
import { setSignText } from './signText.js'

let ctx = null
let busy = false
const listeners = new Set()

const FADE_MS = 180

function overlay() {
  let el = document.getElementById('travel-fade')
  if (!el) {
    el = document.createElement('div')
    el.id = 'travel-fade'
    Object.assign(el.style, {
      position: 'fixed', inset: '0', background: '#000', opacity: '0',
      pointerEvents: 'none', transition: `opacity ${FADE_MS}ms linear`, zIndex: '50',
    })
    document.body.appendChild(el)
  }
  return el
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

async function go(dimName, facingDeg, poiId, pitchDeg = 0) {
  if (!ctx) return { ok: false, error: 'Travel is not installed yet' }
  if (busy) return { ok: false, error: 'Already travelling' }
  busy = true
  const el = overlay()
  try {
    whoosh()
    el.style.opacity = '1'
    await wait(FADE_MS)
    const { dimensions, teleport, noa } = ctx
    if (dimensions.active === dimName) {
      teleport(...spawnFor(dimName))
    } else {
      const res = await dimensions.enter(dimName)
      if (!res.ok) return res
    }
    noa.camera.heading = (facingDeg ?? 0) * Math.PI / 180
    /* A row may tilt the arrival view up (negative pitch) so a tall build
     * reads on arrival instead of its bottom third. */
    noa.camera.pitch = (pitchDeg ?? 0) * Math.PI / 180
    if (poiId) markVisited(poiId)
    else refreshTravelSigns()
    for (const fn of listeners) { try { fn({ to: poiId ?? 'hub' }) } catch { /* a listener's problem */ } }
    return { ok: true, poi: poiId ?? 'hub' }
  } finally {
    /* Give the first chunks a moment to mesh before the fade lifts. */
    setTimeout(() => { el.style.opacity = '0' }, 120)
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

/** Travel to a POI by id (a row of src/poi.js). */
export function teleportToPoi(id) {
  const poi = POI_BY_ID[String(id ?? '').toLowerCase()]
  if (!poi) return Promise.resolve({ ok: false, error: `Unknown place '${id}'` })
  const dim = dimensionOf(poi.id)
  /* Facing comes from the row; spawnFor does not carry it. */
  return go(dim, poi.spawn.facing ?? 0, poi.id, poi.spawn.pitch ?? 0)
}

/** Travel back to the spawn hub. */
export function teleportToHub() {
  return go('overworld', HUB.facing, null)
}

/** Where the player is: a POI id, 'hub', or another dimension's name. */
export function currentPlace() {
  const name = ctx?.dimensions?.active
  if (!name) return null
  if (name === 'overworld') return 'hub'
  return poiOfDimension(name)?.id ?? name
}

/** Subscribe to arrivals: fn({ to }) after every completed trip. */
export function onTravel(fn) { listeners.add(fn); return () => listeners.delete(fn) }

export { visitedPois }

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
  el.style.opacity = '1'
  setTimeout(() => {
    ctx.teleport(hit.to[0] + 0.5, hit.to[1], hit.to[2] + 0.5)
    ctx.noa.camera.heading = hit.heading
    setTimeout(() => { el.style.opacity = '0'; busy = false }, 120)
  }, FADE_MS)
}

/** Called once from main.js after dimensions and sounds exist. */
export function installTravel({ noa, dimensions, teleport, sounds = null }) {
  ctx = { noa, dimensions, teleport, sounds }
  noa.on('tick', checkLinks)
  const api = { teleportToPoi, teleportToHub, currentPlace, onTravel, visitedPois, useTravelSign,
    /** Every hub travel sign: { id, at: [x, y, z] } in world coordinates. */
    signs: () => [...TRAVEL_SIGNS].map(([k, id]) => ({ id, at: k.split(',').map(Number) })),
    get busy() { return busy } }
  return api
}
