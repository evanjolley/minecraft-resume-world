import { createMotor } from './motor.js'
import { BEHAVIOURS, spotNear } from './behaviours.js'
import { localPlan, remotePlanner, signature, shouldThink } from './planner.js'
import { validateGoal } from './goalMenu.js'

/*
 * AI EVAN'S MIND: the loop that ties the goal layer to the behaviour layer.
 *
 * Generative Agents' observe -> plan -> act, at game speed:
 *
 *   every tick   observe the visitor (moved? idle? teleported? arrived at a
 *                POI? standing on top of me?), run the current behaviour,
 *                hand the motor's controls to npc.js's driver seat.
 *   on events    and at most every THINK_EVERY_MS otherwise, build a compact
 *                summary and pick the next goal. Local rules answer at once;
 *                the remote planner (if on) is asked in the background and
 *                its answer replaces the local pick when it arrives valid.
 *
 * It runs inside npc.js's tick, through setDrive. npc.js already lets a
 * walkTo in flight win over the drive, but that is not enough for a tool
 * walk or a tour: take_to_place pauses BETWEEN its legs (waiting for the
 * visitor, the 600 ms after a trip) and in those gaps the mind used to grab
 * the legs, react to the trip as a "player_teleported" event and walk him
 * off. So the tool layer takes a HOLD (hold(), or during()) for the whole
 * tool call plus a short linger while he talks about the stop. While any
 * hold is out the mind does nothing at all: no observing, no thinking, no
 * personal-space sidestep, remote answers dropped. When the last hold goes
 * it starts fresh, like start(), and picks a new goal at once.
 */

const TOO_CLOSE = 1.1
const SIDESTEP_RETRY_MS = 800
const ABORT_LINGER_MS = 400
const SIDESTEP_MAX_NODES = 8
const TELEPORT_JUMP = 12

/**
 * @param {object} a
 * @param {object} a.npc          installNPC() handle (setDrive, lookAt, swing, relocate, position)
 * @param {() => number[]} a.playerPos
 * @param {Function} a.solidAt
 * @param {Function} [a.fluidAt]
 * @param {object} a.pois         createPoiDirectory()
 * @param {'local'|'remote'|object} [a.planner]
 * @param {object} [a.plannerOptions]  for remotePlanner: { visitorId, headers }
 * @param {() => number} [a.clock]   ms
 * @param {() => number} [a.random]
 */
