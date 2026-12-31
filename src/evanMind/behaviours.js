import { nearestStandable } from './nav.js'

/*
 * THE BEHAVIOUR LAYER: one executor per goal in goalMenu.js.
 *
 * Each is a small state machine with tick(secs) -> 'running' | 'done' |
 * 'failed'. They own WHERE he goes (through the motor), WHAT he looks at and
 * WHICH gesture he makes. They never talk: speech belongs to the chat agent,
 * which is where the facts and the guard rails are.
 *
 * ctx (from index.js):
 *   motor, npc, playerPos(), pois, solidAt, fluidAt, random(), now(),
 *   relocateNear(pos), setCrouch(bool)
 */

const WAIT_RADIUS = 9
const GIVE_UP_MS = 45_000
const COMFORT = { min: 2.5, max: 6 }

const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2])

/** Path cost that keeps him out of the visitor's column and the cells around it. */
const avoidPlayer = (playerPos) => (x, y, z) => {
  const p = playerPos()
  const d = Math.hypot(x + 0.5 - p[0], z + 0.5 - p[2])
  return d < 1.2 ? 6 : d < 2 ? 1.5 : 0
}

/** A standable spot about `r` blocks from `center`, in direction `angle`, not on the player. */
export function spotNear(ctx, center, r, angle, { minFromPlayer = 2 } = {}) {
  const tx = center[0] + Math.sin(angle) * r
  const tz = center[2] + Math.cos(angle) * r
  const pp = ctx.playerPos()
  return nearestStandable(tx, center[1], tz, ctx.solidAt, ctx.fluidAt, {
    maxR: 4, dy: 5,
    accept: (x, y, z) => Math.hypot(x + 0.5 - pp[0], z + 0.5 - pp[2]) >= minFromPlayer,
  })
}

/** Start a motor job and remember how it ended. */
function goTo(ctx, st, spot, opts = {}) {
  st.result = null
  st.going = true
  ctx.motor.go([spot[0], spot[2]], { extraCost: avoidPlayer(ctx.playerPos), ...opts }).then((r) => {
    st.going = false
    st.result = r
  })
}

/** A solid, non-ground block near a point at about eye height: something to look at. */
function somethingToLookAt(ctx, around, random) {
  const bx = Math.floor(around[0])
  const by = Math.floor(around[1])
  const bz = Math.floor(around[2])
  for (let tries = 0; tries < 24; tries++) {
    const x = bx + Math.floor(random() * 9) - 4
    const z = bz + Math.floor(random() * 9) - 4
    for (let y = by + 3; y >= by; y--) {
      if (ctx.solidAt(x, y, z)) return [x + 0.5, y + 0.5, z + 0.5]
    }
  }
  return null
}

/* ------------------------------------------------------------------ */

function wait(ctx) {
  let t = 0
  return {
    tick(secs) {
      t += secs
      ctx.npc.lookAt(null)
      return t > 8 ? 'done' : 'running'
    },
  }
}

function emote(ctx, { emote: kind = 'wave' } = {}) {
  let t = 0
  return {
    tick(secs) {
      t += secs
      if (kind === 'wave') {
        /* Crouch-spam, the Minecraft hello. Four dips in 1.6 s. */
        ctx.setCrouch(Math.floor(t / 0.2) % 2 === 0 && t < 1.6)
        ctx.npc.lookAt(null)
        return t > 1.8 ? 'done' : 'running'
      }
      if (kind === 'punch_air') {
        if (Math.floor((t - secs) / 0.35) !== Math.floor(t / 0.35) && t < 1.2) ctx.npc.swing()
        return t > 1.4 ? 'done' : 'running'
      }
      if (kind === 'nod') {
        const p = ctx.playerPos()
        ctx.npc.lookAt(Math.floor(t / 0.3) % 2 === 0 && t < 1.2 ? [p[0], p[1], p[2]] : null)
        return t > 1.4 ? (ctx.npc.lookAt(null), 'done') : 'running'
      }
      /* look_around */
      const here = ctx.npc.position
      const a = t * 1.6
      ctx.npc.lookAt([here[0] + Math.sin(a) * 5, here[1] + 1.4, here[2] + Math.cos(a) * 5])
      return t > 3 ? (ctx.npc.lookAt(null), 'done') : 'running'
    },
  }
}

