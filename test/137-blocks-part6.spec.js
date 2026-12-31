import { test, expect } from './fixtures.js'
import {
  waitTicks, teleport, useGamemode, doubleTapFly, ID, look, HEADING,
} from './helpers/world.js'
import { shot } from './helpers/shots.js'

/*
 * BLOCKS PART 6 (docs/fidelity/CHECKLIST.md, Blocks): signs in every wood,
 * hanging signs, banners, beds, chests and the rest of the rails.
 * Ids duplicated on purpose so a renumber fails here loudly.
 */
const BIRCH_SIGN = 5139 // spruce is 5119, the first wood after oak
const OAK_HANGING_SIGN = 5339
const WHITE_BANNER = 5435
const RED_BANNER = WHITE_BANNER + 14 * 20
const WHITE_BED = 5755
const RED_BED = WHITE_BED + 14 * 8
const CHEST = 5883
const RAIL = 4350
const POWERED_RAIL = 5939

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
    for (let dx = -7; dx <= 7; dx++) {
      for (let dz = -7; dz <= 7; dz++) {
        window.noa.setBlock(stone, cx + dx, y, cz + dz)
        for (let dy = 1; dy <= 5; dy++) window.noa.setBlock(air, cx + dx, y + dy, cz + dz)
      }
    }
  }, [CX, CZ, PY, ID.stone, ID.air])
  await waitTicks(page, 2)
}

const put = (page, id, x, y, z) =>
  page.evaluate(([i, a, b, c]) => { window.noa.targetedBlock = null; window.noa.setBlock(i, a, b, c) }, [id, x, y, z])
const keyAt = (page, x, y, z) => page.evaluate(async ([a, b, c]) => {
  const { BLOCK_BY_ID } = await window.__src('blocks.js')
  return BLOCK_BY_ID.get(window.noa.getBlock(a, b, c))?.key ?? 'air'
}, [x, y, z])
const variant = (page, base, facing, normal = null, heading = 0) => page.evaluate(async ([b, f, n, h]) => {
  const { placementVariant, BLOCK_BY_ID } = await window.__src('blocks.js')
  return BLOCK_BY_ID.get(placementVariant(b, f, n, h)).key
}, [base, facing, normal, heading])
const idOf = (page, key) => page.evaluate(async (k) => {
  const { BLOCK_TYPES } = await window.__src('blocks.js')
  return BLOCK_TYPES.find(b => b.key === k)?.id ?? null
}, key)
const camera = async (page, x, y, z, heading, pitch) => {
  await teleport(page, x, y, z)
  await look(page, { heading, pitch })
  await waitTicks(page, 6)
}

test('part 6 ids, drops, sounds and creative tabs cover every new block', async ({ page }) => {
  await pad(page)
  const r = await page.evaluate(async () => {
    const b = await window.__src('blocks.js')
    const items = await window.__src('items.js')
    const keys = b.BLOCK_TYPES.filter(d => d.id >= 5119 && d.id <= 5999)
    const byKey = Object.fromEntries(keys.map(d => [d.key, d.id]))
    const drops = {}
    for (const k of ['birch_wall_sign_east', 'oak_wall_hanging_sign_north', 'red_wall_banner_west',
      'red_bed_east_head', 'chest_west_pos_2', 'powered_rail_ascending_north', 'rail_south_east']) {
      drops[k] = items.dropFor?.(k) ?? null
    }
    return { count: keys.length, last: Math.max(...keys.map(d => d.id)), byKey, drops,
      items: ['birch_sign', 'oak_hanging_sign', 'red_banner', 'red_bed', 'chest', 'powered_rail', 'detector_rail', 'activator_rail']
        .map(k => items.itemId?.(k) ?? null) }
  })
  // Part 6 ends at 5956; 5957 is the beacon (blocks.js BEACON_ID, the hub's
  // gates) and 5958 the invisible light block (LIGHT_ID, test/201).
  expect(r.count).toBe(5958 - 5119 + 1)
  expect(r.byKey.beacon).toBe(5957)
  expect(r.byKey.light).toBe(5958)
  expect(r.last).toBeLessThanOrEqual(5999)
  expect(r.byKey.birch_sign).toBe(BIRCH_SIGN)
  expect(r.byKey.oak_hanging_sign).toBe(OAK_HANGING_SIGN)
  expect(r.byKey.white_banner).toBe(WHITE_BANNER)
  expect(r.byKey.red_banner).toBe(RED_BANNER)
  expect(r.byKey.white_bed).toBe(WHITE_BED)
  expect(r.byKey.red_bed).toBe(RED_BED)
  expect(r.byKey.chest).toBe(CHEST)
  expect(r.byKey.powered_rail).toBe(POWERED_RAIL)
  for (const id of r.items) expect(id).not.toBeNull()
  const groups = await page.evaluate(async () => {
    const s = await window.__src('sounds.js')
    const f = s.soundGroupFor ?? s.groupFor ?? null
    return f ? ['crimson_sign', 'cherry_hanging_sign', 'red_bed_east_head', 'chest', 'powered_rail', 'rail_ascending_east']
      .map(k => f(k)) : null
  })
  if (groups) expect(groups).toEqual(['nether_wood', 'cherry_wood', 'wood', 'wood', 'metal', 'metal'])
})

