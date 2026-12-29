import { test, expect } from './fixtures.js'
import {
  waitTicks, teleport, useGamemode, doubleTapFly, look, HEADING, ID,
} from './helpers/world.js'
import { shot } from './helpers/shots.js'

/*
 * ORIENTED FULL CUBES (docs/fidelity/CHECKLIST.md, Blocks): facing and axis
 * placement, per-state faces turned like vanilla's blockstates, the
 * multi-front tables, glazed terracotta per facing, and the noa face order
 * read back from the terrain mesh itself. src/cubeFacing.js has the maths.
 */
const PY = 200
const CX = 90
const CZ = 40

async function pad(page) {
  await useGamemode(page, 'creative')
  await doubleTapFly(page)
  await teleport(page, CX + 0.5, PY + 4, CZ + 0.5)
  await page.waitForFunction(([x, y, z]) => {
    const w = window.noa.world
    const CS = w._chunkSize
    const c = w._storage.getChunkByIndexes(Math.floor(x / CS), Math.floor(y / CS), Math.floor(z / CS))
    return !!c && !c.isDisposed
  }, [CX, PY, CZ], { timeout: 20_000 })
  await page.evaluate(([cx, cz, y, stone, air]) => {
    for (let dx = -6; dx <= 6; dx++) {
      for (let dz = -6; dz <= 6; dz++) {
        window.noa.setBlock(stone, cx + dx, y, cz + dz)
        for (let dy = 1; dy <= 5; dy++) window.noa.setBlock(air, cx + dx, y + dy, cz + dz)
      }
    }
  }, [CX, CZ, PY, ID.stone, ID.air])
  await waitTicks(page, 2)
}

const idOf = (page, key) => page.evaluate(async (k) => {
  const { BLOCK_TYPES } = await import('/src/blocks.js')
  return BLOCK_TYPES.find(b => b.key === k).id
}, key)
const keyAt = (page, x, y, z) => page.evaluate(async ([a, b, c]) => {
  const { BLOCK_BY_ID } = await import('/src/blocks.js')
  return BLOCK_BY_ID.get(window.noa.getBlock(a, b, c))?.key ?? 'air'
}, [x, y, z])
/** Place `key`'s item the way a click does: through the orientation hook,
 *  with the clicked face's normal (noa: +x is west) when given. */
const place = (page, key, x, y, z, normal = null) => page.evaluate(async ([k, a, b, c, n]) => {
  const { BLOCK_TYPES } = await import('/src/blocks.js')
  const id = BLOCK_TYPES.find(d => d.key === k).id
  const noa = window.noa
  noa.targetedBlock = n ? { normal: n, position: [a, b, c] } : null
  // Put noa's own pick result back afterwards: src/targeting.js writes into
  // its `normal` and `_localPosition` every tick, and a bare stand-in left
  // behind throws there the next time a later spec looks at a block.
  const pick = noa._pickResult
  if (n) noa._pickResult = { position: [a + 0.5, b + 0.5, c + 0.5] }
  try {
    noa.setBlock(id, a, b, c)
  } finally {
    noa._pickResult = pick
    noa.targetedBlock = null
  }
}, [key, x, y, z, normal])