function react(ctx, { event } = {}) {
  const inner = emote(ctx, { emote: event === 'arrived' ? 'nod' : 'wave' })
  return inner
}

function followLoosely(ctx) {
  const st = { t: 0, since: 99, going: false, result: null }
  return {
    tick(secs) {
      st.t += secs
      st.since += secs
      const p = ctx.playerPos()
      const here = ctx.npc.position
      const d = flat(p, here)
      if (st.since > 0.8 && (d > COMFORT.max || d < COMFORT.min - 0.5)) {
        st.since = 0
        /* Aim for a spot ~3.5 blocks from them on HIS side: arrives beside,
         * not on top of, and never cuts in front of their view. */
        const ang = Math.atan2(here[0] - p[0], here[2] - p[2])
        const spot = spotNear(ctx, p, 3.5, ang, { minFromPlayer: COMFORT.min })
        if (spot) goTo(ctx, st, spot, { radius: 1, sprint: d > 14 })
      }
      if (!st.going) ctx.npc.lookAt(null)
      return st.t > 20 ? 'done' : 'running'
    },
  }
}

function giveSpace(ctx) {
  const st = { t: 0, going: false, result: null, started: false, arrivedAt: null }
  return {
    tick(secs) {
      st.t += secs
      if (!st.started) {
        st.started = true
        const p = ctx.playerPos()
        const here = ctx.npc.position
        const away = Math.atan2(here[0] - p[0], here[2] - p[2]) + (ctx.random() - 0.5) * 0.8
        const spot = spotNear(ctx, p, 7 + ctx.random() * 3, away, { minFromPlayer: 5 })
        if (!spot) return 'failed'
        goTo(ctx, st, spot, { radius: 1 })
      }
      if (!st.going && st.arrivedAt === null) st.arrivedAt = st.t
      if (st.arrivedAt !== null && st.t - st.arrivedAt > 6) return 'done'
      return 'running'
    },
  }
}

function wanderNear(ctx, { poi } = {}) {
  const anchorP = poi ? ctx.pois.get(poi) : null
  const anchor = anchorP ? [anchorP.x, anchorP.y ?? ctx.npc.position[1], anchorP.z] : ctx.playerPos()
  const st = { legs: 0, going: false, result: null, pause: 0 }
  return {
    tick(secs) {
      if (st.going) return 'running'
      if (st.pause > 0) { st.pause -= secs; return 'running' }
      if (st.legs >= 3) { ctx.npc.lookAt(null); return 'done' }
      st.legs++
      const spot = spotNear(ctx, anchor, 2 + ctx.random() * 5, ctx.random() * Math.PI * 2)
      /* Between legs he stops and looks at something, like a person would. */
      const look = somethingToLookAt(ctx, ctx.npc.position, ctx.random)
      ctx.npc.lookAt(look && ctx.random() < 0.6 ? look : null)
      st.pause = 1.2 + ctx.random() * 2.5
      if (spot) goTo(ctx, st, spot, { radius: 0.8 })
      return 'running'
    },
  }
}

