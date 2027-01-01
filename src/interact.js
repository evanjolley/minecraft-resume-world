import { BLOCK_BY_ID } from './blocks.js'
import { itemPlaces, miningSeconds } from './items.js'
import { createEmitter } from './emitter.js'

// Hold-to-break mining. Progress resets when the target block changes, so progress cannot be banked.
// Every break and place is a request to authority.js; capability checks here are UI only.

// Vanilla creative breaks instantly but rate-limits to one block per 5 ticks.
const CREATIVE_BREAK_INTERVAL_MS = 250

export function installInteraction(noa, inv, fx, authority) {
  const swing = fx.swing
  let breaking = null // { x, y, z, id, elapsed, total }
  let creativeCooldown = 0

  // Cleared before awaiting: the grant resolves a microtask late and the tick loop would start a second break.
  let pending = false

  // inputLock detaches movement but game-inputs still tracks `fire`, so mining must check it.
  const busy = () => fx.inputLock.locked

  const blockBreak = createEmitter() // { id, position }
  const blockPlace = createEmitter() // { id, position }
  const breakProgress = createEmitter() // { id, position, frac, dt }

  // `dt` rides along so subscribers can rate-limit themselves.
  const showProgress = (frac, pos, id = 0, dt = 0) => {
    fx.crack.update(frac, pos)
    breakProgress.emit({ id, position: pos ?? null, frac, dt })
  }

  const sameBlock = (a, pos) => a && a.x === pos[0] && a.y === pos[1] && a.z === pos[2]

  // Vanilla swings on every left click, target or not.
  noa.inputs.down.on('fire', () => { if (!busy()) swing.trigger() })

  // Follow-up effects live in the `ok` branch so a refused request leaves no trace.
  const breakBlock = async (id, position) => {
    pending = true
    try {
      const res = await authority.requestBlockChange({ id: 0, position, cause: 'break' })
      if (!res.ok) return
      // Drops spawn from requestBlockChange (itemEntity.js). Emitted after the change, so the payload carries the id.
      blockBreak.emit({ id, position })
    } finally {
      pending = false
    }
  }

  const breakable = (def) => def && def.hardness !== Infinity

  noa.on('tick', (dt) => {
    swing.update(dt / 1000)
    creativeCooldown = Math.max(0, creativeCooldown - dt)
    if (busy()) { breaking = null; showProgress(0); return }

    if (noa.inputs.state.fire) swing.triggerIfIdle()

    const held = noa.inputs.state.fire
    // AI Evan under the crosshair takes the click, not the block behind him (src/evanPunch.js).
    const target = fx.entityTargeted?.() ? null : noa.targetedBlock
    const caps = authority.caps()

    if (!held || !target || !caps.mayBreak) {
      if (breaking) { breaking = null; showProgress(0) }
      return
    }

    const pos = target.position

    // Creative skips the timer; hardness zero would divide by zero.
    if (caps.instantBreak) {
      if (creativeCooldown > 0 || pending) return
      const id = noa.getBlock(pos[0], pos[1], pos[2])
      if (!breakable(BLOCK_BY_ID.get(id))) return
      creativeCooldown = CREATIVE_BREAK_INTERVAL_MS
      breakBlock(id, [pos[0], pos[1], pos[2]])
      return
    }

    if (!sameBlock(breaking, pos)) {
      const id = noa.getBlock(pos[0], pos[1], pos[2])
      const def = BLOCK_BY_ID.get(id)
      if (!breakable(def)) {
        // Unbreakable: publish frac 0 so hit sounds continue and the crack overlay stays hidden.
        breaking = null
        showProgress(0, pos, id, dt / 1000)
        return
      }
      // Tool read once at break start, unlike vanilla, which keeps the timer monotonic.
      const held = inv.selectedStack()
      const total = miningSeconds(id, held ? held.id : 0)
      breaking = { x: pos[0], y: pos[1], z: pos[2], id, elapsed: 0, total }
    }

    breaking.elapsed += dt / 1000
    const frac = Math.min(1, breaking.elapsed / breaking.total)
    showProgress(frac, pos, breaking.id, dt / 1000)

    if (frac >= 1) {
      const { id, x, y, z } = breaking
      breaking = null
      showProgress(0)
      breakBlock(id, [x, y, z])
    }
  })

  noa.inputs.down.on('alt-fire', async () => {
    if (busy()) return
    const target = noa.targetedBlock
    if (!target) return

    // Using a block is checked first: it is not building, works empty-handed, and sneaking suppresses it.
    const [ux, uy, uz] = target.position
    if (!noa.inputs.state.sneak &&
        fx.useBlock?.(noa.getBlock(ux, uy, uz), target.position)) return

    const caps = authority.caps()
    if (!caps.mayBuild) return
    const stack = inv.selectedStack()
    if (!stack) return

    const [x, y, z] = target.adjacent

    // authority.js refuses placements inside any body, including the player.

    const id = itemPlaces(stack.id)
    if (!id) return
    const res = await authority.requestBlockChange({ id, position: [x, y, z], cause: 'place' })
    if (!res.ok) return
    if (!caps.infiniteResources) inv.consumeSelected()
    swing.trigger()
    blockPlace.emit({ id, position: [x, y, z] })
  })

  return {
    onBlockBreak: blockBreak.on,
    onBlockPlace: blockPlace.on,
    /**
     * Per-frame mining progress. `position` is null when nothing is being broken.
     * @param fn ({ id, position, frac, dt }) => void
     */
    onBreakProgress: breakProgress.on,
  }
}

// Number row and scroll wheel select the hotbar, as in Minecraft.
export function installHotbarControls(noa, inv, inputLock) {
  const busy = () => inputLock.locked

  document.addEventListener('keydown', (e) => {
    if (busy()) return
    const n = Number(e.key)
    if (Number.isInteger(n) && n >= 1 && n <= 9) inv.select(n - 1)
  })

  noa.on('tick', () => {
    // Chat scrolls its backlog while open.
    if (busy()) return
    const scroll = noa.inputs.pointerState.scrolly
    if (scroll !== 0) inv.select(inv.selected + (scroll > 0 ? 1 : -1))
  })

}
