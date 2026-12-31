// noa 0.33 World.prototype.tick has an inverted guard (`if (t < t1) t1 = t + 1`) that caps every
// under-budget tick at 1 ms, so it processes one chunk per tick. This calls world.tick again while time
// remains and work is queued; harmless if noa fixes it. Two budgets: PLAY_MS while pointer locked,
// IDLE_MS otherwise.

const PLAY_MS = 8
// On high refresh displays the play budget is half the frame interval (capped at PLAY_MS, floored at
// MIN_PLAY_MS), and frames without a tick top up with a slice of the same size.
const MIN_PLAY_MS = 3
const HIGH_REFRESH_MS = 13
const IDLE_MS = 16
// Behind an opaque travel fade a tick may spend most of a frame, but the fade still needs the main thread.
export const BOOST_MS = 80

// Module state so travel.js can boost without main.js threading a handle.
let boostMs = 0
let boostUntil = null

export function boost(ms = BOOST_MS, until = () => true) {
  boostMs = ms
  boostUntil = until
}

// Sliced work ({ pending(), step(ms) }, e.g. blockLight.js's flood) runs instead of noa's tick until done.
const works = []
export function addWork(w) { works.push(w) }
const pendingWork = () => works.find(w => w.pending())
const STEP_MS = 5

export function installChunkBudget(noa, { playMs = PLAY_MS, idleMs = IDLE_MS, frameInterval = () => 1000 / 60 } = {}) {
  const playBudget = () => Math.max(MIN_PLAY_MS, Math.min(playMs, frameInterval() * 0.5))
  const world = noa.world
  const inner = world.tick.bind(world)

  // noa's private queues; if renamed, backlog reads 0 and this degrades to noa's own behaviour.
  const queues = ['_chunksToRequest', '_chunksToMesh', '_chunksToMeshFirst',
    '_chunksToRemove', '_chunksInvalidated']
  const backlog = () => {
    let n = 0
    for (const q of queues) n += world[q]?.count?.() ?? 0
    return n
  }

  // worstCall: the slowest single inner call since reset. The budget only checks the clock between calls.
  const stats = { ticks: 0, extraCalls: 0, worstCall: 0, worstWhat: '', boosted: 0, workSteps: 0, deferred: 0, topUps: 0 }

  // Predicted next call duration: rises at once, decays slowly. A call starts only if it fits, except the
  // first of each tick.
  let expect = 0
  const timed = () => {
    const t = performance.now()
    inner()
    const dt = performance.now() - t
    if (dt > stats.worstCall) { stats.worstCall = dt; stats.worstWhat = 'noa' }
    expect = dt > expect ? dt : expect * 0.75 + dt * 0.25
  }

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
    let predict = true
    if (boostUntil) {
      let done = true
      try { done = boostUntil() } catch { /* a broken predicate ends the boost */ }
      if (done) boostUntil = null
      else { budget = Math.max(budget, boostMs); stats.boosted++; predict = false }
    }
    let w
    while ((w = pendingWork()) && performance.now() - t0 < budget) stepWork(w)
    if (pendingWork()) return
    timed()
    while ((backlog() > 0 || pendingWork()) && performance.now() - t0 < budget) {
      if ((w = pendingWork())) { stepWork(w); continue }
      if (predict && performance.now() - t0 + expect > budget) { stats.deferred++; break }
      timed()
      stats.extraCalls++
    }
  }

  // High-refresh top up in beforeRender on frames without a tick. Never during a boost or when idle.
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

  // Settled: noa's queues, the light flood and held meshes all idle for `frames` consecutive frames.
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