test('facing cubes face the player, six-way cubes use pitch, pillars take the clicked axis', async ({ page }) => {
  await pad(page)
  const y = PY + 1
  // Looking north (-z) the front comes back toward the player: south.
  await look(page, { heading: HEADING.northMinusZ, pitch: 0 })
  for (const [k, x] of [['furnace', 0], ['blast_furnace', 1], ['smoker', 2], ['carved_pumpkin', 3], ['jack_o_lantern', 4], ['white_glazed_terracotta', 5]]) {
    await place(page, k, CX + x, y, CZ)
    expect(await keyAt(page, CX + x, y, CZ)).toBe(`${k}_south`)
  }
  // Looking south: north, the default state, is the base id.
  await look(page, { heading: HEADING.southPlusZ, pitch: 0 })
  await place(page, 'furnace', CX, y, CZ + 1)
  expect(await keyAt(page, CX, y, CZ + 1)).toBe('furnace')
  // Looking west (+x): the front faces east.
  await look(page, { heading: HEADING.westPlusX, pitch: 0 })
  await place(page, 'carved_pumpkin', CX + 1, y, CZ + 1)
  expect(await keyAt(page, CX + 1, y, CZ + 1)).toBe('carved_pumpkin_east')
  // Looking straight down: piston and dispenser face up, the observer down.
  await look(page, { heading: 0, pitch: 1.4 })
  await place(page, 'piston', CX + 2, y, CZ + 1)
  await place(page, 'dispenser', CX + 3, y, CZ + 1)
  await place(page, 'observer', CX + 4, y, CZ + 1)
  await place(page, 'barrel', CX + 5, y, CZ + 1)
  expect([await keyAt(page, CX + 2, y, CZ + 1), await keyAt(page, CX + 3, y, CZ + 1),
    await keyAt(page, CX + 4, y, CZ + 1), await keyAt(page, CX + 5, y, CZ + 1)])
    .toEqual(['piston_up', 'dispenser_up', 'observer_down', 'barrel'])
  // Logs and pillars: the axis of the clicked face.
  await place(page, 'oak_log', CX, y, CZ + 2, [1, 0, 0])
  await place(page, 'quartz_pillar', CX + 1, y, CZ + 2, [0, 0, -1])
  await place(page, 'hay_block', CX + 2, y, CZ + 2, [0, 1, 0])
  await place(page, 'crimson_stem', CX + 3, y, CZ + 2, [-1, 0, 0])
  expect([await keyAt(page, CX, y, CZ + 2), await keyAt(page, CX + 1, y, CZ + 2),
    await keyAt(page, CX + 2, y, CZ + 2), await keyAt(page, CX + 3, y, CZ + 2)])
    .toEqual(['oak_log_x', 'quartz_pillar_z', 'hay_block', 'crimson_stem_x'])
  // Every state drops the base item, sounds and mines like it, and only the
  // base is an item.
  const info = await page.evaluate(async () => {
    const { BLOCK_TYPES } = await import('/src/blocks.js')
    const { dropFor, ITEMS, itemId } = await import('/src/items.js')
    const { FURNACE_BLOCKS } = await import('/src/furnace.js')
    const id = (k) => BLOCK_TYPES.find(b => b.key === k).id
    return {
      drop: dropFor(id('oak_log_z'), itemId('wooden_axe'))[0][0].id === id('oak_log'),
      noVariantItems: !ITEMS.some(i => /_(north|south|east|west|up|down|x|z)$/.test(i.key) && i.places >= 6000),
      furnaceUse: FURNACE_BLOCKS.get(id('blast_furnace_west')),
    }
  })
  expect(info).toEqual({ drop: true, noVariantItems: true, furnaceUse: 'blast_furnace' })
})

