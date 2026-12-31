import { item, itemId } from './items.js'
import { bounds } from './island.js'
import { signTextEntries, signTextAt, setSignText, clearSignText } from './signText.js'
import { paintingEntries, registerPainting, clearPainting } from './paintingArt.js'

// World persistence (docs/FUTURE.md 1c). Local IndexedDB save, synced to the Durable Object when signed in.
// Only blocks that differ from the generator are stored, each with `was`; an edit replays only where the
// generator still produces `was`. A changed per-world `gen` fingerprint distrusts the saved position.
// Edits are caught at noa.world.setBlockID and replayed inside chunk generation (overlayChunk).
// Off under automation unless localStorage['world:persist'] = '1'.

const SAVE_VERSION = 1
const DB_NAME = 'world'
const STORE = 'saves'
const SLOT = 'local'
// Matches worker/world/save.js. Past this, new edits are refused rather than the sync failing.
const MAX_EDITS_PER_WORLD = 40_000
const CHUNK = 32
const LOCAL_SAVE_MS = 4_000
const SYNC_MS = 30_000

function persistenceEnabled(storage = globalThis.localStorage) {
  try {
    if (storage?.getItem('world:persist') === '0') return false
    if (!globalThis.navigator?.webdriver) return true
    return storage?.getItem('world:persist') === '1'
  } catch { return false }
}

function openDb() {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) return reject(new Error('no IndexedDB'))
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function idb(mode, fn) {
  const db = await openDb()
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode)
      const req = fn(tx.objectStore(STORE))
      tx.oncomplete = () => resolve(req?.result)
      tx.onerror = () => reject(tx.error)
      tx.onabort = () => reject(tx.error)
    })
  } finally { db.close() }
}

/** @returns {Promise<null | { save, syncedRev, dirty, owner }>} */
async function readLocal() {
  try { return (await idb('readonly', (s) => s.get(SLOT))) ?? null } catch { return null }
}
export async function writeLocal(record) {
  try { await idb('readwrite', (s) => s.put(record, SLOT)); return true } catch { return false }
}
export async function clearLocal() {
  try { await idb('readwrite', (s) => s.delete(SLOT)); return true } catch { return false }
}

/** FNV-1a, 32 bit. A fingerprint, not a security property. */
function fnv(str) {
  let h = 0x811c9dc5
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) }
  return (h >>> 0).toString(36)
}

/**
 * Two saves of the same world, made on two devices, folded into one.
 * Edits: the union, and where both changed one coordinate `preferred` wins.
 * State (position, inventory, time): whichever was saved last.
 */
function mergeSaves(preferred, other) {
  if (!other) return preferred
  if (!preferred) return other
  const worlds = {}
  for (const dim of new Set([...Object.keys(other.worlds ?? {}), ...Object.keys(preferred.worlds ?? {})])) {
    const a = preferred.worlds?.[dim]
    const b = other.worlds?.[dim]
    const byPos = new Map()
    for (const e of b?.edits ?? []) byPos.set(`${e[0]},${e[1]},${e[2]}`, e)
    for (const e of a?.edits ?? []) byPos.set(`${e[0]},${e[1]},${e[2]}`, e)
    const tiles = a?.tiles ?? b?.tiles
    worlds[dim] = { gen: a?.gen ?? b?.gen ?? '', edits: [...byPos.values()].slice(0, MAX_EDITS_PER_WORLD), ...(tiles ? { tiles } : {}) }
  }
  const newer = (preferred.updatedAt ?? 0) >= (other.updatedAt ?? 0) ? preferred : other
  return { v: SAVE_VERSION, updatedAt: Math.max(preferred.updatedAt ?? 0, other.updatedAt ?? 0),
    state: newer.state ?? null, worlds }
}

/**
 * Called by main.js before the Engine exists. Signed-in visitors also ask the server, with a timeout,
 * and take the newer save.
 *
 * @returns {Promise<null | { record, save }>}
 */
export async function loadSave(account, { timeoutMs = 2500 } = {}) {
  if (!persistenceEnabled()) return null
  let record = await readLocal()
  // A signed-in visitor ignores another visitor's local save. Guests keep theirs.
  if (record && account.state.account && record.owner && record.owner !== account.state.visitor) {
    record = null
  }
  if (account.enabled && account.state.account) {
    const remote = await Promise.race([
      account.call('/api/world', { method: 'GET' }).catch(() => null),
      new Promise((r) => setTimeout(() => r(null), timeoutMs)),
    ])
    if (remote?.ok && remote.data?.save && remote.data.rev > (record?.syncedRev ?? 0)) {
      const save = record?.dirty ? mergeSaves(record.save, remote.data.save) : remote.data.save
      record = { save, syncedRev: remote.data.rev, dirty: !!record?.dirty, owner: account.state.visitor }
      await writeLocal(record)
    }
  }
  return record?.save?.v === SAVE_VERSION ? { record, save: record.save } : null
}