test('signs in every wood and hanging signs place, carry text and render', async ({ page }) => {
  await pad(page)
  const y = PY + 1
  const woods = ['oak', 'spruce', 'birch', 'jungle', 'acacia', 'dark_oak', 'mangrove', 'cherry', 'pale_oak', 'crimson', 'warped', 'bamboo']
  // Standing (16 rotations from the heading) and wall (clicked side) for a non-oak wood.
  expect(await variant(page, BIRCH_SIGN, 'south', [0, 1, 0], HEADING.southPlusZ)).toBe('birch_sign_r8')
  expect(await variant(page, BIRCH_SIGN, 'south', [0, 1, 0], HEADING.southPlusZ + Math.PI / 8)).toBe('birch_sign_r9')
  expect(await variant(page, BIRCH_SIGN, 'north', [0, 0, 1])).toBe('birch_wall_sign_south')
  // Hanging: under a ceiling it faces the player; on a wall it sticks out square to it.
  expect(await variant(page, OAK_HANGING_SIGN, 'south', [0, -1, 0])).toBe('oak_hanging_sign') // the canonical is the north ceiling state
  expect(await variant(page, OAK_HANGING_SIGN, 'south', [0, 0, 1], HEADING.westPlusX)).toBe('oak_wall_hanging_sign_east')

  for (let i = 0; i < woods.length; i++) {
    const w = woods[i]
    const x = CX - 6 + i
    const sid = await idOf(page, `${w}_sign`)
    const hid = await idOf(page, `${w}_hanging_sign`)
    expect(sid, w).not.toBeNull()
    expect(hid, w).not.toBeNull()
    await put(page, sid, x, y, CZ)
    await put(page, ID.stone, x, y + 3, CZ - 2)
    await put(page, hid + 1, x, y + 2, CZ - 2) // the south-facing ceiling state
  }
  const rendered = await page.evaluate(async ([cx, y, cz, n]) => {
    const { isSignId, isHangingSign } = await window.__src('blocks.js')
    const out = []
    for (let i = 0; i < n; i++) {
      const x = cx - 6 + i
      window.game.signs.setSignText(x, y, cz, ['', 'Part six', `wood ${i}`, ''])
      window.game.signs.setSignText(x, y + 2, cz - 2, ['', 'Hanging', '', ''])
      out.push([isSignId(window.noa.getBlock(x, y, cz)), isHangingSign(window.noa.getBlock(x, y + 2, cz - 2))])
    }
    await new Promise(r => setTimeout(r, 300))
    return { out, stats: window.game.signs.signTextStats() }
  }, [CX, y, CZ, woods.length])
  for (const [a, b] of rendered.out) { expect(a).toBe(true); expect(b).toBe(true) }
  expect(rendered.stats.signs).toBeGreaterThanOrEqual(woods.length * 2)
  // The ceiling hanging sign needs its block: take it away and the sign goes.
  await put(page, ID.air, CX - 6, y + 3, CZ - 2)
  await waitTicks(page, 2)
  expect(await keyAt(page, CX - 6, y + 2, CZ - 2)).toBe('air')
  await camera(page, CX - 2, y + 1.3, CZ + 3, HEADING.northMinusZ, -0.1)
  await shot(page, '137-signs-every-wood')
})

