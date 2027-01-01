// Server gate on the src/persistence.js save format. Blocks stored by key, never engine id.
// Strict about shape, generous about content: unknown keys are stored and skipped by the client.

const SAVE_VERSION = 1
export const MAX_SAVE_BYTES = 1_500_000
const MAX_EDITS_PER_WORLD = 40_000
const KEY_SHAPE = /^[a-z0-9_:]{1,48}$/
/* typeof first: RegExp.test coerces, so a numeric id 7 would pass as "7". */
const KEY = { test: (s) => typeof s === 'string' && KEY_SHAPE.test(s) }
const DIM = /^[a-z0-9_-]{1,32}$/
const COORD = 30_000_000

const isInt = (n) => Number.isInteger(n) && Math.abs(n) <= COORD
const isNum = (n) => typeof n === 'number' && Number.isFinite(n)

function validStack(s) {
  return s === null || (s && typeof s === 'object' && KEY.test(s.key)
    && Number.isInteger(s.count) && s.count > 0 && s.count <= 64)
}

function validInventory(inv) {
  if (!inv || typeof inv !== 'object') return false
  const arr = (a, n) => Array.isArray(a) && a.length <= n && a.every(validStack)
  return arr(inv.slots, 36) && arr(inv.armor ?? [], 4) && arr(inv.offhand ?? [], 1)
    && (inv.selected === undefined || (Number.isInteger(inv.selected) && inv.selected >= 0 && inv.selected < 9))
}

// Tile data per world (src/persistence.js "Tile data"); furnaces are legacy (docs/CUT-FEATURES.md). Bounded so a save cannot
// smuggle a novel in as sign text.
const MAX_TILES = 2_000
const xyz = (t) => isInt(t[0]) && isInt(t[1]) && isInt(t[2])
const NAME = /^[A-Za-z0-9_ :-]{1,48}$/
function invalidTiles(t) {
  if (typeof t !== 'object') return 'bad tiles'
  const list = (a) => a === undefined || (Array.isArray(a) && a.length <= MAX_TILES)
  if (!list(t.signs) || !list(t.paintings) || !list(t.furnaces) || !list(t.cleared)) return 'too many tiles'
  const lines = (a) => Array.isArray(a) && a.length <= 4 && a.every((l) => typeof l === 'string' && l.length <= 64)
  const colour = (c) => c == null || typeof c === 'number' || (typeof c === 'string' && c.length <= 16)
  for (const s of t.signs ?? []) {
    if (!Array.isArray(s) || s.length > 7 || !xyz(s) || !lines(s[3]) || !colour(s[4])) return 'bad sign'
    if (s.length > 5 && (!lines(s[5]) || !colour(s[6]))) return 'bad sign'
  }
  for (const p of t.paintings ?? []) {
    if (!Array.isArray(p) || !xyz(p) || !/^(north|south|east|west)$/.test(p[3]) || !NAME.test(p[4])) return 'bad painting'
  }
  for (const f of t.furnaces ?? []) {
    if (!Array.isArray(f) || !xyz(f) || !/^[a-z_]{1,24}$/.test(f[3]) || !Array.isArray(f[4]) || f[4].length > 3
      || !f[4].every(validStack) || ![f[5], f[6], f[7], f[8]].every((n) => isNum(n) && n >= 0 && n < 1e6)) return 'bad furnace'
  }
  for (const c of t.cleared ?? []) {
    if (!Array.isArray(c) || !/^(sign|painting)$/.test(c[0]) || !xyz(c.slice(1))) return 'bad cleared tile'
  }
  return null
}

/** @returns {string|null} the reason it is refused, or null if it is fine */
export function invalidSave(save) {
  if (!save || typeof save !== 'object') return 'not an object'
  if (save.v !== SAVE_VERSION) return 'unknown save version'
  if (!isNum(save.updatedAt)) return 'updatedAt missing'
  const st = save.state
  if (st != null) {
    if (typeof st !== 'object') return 'bad state'
    if (st.position != null && !(Array.isArray(st.position) && st.position.length === 3
      && st.position.every(isNum))) return 'bad position'
    if (st.dimension != null && !DIM.test(st.dimension)) return 'bad dimension'
    if (st.gamemode != null && !/^[a-z]{1,16}$/.test(st.gamemode)) return 'bad gamemode'
    if (st.time != null && !isNum(st.time)) return 'bad time'
    if (st.inventory != null && !validInventory(st.inventory)) return 'bad inventory'
  }
  if (!save.worlds || typeof save.worlds !== 'object') return 'worlds missing'
  const dims = Object.keys(save.worlds)
  if (dims.length > 8) return 'too many worlds'
  for (const dim of dims) {
    if (!DIM.test(dim)) return 'bad world name'
    const w = save.worlds[dim]
    if (!w || typeof w.gen !== 'string' || w.gen.length > 64) return 'bad generation id'
    if (!Array.isArray(w.edits) || w.edits.length > MAX_EDITS_PER_WORLD) return 'bad edits'
    for (const e of w.edits) {
      if (!Array.isArray(e) || e.length !== 5 || !isInt(e[0]) || !isInt(e[1]) || !isInt(e[2])
        || !KEY.test(e[3]) || !KEY.test(e[4])) return 'bad edit'
    }
    if (w.tiles != null) {
      const why = invalidTiles(w.tiles)
      if (why) return why
    }
  }
  return null
}
