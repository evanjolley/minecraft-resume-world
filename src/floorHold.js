/*
 * HELD IN THE AIR UNTIL THE FLOOR UNDER YOU IS LIVE, after any far move.
 *
 * One rule for every way the player is moved a long way: respawn, /tp to a
 * place or to coordinates, /hub, a hub sign, a portal, a world change, the
 * saved position on boot. main.js's movePlayer calls hold() after the move,
 * and respawn.js calls it after the respawn.
 *
 * WHY noa's own gate is not enough. noa skips physics while the chunk the
 * player's feet are in is missing (world.playerChunkLoaded), and only that
 * chunk. Three cases slip past it:
 *   - the floor is in the chunk BELOW the feet chunk (feet near a chunk's
 *     bottom face), and that chunk has not arrived;
 *   - the floor chunk is present but already queued for removal. noa never
 *     takes a chunk off `_chunksToRemove` when the player comes back, so a
 *     visitor returning from the void or a long /tp can land on a chunk that
 *     is removed a few ticks later, fall into the hole, and be standing
 *     inside the floor when it comes back (a sweep that starts inside solid
 *     voxels does not stop at them);
 *   - a world change: until noa's next tick notices the new worldName, the
 *     chunks under the arrival point still hold the old world's voxels.
 *
 * THE RULE is about residency, not about air. Hold while a chunk holding the
 * feet voxel or one of the three voxels under it is missing, invalidated,
 * queued for removal, or from the previous world. A /tp into open air, over
 * water or off a ledge has every one of those chunks live, so it falls at
 * once, as in vanilla. Creative flight is never held (it does not fall), and
 * a hold ends the moment another system takes the body's gravity over. A 3 s
 * ceiling means a column that never loads cannot hang anyone.
 *
 * Rejected: the old rule in respawn.js, "a non-air voxel within three blocks
 * under the feet". It hovered a /tp over open air for the full 3 s, and it
 * read a doomed chunk's floor as live.
 */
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

  /* One chunk's state, from noa's private queues (as chunkBudget.js and
   * travel.js read them). Without those fields nothing is ever held. */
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
    /* A world change noa's tick has not seen yet: every chunk is the old world's. */
    if ('_prevWorldName' in noa.world && noa.world._prevWorldName !== noa.worldName) return false
    const p = noa.ents.getPositionData(noa.playerEntity).position
    const x = Math.floor(p[0]), y = Math.floor(p[1]), z = Math.floor(p[2])
    /* The feet voxel and the one three under it span every chunk the floor
     * can be in (chunks are 32 tall). */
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
    b.applyImpulse([0, 0, 0])   // wake it: a body with no gravity may sleep
  }

  /** Call right after moving the player. True when a hold started. */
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