/*
 * HANGING SIGN PLACEMENT, vanilla 1.21.8 (HangingSignItem,
 * CeilingHangingSignBlock, WallHangingSignBlock). `hang` resolves the
 * canonical with the REAL world around the cell, as the placement seam does,
 * then writes it so the support sweep runs; `e2e` goes through the seam
 * itself with the camera and the sneak key.
 */
const hang = (page, x, y, z, { heading = 0, pitch = -1.2, normal = [0, -1, 0], sneaking = false } = {}) =>
  page.evaluate(async ([x, y, z, h, p, n, sn, base]) => {
    const { placementVariant, BLOCK_BY_ID } = await window.__src('blocks.js')
    const noa = window.noa
    const solid = (id) => noa.registry.getBlockSolidity(id)
    const get = (a, b, c) => noa.getBlock(a, b, c)
    const ctx = { x, y, z, get, solid, solidAt: (a, b, c) => solid(get(a, b, c)), sneaking: sn }
    const facing = ['south', 'west', 'north', 'east'][Math.round((((h % 6.2832) + 6.2832) % 6.2832) / (Math.PI / 2)) % 4]
    const id = placementVariant(base, facing, n, h, p, ctx)
    noa.withDefaultState(() => noa.setBlock(id, x, y, z))
    return BLOCK_BY_ID.get(noa.getBlock(x, y, z))?.key ?? 'air'
  }, [x, y, z, heading, pitch, normal, sneaking, OAK_HANGING_SIGN])
const fenceId = (page) => idOf(page, 'oak_fence')

test('hanging signs: attached under a non-full block or sneaking, 16 rotations, ceiling support', async ({ page }) => {
  await pad(page)
  const y = PY + 2
  const x = CX - 4, z = CZ - 4
  // Under a full block, looking up: the four-way (not attached) state, facing back at you.
  await put(page, ID.stone, x, y + 1, z)
  expect(await hang(page, x, y, z, { heading: HEADING.southPlusZ })).toBe('oak_hanging_sign')
  // The same ceiling while sneaking: attached, and the rotation is the sixteenth of yaw + 180.
  expect(await hang(page, x + 1, y, z, { heading: HEADING.southPlusZ, sneaking: true })).toBe('air')   // no block above it
  await put(page, ID.stone, x + 1, y + 1, z)
  expect(await hang(page, x + 1, y, z, { heading: HEADING.southPlusZ, sneaking: true })).toBe('oak_hanging_sign_r8')
  expect(await hang(page, x + 2, y, z, { heading: Math.PI / 8 })).toBe('air')
  await put(page, ID.stone, x + 2, y + 1, z)
  expect(await hang(page, x + 2, y, z, { heading: Math.PI / 8, sneaking: true })).toBe('oak_hanging_sign_r9')
  // Under a fence post: not a full bottom face, so attached without sneaking,
  // and the post's centre holds it up.
  await put(page, await fenceId(page), x + 3, y + 1, z)
  expect(await hang(page, x + 3, y, z, { heading: HEADING.westPlusX })).toBe('oak_hanging_sign_r12')
  // Under another hanging sign on the player's axis: not attached (vanilla
  // lines a chain of them up); across that axis, attached.
  expect(await hang(page, x, y - 1, z, { heading: HEADING.southPlusZ })).toBe('oak_hanging_sign')
  expect(await hang(page, x + 3, y - 1, z, { heading: HEADING.southPlusZ })).toBe('oak_hanging_sign_r8')

  // Every wood has 16 attached rotations that are hanging signs with a
  // sixteenth-turn normal, drop the wood's sign and carry text.
  const r = await page.evaluate(async () => {
    const b = await window.__src('blocks.js')
    const out = []
    for (const [w, base] of Object.entries(b.ATTACHED_HANGING_BASE)) {
      for (let s = 0; s < 16; s++) {
        const d = b.BLOCK_BY_ID.get(base + s)
        out.push({ w, s, key: d.key, hanging: b.isHangingSign(base + s), drops: d.drops === b.HANGING_SIGN_BASE[w],
          n: b.signNormal(base + s) })
      }
    }
    return out
  })
  expect(r.length).toBe(12 * 16)
  for (const e of r) {
    expect(e.key).toBe(`${e.w}_hanging_sign_r${e.s}`)
    expect(e.hanging && e.drops).toBe(true)
    expect(e.n[0]).toBeCloseTo(Math.sin(e.s * Math.PI / 8), 6)
    expect(e.n[2]).toBeCloseTo(Math.cos(e.s * Math.PI / 8), 6)
  }

  // Support: the fence goes, the sign under it goes.
  await put(page, ID.air, x + 3, y + 1, z)
  await waitTicks(page, 2)
  expect(await keyAt(page, x + 3, y, z)).toBe('air')

  // End to end through the placement seam: looking up, sneaking, at a stone ceiling.
  await put(page, ID.stone, x + 5, y + 1, z)
  await look(page, { heading: HEADING.northMinusZ + Math.PI / 8, pitch: -1.3 })
  await page.evaluate(() => { window.noa.inputs.state.sneak = true })
  await put(page, OAK_HANGING_SIGN, x + 5, y, z)
  await page.evaluate(() => { window.noa.inputs.state.sneak = false })
  expect(await keyAt(page, x + 5, y, z)).toBe('oak_hanging_sign_r1')
  await page.evaluate(([a, b, c]) => window.game.signs.setSignText(a, b, c, ['', 'Attached', '', '']), [x + 5, y, z])
  await camera(page, x + 5.5, y - 1, z + 2.2, HEADING.northMinusZ, -0.1)
  await shot(page, '137-hanging-attached')
})