test('every state draws vanilla model faces turned by vanilla blockstate x/y', async ({ page }) => {
  await pad(page)
  const faces = await page.evaluate(async () => {
    const { BLOCK_TYPES, faceMaterials } = await import('/src/blocks.js')
    const out = {}
    for (const k of ['furnace', 'furnace_east', 'furnace_south', 'furnace_west', 'crafting_table',
      'cartography_table', 'fletching_table', 'smithing_table', 'oak_log', 'oak_log_x', 'oak_log_z',
      'observer', 'observer_up', 'piston', 'piston_down', 'dispenser_up', 'dispenser_down',
      'white_glazed_terracotta', 'white_glazed_terracotta_east', 'barrel_north', 'chiseled_bookshelf_west']) {
      const [west, east, up, down, south, north] = faceMaterials(BLOCK_TYPES.find(b => b.key === k))
      out[k] = { west, east, up, down, south, north }
    }
    return out
  })
  // Fronts: north by default, then turned clockwise seen from above (y 90 = east).
  expect(faces.furnace.north).toBe('furnace_front')
  expect(faces.furnace_east.east).toBe('furnace_front')
  expect(faces.furnace_south.south).toBe('furnace_front')
  expect(faces.furnace_west.west).toBe('furnace_front')
  // Multi-front tables (crafting_table.json and friends).
  expect([faces.crafting_table.north, faces.crafting_table.west, faces.crafting_table.south, faces.crafting_table.east])
    .toEqual(['crafting_table_front', 'crafting_table_front', 'crafting_table_side', 'crafting_table_side'])
  expect([faces.cartography_table.north, faces.cartography_table.east, faces.cartography_table.south, faces.cartography_table.west])
    .toEqual(['cartography_table_side3', 'cartography_table_side3', 'cartography_table_side1', 'cartography_table_side2'])
  expect([faces.fletching_table.north, faces.fletching_table.south]).toEqual(['fletching_table_front', 'fletching_table_front'])
  expect([faces.smithing_table.north, faces.smithing_table.south]).toEqual(['smithing_table_front', 'smithing_table_front'])
  // noa draws its up face turned 180 against vanilla, so every top is a copy
  // turned back ("__obd").
  expect(faces.crafting_table.up).toBe('crafting_table_top__obd')
  // Logs: ends on the axis, bark turned 90 on the four faces around it.
  expect([faces.oak_log.up, faces.oak_log.north]).toEqual(['oak_log_top__obd', 'oak_log'])
  expect([faces.oak_log_x.east, faces.oak_log_x.west]).toEqual(['oak_log_top', 'oak_log_top'])
  expect([faces.oak_log_x.up, faces.oak_log_x.north, faces.oak_log_x.south].every(t => /^oak_log__o(cb|da)$/.test(t))).toBe(true)
  expect([faces.oak_log_z.north, faces.oak_log_z.south]).toEqual(['oak_log_top', 'oak_log_top'])
  // Observer: face on its facing, back opposite; up turns the face to the top.
  expect([faces.observer.south, faces.observer.north]).toEqual(['observer_front', 'observer_back'])
  expect([faces.observer_up.up, faces.observer_up.down]).toEqual(['observer_front', 'observer_back'])
  // Piston: platform on its facing; facing down puts it under, head band
  // turned toward it on every side.
  const plain = (t) => t.replace(/__o\w+$/, '')
  expect(faces.piston.north).toBe('piston_top')
  expect(plain(faces.piston_down.down)).toBe('piston_top')
  expect(plain(faces.piston_down.north)).toBe('piston_side')
  // Dispenser vertical model.
  expect([plain(faces.dispenser_up.up), plain(faces.dispenser_down.down)])
    .toEqual(['dispenser_front_vertical', 'dispenser_front_vertical'])
  // Glazed terracotta: north 90, south 270, east 180 on the south-facing
  // model; facing north is that turned 180.
  const g = faces.white_glazed_terracotta
  expect(new Set([g.north, g.south, g.east, g.west, g.up]).size).toBeGreaterThan(2)
  expect(faces.white_glazed_terracotta_east).not.toEqual(g)
  // Barrel facing north: the lid on north. Bookshelf: uvlock, front only moves.
  expect(plain(faces.barrel_north.north)).toBe('barrel_top')
  expect(faces.chiseled_bookshelf_west.west).toBe('chiseled_bookshelf_empty')
  expect(faces.chiseled_bookshelf_west.up).toBe('chiseled_bookshelf_top__obd')
})

