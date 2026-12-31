// The climb's run: Easy/Hard signs start a run, respawn anchors set checkpoints in easy mode, and a fall
// (airborne more than FALL_DROP below the last ground) returns you to the checkpoint or start before damage.
// The move is main.js's movePlayer, not a trip, and only runs in the climb's world while not travelling,
// held, dead, flying, or in creative or spectator. persistence.js saves the checkpoint as your position.
// A trip into the climb clears the run.
import { POI_BY_ID, dimensionOf, poiGeometry, POI_GROUND_Y } from './poi.js'

const POI_ID = 'the-climb'
const DIM = dimensionOf(POI_ID)
const KEY = 'world.climb'
/* Blocks below the last ground before a body in the air has missed. */
const FALL_DROP = 2
/* Local y under which you are on the ground, not on the course. */
const GROUND_LEVEL = 1

function loadState() {
  try {
    const st = JSON.parse(globalThis.localStorage?.getItem(KEY) ?? 'null')
    if (st && (st.mode === 'easy' || st.mode === 'hard' || st.mode === null)) {
      return { mode: st.mode, cp: Number.isInteger(st.cp) ? st.cp : 0, done: !!st.done }
    }
  } catch { /* unreadable: start clean */ }
  return { mode: null, cp: 0, done: false }
}

export function installClimbRun(noa, {
  dimensions, travel, teleport, survival, floorHold, flying, gamemode, titles, sounds, particles,
}) {
  let state = loadState()
  let geo = null          // { checkpoints, signs, summit, off: [dx, dz] }
  let lastGround = null   // local y of the last block stood on, in the climb
  const save = () => {
    try { globalThis.localStorage?.setItem(KEY, JSON.stringify(state)) } catch { /* private mode */ }
  }

  const poi = POI_BY_ID[POI_ID]
  const ready = poi.load().then((mod) => {
    const g = poiGeometry(poi)
    const dx = g.plot.x0 - g.originX, dz = g.plot.z0 - g.originZ
    geo = { checkpoints: mod.CHECKPOINTS, signs: mod.MODE_SIGNS, summit: mod.SUMMIT, dx, dz }
  })

  const toWorld = ([x, y, z]) => [x + geo.dx, y + POI_GROUND_Y, z + geo.dz]
  const sameCell = (a, b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2]
  const say = (text) => titles?.showActionBar(text)
  const active = () => !!geo && dimensions.active === DIM

  const target = () => geo.checkpoints[state.mode === 'easy' ? state.cp : 0]

  function startRun(mode) {
    state = { mode, cp: 0, done: false }
    save()
    say(mode === 'easy' ? 'Easy mode. Use an anchor at each landing to save' : 'Hard mode. No checkpoints')
  }

  function setCheckpoint(i, at) {
    if (state.mode === 'hard') { say('No checkpoints in Hard mode'); return }
    if (state.mode !== 'easy') { say('Choose Easy at the start for checkpoints'); return }
    state.cp = i
    save()
    say('Checkpoint set')
    const id = noa.getBlock(...at)
    sounds?.play('place', id, [at[0] + 0.5, at[1] + 0.5, at[2] + 0.5])
    particles?.burst?.(id, at)
  }

  /** Right-click seam (main.js useBlock). True when it was ours. */
  function use(pos) {
    if (!active()) return false
    const p = pos.map(Math.floor)
    for (const [mode, at] of Object.entries(geo.signs)) {
      if (sameCell(p, toWorld(at))) { startRun(mode); return true }
    }
    const i = geo.checkpoints.findIndex(c => c.anchor && sameCell(p, toWorld(c.anchor)))
    if (i > 0) { setCheckpoint(i, p); return true }
    return false
  }

  function reset() {
    const c = target()
    const [x, y, z] = toWorld(c.stand)
    teleport(x, y, z)
    noa.camera.heading = c.heading
    noa.camera.pitch = 0
    lastGround = c.stand[1]
  }

  const free = () => {
    const mode = gamemode()
    return mode === 'creative' || mode === 'spectator' || !!flying()
  }

  noa.on('tick', () => {
    if (!active()) { lastGround = null; return }
    if (travel.busy || floorHold?.holding || survival.dead || free()) return
    const p = noa.ents.getPosition(noa.playerEntity)
    const y = p[1] - POI_GROUND_Y
    const grounded = noa.ents.getPhysics(noa.playerEntity).body.atRestY() < 0
    if (grounded) {
      lastGround = y
      if (y < GROUND_LEVEL && state.done) { state = { ...state, cp: 0, done: false }; save() }
      const s = geo.summit, lx = p[0] - geo.dx, lz = p[2] - geo.dz
      if (!state.done && y >= s.H - 0.01 && lx >= s.x0 && lx < s.x1 + 1 && lz >= s.z0 && lz < s.z1 + 1) {
        state = { ...state, done: true }
        save()
        say('Summit')
      }
      return
    }
    if (state.done || lastGround === null || lastGround < GROUND_LEVEL) return
    if (y < lastGround - FALL_DROP) reset()
  })

  travel.onTravel(({ to }) => {
    if (to !== POI_ID) return
    state = { mode: null, cp: 0, done: false }
    save()
    lastGround = null
  })

  return {
    ready,
    use,
    reset,
    get mode() { return state.mode },
    get checkpoint() { return state.cp },
    get done() { return state.done },
    savedPlace() {
      if (!active() || state.done) return null
      const c = target()
      return { position: toWorld(c.stand), heading: c.heading }
    },
    layout() {
      if (!geo) return null
      return {
        signs: Object.fromEntries(Object.entries(geo.signs).map(([k, v]) => [k, toWorld(v)])),
        checkpoints: geo.checkpoints.map(c => ({
          stand: toWorld(c.stand), anchor: c.anchor && toWorld(c.anchor), heading: c.heading,
        })),
      }
    },
    /** Test seam: forget the run, as a fresh visitor. */
    _reset() { state = { mode: null, cp: 0, done: false }; save(); lastGround = null },
  }
}
