import { test, expect } from './fixtures.js'
import {
  ID, MIN_X, MAX_X, MIN_Z, MAX_Z, SURFACE_Y, SPAWN, getBlock, teleport,
  leaveWorld,
} from './helpers/world.js'
import { shot } from './helpers/shots.js'


test.describe('world generation', () => {
  test('the page boots with no errors, failed requests or 404s', async ({ bootErrors }) => {
    // A 404 on /textures/*.png only renders untextured, so catch it here.
    expect(bootErrors).toEqual([])
  })

  test('the hub is a 128 x 128 patch with an invisible wall around it',
    async ({ page }) => {
      // Bounds come from the helper (overworld 256x256, origin 128/16); 25-orientation asserts the literals.
      const gen = (x, y, z) =>
        page.evaluate(([a, b, c]) => window.game.voxelAt(a, b, c), [x, y, z])

      for (const [x, z] of [[MIN_X, 0], [MAX_X, 0], [0, MIN_Z], [0, MAX_Z]]) {
        expect(await gen(x, SURFACE_Y - 1, z),
          `inside the patch at (${x}, ${z})`).not.toBe(ID.barrier)
      }

      expect(await gen(MIN_X - 1, SURFACE_Y - 1, 0)).toBe(ID.barrier)
      expect(await gen(MAX_X + 1, SURFACE_Y - 1, 0)).toBe(ID.barrier)
      expect(await gen(0, SURFACE_Y - 1, MIN_Z - 1)).toBe(ID.barrier)
      expect(await gen(0, SURFACE_Y - 1, MAX_Z + 1)).toBe(ID.barrier)

      expect(await gen(MIN_X - 1, SURFACE_Y - 1, MIN_Z - 1)).toBe(ID.barrier)

      // The -Z edge is closest to spawn. noa answers 0 (air) for unloaded chunks, so a far edge would pass vacuously. Polled: WebKit may still be loading it.
      await expect.poll(() => getBlock(page, 0, SURFACE_Y - 1, MIN_Z - 1), { timeout: 15_000 })
        .toBe(ID.barrier)
    })

  test('the barrier is solid but draws nothing and cannot be targeted',
    async ({ page }) => {
      // Solid stops you; no material and no pick make it invisible.
      const props = await page.evaluate((id) => ({
        solid: window.noa.registry.getBlockSolidity(id),
        opaque: window.noa.registry.getBlockOpacity(id),
        // noa stores six face materials per block; 0 means "no material".
        material: window.noa.registry.getBlockFaceMaterial(id, 0),
        targetable: window.noa.blockTargetIdCheck(id),
      }), ID.barrier)

      expect(props.solid).toBe(true)
      // opaque:true would cull the terrain faces touching it.
      expect(props.opaque).toBe(false)
      expect(props.material).toBe(0)
      expect(props.targetable).toBe(false)
    })

  test('the ground is vanilla strata: surface, dirt, stone, bedrock, void',
    async ({ page }) => {
      // Hub: plaza over stone at spawn; elsewhere grass, dirt, stone, bedrock, void. Checked via the generator since noa 0 means air or unloaded.
      const gen = (x, y, z) =>
        page.evaluate(([a, b, c]) => window.game.voxelAt(a, b, c), [x, y, z])
      const ids = await page.evaluate(() => window.game.ids)
      const yMin = await page.evaluate(() => window.game.terrain.yMin)

      expect(await gen(0, SURFACE_Y, 11)).toBe(ID.air)
      expect(await gen(0, SURFACE_Y - 1, 11)).toBe(ids.stone_bricks)
      expect(await gen(0, SURFACE_Y - 6, 11)).toBe(ids.stone)

      const col = await page.evaluate(() => {
        const v = window.game.voxelAt, g = window.game.ids.grass
        for (let z = 30; z < 60; z++) for (let x = 30; x < 60; x++) {
          for (let y = 160; y > 128; y--) if (v(x, y, z) !== 0) {
            if (v(x, y, z) === g) return [x, y, z]
            break
          }
        }
        return null
      })
      expect(col, 'no open grass column in the hub\'s south-west quarter').not.toBeNull()
      const [gx, gy, gz] = col
      expect(await gen(gx, gy + 1, gz)).toBe(ID.air)
      expect(await gen(gx, gy - 1, gz)).toBe(ID.dirt)
      let y = gy - 1
      while (await gen(gx, y, gz) === ID.dirt) y--
      expect(gy - y - 1, 'dirt layer depth').toBeGreaterThanOrEqual(2)
      expect(await gen(gx, y, gz)).toBe(ids.stone)

      expect(await gen(gx, yMin, gz)).toBe(ID.bedrock)
      expect(await gen(gx, yMin - 1, gz)).toBe(ID.air)
      expect(await gen(0, yMin, 11)).toBe(ID.bedrock)
    })

  test('the overworld is generated, not an imported asset', async ({ page }) => {
    // Generated terrain: no Mojang generator output ships (DECISIONS.md #1).
    expect(await page.evaluate(() => window.game.terrain.source)).toBe('generated')
  })

  test('the player comes to rest on the hub plaza, at the hub spawn',
    async ({ page }) => {
      // src/poi.js HUB: spawn (0, 11).
      const [x, y, z] = await page.evaluate(() =>
        [...window.noa.ents.getPositionData(window.noa.playerEntity).position])
      expect(y).toBeCloseTo(SURFACE_Y, 2)
      expect(x).toBeCloseTo(SPAWN[0], 3)
      expect(z).toBeCloseTo(SPAWN[2], 3)

      const ids = await page.evaluate(() => window.game.ids)
      expect(await getBlock(page, Math.floor(x), SURFACE_Y - 1, Math.floor(z))).toBe(ids.stone_bricks)
      expect(await getBlock(page, Math.floor(x), SURFACE_Y, Math.floor(z))).toBe(ID.air)
      expect(await getBlock(page, Math.floor(x), SURFACE_Y + 1, Math.floor(z))).toBe(ID.air)
    })

  test('the world renders something other than a blank canvas', async ({ page }) => {
    // Visual: a canvas existing passes even when swiftshader never came up.
    await shot(page, 'world-noon')
  })
})

