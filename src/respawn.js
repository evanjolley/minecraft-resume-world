import { spawnFor, currentDimension, VOID_Y } from './island.js'
import { deathMessage } from './deathMessages.js'
import { cancelPersistentLock } from './menu.js'

// Void death (below island.js VOID_Y), input freeze and respawn. The walled world makes it reachable only by /tp.
/**
 * @param playerName  a function, since the player's name changes while the page is open.
 */
export function installRespawn(noa, survival, inputLock, { playerName = () => '', floorHold = null } = {}) {
  const player = noa.playerEntity
  const body = () => noa.ents.getPhysics(player).body

  // The corpse is frozen at death: noa unloads chunks vertically, so a falling corpse would evict the world.
  let savedGravity = null

  const stopCorpse = () => {
    const b = body()
    b.velocity[0] = 0
    b.velocity[1] = 0
    b.velocity[2] = 0
    // Saved, not assumed 1: creative flight sets it to 0.
    if (savedGravity === null) savedGravity = b.gravityMultiplier
    b.gravityMultiplier = 0
  }

  const releaseCorpse = () => {
    if (savedGravity === null) return
    body().gravityMultiplier = savedGravity
    savedGravity = null
  }

  const setFrozen = (on) => {
    if (on) inputLock.lock('dead')
    else inputLock.unlock('dead')
    if (on) {
      cancelPersistentLock()
      noa.container.setPointerLock(false)
      stopCorpse()
    } else {
      releaseCorpse()
    }
  }

  survival.onChange((s) => setFrozen(s.dead))

  // Invariant: while dead the pointer is never locked. Pointer lock is granted asynchronously, so a request
  // made while alive (chat close, menu retry) can land after death; hand it straight back here.
  noa.container.on('gainedPointerLock', () => {
    if (survival.dead) noa.container.setPointerLock(false)
  })

  // Written on onDeath, which carries the cause. survival fires changed() before died, so #death is already shown.
  const label = document.getElementById('death-message')
  survival.onDeath((detail) => { label.textContent = deathMessage(playerName(), detail) })

  const respawn = () => {
    // Respawn in the current dimension's spawn, not the overworld's.
    noa.ents.setPosition(player, spawnFor(currentDimension()))

    // Teleporting keeps momentum, so zero it.
    const b = body()
    b.velocity[0] = 0
    b.velocity[1] = 0
    b.velocity[2] = 0

    // Or survival bills the fall you already died from.
    survival.clearFallTracking()

    survival.reset()
    // Hold over spawn until the floor is loaded (src/floorHold.js). After reset, which restores gravity.
    floorHold?.hold()

    label.textContent = ''

    // Must be synchronous in the click handler; pointer lock needs a user gesture.
    noa.container.setPointerLock(true)
  }

  noa.on('tick', () => {
    if (survival.dead) return
    const y = noa.ents.getPositionData(player).position[1]
    if (y <= VOID_Y) survival.onVoidFall()
  })

  document.getElementById('respawn-btn').addEventListener('click', respawn)

  return respawn
}
