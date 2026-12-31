import { test, expect } from './fixtures.js'
import {
  ID, MIN_X, MAX_X, MIN_Z, MAX_Z, SURFACE_Y, SPAWN, getBlock, teleport,
  BUILT_WORLD, enterWorld, leaveWorld,
} from './helpers/world.js'
import { shot } from './helpers/shots.js'
/* The plot table, read rather than copied. src/builds/plots.js is plain data
 * with no imports of its own, which is why a spec (and src/island.js) may
 * read it without dragging Babylon in. It describes claude-opus-5-1, not this
 * world -- which is exactly why the last two tests in this file can use it to
 * tell the two apart. */
import {
  SPAWN_PATCH_X, SPAWN_PATCH_Z, ORIGIN_X, ORIGIN_Z,
} from '../src/builds/plots.js'

/*
 * THIS FILE DESCRIBES A BARE WORLD, and it has now described one twice.
 *
 * For one day the overworld was the eight-stage timeline and every assertion
 * here moved out of its way: the Classic Flat ladder was read at a margin
 * column no plot may touch, the barrier probe moved to the edge nearest the
 * road, and the landing test asserted paving under your feet. The owner
 * looked at that world and asked for it to be kept under a name while the
 * default went back to flat ground he can build on himself.
 *
 * So every one of those assertions came back to the spawn column, and the
 * file grew the two tests it did NOT have before: that the default world is
 * empty EVERYWHERE rather than merely empty where we happened to look, and
 * that the eight stages really are still standing in claude-opus-5-1. Moving
 * eight builds between worlds and quietly losing the coverage of them is the
 * failure this pass could most easily have shipped.
 */