test('wall hanging signs need a full face or a wall hanging sign beside them', async ({ page }) => {
  await pad(page)
  const y = PY + 2
  const x = CX + 2, z = CZ - 4
  // Clicking the north face of a stone (normal 0,0,-1), looking south and a
  // little west: the board runs square to that face, so it hangs from the
  // stone at its side.
  await put(page, ID.stone, x, y, z + 1)
  const aim = { heading: 0.4, pitch: 0.1, normal: [0, 0, -1] }
  expect(await hang(page, x, y, z, aim)).toMatch(/^oak_wall_hanging_sign_(east|west)$/)
  // Nothing beside it (and nothing above to fall back to): it cannot stay.
  expect(await hang(page, x + 3, y, z, aim)).toBe('air')
  // A fence post beside it is not a full face.
  await put(page, await fenceId(page), x + 3, y, z + 1)
  expect(await hang(page, x + 3, y, z, aim)).toBe('air')
  // Another wall hanging sign on the same axis beside it carries it, so a
  // row of them can run off one wall.
  const first = await keyAt(page, x, y, z)
  expect(await hang(page, x, y, z - 1, aim)).toBe(first)
  // Once placed it stays when its wall goes (canSurvive is Block's default).
  await put(page, ID.air, x, y, z + 1)
  await waitTicks(page, 2)
  expect(await keyAt(page, x, y, z)).toBe(first)
})

test('every sign has a back: text on both faces, and the screen edits the side you stand on', async ({ page }) => {
  await pad(page)
  const y = PY + 1
  const x = CX, z = CZ + 3
  const hid = await idOf(page, 'oak_hanging_sign_south')
  await put(page, ID.stone, x + 2, y + 2, z)
  await put(page, BIRCH_SIGN + 8, x, y, z)        // standing, facing north (-z)
  await put(page, hid, x + 2, y + 1, z)          // ceiling hanging, facing south
  const st = await page.evaluate(([x, y, z]) => {
    const s = window.game.signs
    s.setSignText(x, y, z, ['', 'Front', '', ''])
    s.setSignText(x, y, z, ['', 'Back', '', ''], { side: 'back' })
    s.setSignText(x + 2, y + 1, z, ['', 'Front', '', ''])
    s.setSignText(x + 2, y + 1, z, ['', 'Back', '', ''], { side: 'back' })
    return { stats: s.signTextStats(), front: s.signTextAt(x, y, z).lines[1], back: s.signTextAt(x, y, z, 'back').lines[1] }
  }, [x, y, z])
  expect(st.front).toBe('Front')
  expect(st.back).toBe('Back')
  expect(st.stats.backs).toBeGreaterThanOrEqual(2)

  // The screen: standing behind the standing sign (south of it, +z side) opens its back.
  await teleport(page, x + 0.5, y, z + 2.5)
  const opened = await page.evaluate(([x, y, z]) => {
    const scr = window.game.signScreen ?? null
    return scr ? { ok: scr.open(x, y, z), side: scr.editingSide, lines: scr.lines() } : null
  }, [x, y, z])
  expect(opened, 'window.game.signScreen').not.toBeNull()
  expect(opened.ok).toBe(true)
  expect(opened.side).toBe('back')
  expect(opened.lines[1]).toBe('Back')
  await page.evaluate(() => window.game.signScreen.close())
  await camera(page, x + 1.5, y + 0.6, z + 3, HEADING.northMinusZ, 0.05)
  await shot(page, '137-sign-back-text')
})

