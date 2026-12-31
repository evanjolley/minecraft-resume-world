/*
 * THE CLIMB'S RUN: easy or hard mode, checkpoints, and what a fall does.
 *
 * The course (src/builds/poi/the-climb.js) has nothing under it to catch
 * you. This module is the catch instead:
 *
 *   - Two signs in front of the start pad, Easy and Hard. Right-clicking one
 *     starts a run in that mode, with the checkpoint back at the start. Doing
 *     it again later starts over, so that is also how you switch.
 *   - Every landing has a respawn anchor flush in its floor. In easy mode a
 *     right-click on it makes it your checkpoint. In hard mode it does
 *     nothing but say so.
 *   - A fall puts you back on your checkpoint (easy) or the start pad (hard,
 *     and before any mode is chosen) before you hit anything, so a miss
 *     costs time and never health. That replaces the water nets the course
 *     used to have.
 *
 * WHAT COUNTS AS A FALL. The route never goes down: every jump is flat or
 * one block up. So a body in the air more than FALL_DROP below the last
 * block it stood on has missed. Measured from the last ground, not from a
 * stage's floor, so it fires two blocks into any miss, which is long before
 * fall damage (more than three blocks) could start. Ground level does not
 * count: walking into the moat from the grass is not falling off the course.
 *
 * NO TELEPORT BUGS, which is the part that matters:
 *   - The move is main.js's movePlayer: same dimension, velocity zeroed, fall
 *     tracking cleared, floor hold until the chunk under you is live. It is
 *     not a trip, so travel's arrival listeners (AI Evan's "player
 *     teleported", the hub sign refresh, a greeting) never hear about it.
 *   - It only runs in the climb's own world, never while a trip or a link
 *     fade is under way (travel.busy), never while the floor hold has you,
 *     never while dead, and never in creative or spectator or while flying:
 *     those are free to go where they like.
 *   - A reload mid-run: persistence.js saves your checkpoint (or the start)
 *     as your position instead of wherever you were, mid-air included, so
 *     the restore lands you on it through persistence's own teleport.
 *   - A trip INTO the climb (a hub sign, /tp, AI Evan) clears the run: you
 *     arrive at the walk in, where the signs are, and choose again.
 *
 * Rejected: water or slime under each stage (Evan asked for the course to
 * read clean, and a pool still lets a fall from stage 5 land you on stage
 * 1); a kill plane with the death screen (dying on every miss is a long way
 * round to "try again").
 */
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

  /* The build module is lazy everywhere else (poi.js load); here too. */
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

  /** The checkpoint a fall or a reload goes back to. */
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

  /** Put the player on the checkpoint, facing up the course. */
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

  /* A trip in is a fresh visit: back to choosing at the start. */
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
    /** For persistence.js: where a save made now should put you back. */
    savedPlace() {
      if (!active() || state.done) return null
      const c = target()
      return { position: toWorld(c.stand), heading: c.heading }
    },
    /** World coordinates of the signs, anchors and stand points, for specs. */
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
