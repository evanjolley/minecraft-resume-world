/*
 * Chunk loading throughput: noa processes ONE chunk per tick, whatever its
 * budget says. This file gives it the budget back.
 *
 * THE BUG, in noa-engine 0.33 `World.prototype.tick` (src/lib/world.js):
 *
 *     var t = performance.now()
 *     var t1 = tickStartTime + (this.maxProcessingPerTick || 0)
 *     if (t < t1) t1 = t + 1
 *
 * The guard is inverted. It was meant to give an over-budget tick one more
 * millisecond; what it does is cap EVERY tick that is still under budget at
 * one millisecond. Generating and meshing a 32^3 chunk takes longer than that,
 * so the loop below it runs exactly once, and the world arrives at the tick
 * rate: 30 chunks a second. Measured on 2026-10-25, the boot from first frame
 * to every chunk in range meshed took 15.7 s on a real GPU, and the main thread
 * was idle for 83% of it. Raising `maxProcessingPerTick` changes nothing,
 * which is how the bug shows itself.
 *
 * THE FIX is to call `world.tick` again while time remains and there is work
 * queued. That is the loop noa meant to run, driven from outside, so nothing
 * in node_modules is patched and nothing breaks if a later noa fixes the line
 * (the extra calls would simply find empty queues).
 *
 * Rejected: a Vite transform that rewrites the comparison in noa's source.
 * Dev serves noa through the dependency pre-bundler, which plugins do not see,
 * so it would need noa excluded from optimizeDeps and would fix dev and build
 * by two different mechanisms.
 *
 * TWO BUDGETS. While a visitor is playing (pointer locked) a tick may spend
 * PLAY_MS, which keeps a sprint into fresh terrain smooth. While nobody is
 * looking (the loading card, the title menu, a paused game, a headless test
 * run) it may spend IDLE_MS, because nobody is there to see a frame drop and
 * everybody is waiting for the world.
 */

const PLAY_MS = 8
/*
 * HIGH REFRESH DISPLAYS. PLAY_MS was sized for 60 Hz, where a frame is
 * 16.7 ms and 8 ms of chunk work plus 1 to 3 ms of render fits. A 120 Hz
 * MacBook gives a frame 8.3 ms, so every tick that loaded terrain dropped a
 * frame: measured 2026-12-29 on the deploy build, walking into new chunks,
 * world.tick hit 7.9 ms and those frames ran 9 to 10 ms. On a laptop GPU
 * that is a visible stutter four times a second.
 *
 * So the play budget is half the display's frame interval, capped at
 * PLAY_MS (60 Hz keeps exactly 8), floored at MIN_PLAY_MS. To keep the
 * throughput a 60 Hz screen gets, frames WITHOUT a tick also take a slice
 * of the same size when the display runs faster than 60 Hz; at 120 Hz that
 * is four 4 ms slices per tick instead of one 8 ms one. At 60 Hz nothing
 * changes: no top up, same budget.
 */
const MIN_PLAY_MS = 3
const HIGH_REFRESH_MS = 13          // anything faster than about 75 Hz
const IDLE_MS = 16
/* While the travel fade is opaque nobody sees a frame, so a tick may spend
 * most of one. Not unbounded: the fade's own CSS transition and the timer
 * that lifts it still need the main thread. */
export const BOOST_MS = 80

/*
 * A BOOST: a temporary larger budget, for as long as `until()` is false.
 * Module state rather than a field on the installed object so src/travel.js
 * can ask for one without main.js threading the handle through.
 */
let boostMs = 0
let boostUntil = null

/**
 * Raise the per-tick budget to `ms` until `until()` returns true (checked
 * every tick). A later call replaces an earlier one.
 */
export function boost(ms = BOOST_MS, until = () => true) {
  boostMs = ms
  boostUntil = until
}

/*
 * SLICED WORK. A module whose per-chunk work is too big for one call
 * (blockLight.js's flood) registers { pending(), step(ms) } here. While any
 * is pending the budget runs its steps INSTEAD of noa's tick, so that work
 * finishes before noa lands the next chunk, and every step is one bounded
 * call rather than one long one.
 */
const works = []
export function addWork(w) { works.push(w) }
const pendingWork = () => works.find(w => w.pending())
const STEP_MS = 5

/* `name` labels the work in stats.worstWhat. */

