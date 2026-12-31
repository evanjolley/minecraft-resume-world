import { test, expect } from './fixtures.js'
import {
  waitTicks, waitFrames, teleport, settleOnGround, SURFACE_Y, ID,
} from './helpers/world.js'
import { shot } from './helpers/shots.js'

// Everything in the hand shares the player's brightness. Vanilla samples light once at the player's eye for the whole hand (ItemRenderer.setLightMapFromPlayer, MCP-919).
// So assertions are equalities against the skin material, not just 'it got darker'.

const NOON = 6000
const MIDNIGHT = 18000
const GLOWSTONE = 129

const CX = 20
const CZ = 20
const FLOOR = SURFACE_Y
const CEIL = FLOOR + 4
const R = 3

// skin (player model and arm, the reference), block (held cube), item (tool sprite), read in one evaluate. diffuse matters too: entityLight.js splits emissive floor and diffuse.
const sample = (page) => page.evaluate(() => {
  const g = window.game
  const noa = window.noa
  const read = (m) => (m ? { name: m.name, e: m.emissiveColor.r, d: m.diffuseColor.r, a: m.ambientColor.r } : null)
  const p = noa.ents.getPosition(noa.playerEntity)
  return {
    skin: read(g.skinMaterial),
    block: read(g.held.block.material),
    item: read(g.held.item.material),
    sun: noa.rendering.getScene().lights.find((l) => l.name === 'light')?.intensity ?? null,
    light: window.blockLight.getBlockLight(p[0], p[1], p[2]),
  }
})

const atTime = async (page, t) => {
  await page.evaluate((v) => window.game.sky.setTime(v), t)
  await waitTicks(page, 3)
  return sample(page)
}

async function hold(page, key) {
  await page.evaluate((k) => {
    const g = window.game
    g.inventory.slots.fill(null)
    if (k !== null) g.inventory.add(typeof k === 'number' ? k : g.itemId(k), 1)
    g.inventory.select(0)
    g.inventory.emitChange()
  }, key)
  // Sprite pixels load async the first time; wait on the mesh.
  await page.waitForFunction(() => {
    const g = window.game
    return g.held.mode !== 'item' || g.held.item.getTotalVertices() > 0
  }, null, { timeout: 10_000, polling: 20 })
  await waitTicks(page, 3)
  await waitFrames(page, 3)
}

async function buildRoom(page) {
  await page.evaluate(([cx, cz, floor, ceil, r, stone, air]) => {
    for (let dx = -r - 1; dx <= r + 1; dx++) {
      for (let dz = -r - 1; dz <= r + 1; dz++) {
        for (let y = floor; y <= ceil; y++) {
          const wall = dx === -r - 1 || dx === r + 1 || dz === -r - 1 || dz === r + 1
          const cap = y === floor || y === ceil
          window.noa.setBlock(wall || cap ? stone : air, cx + dx, y, cz + dz)
        }
      }
    }
  }, [CX, CZ, FLOOR, CEIL, R, ID.stone, ID.air])
  await waitTicks(page, 4)
}

// Read pixels in onAfterRenderObservable: no preserveDrawingBuffer. Fractions because drawingBuffer is DPR scaled; GL origin is bottom left.
const viewmodelPixels = (page) => page.evaluate(() => new Promise((resolve) => {
  const scene = window.noa.rendering.getScene()
  const gl = scene.getEngine()._gl
  scene.onAfterRenderObservable.addOnce(() => {
    const W = gl.drawingBufferWidth, H = gl.drawingBufferHeight
    const x = Math.floor(W * 0.66), w = W - x
    const h = Math.floor(H * 0.30)
    const buf = new Uint8Array(w * h * 4)
    gl.readPixels(x, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf)
    let sum = 0, max = 0, n = 0
    for (let i = 0; i < buf.length; i += 4) {
      for (let c = 0; c < 3; c++) {
        sum += buf[i + c]
        if (buf[i + c] > max) max = buf[i + c]
      }
      n++
    }
    resolve({ mean: sum / (n * 3), max, n })
  })
}))

const setBlock = (page, id, x, y, z) =>
  page.evaluate(([i, a, b, c]) => window.noa.setBlock(i, a, b, c), [id, x, y, z])