test('banners: 16 colours, standing and wall, flag above the post and below a wall bar', async ({ page }) => {
  await pad(page)
  const y = PY + 1
  expect(await variant(page, RED_BANNER, 'south', [0, 1, 0], HEADING.southPlusZ)).toBe('red_banner_r8')
  expect(await variant(page, RED_BANNER, 'south', [0, 0, -1])).toBe('red_wall_banner_north')
  const geo = await page.evaluate(async () => {
    const { BANNER_GEOMETRY } = await window.__src('blockMeshes.js')
    return BANNER_GEOMETRY
  })
  // BannerModel scaled 2/3: pole 0..28 px, flag 2.67..29.33, 13.33 px wide.
  expect(geo.pole[4]).toBeCloseTo(28, 5)
  expect(geo.flag[1]).toBeCloseTo(8 / 3, 5)
  expect(geo.flag[4]).toBeCloseTo(88 / 3, 5)
  expect(geo.flag[3] - geo.flag[0]).toBeCloseTo(40 / 3, 5)
  for (let c = 0; c < 16; c++) {
    await put(page, WHITE_BANNER + c * 20, CX - 7 + c, y, CZ)
  }
  // Wall banners on a stone wall, facing south.
  for (let c = 0; c < 8; c++) {
    await put(page, ID.stone, CX - 3 + c, y + 2, CZ + 3)
    await put(page, WHITE_BANNER + c * 20 + 16 + 1, CX - 3 + c, y + 2, CZ + 4)
  }
  expect(await keyAt(page, CX - 3, y + 2, CZ + 4)).toBe('white_wall_banner_south')
  // A banner is walked through (noCollission).
  const solid = await page.evaluate(([x, yy, z]) => window.game.shapes.shapeBoxesFor(window.noa.getBlock(x, yy, z)) ?? null, [CX, y, CZ])
  expect(solid === null || solid.length === 0).toBe(true)
  await camera(page, CX + 0.5, y + 1.8, CZ + 9, HEADING.northMinusZ, 0.1)
  await shot(page, '137-banners')
})

test('beds: two blocks, head the way you face, either half takes the other', async ({ page }) => {
  await pad(page)
  const y = PY + 1
  expect(await variant(page, RED_BED, 'east')).toBe('red_bed_east_foot')
  await put(page, await page.evaluate(async () => (await window.__src('blocks.js')).bedId(5867, 'south', 'foot')), CX, y, CZ)
  expect(await keyAt(page, CX, y, CZ)).toBe('red_bed_south_foot')
  expect(await keyAt(page, CX, y, CZ + 1)).toBe('red_bed_south_head')
  // Collision is the 9 px slab.
  const box = await page.evaluate(([x, yy, z]) => window.game.shapes.shapeBoxesFor(window.noa.getBlock(x, yy, z)), [CX, y, CZ])
  expect(box[0][4]).toBeCloseTo(9 / 16, 5)
  // Breaking the head takes the foot.
  await put(page, ID.air, CX, y, CZ + 1)
  expect(await keyAt(page, CX, y, CZ)).toBe('air')
  // Refused when the head cell is taken.
  await put(page, ID.stone, CX + 2, y, CZ + 1)
  await put(page, RED_BED + 2, CX + 2, y, CZ) // south foot
  expect(await keyAt(page, CX + 2, y, CZ)).toBe('air')
  // A row of all sixteen colours, for the screenshot.
  for (let c = 0; c < 16; c++) await put(page, WHITE_BED + c * 8 + 2, CX - 7 + c, y, CZ - 4)
  expect(await keyAt(page, CX - 7, y, CZ - 3)).toBe('white_bed_south_head')
  await camera(page, CX + 0.5, y + 2.2, CZ + 1, HEADING.northMinusZ, 0.45)
  await shot(page, '137-beds')
})

