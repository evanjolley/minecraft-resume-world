#!/usr/bin/env node
// @ts-check
// Room audit: builds a POI or the hub in Node and checks each room is walkable from spawn, furnished and lit.
//   node scripts/room-audit.mjs [all|hub|<poi id>...] [--root <repo>] [--out <dir>]
// Report coordinates are plot-local.
import { pathToFileURL } from 'node:url'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

/** @typedef {{ kind: 'open' | 'door' | 'water' | 'climb' } | { kind: 'block', lo: number, hi: number }} Body */
/** @typedef {Body & { fill: boolean, wall: boolean, roof: boolean, opaque: boolean, emit: number, decor: boolean }} Cell */
/** @typedef {{ x: number, y: number, z: number }} P */
/** @typedef {{ id: string, layer: number, bounds: { min: P, max: P }, area: number, reachable: boolean, swimOnly: boolean,
 *   decor: number, density: number, darkPct: number, near: string, door: P | null,
 *   issues: Array<'unreachable' | 'empty' | 'dark'> }} Room */
/** @typedef {{ bounds: { min: P, max: P }, area: number, height: number }} Sealed */
/** @typedef {{ id: string, root: string, counts: Record<'rooms' | 'unreachable' | 'empty' | 'dark' | 'sealed', number>,
 *   rooms: Room[], sealed: Sealed[] }} Report */

export const LIMITS = { minArea: 6, density: 0.1, lit: 8, darkPct: 20, jump: 1.25, drop: 3, head: 1.8, ceiling: 24, walled: 0.75 }
const DECOR_SHAPE = /^(slab_bottom|stairs_\w+_bottom|carpet|sign|hanging_sign|banner|painting|bed_|chest_|lantern|torch|pressure_plate|cross_|trapdoor)/
const DECOR_KEY = new Set(['crafting_table', 'furnace', 'blast_furnace', 'smoker', 'bookshelf', 'chiseled_bookshelf', 'barrel',
  'loom', 'cartography_table', 'fletching_table', 'smithing_table', 'jukebox', 'note_block', 'beehive', 'pumpkin',
  'carved_pumpkin', 'jack_o_lantern', 'melon', 'hay_block', 'redstone_lamp'])
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]]

/** @param {(p: string) => Promise<any>} src */
async function cellTable(src) {
  const { BLOCK_TYPES } = await src('blocks.js')
  const { EMISSION } = await src('blockLight.js')
  const { COLLISION_BOXES, SHAPE_BOXES, PASS_THROUGH_SHAPES } = await src('blockMeshes.js')
  /** @type {Map<string, Cell>} */
  const table = new Map([['air', { kind: 'open', fill: false, wall: false, roof: false, opaque: false, emit: 0, decor: false }]])
  for (const def of BLOCK_TYPES) {
    const shape = def.shape ?? ''
    const base = (def.baseKey ?? def.key).replace(/_(north|south|east|west|up|down|x|y|z)$/, '')
    const boxes = PASS_THROUGH_SHAPES.has(shape) ? [] : (COLLISION_BOXES[shape] ?? SHAPE_BOXES[shape] ?? [])
    /** @type {Body} */
    const body = def.fluid ? (def.key.startsWith('lava') ? { kind: 'block', lo: 0, hi: 2 } : { kind: 'water' })
      : def.climbable ? { kind: 'climb' }
      : /^(door|fence_gate|trapdoor)/.test(shape) ? { kind: 'door' }
      : !shape ? { kind: 'block', lo: 0, hi: 1 }
      : boxes.length ? { kind: 'block', lo: Math.min(...boxes.map((/** @type {number[]} */ b) => b[1])), hi: Math.max(...boxes.map((/** @type {number[]} */ b) => b[4])) }
      : { kind: 'open' }
    const leaf = /_leaves$/.test(base)
    const tall = body.kind === 'block' && body.lo <= 0 && body.hi >= 1
    table.set(def.key, { ...body, fill: !shape && body.kind === 'block', wall: tall && !leaf, roof: body.kind === 'block' && !leaf,
      opaque: !shape && !def.alpha && !def.fluid && !def.invisible,
      emit: EMISSION[def.key] ?? EMISSION[base] ?? (def.key.startsWith('lava') ? 15 : 0),
      decor: DECOR_SHAPE.test(shape) || DECOR_KEY.has(base) })
  }
  return table
}