// Three separate Color3 objects, so precision 3, not bit equality.
function agree(s, where) {
  const all = `${where} -- skin ${s.skin.e.toFixed(4)},`
    + ` block ${s.block.e.toFixed(4)}, item ${s.item.e.toFixed(4)}`
  expect(s.block, 'no held-block material at all -- this test proved nothing')
    .not.toBeNull()
  expect(s.block.e, `${all} (emissive)`).toBeCloseTo(s.skin.e, 3)
  expect(s.item.e, `${all} (emissive)`).toBeCloseTo(s.skin.e, 3)
  expect(s.block.d, `${all} (diffuse)`).toBeCloseTo(s.skin.d, 3)
  expect(s.item.d, `${all} (diffuse)`).toBeCloseTo(s.skin.d, 3)
  // Babylon adds ambientColor on top of emissive; it must be zero.
  expect(s.block.a, `${where} -- held block ambientColor is not zeroed`).toBe(0)
}

test.describe('the held block responds to light like the held tool', () => {
  test('the block and the tool both dim from noon to midnight, together',
    async ({ page }) => {
      await hold(page, ID.grass)
      const noon = await atTime(page, NOON)
      const midnight = await atTime(page, MIDNIGHT)

      // If the sky froze, everything below would pass on identical numbers.
      expect(noon.sun, `sun at noon was ${noon.sun}`).toBeGreaterThan(0.9)
      expect(midnight.sun, `sun at midnight was ${midnight.sun}`).toBeLessThan(0.3)

      // An untracked material is a constant, so this ratio is exactly 1 on the bug.
      expect(midnight.block.e,
        `held block: noon ${noon.block.e.toFixed(3)}, midnight ${midnight.block.e.toFixed(3)}`)
        .toBeLessThan(noon.block.e * 0.5)

      // sky.js floors night at 0.18 of noon, like vanilla's lightmap * 0.96 + 0.03.
      expect(midnight.block.e, 'the held block went pure black at midnight')
        .toBeGreaterThan(0)

      agree(noon, 'noon')
      agree(midnight, 'midnight')
    })

  test('a tool in the hand reads the same as a block in the hand',
    async ({ page }) => {
      // Dusk, where the daylight curve is steepest; the clock is re-set between holds since it ticks while a sprite loads. Samples compared to 2 decimals.
      await hold(page, ID.grass)
      const withBlock = await atTime(page, 12000)
      await hold(page, 'diamond_axe')
      const withTool = await atTime(page, 12000)

      expect(withBlock.block.e, 'the sky moved between the two samples')
        .toBeCloseTo(withTool.block.e, 2)
      agree(withBlock, 'block in hand')
      agree(withTool, 'tool in hand')
    })

  test('a glowstone in a sealed dark room lights the block in your hand',
    async ({ page, terrain }) => {
      await terrain.keep([CX - R - 1, FLOOR, CZ - R - 1], [CX + R + 1, CEIL, CZ + R + 1])
      await buildRoom(page)
      await page.evaluate((v) => window.game.sky.setTime(v), MIDNIGHT)
      await teleport(page, CX + 0.5, FLOOR + 1, CZ + 0.5)
      await settleOnGround(page)
      await hold(page, ID.grass)
      await waitTicks(page, 3)

      const dark = await sample(page)
      expect(dark.light, 'the sealed room already had block light in it').toBe(0)
      expect(dark.sun, `sun at midnight was ${dark.sun}`).toBeLessThan(0.3)
      agree(dark, 'dark room')

      // Feet voxel is air, so it takes 14.
      await setBlock(page, GLOWSTONE, CX + 1, FLOOR + 1, CZ)
      await waitTicks(page, 3)
      const lit = await sample(page)

      expect(lit.light, 'the glowstone did not reach the voxel he is standing in')
        .toBeGreaterThan(0)
      // The held block floor must be ENTITY_FLOOR (0.4) of the stored light level / MAX_LIGHT (15).
      expect(lit.block.e,
        `block light ${lit.light}, held-block emissive ${lit.block.e.toFixed(3)}`)
        .toBeCloseTo(lit.light / 15 * 0.4, 2)
      expect(lit.block.e, 'the glowstone did not brighten the held block at all')
        .toBeGreaterThan(dark.block.e * 3)
      agree(lit, 'dark room, glowstone')

      await setBlock(page, ID.air, CX + 1, FLOOR + 1, CZ)
      await waitTicks(page, 3)
      const out = await sample(page)
      expect(out.light, 'removing the glowstone left light behind').toBe(0)
      expect(out.block.e, 'the held block stayed lit after the glowstone was gone')
        .toBeCloseTo(dark.block.e, 3)
    })

  test('...and the GPU agrees, which the numbers above cannot tell you',
    async ({ page, terrain }) => {
      // Reads the framebuffer: performancePriority once froze the uniform buffer while the JS emissive value changed (see playerModel.js keepMaterialLive).
      await terrain.keep([CX - R - 1, FLOOR, CZ - R - 1], [CX + R + 1, CEIL, CZ + R + 1])
      await buildRoom(page)
      await page.evaluate((v) => window.game.sky.setTime(v), MIDNIGHT)
      await teleport(page, CX + 0.5, FLOOR + 1, CZ + 0.5)
      await settleOnGround(page)
      await hold(page, ID.grass)
      await waitFrames(page, 3)

      const dark = await viewmodelPixels(page)
      const lightsOff = `dark room: mean ${dark.mean.toFixed(2)}, max ${dark.max}`
      expect(dark.n, 'read no pixels at all -- this test proved nothing')
        .toBeGreaterThan(1000)
      // Vanilla's lightmap floor is 3% (f * 0.96 + 0.03); measured 4.46/255 here.
      expect(dark.max, `${lightsOff} -- the held block rendered pure black`)
        .toBeGreaterThan(0)

      await setBlock(page, GLOWSTONE, CX + 1, FLOOR + 1, CZ)
      await waitTicks(page, 3)
      await waitFrames(page, 3)
      const lit = await viewmodelPixels(page)

      // A frozen material scores 1.00; a working one measured 13x.
      expect(lit.mean, `${lightsOff}; glowstone: mean ${lit.mean.toFixed(2)},`
        + ` max ${lit.max} -- the glowstone did not reach the screen`)
        .toBeGreaterThan(dark.mean * 3)
    })

  test('a dropped item is lit too', async ({ page }) => {
    // Dropped items: block and sprite take different paths (createHeldBlockMesh vs own material), so test both.
    await page.evaluate(() => {
      const g = window.game
      const noa = window.noa
      const p = noa.ents.getPosition(noa.playerEntity)
      g.drops.spawn(g.itemId('iron_ingot'), 1, [p[0], p[1] + 1, p[2]])
      g.drops.spawn(1, 1, [p[0] + 0.5, p[1] + 1, p[2]])
    })
    await waitTicks(page, 3)

    const read = (page) => page.evaluate(() => {
      const scene = window.noa.rendering.getScene()
      return {
        mats: scene.materials
          .filter((m) => /^drop-.*-mat$/.test(m.name))
          .map((m) => ({ name: m.name, e: m.emissiveColor.r, a: m.ambientColor.r })),
        skin: window.game.skinMaterial.emissiveColor.r,
      }
    })

    await page.evaluate((v) => window.game.sky.setTime(v), NOON)
    await waitTicks(page, 3)
    const noon = await read(page)
    // Non-empty first.
    expect(noon.mats.length,
      'no drop-*-mat materials in the scene -- nothing was dropped, so this'
      + ' test proved nothing').toBeGreaterThan(1)

    await page.evaluate((v) => window.game.sky.setTime(v), MIDNIGHT)
    await waitTicks(page, 3)
    const night = await read(page)

    for (let i = 0; i < noon.mats.length; i++) {
      const [d, n] = [noon.mats[i], night.mats[i]]
      const where = `${d.name}: noon ${d.e.toFixed(3)}, midnight ${n.e.toFixed(3)}`
      expect(d.e, `${where} -- a drop does not follow the sky`).toBeCloseTo(noon.skin, 3)
      expect(n.e, `${where} -- a drop does not follow the sky`).toBeCloseTo(night.skin, 3)
      expect(n.e, `${where} -- the drop's floor did not move`).toBeLessThan(d.e * 0.5)
      expect(d.a, `${where} -- ambientColor is not zeroed`).toBe(0)
    }
  })

  test('the block, the tool and the world around them, in three lightings',
    async ({ page, terrain }) => {
      await terrain.keep([CX - R - 1, FLOOR, CZ - R - 1], [CX + R + 1, CEIL, CZ + R + 1])
      await teleport(page, CX + 0.5, FLOOR + 3, CZ + 0.5)
      await settleOnGround(page)

      const pair = async (tag) => {
        await hold(page, ID.grass)
        await shot(page, `held-light-${tag}-block`)
        await hold(page, 'diamond_axe')
        await shot(page, `held-light-${tag}-tool`)
      }

      await atTime(page, NOON)
      await pair('day')

      await buildRoom(page)
      await teleport(page, CX + 0.5, FLOOR + 1, CZ + 0.5)
      await settleOnGround(page)
      await atTime(page, MIDNIGHT)
      await pair('dark')

      await setBlock(page, GLOWSTONE, CX + 1, FLOOR + 1, CZ)
      await waitTicks(page, 3)
      await pair('glowstone')
    })
})