export function installChunkBudget(noa, { playMs = PLAY_MS, idleMs = IDLE_MS, frameInterval = () => 1000 / 60 } = {}) {
  const playBudget = () => Math.max(MIN_PLAY_MS, Math.min(playMs, frameInterval() * 0.5))
  const world = noa.world
  const inner = world.tick.bind(world)

  // The private queues noa keeps. Optional throughout: if a noa upgrade
  // renames them, `backlog` reads 0 and this degrades to noa's own behavior.
  const queues = ['_chunksToRequest', '_chunksToMesh', '_chunksToMeshFirst',
    '_chunksToRemove', '_chunksInvalidated']
  const backlog = () => {
    let n = 0
    for (const q of queues) n += world[q]?.count?.() ?? 0
    return n
  }

  /* `worstCall` is the slowest single inner world.tick since the last
   * reset: the budget only checks the clock BETWEEN calls, so one heavy
   * call is a dropped frame no budget can prevent. Specs and the
   * efficiency probe read and reset it. */
  const stats = { ticks: 0, extraCalls: 0, worstCall: 0, worstWhat: '', boosted: 0, workSteps: 0, deferred: 0, topUps: 0 }

  /*
   * HOW LONG THE NEXT CALL WILL PROBABLY TAKE. The loop below used to start
   * another call whenever any budget remained, so a frame could end at
   * budget + one whole call: on a 4x throttled CPU, 16 ms plus a 60 ms mesh.
   * Now a call starts only if the recent ones say it fits. An average that
   * rises at once and decays slowly, so one heavy chunk makes the next few
   * calls wait for a fresh frame rather than piling onto this one. The first
   * call of a tick always runs, so the world never stops arriving.
   * Rejected: a fixed cap on calls per tick, which is too few on a fast
   * machine and still too many on a slow one.
   */
  let expect = 0
  const timed = () => {
    const t = performance.now()
    inner()
    const dt = performance.now() - t
    if (dt > stats.worstCall) { stats.worstCall = dt; stats.worstWhat = 'noa' }
    expect = dt > expect ? dt : expect * 0.75 + dt * 0.25
  }

  /* One slice of registered work, timed like a world.tick call. */
  const stepWork = (w) => {
    const t = performance.now()
    w.step(STEP_MS)
    const dt = performance.now() - t
    if (dt > stats.worstCall) { stats.worstCall = dt; stats.worstWhat = w.name || 'work' }
    stats.workSteps++
  }

  let tickedThisFrame = false
  world.tick = function budgetedTick() {
    const t0 = performance.now()
    stats.ticks++
    tickedThisFrame = true
    let budget = document.pointerLockElement ? playBudget() : idleMs
    /* Behind an opaque fade nobody sees a long frame, so no prediction. */
    let predict = true
    if (boostUntil) {
      let done = true
      try { done = boostUntil() } catch { /* a broken predicate ends the boost */ }
      if (done) boostUntil = null
      else { budget = Math.max(budget, boostMs); stats.boosted++; predict = false }
    }
    /* Finish sliced work first; noa's own tick runs at least once a frame
     * unless that work is still going when the budget ends. */
    let w
    while ((w = pendingWork()) && performance.now() - t0 < budget) stepWork(w)
    if (pendingWork()) return
    timed()
    // Bounded by time alone. Every call either pops a queue or refills one
    // from the loaded area, and the clock ends it either way.
    while ((backlog() > 0 || pendingWork()) && performance.now() - t0 < budget) {
      if ((w = pendingWork())) { stepWork(w); continue }
      if (predict && performance.now() - t0 + expect > budget) { stats.deferred++; break }
      timed()
      stats.extraCalls++
    }
  }

  /*
   * THE TOP UP, high refresh only (see HIGH_REFRESH_MS). Runs in beforeRender
   * on a frame where no tick ran, after noa's own world.render, with the same
   * per frame budget and the same prediction, so a slice never starts a call
   * the recent ones say will not fit. Never while a boost is up (the tick
   * already spends 80 ms then) and never when nobody is playing.
   */
  noa.on?.('beforeRender', () => {
    const ticked = tickedThisFrame
    tickedThisFrame = false
    if (ticked || boostUntil || !document.pointerLockElement) return
    if (frameInterval() > HIGH_REFRESH_MS) return
    if (!(backlog() > 0 || pendingWork())) return
    const t0 = performance.now()
    const budget = playBudget()
    stats.topUps++
    let w
    while ((backlog() > 0 || (w = pendingWork())) && performance.now() - t0 < budget) {
      if ((w = pendingWork())) { stepWork(w); continue }
      if (performance.now() - t0 + expect > budget) { stats.deferred++; break }
      timed()
      stats.extraCalls++
    }
  })

  /*
   * SETTLED: one promise for "every piece of chunk work is done". noa's
   * queues, the light flood, and the sliced mesh passes that keep a chunk's
   * old mesh on screen until its new one is lit. Specs used to check noa's
   * mesh queues alone and raced the other two. Resolves after `frames`
   * consecutive animation frames with nothing pending, because one quiet
   * frame can be the gap between a flood ending and the remesh it queues.
   */
  const busy = () => backlog() > 0 || !!pendingWork() || !!noa._terrainMesher?.meshHeld?.()
  function settled({ frames = 3, timeout = 30_000 } = {}) {
    return new Promise((resolve, reject) => {
      const t0 = performance.now()
      let quiet = 0
      const check = () => {
        quiet = busy() ? 0 : quiet + 1
        if (quiet >= frames) return resolve(true)
        if (performance.now() - t0 > timeout) return reject(new Error('world did not settle'))
        requestAnimationFrame(check)
      }
      check()
    })
  }
  world.settled = settled

  const installed = { stats, backlog, boost, world, playBudget, pendingWork: () => !!pendingWork(), busy, settled }
  return installed
}