// An emptiness probe passes vacuously when asked wrong, so every census asserts its sample size first.
test.describe('the default world is the hub', () => {
  // One booted page per worker: return to the default world after each test.
  test.afterEach(async ({ page }) => { await leaveWorld(page) })

  // Reads the generator, not noa.getBlock: only a few hundred of 16384 columns are resident. Returns its sample size.
  const survey = (page, surfaceY) => page.evaluate((y0) => {
    const v = window.game.voxelAt
    const t = window.game.terrain
    let columns = 0, sampled = 0, above = 0, grass = 0, green = 0
    const x0 = -t.originX, z0 = -t.originZ
    const GRASS = window.game.ids.grass
    for (let z = z0; z < z0 + t.depth; z++) {
      for (let x = x0; x < x0 + t.width; x++) {
        columns++
        if (v(x, y0 - 1, z) === GRASS) grass++
        // grass counts the preset level, green counts any grass in the column (hills move it).
        let hasGrass = false
        for (let y = y0 - 4; y <= t.yTop; y++) {
          if (y >= y0) sampled++
          const id = v(x, y, z)
          if (y >= y0 && id !== 0) above++
          if (id === GRASS) hasGrass = true
        }
        if (hasGrass) green++
      }
    }
    return { columns, sampled, above, grass, green, world: t.dimension }
  }, surfaceY)

  test('the hub is standing in the default world, and no POI is', async ({ page }) => {
    // Hub is 128 x 128; POIs are separate dimensions (src/poi.js).
    const s = await survey(page, SURFACE_Y)
    expect(s.world).toBe('overworld')
    expect(s.columns).toBe(128 * 128)
    expect(s.green).toBeGreaterThan(128 * 128 / 2)
    expect(s.above).toBeGreaterThan(1_000)

    const signs = await page.evaluate(() => {
      const v = window.game.voxelAt, names = window.game.ids
      const signIds = new Set(Object.entries(names).filter(([k]) => k.includes('sign')).map(([, n]) => n))
      let n = 0
      for (let z = -40; z <= 20; z++) for (let x = -32; x <= 32; x++)
        for (let y = 136; y < 142; y++) if (signIds.has(v(x, y, z))) n++
      return n
    })
    expect(signs, 'six travel signs and four plaques round the plaza').toBeGreaterThanOrEqual(10)
  })
})