test.describe('world generation', () => {
  test('the page boots with no errors, failed requests or 404s', async ({ bootErrors }) => {
    // Missing textures land here first: a 404 on /textures/*.png never throws,
    // it just renders the block untextured, which no numeric assertion sees.
    expect(bootErrors).toEqual([])
  })

  test('the hub is a 128 x 128 patch with an invisible wall around it',
    async ({ page }) => {
      /*
       * REWRITTEN TWICE, not relaxed once. This used to assert an 80x80 island
       * with open void past its rim, then a 128x128 patch running -87..40 on
       * x and -56..71 on z. The overworld is 256x256 now, at origin 128/16:
       * x runs -128..127 (symmetric, spawn in the middle) and z runs -16..239
       * (not symmetric, spawn at the START of the walk). Both facts are read
       * from the helper rather than typed here, and 25-orientation asserts
       * the literals.
       *
       * (It ran -40..87 until the terrain asset stopped being mirrored in X.
       * Same patch, same spawn column, reached from the other end. The bounds
       * then survived the overworld going from imported terrain to a generated
       * superflat UNCHANGED, which is the point of deriving them from the
       * patch origin rather than from what happens to be in the asset.)
       *
       * What is NOT relaxed: one block past each edge is still checked, and it
       * is now the barrier rather than air. Off by one here and either you can
       * walk into the void or the wall eats a column of real terrain.
       *
       * ASKED OF THE GENERATOR, not of noa.getBlock, for the reason the strata
       * test below spells out at length: getBlock answers 0 for a chunk that is
       * not resident, and 0 is also air. The far corner is 239 blocks out, past
       * noa's horizontal load range from spawn, so the old getBlock version of
       * this went from "there is a wall there" to "there is nothing loaded
       * there" the moment the world's long axis flipped -- and the in-patch
       * half of the check had been passing vacuously for the same reason.
       * `voxelAt` asks what the world IS, resident or not.
       */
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

      // The corner, which is where a "and" that should be an "or" shows up.
      expect(await gen(MIN_X - 1, SURFACE_Y - 1, MIN_Z - 1)).toBe(ID.barrier)

      /*
       * ...and the wall is really standing in the world, not only in the
       * generator: noa has to agree about the edge nearest the player.
       *
       * THE -Z EDGE, which is 17 blocks behind spawn and by far the closest of
       * the four now that the map is 256 and spawn sits near its north edge
       * (the others are 128, 128 and 240). It has been the +X edge and the +Z
       * edge before; the reason is unchanged and only the arithmetic moved. noa
       * answers 0 for a chunk it has not loaded and 0 is also air, so probing
       * a far edge here would go quietly vacuous rather than failing.
       */
      // Polled: resetWorld moves the player, and WebKit can still be loading
      // the chunk this far out when the first spec of a file starts.
      await expect.poll(() => getBlock(page, 0, SURFACE_Y - 1, MIN_Z - 1), { timeout: 15_000 })
        .toBe(ID.barrier)
    })

  test('the barrier is solid but draws nothing and cannot be targeted',
    async ({ page }) => {
      // The three properties that make it a barrier rather than a wall of
      // stone. Solidity is what stops you; the other two are what make it
      // invisible, and both have to be true or you get a grey box on the
      // horizon / a selection outline around thin air.
      const props = await page.evaluate((id) => ({
        solid: window.noa.registry.getBlockSolidity(id),
        opaque: window.noa.registry.getBlockOpacity(id),
        // noa stores six face materials per block; 0 means "no material".
        material: window.noa.registry.getBlockFaceMaterial(id, 0),
        targetable: window.noa.blockTargetIdCheck(id),
      }), ID.barrier)

      expect(props.solid).toBe(true)
      // opaque:true would cull the faces of the terrain standing against it
      // and open the world's skin along the whole perimeter.
      expect(props.opaque).toBe(false)
      expect(props.material).toBe(0)
      expect(props.targetable).toBe(false)
    })

  test('the ground is vanilla strata: surface, dirt, stone, bedrock, void',
    async ({ page }) => {
      /*
       * REWRITTEN for the hub. The overworld is the spawn hub now: a 128 x 128
       * plains patch with a stone-brick plaza in the middle, generated by
       * src/builds/terrain.js. The plaza sits ON the ground, so the spawn
       * column is plaza over stone; out in the grass a column reads grass,
       * dirt, stone, bedrock and then void, which is what vanilla puts under
       * a plains. Both are checked against the generator (voxelAt), not
       * noa.getBlock, because 0 is both "air" and "not loaded".
       */
      const gen = (x, y, z) =>
        page.evaluate(([a, b, c]) => window.game.voxelAt(a, b, c), [x, y, z])
      const ids = await page.evaluate(() => window.game.ids)
      const yMin = await page.evaluate(() => window.game.terrain.yMin)

      // Under your feet at spawn: the plaza, with stone below it.
      expect(await gen(0, SURFACE_Y, 11)).toBe(ID.air)
      expect(await gen(0, SURFACE_Y - 1, 11)).toBe(ids.stone_bricks)
      expect(await gen(0, SURFACE_Y - 6, 11)).toBe(ids.stone)

      // A plain grass column out past the plaza: grass over dirt over stone.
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

      // Bedrock at the floor, void under it.
      expect(await gen(gx, yMin, gz)).toBe(ID.bedrock)
      expect(await gen(gx, yMin - 1, gz)).toBe(ID.air)
      expect(await gen(0, yMin, 11)).toBe(ID.bedrock)
    })

  test('the overworld is generated, not an imported asset', async ({ page }) => {
    /*
     * The one thing about this world you cannot tell by probing voxels, and
     * the reason the change was worth making: no Mojang generator output
     * ships for the overworld, so DECISIONS.md #1's licence question and the
     * 404KB asset both stop applying to it.
     *
     * Asserted as terrain.source rather than by watching for a request to
     * /terrain/terrain.bin, because a 404 that nobody notices would also mean
     * "no request succeeded". This asks what the world IS made of.
     */
    expect(await page.evaluate(() => window.game.terrain.source)).toBe('generated')
  })

  test('the player comes to rest on the hub plaza, at the hub spawn',
    async ({ page }) => {
      // src/poi.js HUB: spawn (0, 11), facing the sign ring. Feet at
      // SURFACE_Y means standing on the plaza, not sunk into it or hovering.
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
    // Visual by nature: "did WebGL initialise and did terrain mesh" has no
    // honest numeric form from outside the page, so this is the screenshot.
    // The weak version -- asserting a canvas element exists -- passes even
    // when swiftshader never came up, which is exactly the failure it should
    // have caught, so it is deliberately not asserted here.
    await shot(page, 'world-noon')
  })
})