/** @param {(p: string) => Promise<any>} src @param {string} id */
async function generate(src, id) {
  const { POIS, HUB, POI_GROUND_Y } = await src('poi.js')
  if (id === 'hub') {
    const { hubPatch } = await src('builds/hub.js')
    return { world: hubPatch(), off: { x: HUB.originX, y: POI_GROUND_Y, z: HUB.originZ }, area: { x0: 0, z0: 0, x1: HUB.sizeX - 1, z1: HUB.sizeZ - 1 },
      spawn: { x: HUB.spawnX, y: 0, z: HUB.spawnZ }, places: {}, links: [] }
  }
  const poi = POIS.find((/** @type {{ id: string }} */ p) => p.id === id)
  if (!poi) throw new Error(`no POI ${id}`)
  const { poiPatch } = await src('builds/poiWorld.js')
  const { poiGeometry } = await src('poi.js')
  const mod = await src(`builds/poi/${id}.js`)
  const { plot } = poiGeometry(poi)
  const meta = mod.meta ?? {}
  return { world: poiPatch(poi, mod), off: { x: plot.x0, y: POI_GROUND_Y, z: plot.z0 },
    area: plot,
    spawn: { x: poi.spawn.x, y: Math.floor(meta.spawn?.y ?? 0), z: poi.spawn.z }, places: meta.places ?? {}, links: meta.links ?? [] }
}

/**
 * @param {string} id   a POI id or 'hub'
 * @param {{ root?: string }} [opts]
 * @returns {Promise<Report>}
 */