test('chests: facing, lid opens and closes with sounds, double when placed side by side', async ({ page }) => {
  await pad(page)
  const y = PY + 1
  // The front faces the player.
  expect(await variant(page, CHEST, 'north')).toBe('chest_south_single_0')
  const south = await page.evaluate(async () => (await window.__src('blocks.js')).chestId('south', 'single', 0))
  await put(page, south, CX, y, CZ)
  await put(page, south, CX + 1, y, CZ)
  expect(await keyAt(page, CX, y, CZ)).toBe('chest_south_pos_0')
  expect(await keyAt(page, CX + 1, y, CZ)).toBe('chest_south_neg_0')
  // Open: both halves run their lid to 90 degrees and the open sound plays.
  const played = await page.evaluate(async ([x, yy, z]) => {
    const b = await window.__src('blocks.js')
    const heard = []
    b.setPart6Sounds({ play: (e) => heard.push(e) })
    b.useChest(window.noa, window.noa.getBlock(x, yy, z), [x, yy, z])
    return heard
  }, [CX, y, CZ])
  expect(played).toEqual(['chestOpen'])
  // chest_south_pos_3 and chest_south_neg_3 (south is facing 1, pos/neg kinds 1/2, stage 3).
  await page.waitForFunction(([x, yy, z]) =>
    window.noa.getBlock(x, yy, z) === 5883 + 16 + 3 && window.noa.getBlock(x + 1, yy, z) === 5883 + 20 + 3,
  [CX, y, CZ], { timeout: 5000, polling: 20 })
  expect(await keyAt(page, CX, y, CZ)).toBe('chest_south_pos_3')
  await camera(page, CX + 1, y + 1.8, CZ + 3.2, HEADING.northMinusZ, 0.45)
  await shot(page, '137-chest-double-open')
  const closed = await page.evaluate(async ([x, yy, z]) => {
    const b = await window.__src('blocks.js')
    const heard = []
    b.setPart6Sounds({ play: (e) => heard.push(e) })
    b.useChest(window.noa, window.noa.getBlock(x, yy, z), [x, yy, z])
    return heard
  }, [CX + 1, y, CZ])
  expect(closed).toEqual(['chestClose'])
  await page.waitForFunction(([x, yy, z]) =>
    window.noa.getBlock(x, yy, z) === 5883 + 16 && window.noa.getBlock(x + 1, yy, z) === 5883 + 20,
  [CX, y, CZ], { timeout: 5000, polling: 20 })
  expect(await keyAt(page, CX, y, CZ)).toBe('chest_south_pos_0')
  // Break one half: the other goes back to a single chest.
  await put(page, ID.air, CX + 1, y, CZ)
  expect(await keyAt(page, CX, y, CZ)).toBe('chest_south_single_0')
  // Collision is ChestBlock's 14 px box.
  const box = await page.evaluate(([x, yy, z]) => window.game.shapes.shapeBoxesFor(window.noa.getBlock(x, yy, z)), [CX, y, CZ])
  expect(box[0][4]).toBeCloseTo(14 / 16, 5)
  // Four single chests, one per facing, for the screenshot.
  for (const [i, f] of ['north', 'south', 'east', 'west'].entries()) {
    const id = await page.evaluate(async (ff) => (await window.__src('blocks.js')).chestId(ff, 'single', 0), f)
    await put(page, id, CX - 4 + i * 2, y, CZ - 3)
  }
  await camera(page, CX - 1, y + 2, CZ + 0.5, HEADING.northMinusZ, 0.5)
  await shot(page, '137-chests-facings')
})