test('noa face order and the up-face frame, read back from the terrain mesh', async ({ page }) => {
  await pad(page)
  const y = PY + 2
  await page.evaluate(async ([x, yy, z]) => {
    const { BLOCK_TYPES } = await import('/src/blocks.js')
    window.noa.targetedBlock = null
    window.noa.setBlock(BLOCK_TYPES.find(b => b.key === 'furnace_east').id, x, yy, z)
  }, [CX, y, CZ])
  await waitTicks(page, 6)
  /*
   * For each quad of the block's surface: its outward normal, the material
   * name its atlas index belongs to, and for the top, where v = 0 lies.
   */
  const read = await page.evaluate(async ([x, yy, z]) => {
    const { ATLAS_PAGES } = await import('/src/blocks.js')
    const noa = window.noa
    const reg = noa.registry
    const out = {}
    for (const mesh of noa.rendering.getScene().meshes) {
      if (!mesh.name.startsWith('chunk_')) continue
      const pos = mesh.getVerticesData('position'); const uv = mesh.getVerticesData('uv')
      const atl = mesh.getVerticesData('texAtlasIndices'); const nrm = mesh.getVerticesData('normal')
      if (!pos || !atl) continue
      const o = mesh.getAbsolutePosition()
      const local = [x - noa.worldOriginOffset[0], yy - noa.worldOriginOffset[1], z - noa.worldOriginOffset[2]]
      for (let q = 0; q < pos.length / 12; q++) {
        const c = [0, 1, 2].map(a => (pos[q * 12 + a] + pos[q * 12 + 3 + a] + pos[q * 12 + 6 + a] + pos[q * 12 + 9 + a]) / 4 + o.asArray()[a])
        const n = [nrm[q * 12], nrm[q * 12 + 1], nrm[q * 12 + 2]]
        const centre = local.map(v => v + 0.5)
        if (![0, 1, 2].every(a => Math.abs(c[a] - (centre[a] + n[a] * 0.5)) < 1e-3)) continue
        const face = n[0] > 0 ? '+x' : n[0] < 0 ? '-x' : n[1] > 0 ? '+y' : n[1] < 0 ? '-y' : n[2] > 0 ? '+z' : '-z'
        const index = atl[q * 4]
        const url = mesh.material?.diffuseTexture?.url ?? mesh.material?.name ?? ''
        const page = ATLAS_PAGES.find(p => url.includes(p.file)) ?? null
        out[face] = { index, name: page ? page.names[index] : null, url }
        if (face === '+y') {
          // v of the vertex nearest +z (south) and nearest -z
          const vs = [0, 1, 2, 3].map(i => ({ z: pos[q * 12 + i * 3 + 2], v: uv[q * 8 + i * 2 + 1], x: pos[q * 12 + i * 3], u: uv[q * 8 + i * 2] }))
          const south = vs.reduce((a, b) => (b.z > a.z ? b : a)); const north = vs.reduce((a, b) => (b.z < a.z ? b : a))
          const west = vs.reduce((a, b) => (b.x > a.x ? b : a)); const east = vs.reduce((a, b) => (b.x < a.x ? b : a))
          out.upFrame = { vSouth: south.v, vNorth: north.v, uWest: west.u, uEast: east.u }
        }
      }
    }
    void reg
    return out
  }, [CX, y, CZ])
  // The furnace faces east; east is -x in this world, noa's slot 1.
  expect(read['-x'].name).toBe('furnace_front')
  expect(read['+x'].name).toBe('furnace_side')
  expect(read['+z'].name).toBe('furnace_side')
  expect(read['-z'].name).toBe('furnace_side')
  // Image row 0 (v = 0) sits at the SOUTH edge of noa's top face and columns
  // grow toward the west: vanilla's up frame (row 0 north, columns east)
  // turned 180, which is the turn cubeFacing.js's NOA_FRAME records.
  expect(read.upFrame.vSouth).toBeLessThan(read.upFrame.vNorth)
  expect(read.upFrame.uWest).toBeGreaterThan(read.upFrame.uEast)

  // Screenshot record: four furnaces in a ring, each facing outward, seen
  // from the south-east, plus an observer showing its arrow on top.
  await page.evaluate(async ([x, yy, z]) => {
    const { BLOCK_TYPES } = await import('/src/blocks.js')
    const id = (k) => BLOCK_TYPES.find(b => b.key === k).id
    const noa = window.noa
    noa.targetedBlock = null
    noa.setBlock(0, x, yy, z)
    noa.setBlock(id('furnace_south'), x, yy, z + 1)
    noa.setBlock(id('furnace_east'), x - 1, yy, z)
    noa.setBlock(id('furnace'), x, yy, z - 1)
    noa.setBlock(id('furnace_west'), x + 1, yy, z)
    noa.setBlock(id('observer'), x - 1, yy, z + 1)
    noa.setBlock(id('white_glazed_terracotta'), x + 1, yy, z + 1)
    noa.setBlock(id('oak_log_x'), x - 1, yy, z - 1)
    noa.setBlock(id('oak_log_z'), x + 1, yy, z - 1)
  }, [CX, y, CZ])
  await teleport(page, CX - 3.5, y + 2.5, CZ + 4.5)
  // Looking north-west-ish back at the ring (heading between north and west).
  await look(page, { heading: Math.PI - 0.6, pitch: 0.45 })
  await waitTicks(page, 8)
  await shot(page, 'block-facing-ring')
})

