// Chest contents by position, like furnace.js. A double chest is a view over two 27-slot records
// (vanilla CompoundContainer). ChestBlock makes the RIGHT-type chest first, which is blocks.js's 'pos'
// side, so 'pos' is slots 0-26.
export const CHEST_SIZE = 27

const keyOf = (pos) => pos.join(',')

export function createChests() {
  const byPos = new Map()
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

// A Proxy for the double chest so inventory.js writes land in the right half's record.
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

// Spill a broken chest's own 27 and forget them (dropped on break, gone on /setblock).
export function installChestDrops(chests, authority, pop, isChest) {
  return authority.onBlockDestroyed(({ id, position, cause }) => {
    if (!isChest(id)) return
    const c = chests.peek(position)
    if (!c) return
    if (cause === 'break') for (const s of c.slots) if (s) pop(s.id, s.count, position)
    chests.forget(position)
  })
}