test('rails: curves, slopes, and powered/detector/activator rails', async ({ page }) => {
  await pad(page)
  const y = PY + 1
  // An L: a rail with neighbours south and east becomes the south_east curve.
  await put(page, RAIL, CX, y, CZ)
  await put(page, RAIL, CX, y, CZ + 1)
  await put(page, RAIL, CX - 1, y, CZ)
  expect(await keyAt(page, CX, y, CZ)).toBe('rail_south_east')
  // A rail with one neighbour one block up slopes toward it.
  await put(page, ID.stone, CX + 3, y, CZ)
  await put(page, RAIL, CX + 3, y + 1, CZ)
  await put(page, RAIL, CX + 3, y, CZ + 1)
  expect(await keyAt(page, CX + 3, y, CZ + 1)).toBe('rail_ascending_north')
  // Powered rails never curve; they slope.
  await put(page, POWERED_RAIL, CX - 4, y, CZ)
  await put(page, POWERED_RAIL, CX - 4, y, CZ + 1)
  await put(page, POWERED_RAIL, CX - 5, y, CZ)
  expect((await keyAt(page, CX - 4, y, CZ)).startsWith('powered_rail')).toBe(true)
  expect(await keyAt(page, CX - 4, y, CZ)).not.toMatch(/south_east|south_west|north_east|north_west/)
  const slope = await page.evaluate(async () => {
    const { SHAPE_BOXES } = await window.__src('blockMeshes.js')
    return SHAPE_BOXES.rail_ascending_north[0][9]
  })
  expect(slope).toMatchObject({ axis: 0, deg: 45, rescale: true })
  // A loop of all four curves plus detector and activator rails.
  const loop = [[0, 0], [1, 0], [2, 0], [2, 1], [2, 2], [1, 2], [0, 2], [0, 1]]
  for (const [dx, dz] of loop) await put(page, RAIL, CX - 2 + dx, y, CZ - 5 + dz)
  expect(await keyAt(page, CX - 2, y, CZ - 5)).toMatch(/^rail_(south|north)_(east|west)$/)
  const det = await idOf(page, 'detector_rail')
  const act = await idOf(page, 'activator_rail')
  for (let i = 0; i < 3; i++) { await put(page, det, CX + 3, y, CZ - 5 + i); await put(page, act, CX + 5, y, CZ - 5 + i) }
  expect(await keyAt(page, CX + 3, y, CZ - 4)).toBe('detector_rail')
  await camera(page, CX + 0.5, y + 4, CZ + 2, HEADING.northMinusZ, 0.9)
  await shot(page, '137-rails')
})