export function createEvanMind({
  npc, playerPos, solidAt, fluidAt = () => false, pois,
  planner = 'local', plannerOptions = {}, clock = () => performance.now(), random = Math.random,
}) {
  const motor = createMotor({ npc, solidAt, fluidAt, random })
  let remote = planner === 'remote' ? remotePlanner(plannerOptions) : (planner && typeof planner === 'object' ? planner : null)

  const state = {
    running: false,
    goal: null, // { goal, args, reason, source, status }
    behaviour: null,
    history: [],
    decisions: [],
    events: [],
    eventLog: [],
    visited: [],
    chat: [],
    lastThinkAt: -Infinity,
    lastSig: '',
    thinking: false,
    crouch: false,
    remoteCalls: 0,
    player: { last: null, idleS: 0, poi: null, met: false },
    holds: new Map(), // reason -> count
    sidestepAt: -Infinity,
  }
  const held = () => state.holds.size > 0

  /* Fresh observations, as after start(): where the visitor went while he
   * was held is not news to react to. */
  function resetObservations() {
    state.player.last = null
    state.player.idleS = 0
    state.events = []
    state.tooCloseAt = -Infinity
  }

  /**
   * Take the legs away from the mind until the returned release() is called.
   * Holds stack (a walk_to inside a tour is fine); release is idempotent.
   * `linger` ms keeps the hold a little longer after release, so he stays at
   * the tour stop while the reply about it is still being said.
   */
  function hold(reason = 'tool') {
    const first = !held()
    state.holds.set(reason, (state.holds.get(reason) ?? 0) + 1)
    if (first) {
      motor.stop()
      state.crouch = false
      if (state.goal?.status === 'running') state.goal.status = 'yielded'
      state.eventLog.push({ t: Math.round(clock()), type: 'held', data: { reason } })
    }
    let done = false
    const drop = () => {
      const n = (state.holds.get(reason) ?? 1) - 1
      if (n > 0) state.holds.set(reason, n)
      else state.holds.delete(reason)
      if (!held()) {
        resetObservations()
        state.lastThinkAt = -Infinity
        state.eventLog.push({ t: Math.round(clock()), type: 'released', data: { reason } })
      }
    }
    return ({ linger = 0 } = {}) => {
      if (done) return
      done = true
      if (linger > 0) setTimeout(drop, linger)
      else drop()
    }
  }

  const ctx = {
    motor, npc, pois, solidAt, fluidAt, random,
    playerPos: () => playerPos(),
    now: clock,
    setCrouch: (v) => { state.crouch = !!v },
    relocateNear(p) {
      const here = npc.position
      const ang = Math.atan2(here[0] - p[0], here[2] - p[2])
      const spot = spotNear(ctx, p, 3, Number.isFinite(ang) ? ang : 0) ?? [Math.floor(p[0]) + 2, Math.floor(p[1]), Math.floor(p[2])]
      motor.stop()
      npc.relocate([spot[0] + 0.5, spot[1], spot[2] + 0.5], { settle: true })
    },
  }

  function emit(type, data) {
    state.events.push(type)
    state.eventLog.push({ t: Math.round(clock()), type, ...(data ? { data } : {}) })
    if (state.eventLog.length > 50) state.eventLog.shift()
  }

  function summarize() {
    const p = playerPos()
    const here = npc.position
    const r = (v) => v.map((n) => Math.round(n))
    return {
      t: Math.round(clock() / 1000),
      player: {
        pos: r(p), poi: state.player.poi, dist: Math.round(Math.hypot(p[0] - here[0], p[2] - here[2]) * 10) / 10,
        idleS: Math.round(state.player.idleS), moving: state.player.idleS < 1,
      },
      evan: { pos: r(here), poi: pois.poiAt(here)?.id ?? null },
      goal: state.goal ? { goal: state.goal.goal, status: state.goal.status } : null,
      visited: [...state.visited],
      recentChat: state.chat.slice(-3),
      events: [...new Set(state.events)],
      pois: pois.list().map((x) => ({ id: x.id, label: x.label })),
      history: state.history.slice(-4),
    }
  }

  function adopt(goal, source) {
    const g = validateGoal(goal, { poiIds: pois.list().map((p) => p.id) })
    if (!g) return false
    const make = BEHAVIOURS[g.goal]
    if (!make) return false
    /* A remote answer that agrees with the local pick just relabels it. */
    const cur = state.goal
    if (cur && cur.status === 'running' && cur.goal === g.goal
      && JSON.stringify(cur.args) === JSON.stringify(g.args)) {
      cur.source = source
      return true
    }
    motor.stop()
    state.crouch = false
    npc.lookAt(null)
    state.goal = { ...g, source, status: 'running' }
    state.behaviour = make(ctx, g.args, summarize())
    state.history.push(g.goal)
    if (state.history.length > 20) state.history.shift()
    state.decisions.push({ t: Math.round(clock()), source, ...g })
    if (state.decisions.length > 50) state.decisions.shift()
    return true
  }

  function think(force = false) {
    const now = clock()
    const s = summarize()
    const sig = signature(s)
    if (!force && !shouldThink({
      now, lastAt: state.lastThinkAt, lastSig: state.lastSig, sig,
      events: state.events, goalStatus: state.goal?.status, goal: state.goal?.goal,
    })) return
    state.lastThinkAt = now
    state.lastSig = sig
    const urgent = state.events.some((e) => e === 'player_spoke' || e === 'player_teleported')
    state.events = []
    const useRemote = remote && (remote.available ?? true)
    /*
     * Local answer NOW when something urgent happened, when he has nothing to
     * do, or when there is no remote planner: he never stands frozen waiting
     * on a network. Otherwise he carries on with the current goal and the
     * model's pick replaces it when it lands (local if it does not), so a
     * remote answer does not visibly flip a goal the rules just chose.
     */
    const idle = !state.goal || state.goal.status !== 'running'
    if (!useRemote || urgent || idle) adopt(localPlan(s, random), 'local')
    if (useRemote && !state.thinking) {
      state.thinking = true
      state.remoteCalls++
      Promise.resolve(remote.plan(s)).then((g) => {
        state.thinking = false
        if (!state.running || held()) return
        if (g) adopt(g, 'remote')
        else if (!urgent && !idle) adopt(localPlan(summarize(), random), 'local')
      }, () => { state.thinking = false })
    }
  }

  function observe(secs) {
    const p = playerPos()
    const pl = state.player
    if (pl.last) {
      const moved = Math.hypot(p[0] - pl.last[0], p[1] - pl.last[1], p[2] - pl.last[2])
      if (moved > TELEPORT_JUMP) emit('player_teleported')
      pl.idleS = moved > 0.02 ? 0 : pl.idleS + secs
      if (pl.idleS > 20 && pl.idleS - secs <= 20) emit('player_idle')
    }
    pl.last = [...p]
    const poi = pois.poiAt(p)?.id ?? null
    if (poi !== pl.poi) {
      pl.poi = poi
      if (poi) {
        if (!state.visited.includes(poi)) state.visited.push(poi)
        emit('player_arrived', { poi })
      }
    }
    const here = npc.position
    const d = Math.hypot(p[0] - here[0], p[2] - here[2])
    if (!pl.met && d < 6) { pl.met = true; emit('first_meeting') }
    return d
  }

  /* The hold this mind takes on itself while he talks (npc.busyTalking). */
  let talkRelease = null

  function tick(secs) {
    if (!state.running) return null
    /*
     * HE TALKS STANDING STILL. While a reply is in flight or his lines are
     * being typed and said (npc.js TALK_BEAT_MS), the mind is held like a
     * tool holds it: no goals, no wandering, no sidestep, no look targets.
     * The same hold, so his goal is yielded and re-thought when he is done.
     */
    const talking = !!npc.busyTalking
    if (talking && !talkRelease) { talkRelease = hold('talking'); npc.lookAt(null) }
    else if (!talking && talkRelease) { const r = talkRelease; talkRelease = null; r() }
    if (held()) return null
    const d = observe(secs)

    if (state.behaviour && state.goal?.status === 'running') {
      const status = state.behaviour.tick(secs)
      if (status !== 'running') state.goal.status = status
    }
    think()

    /* Personal space, always on: if the visitor is standing in him and he
     * is not mid-route, he steps aside rather than being pushed through. */
    /* One try per SIDESTEP_RETRY_MS: a cornered try (no spot, or only one
     * round a wall) used to re-run every tick, an A* per frame and a new
     * random direction each time, which read as him being shoved about.
     * A spot whose route is a detour is refused: crowded in a corridor he
     * stays put rather than going round a wall to get away. */
    const now = clock()
    if (d < TOO_CLOSE && !motor.busy && now - state.sidestepAt > SIDESTEP_RETRY_MS) {
      state.sidestepAt = now
      const p = playerPos()
      const here = npc.position
      const ang = Math.atan2(here[0] - p[0], here[2] - p[2]) + (random() - 0.5)
      const spot = spotNear(ctx, p, 2.6, ang, { minFromPlayer: 2 })
      if (spot) {
        motor.go([spot[0] + 0.5, spot[2] + 0.5], { radius: 0.6 })
        if ((motor.route?.length ?? 0) > SIDESTEP_MAX_NODES) motor.stop()
      }
      if (now - (state.tooCloseAt ?? -Infinity) > 4000) { state.tooCloseAt = now; emit('player_too_close') }
    }

    const c = motor.tick(secs)
    return { running: false, ...(c ?? {}), crouch: state.crouch && !c?.running }
  }

  return {
    start() {
      if (state.running) return
      state.running = true
      /* Observations from before a stop are stale: the visitor may be
       * anywhere now, and reading that gap as a teleport on the first tick
       * would override whatever goal is set right after start(). */
      resetObservations()
      npc.setDrive((secs) => tick(secs))
    },
    stop() {
      state.running = false
      if (talkRelease) { const r = talkRelease; talkRelease = null; r() }
      motor.stop()
      npc.setDrive(null)
      npc.lookAt(null)
    },
    /** The visitor said something (to him, or in chat). */
    heard(text) {
      state.chat.push(String(text ?? '').slice(0, 120))
      if (state.chat.length > 6) state.chat.shift()
      emit('player_spoke')
    },
    /** Any other world event, e.g. 'player_teleported' from the hub module. */
    event: emit,
    /** Put him down beside the visitor (a trip he came on with them). */
    joinPlayer: () => ctx.relocateNear(playerPos()),
    /** Force a goal (console, specs, or a chat tool later). Refused while held. */
    setGoal: (g, source = 'manual') => !held() && adopt(g, source),
    hold,
    /** Run `fn` (a tool walk, a tour stop) with the mind held, then release
     *  after `linger` ms. Released on a throw too. */
    async during(reason, fn, { linger = 0 } = {}) {
      const release = hold(reason)
      try {
        const out = await fn()
        release({ linger })
        return out
      } catch (err) {
        /* The conversation ended under the tool (npc.js endConversation):
         * there is no reply coming about the stop to stand still for, so
         * the mind gets him back after a beat rather than the full linger. */
        release({ linger: err?.name === 'AbortError' ? Math.min(linger, ABORT_LINGER_MS) : linger })
        throw err
      }
    },
    get held() { return held() },
    think: () => think(true),
    usePlanner(p) {
      remote = p === 'remote' ? remotePlanner(plannerOptions) : p === 'local' ? null : p
    },
    summarize,
    motor,
    get state() { return state },
    get goal() { return state.goal },
  }
}
