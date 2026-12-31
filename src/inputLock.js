import { settings, sensitivityMult } from './settings.js'
// Input lock shared by every UI layer. The world keeps ticking; only the player's input detaches.
// Reference-counted by reason, because states overlap (dying with the inventory open).
export function createInputLock(noa) {
  const reasons = new Set()
  // Open screens, derived from lock(reason) so no screen lists its peers. Every screen locks before touching pointer lock:
  // releasing it fires lostPointerLock synchronously and main.js reads this. Pass { screen: false } for a lock that is not a panel.
  const screens = new Set()

  // When the last screen closed. Unverified: if Firefox delivers Escape to the page, the pointer-lock change arrives after the screen closed,
  // so main.js asks whether one closed just now. Not tested in a real Firefox.
  let lastScreenClosedAt = -Infinity

  const player = noa.playerEntity
  const defaultSensitivity = noa.camera.sensitivityMult
  let baseSensitivity = defaultSensitivity * sensitivityMult(settings.get('sensitivity'))
  noa.camera.sensitivityMult = baseSensitivity
  let applied = false
  settings.onChange((k, v) => {
    if (k !== 'sensitivity') return
    baseSensitivity = defaultSensitivity * sensitivityMult(v)
    if (!applied) noa.camera.sensitivityMult = baseSensitivity
  })

  // While locked, key presses are filtered at game-inputs' filterEvents so noa.inputs.state stays honestly false for every poller.
  // Not a Proxy on state: game-inputs reads state to decide writes, and a lie latches keys. Releases are never filtered.
  const PRESS_SURVIVES_LOCK = new Set([
    // E must still close the inventory, itself a lock holder.
    'inventory',
  ])

  noa.inputs.filterEvents = (ev, bindingName) => {
    if (!applied) return true
    if (!String(ev && ev.type).endsWith('down')) return true
    return PRESS_SURVIVES_LOCK.has(bindingName)
  }

  // Synthesise keyups like Minecraft's KeyMapping.releaseAll, so game-inputs' press counts stay in step. Mouse buttons skipped.
  const releaseHeldKeys = () => {
    for (const [name, codes] of Object.entries(noa.inputs.getBindings())) {
      if (!noa.inputs.state[name]) continue
      for (const code of codes) {
        if (code.startsWith('Mouse')) continue
        window.dispatchEvent(new KeyboardEvent('keyup', { code, bubbles: true }))
      }
    }
  }

  const apply = () => {
    const locked = reasons.size > 0
    if (locked === applied) return
    applied = locked

    if (locked) {
      // After `applied` is set, so the filter is already live.
      releaseHeldKeys()

      // noa's applyInputsToCamera returns early at 0.
      noa.camera.sensitivityMult = 0

      // receivesInputs re-copies input state every tick, so the component must be detached.
      noa.ents.removeComponent(player, noa.ents.names.receivesInputs)

      const move = noa.ents.getMovement(player)
      move.running = false
      move.jumping = false

      // Stop horizontal coasting; leave vertical so you still fall.
      const body = noa.ents.getPhysics(player).body
      body.velocity[0] = 0
      body.velocity[2] = 0
    } else {
      noa.camera.sensitivityMult = baseSensitivity
      if (!noa.ents.hasComponent(player, noa.ents.names.receivesInputs)) {
        noa.ents.addComponent(player, noa.ents.names.receivesInputs)
      }
    }
  }

  return {
    /**
     * @param {string} reason
     * @param {{ screen?: boolean }} [opts] `screen: false` for a lock that is
     *   not a panel in front of the world. See the note on `screens` above.
     */
    lock(reason, { screen = true } = {}) {
      reasons.add(reason)
      if (screen) screens.add(reason)
      apply()
    },
    unlock(reason) {
      reasons.delete(reason)
      // unlock() is called unconditionally in places.
      if (screens.delete(reason)) lastScreenClosedAt = performance.now()
      apply()
    },
    has(reason) { return reasons.has(reason) },
    get locked() { return reasons.size > 0 },

    anyScreenOpen() { return screens.size > 0 },

    // Is a screen other than mine open. Callers pass their own reason; chat calls it after its own unlock.
    otherScreenOpen(...mine) {
      for (const reason of screens) if (!mine.includes(reason)) return true
      return false
    },

    screenClosedWithin(ms) { return performance.now() - lastScreenClosedAt < ms },
  }
}