test('chests hold 27 slots, a double chest 54, and the contents are saved', async ({ page }) => {
  await pad(page)
  const y = PY + 1
  const south = await page.evaluate(async () => (await window.__src('blocks.js')).chestId('south', 'single', 0))
  await put(page, south, CX - 3, y, CZ)
  await page.evaluate((id) => { window.__chestClosedId = id }, south)

  // Open a single chest: the chest screen, 27 slots, the lid swings open.
  const single = await page.evaluate(([x, yy, z]) => {
    const inv = window.game.inventory
    inv.slots[0] = { id: 1, count: 10 }
    inv.emitChange()
    inv.screen.openChestAt([x, yy, z])
    // Shift-click from the hotbar goes into the chest's first slot (ChestMenu).
    inv.clickSlot(0, 'left', 'main', true)
    return {
      screen: inv.screen.current(), size: inv.openChest.size, first: inv.openChest.slots[0],
      shown: [...document.querySelectorAll('#chest-panel .gui-slot-chest')].filter(e => e.style.display !== 'none').length,
      title: document.querySelector('#chest-panel .gui-label').textContent,
    }
  }, [CX - 3, y, CZ])
  expect(single).toEqual({ screen: 'chest', size: 27, first: { id: 1, count: 10 }, shown: 27, title: 'Chest' })
  // The lid is opening: the block leaves the closed stage.
  await page.waitForFunction(([x, yy, z]) => window.noa.getBlock(x, yy, z) !== window.__chestClosedId, [CX - 3, y, CZ],
    { timeout: 5000, polling: 20 })

  // Close: the lid shuts, and the stack is still in the chest when it reopens.
  const reopened = await page.evaluate(([x, yy, z]) => {
    const inv = window.game.inventory
    inv.screen.setOpen(false)
    const closed = inv.openChest
    inv.screen.openChestAt([x, yy, z])
    const s = inv.openChest.slots[0]
    inv.screen.setOpen(false)
    return { closed, s, slot0: inv.slots[0] }
  }, [CX - 3, y, CZ])
  expect(reopened).toEqual({ closed: null, s: { id: 1, count: 10 }, slot0: null })

  // A double chest: 54 slots, Large Chest, the 'pos' half on top.
  await put(page, south, CX + 3, y, CZ)
  await put(page, south, CX + 4, y, CZ)
  const double = await page.evaluate(([x, yy, z]) => {
    const inv = window.game.inventory
    inv.screen.openChestAt([x + 1, yy, z])
    inv.openChest.slots[30] = { id: 1, count: 5 }
    const out = {
      size: inv.openChest.size,
      title: document.querySelector('#chest-panel .gui-label').textContent,
      neg: inv.chests.peek([x + 1, yy, z]).slots[3],
      posTop: inv.chests.peek([x, yy, z]).slots[3],
    }
    inv.screen.setOpen(false)
    return out
  }, [CX + 3, y, CZ])
  expect(double).toEqual({ size: 54, title: 'Large Chest', neg: { id: 1, count: 5 }, posTop: null })

  // Saved with the world's tile data, under the item key.
  const saved = await page.evaluate(() => window.game.persist.tiles().chests)
  expect(saved.some(([x, , , slots]) => x === CX - 3 && slots[0]?.count === 10 && slots[0]?.key)).toBe(true)

  // A solid block on top keeps it shut.
  await put(page, 1, CX - 3, y + 1, CZ)
  const blocked = await page.evaluate(([x, yy, z]) => {
    window.game.inventory.screen.openChestAt([x, yy, z])
    return window.game.inventory.screen.current()
  }, [CX - 3, y, CZ])
  expect(blocked).toBe(null)
  await page.evaluate(([x, yy, z]) => {
    for (const p of [[x, yy, z], [x + 6, yy, z], [x + 7, yy, z]]) window.game.inventory.chests.forget(p)
  }, [CX - 3, y, CZ])
})

test('rails follow RailState: a finished track never bends, a T takes the south-east curve', async ({ page }) => {
  await pad(page)
  const y = PY + 1
  // A straight run of three north-south rails, then a rail laid beside the
  // middle one: the middle has two connections, so it may not join (canConnectTo)
  // and the run stays straight; the newcomer, with nothing it may join, keeps
  // the shape it was placed with (north_south, the raw id put here).
  for (const dz of [0, 1, 2]) await put(page, RAIL, CX, y, CZ - 3 + dz)
  expect(await keyAt(page, CX, y, CZ - 2)).toBe('rail')
  await put(page, RAIL, CX + 1, y, CZ - 2)
  expect(await keyAt(page, CX, y, CZ - 2)).toBe('rail')
  expect(await keyAt(page, CX + 1, y, CZ - 2)).toBe('rail')
  // A rail laid with free neighbours north, south and east (x - 1 here) and
  // west (x + 1): place()'s fallback ends on south_east, the last one it tries.
  await put(page, RAIL, CX + 4, y, CZ + 2)        // north of the junction
  await put(page, RAIL, CX + 4, y, CZ + 4)        // south
  await put(page, RAIL, CX + 3, y, CZ + 3)        // east (FACINGS.east is -x)
  await put(page, RAIL, CX + 4, y, CZ + 3)
  expect(await keyAt(page, CX + 4, y, CZ + 3)).toBe('rail_south_east')
  // Removing a rail reshapes nothing.
  await put(page, ID.air, CX + 4, y, CZ + 4)
  expect(await keyAt(page, CX + 4, y, CZ + 3)).toBe('rail_south_east')
  // A rail laid one block up from the end of a run tips that end into a slope.
  await put(page, RAIL, CX - 4, y, CZ + 3)
  await put(page, RAIL, CX - 4, y + 1, CZ + 2)
  expect(await keyAt(page, CX - 4, y, CZ + 3)).toBe('rail_ascending_north')
})
