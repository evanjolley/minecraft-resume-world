/*
 * VANILLA-LOOKING SURROUNDINGS FOR ONE SPACE: the hub, or one POI.
 *
 * Each space is its own small generated world (see src/poi.js for why), and
 * this is the generator every one of them shares. It imports nothing that
 * needs a browser, so it runs in node too.
 *
 * What it copies from vanilla, and where from:
 *
 *   LAYERING. Grass on top, three to four blocks of dirt (SurfaceRules'
 *   `stone_depth` band), stone below, bedrock at the floor with a ragged
 *   second layer. Sand instead of grass within two blocks of water and on
 *   beaches; gravel on the bed under deeper water; stone showing on slopes
 *   steeper than two blocks, the way windswept hills look.
 *
 *   TREES. The species functions in trees.js, which reproduce the vanilla
 *   feature configs (StraightTrunkPlacer + BlobFoliagePlacer for oak and
 *   birch, the fancy oak, spruce and pine, dark oak). Density per biome is
 *   taken from the placed-feature counts: plains are `count 0, extra 0.05`
 *   (a tree every few chunks), forest is about 10 a chunk, birch forest the
 *   same, taiga 10 spruce/pine, meadow almost none.
 *
 *   COVER. Plains are patchy short grass with tall grass and the plains
 *   flower set (dandelion, poppy, azure bluet, oxeye daisy, cornflower,
 *   tulips); forests have less grass and lilacs, peonies, rose bushes;
 *   taiga has ferns and large ferns and sweet-berry-less podzol patches.
 *
 * The POI's own build plot is FLATTENED to ground level, with a smooth
 * blend out to the natural terrain, so the build stands on the same y as it
 * always has (stamper y = 0) and the hills rise around it.
 */
import { hash, fbm, ridged, smoothstep, rng } from './noise.js'
import { TREES, REACH } from './trees.js'

/** How many blocks of world sit under the ground: bedrock + stone + dirt. */
export const UNDER = 12

/*
 * The biome table. `amp` and `scale` shape the hills (blocks, and blocks per
 * noise period). `trees` is per 16x16 cell on average; `pick` is weighted.
 */
export const BIOMES = {
  plains: {
    amp: 4, scale: 90, trees: 0.35, pick: [['oak', 8], ['fancyOak', 2]],
    grass: 0.30, tall: 0.03,
    flowers: ['dandelion', 'poppy', 'azure_bluet', 'oxeye_daisy', 'cornflower',
      'red_tulip', 'orange_tulip', 'white_tulip', 'pink_tulip'],
    flowerRate: 0.025, river: true,
  },
  forest: {
    amp: 6, scale: 70, trees: 7, pick: [['oak', 6], ['birch', 3], ['fancyOak', 1]],
    grass: 0.14, tall: 0.01,
    flowers: ['lilac', 'peony', 'rose_bush', 'dandelion', 'poppy', 'lily_of_the_valley'],
    flowerRate: 0.006,
  },
  birch_forest: {
    amp: 5, scale: 70, trees: 7, pick: [['birch', 9], ['oak', 1]],
    grass: 0.16, tall: 0.01,
    flowers: ['lilac', 'peony', 'rose_bush', 'dandelion', 'poppy', 'lily_of_the_valley'],
    flowerRate: 0.006,
  },
  dark_forest: {
    amp: 5, scale: 60, trees: 9, pick: [['darkOak', 6], ['oak', 2], ['birch', 1],
      ['brownMushroom', 0.3], ['redMushroom', 0.3]],
    grass: 0.08, tall: 0.0, flowers: ['rose_bush', 'lilac', 'poppy'], flowerRate: 0.003,
  },
  meadow: {
    amp: 10, scale: 80, trees: 0.25, pick: [['oak', 1], ['birch', 1]],
    grass: 0.45, tall: 0.08,
    flowers: ['dandelion', 'poppy', 'cornflower', 'azure_bluet', 'oxeye_daisy', 'allium'],
    flowerRate: 0.04, coast: 'west',
  },
  taiga: {
    amp: 14, scale: 55, trees: 8, pick: [['spruce', 6], ['pine', 4]],
    grass: 0.12, tall: 0.03, fern: 0.6,
    flowers: ['fern', 'large_fern'], flowerRate: 0.02, ridged: true, podzol: true,
  },
}