test('unoriented cubes draw a turned-back top that keeps tint and animation', async ({ page }) => {
  await page.waitForFunction(() => !!window.noa, null, { timeout: 30_000 })
  const info = await page.evaluate(async () => {
    const { BLOCK_TYPES, faceMaterials, ATLAS_PAGES } = await import('/src/blocks.js')
    const { atlasLayout } = await import('/src/terrainAnimation.js')
    const up = (k) => faceMaterials(BLOCK_TYPES.find(b => b.key === k))[2]
    // Every full cube (no shape, not a fluid, not invisible) draws its top
    // through a turned copy: none left drawing vanilla's frame turned 180.
    const plainTops = BLOCK_TYPES
      .filter(b => !b.shape && !b.fluid && !b.invisible && !b.cross && faceMaterials(b)[2])
      .filter(b => !/__o[a-d]{2}$/.test(faceMaterials(b)[2]) && b.id < 6000 && !b.faces)
      .map(b => b.key)
    const anims = atlasLayout().flatMap(p => p.anims).map(a => a.name)
    // Mean colour of a texture as served.
    const mean = async (name) => {
      const img = new Image(); img.src = `/textures/${name}.png`; await img.decode()
      const c = document.createElement('canvas'); c.width = c.height = 16
      const g = c.getContext('2d'); g.drawImage(img, 0, 0)
      const d = g.getImageData(0, 0, 16, 16).data
      const s = [0, 0, 0]; let n = 0
      for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 128) continue; s[0] += d[i]; s[1] += d[i + 1]; s[2] += d[i + 2]; n++ }
      return s.map(v => Math.round(v / n))
    }
    return {
      tops: ['stone', 'white_wool', 'planks', 'grass_block', 'oak_leaves', 'magma_block', 'sea_lantern', 'prismarine']
        .filter(k => BLOCK_TYPES.some(b => b.key === k)).map(up),
      plainTops,
      anims,
      onPage: ATLAS_PAGES.some(p => p.names.includes('grass_block_top__obd')),
      grass: await mean('grass_block_top__obd'),
      grassBase: await mean('grass_block_top'),
      leaves: await mean('oak_leaves__obd'),
    }
  })
  expect(info.tops.length).toBeGreaterThanOrEqual(5)
  for (const t of info.tops) expect(t).toMatch(/__obd$/)
  expect(info.plainTops).toEqual([])
  for (const a of ['magma__obd', 'sea_lantern__obd', 'prismarine__obd']) expect(info.anims).toContain(a)
  expect(info.onPage).toBe(true)
  // Tint survives the copy: green, and the same mean as the plain texture.
  expect(info.grass[1]).toBeGreaterThan(info.grass[0])
  expect(info.grass).toEqual(info.grassBase)
  expect(info.leaves[1]).toBeGreaterThan(info.leaves[2])
})

test('/fill and /setblock place the default state, not the placement hook\'s', async ({ page }) => {
  await pad(page)
  const y = PY + 1
  // Aim like a click on an east/west face and look east, so the hook (if it
  // ran) would turn the log to axis=x and the stairs to face east.
  await look(page, { heading: HEADING.east, pitch: 0 })
  const out = await page.evaluate(async ([x, yy, z]) => {
    const { BLOCK_TYPES } = await import('/src/blocks.js')
    const id = (k) => BLOCK_TYPES.find(b => b.key === k).id
    const noa = window.noa
    noa.targetedBlock = { normal: [1, 0, 0], position: [x, yy, z] }
    const pick = noa._pickResult // restored below; see place()
    noa._pickResult = { position: [x + 0.5, yy + 0.7, z + 0.5] }
    const a = window.game.authority
    const fill = await a.requestFill({ from: [x, yy, z], to: [x + 1, yy, z], id: id('oak_log') })
    const set = await a.requestBlockChange({ id: id('stone_stairs'), position: [x, yy, z + 2], cause: 'command' })
    const fur = await a.requestBlockChange({ id: id('furnace'), position: [x + 1, yy, z + 2], cause: 'command' })
    // A click still goes through the hook.
    const placed = await a.requestBlockChange({ id: id('oak_log'), position: [x, yy, z + 4], cause: 'place' })
    noa.targetedBlock = null
    noa._pickResult = pick
    const key = (p) => BLOCK_TYPES.find(b => b.id === noa.getBlock(...p)).key
    return {
      ok: [fill.ok, set.ok, fur.ok, placed.ok],
      fill: [key([x, yy, z]), key([x + 1, yy, z])],
      stairs: key([x, yy, z + 2]), furnace: key([x + 1, yy, z + 2]), placed: key([x, yy, z + 4]),
    }
  }, [CX, y, CZ])
  expect(out.ok).toEqual([true, true, true, true])
  expect(out.fill).toEqual(['oak_log', 'oak_log'])
  expect(out.stairs).toBe('stone_stairs')
  expect(out.furnace).toBe('furnace')
  expect(out.placed).toBe('oak_log_x')
})
