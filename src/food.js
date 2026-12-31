import { foodOf } from './items.js'
import { MC } from './physics.js'

// Eating: hold right-click 32 ticks (1.6 s), vanilla's default consume time. Shares potions.js's cancel rules.

const EAT_TICKS = 32
const EAT_SECONDS = EAT_TICKS / MC.TICKS_PER_SECOND

export function installFood(noa, { inventory, survival, inputLock, authority, sounds = null }) {
  let eating = null // { id, slot, elapsed }

  function finish() {
    const { id } = eating
    eating = null
    const food = foodOf(id)
    if (!food) return false
    survival.eat(food.nutrition, food.saturation)
    if (!authority.caps().infiniteResources) inventory.consumeSelected()
    sounds?.play?.('eat')
    sounds?.play?.('burp')
    return true
  }

  noa.on('tick', (dtMs) => {
    if (!eating) return
    const stack = inventory.slots[eating.slot]
    if (inputLock.locked || !noa.inputs.state['alt-fire']
      || inventory.selected !== eating.slot || !stack || stack.id !== eating.id) {
      eating = null
      return
    }
    const before = Math.floor(eating.elapsed * MC.TICKS_PER_SECOND)
    eating.elapsed += dtMs / 1000
    // LivingEntity.shouldTriggerItemUseEffects: after 7 ticks, a chew every 4. Counted on ticks crossed.
    const after = Math.floor(eating.elapsed * MC.TICKS_PER_SECOND)
    for (let t = before + 1; t <= after && t < EAT_TICKS; t++) {
      if (t >= 7 && (EAT_TICKS - t) % 4 === 0) sounds?.play?.('eat')
    }
    if (eating.elapsed >= EAT_SECONDS) finish()
  })

  noa.inputs.down.on('alt-fire', () => {
    if (inputLock.locked || eating) return
    const stack = inventory.selectedStack()
    if (!stack || !foodOf(stack.id)) return
    // Full bar refuses (canEat(false)); creative eats anyway.
    if (survival.food >= 20 && !authority.caps().infiniteResources) return
    eating = { id: stack.id, slot: inventory.selected, elapsed: 0 }
  })

  return {
    get eating() { return eating ? eating.id : null },
    progress: () => (eating ? Math.min(1, eating.elapsed / EAT_SECONDS) : 0),
    eatNow() {
      const stack = inventory.selectedStack()
      if (!stack || !foodOf(stack.id)) return false
      eating = { id: stack.id, slot: inventory.selected, elapsed: EAT_SECONDS }
      return finish()
    },
  }
}
