/*
 * CHEST CONTENTS, keyed by position, the furnace.js model again.
 *
 * A voxel is an integer, so the 27 stacks a chest holds live in this side
 * table the way a furnace's three do (furnace.js has the long note on why
 * this stands in for a block entity). Each chest block owns its own 27; a
 * double chest is a VIEW over two of them, never a 54-slot record, which is
 * vanilla's CompoundContainer and the reason breaking one half of a large
 * chest spills only that half.
 *
 * Which half is on top: ChestBlock's combiner makes the RIGHT-type chest the
 * FIRST container. A RIGHT chest's partner is at facing.getCounterClockWise(),
 * and that is the side blocks.js calls 'pos' (CHEST_SIDE is exactly the
 * counter-clockwise direction for each facing), so the 'pos' half is slots
 * 0-26 and the 'neg' half 27-53.
 */
export const CHEST_SIZE = 27

const keyOf = (pos) => pos.join(',')

export function createChests() {
  const byPos = new Map()
  /** The 27 stacks at this position, created on first use. */
  const at = (pos) => {
    const k = keyOf(pos)
    let c = byPos.get(k)
    if (!c) { c = { slots: new Array(CHEST_SIZE).fill(null) }; byPos.set(k, c) }
    return c
  }
  return {
    at,
    peek: (pos) => byPos.get(keyOf(pos)) ?? null,
    forget: (pos) => byPos.delete(keyOf(pos)),
    all: () => [...byPos.entries()].map(([pos, c]) => ({ pos, c })),
    clear: () => byPos.clear(),
  }
}

/**
 * What the chest screen addresses: one array-like of 27 or 54.
 *
 * A Proxy for the double chest rather than a copied 54-array, because the
 * inventory's click code writes `container(area)[index] = stack` and the write
 * has to land in the right half's own record. Road not taken: teaching every
 * slot accessor in inventory.js about two-part containers.
 */
export function chestView(first, second = null) {
  if (!second) return { size: CHEST_SIZE, slots: first.slots, parts: [first] }
  const pick = (i) => (i < CHEST_SIZE ? [first.slots, i] : [second.slots, i - CHEST_SIZE])
  const slots = new Proxy([], {
    get(_t, p) {
      if (p === 'length') return CHEST_SIZE * 2
      const i = typeof p === 'string' && /^\d+$/.test(p) ? Number(p) : -1
      if (i >= 0) { const [a, j] = pick(i); return a[j] }
      if (p === Symbol.iterator) return function* () { for (let k = 0; k < CHEST_SIZE * 2; k++) { const [a, j] = pick(k); yield a[j] } }
      return undefined
    },
    set(_t, p, v) {
      const i = /^\d+$/.test(String(p)) ? Number(p) : -1
      if (i < 0 || i >= CHEST_SIZE * 2) return false
      const [a, j] = pick(i); a[j] = v
      return true
    },
  })
  return { size: CHEST_SIZE * 2, slots, parts: [first, second] }
}

/**
 * Spill a broken chest's own 27 and forget them; the furnace rule (see
 * installFurnaceDrops): dropped on a break, gone on /setblock, forgotten both
 * ways so a chest placed later at the same spot starts empty.
 */
export function installChestDrops(chests, authority, pop, isChest) {
  return authority.onBlockDestroyed(({ id, position, cause }) => {
    if (!isChest(id)) return
    const c = chests.peek(position)
    if (!c) return
    if (cause === 'break') for (const s of c.slots) if (s) pop(s.id, s.count, position)
    chests.forget(position)
  })
}
