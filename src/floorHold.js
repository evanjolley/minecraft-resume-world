// After any far move, hold the player in the air until the chunks holding the feet voxel and the three
// below are resident, valid, not queued for removal and from the current world. noa's own gate only checks
// the feet chunk. Open air falls at once; flight is never held; 3 s ceiling.
const HOLD_MS = 3000

/**
 * @param noa
 * @param opts.isFlying () => bool, creative flight owns gravity
 * @param opts.isDead   () => bool, the corpse freeze owns gravity
 * @returns {{ hold: () => boolean, floorLive: () => boolean, readonly holding: boolean }}
 */
export function installFloorHold(noa, { isFlying = () => false, isDead = () => false } = {}) {
  const body = () => noa.ents.getPhysics(noa.playerEntity).body
  let holdFor = 0
  let held = false

  // From noa's private queues, as chunkBudget.js reads them.
  const chunkLive = (x, y, z) => {
    const w = noa.world
    if (!w._storage || !w._coordsToChunkIndexes) return true
    const [i, j, k] = w._coordsToChunkIndexes(x, y, z)
    const ch = w._storage.getChunkByIndexes(i, j, k)
    if (!ch || ch.isDisposed) return false
    if (w._chunksInvalidated?.includes(i, j, k)) return false
    if (w._chunksToRemove?.includes(i, j, k)) return false
    return true
  }

  const floorLive = () => {
    if ('_prevWorldName' in noa.world && noa.world._prevWorldName !== noa.worldName) return false
    const p = noa.ents.getPositionData(noa.playerEntity).position
    const x = Math.floor(p[0]), y = Math.floor(p[1]), z = Math.floor(p[2])
    // Chunks are 32 tall, so these two span every chunk the floor can be in.
    return chunkLive(x, y, z) && chunkLive(x, y - 3, z)
  }

  const release = () => {
    if (!held) return
    held = false
    const b = body()
    /* Someone else set it meanwhile (flight, a potion, the corpse): theirs. */
    if (b.gravityMultiplier !== 0) return
    if (isFlying() || isDead()) return
    b.gravityMultiplier = 1
    b.applyImpulse([0, 0, 0])
  }

  const hold = () => {
    if (isFlying() || isDead()) return false
    if (floorLive()) { release(); return false }
    const b = body()
    /* Gravity already off belongs to whoever turned it off. */
    if (!held && b.gravityMultiplier === 0) return false
    held = true
    holdFor = HOLD_MS
    b.gravityMultiplier = 0
    b.velocity[0] = b.velocity[1] = b.velocity[2] = 0
    return true
  }

  noa.on('tick', (dt) => {
    if (!held) return
    holdFor -= dt
    if (body().gravityMultiplier !== 0) { held = false; return }
    if (holdFor > 0 && !isDead() && !isFlying() && !floorLive()) return
    release()
  })

  return { hold, floorLive, get holding() { return held } }
}