/**
 * Generate one space.
 *
 * @param W, D       patch size in blocks
 * @param surfaceY   absolute y of the first air above flat ground
 * @param ceilingY   absolute top of the encoded range
 * @param biome      a key of BIOMES
 * @param flat       { x0, z0, x1, z1 } in patch coords: held at ground level
 * @param blend      how many blocks the hills take to come back up
 * @param seed       salt for every noise and random call
 * @param keepClear  extra rects (patch coords) to keep free of trees/plants
 * @returns { world, h, V }  world in the importer's shape; h is the ground
 *                           height (relative, 0 = flat) per column.
 */
export function generateSpace({
  W, D, surfaceY = 136, ceilingY = surfaceY + 64, biome = 'plains',
  flat, blend = 18, seed = 1, keepClear = [],
}) {
  const B = BIOMES[biome]
  if (!B) throw new Error(`generateSpace: no biome ${JSON.stringify(biome)}`)
  const N = W * D
  const h = new Int16Array(N)
  const water = new Uint8Array(N)     // 1 where the column holds water
  const dFlat = new Float32Array(N)

  const rectDist = (x, z, r) => {
    const dx = Math.max(r.x0 - x, 0, x - r.x1)
    const dz = Math.max(r.z0 - z, 0, z - r.z1)
    return Math.hypot(dx, dz)
  }

  /* 1. Heights: fbm hills, held flat around the plot and blended out. */
  const riverZ = (x) => Math.round(D * 0.82 + Math.sin(x / 23 + seed) * 6 + fbm(x, 0, 40, 2, seed + 7) * 6)
  for (let z = 0; z < D; z++) {
    for (let x = 0; x < W; x++) {
      const i = z * W + x
      const d = flat ? rectDist(x, z, flat) : Infinity
      dFlat[i] = d
      let n = B.ridged
        ? (ridged(x, z, B.scale, 4, seed) - 0.35) * 2 * B.amp
        : fbm(x, z, B.scale, 4, seed) * 2 * B.amp
      /* Never dip far below flat ground on land: vanilla land sits above sea level. */
      n = Math.max(n, -1.5)
      const t = smoothstep((d - 3) / blend)
      let y = Math.round(n * t)
      /* A river across the south of the plains, like the Platte south of town. */
      if (B.river && d > 10) {
        const off = Math.abs(z - riverZ(x))
        if (off <= 3) { y = Math.min(y, off <= 1 ? -4 : off <= 2 ? -3 : -2); water[i] = 1 }
        else if (off <= 5) y = Math.min(y, 0)
      }
      /* A coastline on one side: beach, then sea. */
      if (B.coast === 'west' && d > 10) {
        const edge = W - 1 - x - Math.round(fbm(0, z, 30, 2, seed + 3) * 5)
        if (edge < 14) { y = Math.min(y, edge < 8 ? -2 - Math.min(4, (8 - edge) >> 1) : 0); if (edge < 8) water[i] = 1 }
      }
      h[i] = y
    }
  }

  /* 2. Write columns. */
  const yMin = surfaceY - UNDER
  const yTop = ceilingY
  const H = yTop - yMin + 1
  const BASE = surfaceY - yMin          // index of relative y = 0
  const palette = ['air']
  const ids = new Map([['air', 0]])
  const idOf = (key) => {
    let id = ids.get(key)
    if (id === undefined) { id = palette.push(key) - 1; ids.set(key, id) }
    return id
  }
  const buf = new Uint16Array(N * H)
  const BEDROCK = idOf('bedrock'), STONE = idOf('stone'), DIRT = idOf('dirt')
  const GRASS = idOf('grass'), SAND = idOf('sand'), GRAVEL = idOf('gravel'), WATER = idOf('water')
  const PODZOL = idOf('podzol'), COARSE = idOf('coarse_dirt')
  const ORES = [[idOf('coal_ore'), 0.014], [idOf('iron_ore'), 0.006], [idOf('copper_ore'), 0.004]]
  const nearWater = (x, z, r) => {
    for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
      const xx = x + dx, zz = z + dz
      if (xx >= 0 && xx < W && zz >= 0 && zz < D && water[zz * W + xx]) return true
    }
    return false
  }
  const top = new Uint16Array(N)
  for (let z = 0; z < D; z++) {
    for (let x = 0; x < W; x++) {
      const i = z * W + x
      const y = h[i]
      let steep = 0
      if (x > 0) steep = Math.max(steep, y - h[i - 1])
      if (x < W - 1) steep = Math.max(steep, y - h[i + 1])
      if (z > 0) steep = Math.max(steep, y - h[i - W])
      if (z < D - 1) steep = Math.max(steep, y - h[i + W])
      const o = i * H
      const topAt = BASE + y - 1
      const dirtDepth = 3 + (hash(x, z, seed + 11) < 0.5 ? 1 : 0)
      buf.fill(STONE, o + 1, o + topAt - dirtDepth + 1)
      buf[o] = BEDROCK
      if (hash(x, z, seed + 12) < 0.5) buf[o + 1] = BEDROCK
      for (let yy = 4; yy < topAt - dirtDepth; yy++) {
        const u = hash(x * 31 + yy, z, seed + 13)
        let acc = 0
        for (const [id, p] of ORES) { acc += p; if (u < acc) { buf[o + yy] = id; break } }
      }
      let t = GRASS, sub = DIRT
      if (water[i]) { t = y <= -4 ? GRAVEL : (hash(x, z, seed + 14) < 0.5 ? SAND : DIRT); sub = t === GRAVEL ? GRAVEL : SAND }
      else if (nearWater(x, z, 2) && y <= 0) { t = SAND; sub = SAND }
      else if (steep >= 3 && dFlat[i] > 6) { t = STONE; sub = STONE }
      else if (B.podzol && dFlat[i] > 8 && fbm(x, z, 14, 2, seed + 5) > 0.25) t = PODZOL
      else if (B.podzol && dFlat[i] > 8 && fbm(x, z, 11, 2, seed + 6) > 0.35) t = COARSE
      buf.fill(sub, o + topAt - dirtDepth + 1, o + topAt)
      buf[o + topAt] = t
      top[i] = t
      if (water[i]) buf.fill(WATER, o + topAt + 1, o + BASE - 1)   // water surface at relative y = -2
    }
  }

  const world = { magic: 'GEN1', width: W, depth: D, yMin, yTop, palette, cols: null }

  /* Voxel access in relative y (0 = first air over flat ground). */
  const get = (x, y, z) => {
    if (x < 0 || x >= W || z < 0 || z >= D) return -1
    const yy = y + BASE
    if (yy < 0 || yy >= H) return -1
    return buf[(z * W + x) * H + yy]
  }
  const setRaw = (x, y, z, key) => {
    if (x < 0 || x >= W || z < 0 || z >= D) return false
    const yy = y + BASE
    if (yy < 0 || yy >= H) return false
    buf[(z * W + x) * H + yy] = idOf(key)
    return true
  }
  const LEAF = (id) => palette[id]?.endsWith('_leaves')
  const V = {
    free: (x, y, z) => { const v = get(x, y, z); return v === 0 || LEAF(v) },
    open: (x, y, z) => get(x, y, z) === 0,
    log: (x, y, z, key) => { const v = get(x, y, z); if (v === 0 || LEAF(v)) setRaw(x, y, z, key) },
    leaf: (x, y, z, key) => { if (get(x, y, z) === 0) setRaw(x, y, z, key) },
    ground: (x, z, y) => { const v = get(x, y - 1, z); return v === GRASS || v === DIRT || v === PODZOL || v === COARSE },
    put: (x, y, z, key) => (get(x, y, z) === 0 ? setRaw(x, y, z, key) : false),
  }

  /* 3. Trees, scattered per 16x16 cell, clear of the plot and anything kept clear. */
  const clearOf = (x, z, reach) => {
    if (dFlat[z * W + x] < reach + 4) return false
    for (const r of keepClear) if (rectDist(x, z, r) < reach + 2) return false
    return true
  }
  const weighted = (list, u) => {
    const total = list.reduce((s, [, w]) => s + w, 0)
    let acc = 0
    for (const [k, w] of list) { acc += w / total; if (u <= acc) return k }
    return list[list.length - 1][0]
  }
  let trees = 0, plants = 0
  for (let cz = 0; cz < D; cz += 16) {
    for (let cx = 0; cx < W; cx += 16) {
      const r = rng(Math.imul(cx + 1, 0x9e3779b1) ^ Math.imul(cz + 1, 0x85ebca6b) ^ seed)
      let n = Math.floor(B.trees) + (r() < B.trees % 1 ? 1 : 0)
      for (let k = 0; k < n; k++) {
        const x = cx + Math.floor(r() * 16), z = cz + Math.floor(r() * 16)
        if (x < 2 || x >= W - 2 || z < 2 || z >= D - 2) continue
        const i = z * W + x
        if (water[i] || (top[i] !== GRASS && top[i] !== PODZOL && top[i] !== COARSE)) continue
        const kind = weighted(B.pick, r())
        if (!clearOf(x, z, REACH[kind])) continue
        if (TREES[kind](V, x, h[i], z)) trees++
      }
    }
  }

  /* 4. Ground cover: grass, tall grass and flowers, in clumps like vanilla's random patches. */
  const DOUBLE = new Set(['tall_grass', 'large_fern', 'lilac', 'peony', 'rose_bush'])
  const plant = (x, z, key) => {
    const i = z * W + x
    if (water[i] || top[i] !== GRASS && top[i] !== PODZOL) return
    if (!clearOf(x, z, -2)) return
    const y = h[i]
    if (!V.open(x, y, z)) return
    if (DOUBLE.has(key)) {
      if (!V.open(x, y + 1, z)) return
      setRaw(x, y, z, key); setRaw(x, y + 1, z, `${key}_top`)
    } else setRaw(x, y, z, key)
    plants++
  }
  for (let z = 1; z < D - 1; z++) {
    for (let x = 1; x < W - 1; x++) {
      const clump = fbm(x, z, 9, 2, seed + 21) + 0.5          // grass grows in patches
      const u = hash(x, z, seed + 22)
      const fl = hash(x, z, seed + 23)
      const flowerZone = fbm(x, z, 24, 2, seed + 24) > 0.05   // flowers grow in fields
      if (flowerZone && fl < B.flowerRate) {
        const f = B.flowers[Math.floor(hash(x >> 3, z >> 3, seed + 25) * B.flowers.length)]
        plant(x, z, f)
      } else if (u < B.tall * clump) plant(x, z, B.fern && hash(x, z, seed + 26) < B.fern ? 'large_fern' : 'tall_grass')
      else if (u < B.grass * clump) plant(x, z, B.fern && hash(x, z, seed + 27) < B.fern ? 'fern' : 'short_grass')
    }
  }

  /* 5. Split into per-column arrays, the importer's shape. */
  const cols = new Array(N)
  for (let i = 0; i < N; i++) cols[i] = buf.subarray(i * H, i * H + H)
  world.cols = cols
  world.stats = { trees, plants }
  return { world, h, V, setRaw, get, idOf }
}
