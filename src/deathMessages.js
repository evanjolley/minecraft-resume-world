// Death messages from vanilla en_us.json keys (noted per line). Shared by chat and the death screen;
// the death event carries the cause, not a sentence. Entity and fire-block deaths cannot happen here.

const FALL_HIGH_BLOCKS = 5

/**
 * @param {string} name  the player's bare name, without chat's `<>` or rank.
 * @param {{ cause?: string, fallDistance?: number }} [detail]  survival.js's death payload.
 */
export function deathMessage(name, { cause = 'generic', fallDistance = 0 } = {}) {
  switch (cause) {
    // Over five blocks is death.fell.accident.generic, otherwise death.attack.fall.
    case 'fall':
      return fallDistance > FALL_HIGH_BLOCKS
        ? `${name} fell from a high place`   // death.fell.accident.generic
        : `${name} hit the ground too hard`  // death.attack.fall

    case 'void':   return `${name} fell out of the world`   // death.attack.outOfWorld
    case 'drown':  return `${name} drowned`                 // death.attack.drown
    case 'lava':   return `${name} tried to swim in lava`    // death.attack.lava

    // onFire, not inFire: fire here only comes from lava ignition.
    case 'onFire': return `${name} burned to death`         // death.attack.onFire

    // Reachable only if HUNGER_DRAIN_ENABLED is on in survival.js.
    case 'starve': return `${name} starved to death`        // death.attack.starve

    // Vanilla gave /kill its own key in 1.16.
    case 'command': return `${name} was killed`             // death.attack.genericKill

    default: return `${name} died`                          // death.attack.generic
  }
}