/*
 * ------------------------------------------------------------------------
 * THE TWO WORLDS, AND THE ASSERTION THAT PASSES VACUOUSLY IF YOU GET IT WRONG
 *
 * "The world is empty" is the most dangerous sentence a probe in this repo
 * can be asked to check. Every wrong way of asking it -- a world that failed
 * to generate, a rectangle with no columns in it, a y range that starts above
 * the ceiling, or simply asking the wrong dimension -- returns "yes, empty".
 * So the census below counts what it LOOKED AT as well as what it found, and
 * the sample size is asserted before the result is.
 *
 * The complement matters just as much: the eight builds did not stop existing
 * because they changed address, and a refactor that quietly emptied
 * claude-opus-5-1 would leave the "default world is bare" test greener than
 * ever. Both worlds are censused with the same function, in the same session,
 * and the two answers are asserted against each other.
 * ------------------------------------------------------------------------
 */
test.describe('the default world is the hub and the timeline lives elsewhere', () => {
  /*
   * One booted page per worker, so a spec that ends in another world hands
   * the next spec another world. Same pattern as 34-nether and 51-worlds.
   * leaveWorld is a no-op when we never left.
   */
  test.afterEach(async ({ page }) => { await leaveWorld(page) })

  /**
   * Non-air blocks strictly ABOVE the ground, over the whole patch, read out
   * of island.js's generator for whichever world is current.
   *
   * THE GENERATOR AND NOT noa.getBlock, because this reads 16384 columns and
   * only a few hundred of them are ever resident in the chunk store. Asking
   * noa would report the other fifteen thousand as air and the test would
   * "pass" over a world it never looked at. (The switching test below asks
   * noa DELIBERATELY, for the opposite reason.)
   *
   * It returns its own sample size, and every caller asserts on that first.
   */
  const survey = (page, surfaceY) => page.evaluate((y0) => {
    const v = window.game.voxelAt
    const t = window.game.terrain
    let columns = 0, sampled = 0, above = 0, grass = 0, green = 0
    // World coordinates, derived from the live patch rather than hardcoded,
    // so this reads the whole of whichever world is current.
    const x0 = -t.originX, z0 = -t.originZ
    const GRASS = window.game.ids.grass
    for (let z = z0; z < z0 + t.depth; z++) {
      for (let x = x0; x < x0 + t.width; x++) {
        columns++
        if (v(x, y0 - 1, z) === GRASS) grass++
        /*
         * `grass` counts the PRESET'S OWN LEVEL and `green` counts the whole
         * column, and the pair stopped being the same number when the
         * overworld grew relief. A column the hills raised has dirt or stone
         * at y0 - 1 and its grass four blocks higher; a column they sank has
         * air there. So the first is "how much of this world is still exactly
         * as generated" and the second is "is this still a green world", and
         * the assertions below want one of each.
         */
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
    /*
     * REWRITTEN for hub and spoke. The default world is the 128 x 128 spawn
     * hub; every POI is its own dimension built on first visit (src/poi.js).
     * So this asserts a hub-sized patch that is mostly grass with something
     * standing on it (plaza, lamps, signs, trees), and that the plaza ring
     * of travel signs is there.
     */
    const s = await survey(page, SURFACE_Y)
    expect(s.world).toBe('overworld')
    expect(s.columns).toBe(128 * 128)
    // `green`: columns with grass anywhere in them (the hills roll, so the
    // grass is not all at one height).
    expect(s.green).toBeGreaterThan(128 * 128 / 2)
    expect(s.above).toBeGreaterThan(1_000)

    const signs = await page.evaluate(() => {
      const v = window.game.voxelAt, names = window.game.ids
      const signIds = new Set(Object.entries(names).filter(([k]) => k.includes('sign')).map(([, n]) => n))
      let n = 0
      /* The Atlas plaza: six gates in a U back to z -36, four plaques by
       * spawn at z 9 (src/builds/hub.js). */
      for (let z = -40; z <= 20; z++) for (let x = -32; x <= 32; x++)
        for (let y = 136; y < 142; y++) if (signIds.has(v(x, y, z))) n++
      return n
    })
    expect(signs, 'six travel signs and four plaques round the plaza').toBeGreaterThanOrEqual(10)
  })

  test(`the eight stages are standing in ${BUILT_WORLD}`, async ({ page }) => {
    await enterWorld(page, BUILT_WORLD)
    const s = await survey(page, SURFACE_Y)

    expect(s.world).toBe(BUILT_WORLD)
    /*
     * STILL 128, AND THAT IS NOW THE POINT. It used to say "same patch as the
     * overworld, which is what makes the plot table valid"; the overworld is
     * 256 and this world did not move, so these two lines are the archive's
     * geometry asserted against a world that grew around it. A regression
     * that sized this world from PATCH_SIZE fails here and in
     * test/51-worlds.spec.js, before anybody looks at a block.
     */
    expect(s.columns).toBe(128 * 128)
    expect(s.sampled).toBe(128 * 128 * 65)

    /*
     * The census, and a floor rather than a figure. Measured at 41,000-odd
     * blocks above the grass across the nine allocations; test/70-builds.spec.js
     * owns the per-plot thresholds and the argument for why they are floors.
     * What THIS file is for is the one claim that spec cannot make from node:
     * that the world the game actually generates under this name is the built
     * one.
     */
    expect(s.above).toBeGreaterThan(10_000)
    // ...and the road: paving replaces the grass, so the spawn column is the
    // one block that is definitely NOT grass here and definitely IS grass in
    // the overworld. The pair is the discrimination.
    const underRoad = await page.evaluate(([x, z, y]) => window.game.voxelAt(x, y, z),
      [SPAWN_PATCH_X - ORIGIN_X, SPAWN_PATCH_Z - ORIGIN_Z, SURFACE_Y - 1])
    expect(underRoad).not.toBe(ID.grass)
    expect(underRoad).not.toBe(ID.air)
  })

  test('switching worlds re-meshes the chunks rather than serving stale ones',
    async ({ page }) => {
      /*
       * One column, read in two worlds that disagree about it. Hub coordinates
       * and claude-opus-5-1 coordinates overlap, POI coordinates never do
       * (src/poi.js DISJOINT COORDINATES), so the stale-chunk check runs
       * against the archived timeline world. The column is the archive road
       * under that world's spawn; whatever the hub has there, the two must
       * differ, and what noa meshes must match what each world generates.
       */
      const roadX = SPAWN_PATCH_X - ORIGIN_X
      const roadZ = SPAWN_PATCH_Z - ORIGIN_Z
      const Y = SURFACE_Y - 1

      const meshed = async () => {
        await teleport(page, roadX + 0.5, Y + 3, roadZ + 0.5)
        await page.waitForFunction(([x, y, z]) =>
          window.noa.getBlock(x, y, z) === window.game.voxelAt(x, y, z),
        [roadX, Y, roadZ], { timeout: 30_000, polling: 100 })
        return getBlock(page, roadX, Y, roadZ)
      }
      const generated = () => page.evaluate(([x, y, z]) => window.game.voxelAt(x, y, z), [roadX, Y, roadZ])

      const hubVoxel = await generated()
      expect(hubVoxel, 'hub column is solid ground').not.toBe(ID.air)
      expect(await meshed()).toBe(hubVoxel)

      await enterWorld(page, BUILT_WORLD)
      const builtVoxel = await generated()
      expect(builtVoxel).not.toBe(ID.air)
      expect(builtVoxel, 'the two worlds must disagree about this column').not.toBe(hubVoxel)
      expect(await meshed()).toBe(builtVoxel)

      await leaveWorld(page)
      expect(await meshed()).toBe(hubVoxel)
      expect(await page.evaluate(() => window.game.dimensions.active)).toBe('overworld')
    })
})