export async function audit(id, { root = process.cwd() } = {}) {
  const src = (/** @type {string} */ p) => import(pathToFileURL(join(resolve(root), 'src', p)).href)
  const table = await cellTable(src)
  const g = await generate(src, id)
  const { width: W, depth: D, yMin, yTop, palette, cols } = g.world
  const H = yTop - yMin + 1, N = W * D * H
  const pal = palette.map((/** @type {string} */ k) => table.get(k) ?? table.get('air'))
  const EDGE = /** @type {Cell} */ ({ kind: 'block', lo: 0, hi: 2, fill: true, wall: true, roof: true, opaque: true, emit: 0, decor: false })
  const SKY = /** @type {Cell} */ (table.get('air'))
  /** @param {number} x @param {number} y @param {number} z @returns {Cell} */
  const at = (x, y, z) => x < 0 || z < 0 || x >= W || z >= D || y < yMin ? EDGE : y > yTop ? SKY : pal[cols[z * W + x][y - yMin]]
  /** @param {number} x @param {number} y @param {number} z */
  const ix = (x, y, z) => ((y - yMin) * D + z) * W + x
  /** @param {number} x @param {number} y @param {number} z */
  const local = (x, y, z) => ({ x: x - g.off.x, y: y - g.off.y, z: z - g.off.z })

  /** @param {number} x @param {number} z @param {number} lo @param {number} hi */
  const clear = (x, z, lo, hi) => {
    for (let y = Math.floor(lo) - 1; y <= Math.floor(hi); y++) {
      const c = at(x, y, z)
      if (c.kind === 'block' && y + c.hi > lo + 1e-3 && y + c.lo < hi - 1e-3) return false
    }
    return true
  }
  /** @param {number} x @param {number} y @param {number} z */
  const feet = (x, y, z) => {
    const c = at(x, y, z), b = at(x, y - 1, z)
    const f = c.kind === 'water' || c.kind === 'climb' ? y
      : Math.max(c.kind === 'block' && c.lo <= 0 ? y + c.hi : -1e9, b.kind === 'block' ? y - 1 + b.hi : -1e9)
    return f >= y && f < y + 1 && clear(x, z, f, f + LIMITS.head) ? f : NaN
  }
  /** @param {number} x @param {number} y @param {number} z */
  const landing = (x, y, z) => { for (let ny = y + 2; ny >= y - 4; ny--) if (!Number.isNaN(feet(x, ny, z))) return ny; return NaN }
  const links = g.links.map((/** @type {any} */ l) => ({ min: l.from.min, max: l.from.max, to: l.to }))

  /** @param {boolean} swim */
  const walk = (swim) => {
    const seen = new Uint8Array(N)
    const s = { x: g.spawn.x + g.off.x, z: g.spawn.z + g.off.z }
    const sy = landing(s.x, g.spawn.y + g.off.y + 1, s.z)
    if (Number.isNaN(sy)) return seen
    const q = [[s.x, sy, s.z]]
    seen[ix(s.x, sy, s.z)] = 1
    /** @param {number} x @param {number} y @param {number} z */
    const push = (x, y, z) => {
      const i = ix(x, y, z)
      if (seen[i] || (!swim && at(x, y, z).kind === 'water')) return
      seen[i] = 1; q.push([x, y, z])
    }
    for (let h = 0; h < q.length; h++) {
      const [x, y, z] = q[h], fa = feet(x, y, z), c = at(x, y, z)
      for (const [dx, dz] of DIRS) {
        const bx = x + dx, bz = z + dz
        for (let ny = y + 2; ny >= y - 4; ny--) {
          const fb = feet(bx, ny, bz)
          if (Number.isNaN(fb) || fb - fa > LIMITS.jump) continue
          const top = Math.max(fa, fb) + LIMITS.head
          if (fa - fb <= LIMITS.drop && clear(x, z, fa, top) && clear(bx, bz, fb, top)) push(bx, ny, bz)
          break
        }
      }
      if (c.kind === 'water' || c.kind === 'climb') for (const ny of [y + 1, y - 1]) if (!Number.isNaN(feet(x, ny, z))) push(x, ny, z)
      for (const l of links) {
        const p = local(x, y, z)
        const inside = [0, 1, 2].every(k => [p.x, p.y, p.z][k] >= l.min[k] && [p.x, p.y, p.z][k] <= l.max[k])
        const tx = Math.floor(l.to.x) + g.off.x, tz = Math.floor(l.to.z) + g.off.z
        const ty = inside ? landing(tx, Math.floor(l.to.y) + g.off.y, tz) : NaN
        if (!Number.isNaN(ty)) push(tx, ty, tz)
      }
    }
    return seen
  }
  const reachedAll = walk(true), reachedDry = walk(false)

  const light = new Uint8Array(N)
  /** @type {number[]} */
  const lq = []
  for (let z = 0; z < D; z++) for (let x = 0; x < W; x++) {
    const col = cols[z * W + x]
    for (let k = 0; k < H; k++) { const e = pal[col[k]].emit; if (e) { const i = (k * D + z) * W + x; light[i] = e; lq.push(i) } }
  }
  for (let h = 0; h < lq.length; h++) {
    const i = lq[h], L = light[i] - 1, x = i % W, z = Math.floor(i / W) % D, y = Math.floor(i / (W * D)) + yMin
    if (L <= 0) continue
    for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
      const nx = x + dx, ny = y + dy, nz = z + dz
      if (nx < 0 || nz < 0 || nx >= W || nz >= D || ny < yMin || ny > yTop || at(nx, ny, nz).opaque) continue
      const j = ix(nx, ny, nz)
      if (light[j] < L) { light[j] = L; lq.push(j) }
    }
  }

  const { x0, z0, x1, z1 } = g.area
  /** @param {number} x @param {number} y @param {number} z */
  const roofed = (x, y, z) => { for (let yy = y + 2; yy <= y + LIMITS.ceiling; yy++) if (at(x, yy, z).roof) return true; return false }
  const solid = (/** @type {Cell} */ c) => c.fill && !c.decor
  /** @param {number} x @param {number} y @param {number} z */
  const shut = (x, y, z) => [y, y + 1].some(yy => !at(x, yy, z).decor && (at(x, yy, z).wall || at(x, yy, z).kind === 'door'))
  /** @param {number} x @param {number} y @param {number} z */
  const doorway = (x, y, z) => (shut(x - 1, y, z) && shut(x + 1, y, z)) || (shut(x, y, z - 1) && shut(x, y, z + 1))
  /** @param {number} x @param {number} y @param {number} z */
  const covered = (x, y, z) => {
    const c = at(x, y, z), b = at(x, y - 1, z)
    return !solid(c) && (c.kind !== 'door' || c.decor) && c.kind !== 'water' && !solid(at(x, y + 1, z)) && b.kind === 'block' && b.hi >= 1
      && roofed(x, y, z) && !doorway(x, y, z)
  }
  const placeNames = Object.entries(g.places)
  /** @type {Room[]} */
  const rooms = []
  const taken = new Uint8Array(N)
  for (let y = yMin + 1; y < yTop; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
    if (taken[ix(x, y, z)] || !covered(x, y, z)) continue
    const cells = [[x, z]]
    taken[ix(x, y, z)] = 1
    for (let h = 0; h < cells.length; h++) for (const [dx, dz] of DIRS) {
      const nx = cells[h][0] + dx, nz = cells[h][1] + dz
      if (nx < x0 || nz < z0 || nx > x1 || nz > z1 || taken[ix(nx, y, nz)] || !covered(nx, y, nz)) continue
      taken[ix(nx, y, nz)] = 1; cells.push([nx, nz])
    }
    const edges = cells.flatMap(([cx, cz]) => DIRS.map(([dx, dz]) => [cx + dx, cz + dz]))
      .filter(([nx, nz]) => nx < x0 || nz < z0 || nx > x1 || nz > z1 || !taken[ix(nx, y, nz)] || !covered(nx, y, nz))
    if (cells.length < LIMITS.minArea || edges.filter(([nx, nz]) => shut(nx, y, nz)).length < LIMITS.walled * edges.length) continue
    let decor = 0, dark = 0, floor = 0, reach = false, dry = false
    for (const [cx, cz] of cells) {
      for (let yy = y; yy <= y + 5; yy++) { const k = at(cx, yy, cz); decor += k.decor ? 1 : 0; if (k.fill && !k.decor) break }
      const i = ix(cx, y, cz)
      const open = !at(cx, y, cz).opaque
      floor += open ? 1 : 0; dark += open && light[i] < LIMITS.lit ? 1 : 0
      reach ||= reachedAll[i] === 1; dry ||= reachedDry[i] === 1
    }
    const xs = cells.map(c => c[0]), zs = cells.map(c => c[1])
    const min = local(Math.min(...xs), y, Math.min(...zs)), max = local(Math.max(...xs), y, Math.max(...zs))
    const mid = { x: (min.x + max.x) / 2, y: min.y, z: (min.z + max.z) / 2 }
    const near = placeNames.map(([n, p]) => [n, Math.hypot(p.x - mid.x, (p.y ?? 0) - mid.y, p.z - mid.z)])
      .sort((a, b) => Number(a[1]) - Number(b[1]))[0]
    const density = decor / cells.length, darkPct = Math.round(100 * dark / Math.max(1, floor))
    rooms.push({ id: `${id}#${rooms.length + 1}`, layer: min.y, bounds: { min, max }, area: cells.length,
      reachable: reach, swimOnly: reach && !dry, decor, density: Math.round(density * 100) / 100, darkPct,
      near: near ? `${near[0]} (${Math.round(Number(near[1]))})` : '-',
      door: reach ? null : nearestReached(cells, y),
      issues: [...(reach ? [] : /** @type {const} */ (['unreachable'])), ...(density < LIMITS.density ? /** @type {const} */ (['empty']) : []),
        ...(darkPct > LIMITS.darkPct ? /** @type {const} */ (['dark']) : [])] })
  }

  /** @param {number[][]} cells @param {number} y */
  function nearestReached(cells, y) {
    let best = null, bd = Infinity
    for (let r = 1; r <= 12 && !best; r++) for (const [cx, cz] of cells) for (let dy = -r; dy <= r; dy++) for (const [dx, dz] of DIRS) {
      const nx = cx + dx * r, nz = cz + dz * r, ny = y + dy
      if (nx < 0 || nz < 0 || nx >= W || nz >= D || ny < yMin || ny > yTop || !reachedAll[ix(nx, ny, nz)]) continue
      const d = r + Math.abs(dy)
      if (d < bd) { bd = d; best = local(nx, ny, nz) }
    }
    return best
  }

  /** @param {number} x @param {number} z */
  const solidCol = (x, z) => { let h = 0; while (h < 64 && at(x, g.off.y + h, z).fill) h++; return h }
  const heights = new Int16Array(W * D)
  for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) heights[z * W + x] = solidCol(x, z)
  /** @type {Sealed[]} */
  const sealed = []
  const done = new Uint8Array(W * D)
  for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
    if (done[z * W + x] || heights[z * W + x] < 4) continue
    const cells = [[x, z]]
    done[z * W + x] = 1
    for (let h = 0; h < cells.length; h++) for (const [dx, dz] of DIRS) {
      const nx = cells[h][0] + dx, nz = cells[h][1] + dz
      if (nx < x0 || nz < z0 || nx > x1 || nz > z1 || done[nz * W + nx] || heights[nz * W + nx] < 4) continue
      done[nz * W + nx] = 1; cells.push([nx, nz])
    }
    const xs = cells.map(c => c[0]), zs = cells.map(c => c[1])
    const bw = Math.max(...xs) - Math.min(...xs) + 1, bd = Math.max(...zs) - Math.min(...zs) + 1
    if (cells.length < 9 || Math.min(bw, bd) < 3 || cells.length < 0.6 * bw * bd) continue
    sealed.push({ bounds: { min: local(Math.min(...xs), g.off.y, Math.min(...zs)), max: local(Math.max(...xs), g.off.y, Math.max(...zs)) },
      area: cells.length, height: Math.min(...cells.map(([cx, cz]) => heights[cz * W + cx])) })
  }

  const count = (/** @type {Room['issues'][number]} */ k) => rooms.filter(r => r.issues.includes(k)).length
  return { id, root: resolve(root), rooms, sealed,
    counts: { rooms: rooms.length, unreachable: count('unreachable'), empty: count('empty'), dark: count('dark'), sealed: sealed.length } }
}