/**
 * Installed right after registerBlocks, before the first chunk is requested.
 *
 * @param {object} noa
 * @param {object} deps
 * @param {Record<string, number>} deps.ids        block key -> engine id
 * @param {Function} deps.getVoxelID               the generator
 * @param {() => string} deps.currentDimension     which world getVoxelID answers for
 * @param {{record, save} | null} deps.loaded      what loadSave returned
 * @param {object} deps.account                    src/account.js
 */
export function installPersistence(noa, { ids, getVoxelID, currentDimension, loaded, account }) {
  const enabled = persistenceEnabled()
  const keyOf = new Map(Object.entries(ids).map(([k, id]) => [id, k]))
  keyOf.set(0, 'air')
  const idOf = (key) => (key === 'air' ? 0 : ids[key])

  /* dim -> Map<"x,y,z", {x,y,z,to,was}> and dim -> Map<chunkKey, Set<"x,y,z">> */
  const edits = new Map()
  const chunks = new Map()
  const gens = new Map()
  // Kept for worlds not visited this session so a resave does not blank them.
  const savedGens = new Map(Object.entries(loaded?.save?.worlds ?? {}).map(([d, w]) => [d, w.gen]))
  let record = loaded?.record ?? { save: null, syncedRev: 0, dirty: false, owner: null }
  let dirty = false
  let changedSinceSync = !!record.dirty
  let dropped = 0
  let lastSnapshot = loaded?.save?.state ?? null

  const chunkKey = (x, y, z) => `${Math.floor(x / CHUNK)},${Math.floor(y / CHUNK)},${Math.floor(z / CHUNK)}`
  const worldOf = (dim) => {
    if (!edits.has(dim)) { edits.set(dim, new Map()); chunks.set(dim, new Map()) }
    return edits.get(dim)
  }

  function put(dim, x, y, z, to, was) {
    const list = worldOf(dim)
    const pos = `${x},${y},${z}`
    const ck = chunkKey(x, y, z)
    const index = chunks.get(dim)
    if (to === was) {
      list.delete(pos)
      index.get(ck)?.delete(pos)
      return
    }
    if (!list.has(pos) && list.size >= MAX_EDITS_PER_WORLD) return
    const prev = list.get(pos)
    if (prev) { prev.to = to; return }
    list.set(pos, { x, y, z, to, was })
    if (!index.has(ck)) index.set(ck, new Set())
    index.get(ck).add(pos)
  }

  /** The terrain's fingerprint: a coarse sample of block KEYS around the surface. */
  function generationId() {
    const dim = currentDimension()
    if (gens.has(dim)) return gens.get(dim)
    let sample = dim
    try {
      const b = bounds(dim)
      for (let x = b.minX; x <= b.maxX; x += 16) {
        for (let z = b.minZ; z <= b.maxZ; z += 16) {
          for (let y = 40; y < 200; y += 8) sample += keyOf.get(getVoxelID(x, y, z, ids)) ?? '?'
        }
      }
    } catch { sample += 'unavailable' }
    const gen = `g1-${fnv(sample)}`
    gens.set(dim, gen)
    return gen
  }

  if (enabled && loaded?.save) {
    for (const [dim, w] of Object.entries(loaded.save.worlds ?? {})) {
      for (const [x, y, z, toKey, wasKey] of w.edits ?? []) {
        const to = idOf(toKey), was = idOf(wasKey)
        if (to === undefined || was === undefined) { dropped++; continue }
        put(dim, x, y, z, to, was)
      }
    }
  }

  // Checked before the first tick so a changed landscape puts you at spawn.
  const savedState = loaded?.save?.state ?? null
  const savedGen = loaded?.save?.worlds?.[savedState?.dimension ?? 'overworld']?.gen
  const positionTrusted = !!savedState?.position
    && (savedState.dimension ?? 'overworld') === 'overworld'
    && (!savedGen || savedGen === (enabled ? generationId() : savedGen))

  let recording = enabled
  if (enabled) {
    const world = noa.world
    const inner = world.setBlockID.bind(world)
    world.setBlockID = function (id, x, y, z) {
      const out = inner(id, x, y, z)
      // Keyed by island.js's dimension, not noa.worldName (which is 'default' in the overworld).
      if (recording && world.getBlockID(x, y, z) === id) {
        const dim = currentDimension()
        let was
        try { was = getVoxelID(x, y, z, ids) } catch { was = undefined }
        if (was !== undefined) {
          put(dim, x, y, z, id, was)
          dirty = true
          changedSinceSync = true
        }
      }
      return out
    }
  }

  /** Apply this chunk's edits after the generator fills `data`, checking each against `was`. */
  function overlayChunk(data, x0, y0, z0) {
    if (!enabled) return
    const dim = currentDimension()
    const index = chunks.get(dim)
    if (!index) return
    const set = index.get(chunkKey(x0, y0, z0))
    if (!set || !set.size) return
    const list = edits.get(dim)
    for (const pos of [...set]) {
      const e = list.get(pos)
      const i = e.x - x0, j = e.y - y0, k = e.z - z0
      if (i < 0 || j < 0 || k < 0 || i >= data.shape[0] || j >= data.shape[1] || k >= data.shape[2]) continue
      if (data.get(i, j, k) !== e.was) {
        // The landscape moved: drop the edit and its tile data.
        list.delete(pos)
        set.delete(pos)
        if (signTextAt(e.x, e.y, e.z) && !baselineSigns.has(pos)) clearSignText(e.x, e.y, e.z)
        if (paintingEntries().some(([k]) => k === pos)) clearPainting(e.x, e.y, e.z)
        chests?.forget([e.x, e.y, e.z])
        dropped++
        dirty = true
        changedSinceSync = true
        continue
      }
      data.set(i, j, k, e.to)
    }
  }

  let collectState = () => lastSnapshot

  // Tile data (signs, paintings, chests) lives in side tables restored separately from blocks. Only visitor
  // changes are saved: anything at an edited coordinate, rewritten build signs (diffed against the boot
  // baseline), and tombstones for removed build tiles. Dropped with their block edit.
  let chests = null
  let baselineSigns = new Map()
  let baselinePaintings = new Set()
  const savedTiles = new Map(Object.entries(loaded?.save?.worlds ?? {})
    .filter(([, w]) => w.tiles).map(([d, w]) => [d, w.tiles]))
  const posKey = (x, y, z) => `${x},${y},${z}`
  const parsePos = (k) => k.split(',').map(Number)
  const edited = (dim, k) => edits.get(dim)?.has(k) ?? false
  const stackOut = (s) => {
    if (!s) return null
    const key = item(s.id)?.key
    return key ? { key, count: s.count } : null
  }
  const stackIn = (s) => {
    if (!s) return null
    const id = itemId(s.key)
    return id === undefined || id === null ? null : { id, count: s.count }
  }

  function captureBaseline() {
    baselineSigns = new Map(signTextEntries().map(([k, e]) => [k, JSON.stringify(e)]))
    baselinePaintings = new Set(paintingEntries().map(([k]) => k))
  }

  function collectTiles(dim) {
    const signs = []
    const live = new Set()
    for (const [k, e] of signTextEntries()) {
      live.add(k)
      if (edited(dim, k) || baselineSigns.get(k) !== JSON.stringify(e)) {
        const row = [...parsePos(k), e.lines.map((l) => String(l).slice(0, 64)), e.colour ?? null]
        // Back face appended so older saves read the same.
        if (e.back) row.push(e.back.lines.map((l) => String(l).slice(0, 64)), e.back.colour ?? null)
        signs.push(row)
      }
    }
    const paintings = []
    const hungNow = new Set()
    for (const [k, e] of paintingEntries()) {
      hungNow.add(k)
      if (edited(dim, k) && !baselinePaintings.has(k)) paintings.push([...parsePos(k), e.facing, e.name])
    }
    const cleared = [
      ...[...baselineSigns.keys()].filter((k) => !live.has(k)).map((k) => ['sign', ...parsePos(k)]),
      ...[...baselinePaintings].filter((k) => !hungNow.has(k)).map((k) => ['painting', ...parsePos(k)]),
    ]
    const boxes = []
    for (const { pos, c } of chests?.all() ?? []) {
      if (!c.slots.some(Boolean)) continue
      boxes.push([...parsePos(pos), c.slots.map(stackOut)])
    }
    return { signs, paintings, chests: boxes, cleared }
  }

  function restoreTiles(dim) {
    const t = savedTiles.get(dim)
    if (!t) return 0
    let n = 0
    for (const [kind, x, y, z] of t.cleared ?? []) {
      if (kind === 'sign') clearSignText(x, y, z)
      else if (kind === 'painting') clearPainting(x, y, z)
    }
    for (const [x, y, z, lines, colour, backLines, backColour] of t.signs ?? []) {
      const k = posKey(x, y, z)
      if (!edited(dim, k) && !signTextAt(x, y, z)) continue
      setSignText(x, y, z, lines, colour ? { colour } : {})
      if (backLines) setSignText(x, y, z, backLines, { side: 'back', ...(backColour ? { colour: backColour } : {}) })
      n++
    }
    for (const [x, y, z, facing, name] of t.paintings ?? []) {
      if (!edited(dim, posKey(x, y, z))) continue
      try { registerPainting(x, y, z, facing, name); n++ } catch { /* that art no longer exists */ }
    }
    for (const [x, y, z, slots] of t.chests ?? []) {
      if (!chests) break
      if (!edited(dim, posKey(x, y, z)) && !String(keyOf.get(getVoxelID(x, y, z, ids)) ?? '').startsWith('chest')) continue
      const c = chests.at([x, y, z])
      c.slots = Array.from({ length: c.slots.length }, (_, i) => stackIn(slots?.[i] ?? null))
      n++
    }
    return n
  }

  function buildSave() {
    const worlds = {}
    for (const [dim, list] of edits) {
      const out = []
      for (const e of list.values()) {
        const to = keyOf.get(e.to), was = keyOf.get(e.was)
        if (to && was) out.push([e.x, e.y, e.z, to, was])
      }
      worlds[dim] = { gen: gens.get(dim) ?? (dim === currentDimension() ? generationId() : savedGens.get(dim) ?? ''), edits: out }
    }
    if (!worlds.overworld) worlds.overworld = { gen: currentDimension() === 'overworld' ? generationId() : '', edits: [] }
    const here = currentDimension()
    if (!worlds[here]) worlds[here] = { gen: generationId(), edits: [] }
    for (const dim of Object.keys(worlds)) {
      const tiles = dim === here ? collectTiles(dim) : savedTiles.get(dim)
      if (tiles) worlds[dim].tiles = tiles
    }
    lastSnapshot = collectState() ?? lastSnapshot
    return { v: SAVE_VERSION, updatedAt: Date.now(), state: lastSnapshot, worlds }
  }

  // Skip the 4 s save when nothing changed: edits and inventory raise `dirty`, the rest is compared as a
  // string without the clock. pagehide still flushes the time of day.
  let lastPrint = null
  const fingerprint = () => {
    const st = collectState()
    return JSON.stringify([currentDimension(), st && { ...st, time: 0 }, collectTiles(currentDimension())])
  }

  let saving = null
  /** @param {{ ifChanged?: boolean }} [opts] the timer passes ifChanged; every other caller writes. */
  async function saveLocal({ ifChanged = false } = {}) {
    if (!enabled || !recording) return false
    if (saving) return saving
    let print = null
    if (ifChanged && !dirty) {
      print = fingerprint()
      if (print === lastPrint) return false
    }
    saving = (async () => {
      lastPrint = print ?? fingerprint()
      record = { save: buildSave(), syncedRev: record.syncedRev ?? 0, dirty: changedSinceSync || dirty,
        owner: account?.state.visitor ?? record.owner ?? null }
      changedSinceSync = record.dirty
      dirty = false
      const ok = await writeLocal(record)
      if (!ok) lastPrint = null
      return ok
    })()
    try { return await saving } finally { saving = null }
  }

  /** Push to the server, merging on a conflict. Single-flight so concurrent syncs share one baseRev. */
  let syncing = null
  function sync(opts) {
    // A pagehide keepalive push cannot wait; the server accepts a replayed PUT.
    if (opts?.keepalive) return syncOnce(opts)
    if (syncing) return syncing
    syncing = syncOnce(opts).finally(() => { syncing = null })
    return syncing
  }
  async function syncOnce({ keepalive = false } = {}) {
    if (!enabled || !recording || !account?.enabled || !account.state.account) return { ok: false, skipped: true }
    if (!changedSinceSync && record.syncedRev) return { ok: true, skipped: true }
    const save = buildSave()
    const send = (baseRev, s) => account.call('/api/world', { method: 'PUT', body: { baseRev, save: s }, keepalive })
    try {
      let res = await send(record.syncedRev ?? 0, save)
      let final = save
      if (res.status === 409 && res.data) {
        final = mergeSaves(save, res.data.save)
        res = await send(res.data.rev, final)
      }
      if (!res.ok) return { ok: false, status: res.status }
      changedSinceSync = false
      record = { save: final, syncedRev: res.data.rev, dirty: false, owner: account.state.visitor }
      await writeLocal(record)
      return { ok: true, rev: res.data.rev }
    } catch (e) {
      return { ok: false, error: e?.message }
    }
  }

  /**
   * @param {object} game
   * @returns {{ restored: boolean }}
   */
  function attach({ inventory, sky, authority, dimensions, teleport, spawn, playerEntity, camera, placeOverride = null }) {
    chests = inventory.chests ?? null
    captureBaseline()
    if (enabled) restoreTiles(currentDimension())
    collectState = () => {
      const pos = noa.ents.getPosition(playerEntity())
      // e.g. the climb restores your checkpoint (src/climbRun.js).
      const over = placeOverride?.() ?? null
      const stack = (s) => {
        if (!s) return null
        const key = item(s.id)?.key
        return key ? { key, count: s.count } : null
      }
      return {
        dimension: currentDimension(),
        position: (over?.position ?? pos).map((v) => Math.round(v * 100) / 100),
        heading: over?.heading ?? camera.heading, pitch: over ? 0 : camera.pitch,
        gamemode: authority.gamemode,
        time: sky.getTime(),
        inventory: {
          slots: inventory.slots.map(stack), armor: inventory.armor.map(stack),
          offhand: inventory.offhand.map(stack), selected: inventory.selected,
        },
      }
    }

    let restored = false
    const st = enabled ? savedState : null
    if (st) {
      restored = true
      const unstack = (s) => {
        if (!s) return null
        const id = itemId(s.key)
        return id === undefined || id === null ? null : { id, count: s.count }
      }
      const inv = st.inventory
      if (inv) {
        inv.slots?.forEach((s, i) => { if (i < inventory.slots.length) inventory.slots[i] = unstack(s) })
        inv.armor?.forEach((s, i) => { if (i < inventory.armor.length) inventory.armor[i] = unstack(s) })
        inv.offhand?.forEach((s, i) => { if (i < inventory.offhand.length) inventory.offhand[i] = unstack(s) })
        if (Number.isInteger(inv.selected)) inventory.selected = inv.selected
        inventory.emitChange()
      }
      if (typeof st.time === 'number') sky.setTime(st.time)
      if (typeof st.heading === 'number') camera.heading = st.heading
      if (typeof st.pitch === 'number') camera.pitch = st.pitch
      // Only an operator gets a granted mode back.
      if (st.gamemode && st.gamemode !== authority.gamemode && authority.isOperator()) {
        authority.requestGamemode(st.gamemode)
      }
      if (st.dimension && st.dimension !== 'overworld' && dimensions?.enter) {
        dimensions.enter(st.dimension).then((r) => {
          if (r?.ok) restoreTiles(st.dimension)
          if (r?.ok && st.position && savedGen === generationId()) teleport(...st.position)
        })
      } else if (!positionTrusted) {
        teleport(...spawn)
      }
    }

    inventory.onChange?.(() => { dirty = true; changedSinceSync = true })
    if (enabled) {
      setInterval(() => { saveLocal({ ifChanged: true }) }, LOCAL_SAVE_MS)
      setInterval(() => { sync() }, SYNC_MS)
      const flush = () => { saveLocal(); sync({ keepalive: true }) }
      document.addEventListener('visibilitychange', () => { if (document.hidden) flush() })
      addEventListener('pagehide', flush)
    }
    return { restored }
  }

  return {
    enabled,
    overlayChunk,
    attach,
    saveLocal,
    sync,
    buildSave,
    generationId,
    get positionTrusted() { return positionTrusted },
    get dropped() { return dropped },
    editCount(dim = currentDimension()) { return edits.get(dim)?.size ?? 0 },
    tiles: () => collectTiles(currentDimension()),
    /** Stop recording and saving, so a pagehide after sign-out does not rewrite the wiped save. */
    pause() { recording = false },
    resume() { recording = enabled },
    get record() { return record },
  }
}

export function savedStart(loaded, fallback) {
  const st = loaded?.save?.state
  if (!persistenceEnabled() || !st?.position || (st.dimension ?? 'overworld') !== 'overworld') return fallback
  return st.position
}