function inspect(ctx, { poi, feature } = {}) {
  const p = poi ? ctx.pois.get(poi) : null
  const f = p?.features?.find((x) => x.id === feature) ?? null
  const st = { phase: 'pick', going: false, result: null, t: 0, target: null }
  return {
    tick(secs) {
      st.t += secs
      if (st.phase === 'pick') {
        st.target = f ? [f.x, f.y, f.z]
          : somethingToLookAt(ctx, p ? [p.x, p.y ?? ctx.npc.position[1], p.z] : ctx.npc.position, ctx.random)
        if (!st.target) return 'failed'
        const here = ctx.npc.position
        const ang = Math.atan2(here[0] - st.target[0], here[2] - st.target[2])
        const spot = spotNear(ctx, [st.target[0], here[1], st.target[2]], 2.2, ang)
        if (!spot) return 'failed'
        goTo(ctx, st, spot, { radius: 0.9 })
        st.phase = 'walk'
      }
      if (st.phase === 'walk') {
        if (st.going) return st.t > 30 ? 'failed' : 'running'
        if (st.result && !st.result.arrived) return 'failed'
        st.phase = 'look'
        st.t = 0
        ctx.npc.lookAt(st.target)
      }
      if (st.phase === 'look') {
        if (st.t > 1.5 && st.t - secs <= 1.5 && ctx.random() < 0.5) ctx.npc.swing()
        if (st.t > 4) { ctx.npc.lookAt(null); return 'done' }
      }
      return 'running'
    },
  }
}

function guideTo(ctx, { poi } = {}) {
  const target = ctx.pois.get(poi)
  const st = { phase: 'start', going: false, result: null, waitedMs: 0, waveT: 0 }
  return {
    poi,
    tick(secs) {
      if (!target) return 'failed'
      const dest = [target.x, target.y ?? ctx.npc.position[1], target.z]
      const p = ctx.playerPos()
      const here = ctx.npc.position
      if (st.phase === 'start') {
        /*
         * HIS MIND NEVER MOVES THE VISITOR. A place in another world (every
         * POI is 2048 blocks from the next) is a trip, and a trip happens only
         * when the visitor asks: a hub sign, /tp, or AI Evan's take_to_place
         * in answer to what they typed. This used to /tp them itself, and on
         * the live site the planner's lead_tour_step carried a visitor who was
         * climbing stairs Omaha -> Harvard -> Bilibili -> New York unasked.
         */
        if (flat(here, dest) > 96) return 'failed'
        st.phase = 'walk'
        goTo(ctx, st, [Math.floor(dest[0]), dest[1], Math.floor(dest[2])], { radius: 1.5 })
      }
      if (st.phase === 'failed') return 'failed'
      if (st.phase === 'walk') {
        ctx.npc.lookAt(null)
        if (!st.going) return st.result?.arrived ? 'done' : 'failed'
        if (flat(p, here) > WAIT_RADIUS) {
          /* Lost them: stop, turn, wait. */
          ctx.motor.stop()
          st.phase = 'waiting'
          st.waitedMs = 0
        }
        return 'running'
      }
      if (st.phase === 'waiting') {
        st.waitedMs += secs * 1000
        st.waveT += secs
        ctx.npc.lookAt(null)
        if (st.waveT > 4) { st.waveT = 0; ctx.setCrouch(true); setTimeout(() => ctx.setCrouch(false), 200) }
        if (flat(p, here) < 5) {
          st.phase = 'walk'
          goTo(ctx, st, [Math.floor(dest[0]), dest[1], Math.floor(dest[2])], { radius: 1.5 })
        } else if (st.waitedMs > GIVE_UP_MS) return 'failed'
        return 'running'
      }
      return 'running'
    },
  }
}

/* The next unseen place, if it is in the world they are both in; a place in
 * another world is a trip and only the visitor starts trips (guideTo). */
function leadTourStep(ctx, args, summary) {
  const here = ctx.npc.position
  const next = ctx.pois.list().find((p) => p.id !== 'spawn' && p.id !== 'hub'
    && !summary.visited.includes(p.id) && flat(here, [p.x, 0, p.z]) <= 96)
  if (!next) return emote(ctx, { emote: 'nod' })
  return guideTo(ctx, { poi: next.id })
}

function teleportWithPlayer(ctx) {
  let done = false
  return {
    tick() {
      if (!done) { done = true; ctx.relocateNear(ctx.playerPos()) }
      return 'done'
    },
  }
}

export const BEHAVIOURS = {
  wait, emote, react,
  follow_loosely: followLoosely,
  give_space: giveSpace,
  wander_near: wanderNear,
  inspect,
  guide_to: guideTo,
  lead_tour_step: leadTourStep,
  teleport_with_player: teleportWithPlayer,
}