/** @param {Report} r */
export function markdown(r) {
  const p = (/** @type {P} */ q) => `${q.x},${q.y},${q.z}`
  const c = r.counts
  return [`# ${r.id}`, '',
    `${c.rooms} rooms: ${c.unreachable} unreachable, ${c.empty} empty, ${c.dark} dark. ${c.sealed} sealed volumes.`, '',
    '| room | bounds (min..max) | area | reachable | decor/cell | dark % | near | issues | fix at |',
    '|---|---|---|---|---|---|---|---|---|',
    ...r.rooms.map(m => `| ${m.id} | ${p(m.bounds.min)}..${p(m.bounds.max)} | ${m.area} | ${m.reachable ? (m.swimOnly ? 'swim' : 'yes') : 'NO'} | `
      + `${m.density} | ${m.darkPct} | ${m.near} | ${m.issues.join(' ') || '-'} | ${m.door ? p(m.door) : '-'} |`),
    '', '## Sealed, no rooms', '', '| bounds | footprint | min height |', '|---|---|---|',
    ...r.sealed.map(s => `| ${p(s.bounds.min)}..${p(s.bounds.max)} | ${s.area} | ${s.height} |`), ''].join('\n')
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2)
  const flag = (/** @type {string} */ f) => { const i = args.indexOf(f); return i < 0 ? undefined : args.splice(i, 2)[1] }
  const root = flag('--root') ?? process.cwd(), out = flag('--out')
  const { POIS } = await import(pathToFileURL(join(resolve(root), 'src/poi.js')).href)
  const ids = !args.length || args[0] === 'all' ? ['hub', ...POIS.map((/** @type {{ id: string }} */ p) => p.id)] : args
  for (const id of ids) {
    const r = await audit(id, { root })
    if (out) { mkdirSync(out, { recursive: true }); writeFileSync(join(out, `${id}.json`), JSON.stringify(r, null, 1)); writeFileSync(join(out, `${id}.md`), markdown(r)) }
    console.log(`${id.padEnd(12)} rooms ${c4(r.counts.rooms)} unreachable ${c4(r.counts.unreachable)} empty ${c4(r.counts.empty)} dark ${c4(r.counts.dark)} sealed ${c4(r.counts.sealed)}`)
  }
}
function c4(/** @type {number} */ n) { return String(n).padStart(4) }
