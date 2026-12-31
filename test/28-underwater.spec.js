import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { test, expect } from './fixtures.js'
import { armAudio } from './helpers/audio.js'
import {
  SURFACE_Y, look, teleport, waitFrames, waitTicks,
} from './helpers/world.js'

// Underwater must look underwater. noa freezes terrain materials (checkReadyOnlyOnce), so the FOG define must be checked on the terrain materials and in pixels, not just scene.fogDensity. The spec digs its own pool so it does not depend on terrain.

// After-shots go beside docs/water/before-*.png (committed), not the gitignored test/screenshots/.
const DOCS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'water')
const shot = (page, name) => page.screenshot({ path: path.join(DOCS, `${name}.png`) })

const DEPTH = 6

// Away from spawn; a 9x9 surface so a submerged camera sees only water sideways.
const POOL = { x: 20, z: 30, half: 4, deep: 14 }

/** Dig and fill the pool, registered with the terrain fixture first so teardown runs on failure. The player stands on the rim: near enough to load chunks, outside so the underwater timer has not started. */
async function buildPool(page, terrain) {
  const { x, z, half, deep } = POOL
  await teleport(page, x + half + 4.5, SURFACE_Y + 6, z + 0.5)

  const surfaceY = await (await page.waitForFunction(([a, c, top, bottom]) => {
    for (let y = top; y >= bottom; y--) if (window.noa.getBlock(a, y, c) !== 0) return y
    return false
  }, [x, z, SURFACE_Y + 12, SURFACE_Y - 12], { timeout: 30_000, polling: 100 })).jsonValue()

  const lo = surfaceY - deep
  await terrain.keep([x - half - 1, lo, z - half - 1], [x + half + 1, surfaceY + 12, z + half + 1])

  await page.waitForFunction(([a, c, h, top, bottom]) => {
    const noa = window.noa
    for (let px = a - h - 1; px <= a + h + 1; px++) {
      for (let pz = c - h - 1; pz <= c + h + 1; pz++) {
        const rim = px < a - h || px > a + h || pz < c - h || pz > c + h
        for (let y = top + 1; y <= top + 12; y++) noa.setBlock(0, px, y, pz)
        for (let y = top; y > bottom; y--) noa.setBlock(rim ? 3 : 636, px, y, pz)
        noa.setBlock(3, px, bottom, pz)
      }
    }
    return noa.getBlock(a, top, c) === 636
      && noa.getBlock(a, bottom + 1, c) === 636
      && noa.getBlock(a, bottom, c) === 3
      && noa.getBlock(a, top + 1, c) === 0
  }, [x, z, half, surfaceY, lo], { timeout: 30_000, polling: 100 })

  return { x, z, surfaceY }
}

// Pin the player for shots: under software GL they can fall several blocks between teleport and screenshot. Unpinned in afterEach.
const pin = (page, x, y, z) => page.evaluate(([a, b, c]) => {
  const noa = window.noa
  if (window.__pin) noa.off('tick', window.__pin)
  window.__pin = () => {
    noa.ents.setPosition(noa.playerEntity, [a, b, c])
    const body = noa.ents.getPhysics(noa.playerEntity).body
    body.velocity[0] = body.velocity[1] = body.velocity[2] = 0
  }
  noa.on('tick', window.__pin)
}, [x, y, z])

const unpin = (page) => page.evaluate(() => {
  if (!window.__pin) return
  window.noa.off('tick', window.__pin)
  window.__pin = null
})

/** Eyes at `depth` below the surface. Use .5 coordinates: whole numbers land on a voxel boundary (docs/water.md). */
async function submerge(page, ocean, depth = DEPTH) {
  const eye = await page.evaluate(() => window.noa.ents
    .getState(window.noa.camera.cameraTarget, 'followsEntity').offset[1])
  const y = ocean.surfaceY - depth - eye + 0.5
  await teleport(page, ocean.x + 0.5, y, ocean.z + 0.5)
  await pin(page, ocean.x + 0.5, y, ocean.z + 0.5)
  await waitTicks(page, 3)
}

/** Shader defines each terrain material last drew with (`terrain-textured-<blockMatID>`). */
const terrainDefines = (page) => page.evaluate(() =>
  window.noa.rendering.getScene().materials
    .filter((m) => m.name.startsWith('terrain-textured-'))
    .map((m) => ({ name: m.name, defines: m.getEffect()?.defines ?? null })))

/** Draw one solid block from every atlas page under the player: noa compiles page materials lazily and the superflat uses only some pages. */
async function showEveryAtlasPage(page, terrain) {
  // Sweep every registered id; atlas page 6 starts at id 6031.
  const [px, , pz] = (await page.evaluate(() =>
    window.noa.ents.getPosition(window.noa.playerEntity))).map(Math.floor)
  const groundY = await (await page.waitForFunction(([x, z, top]) => {
    for (let y = top; y >= top - 24; y--) if (window.noa.getBlock(x, y, z) !== 0) return y
    return false
  }, [px, pz, SURFACE_Y + 12], { timeout: 30_000, polling: 100 })).jsonValue()

  await terrain.keep([px - 3, groundY, pz - 3], [px + 3, groundY, pz + 3])

  await page.evaluate(([y, px, pz]) => {
    const noa = window.noa
    const seen = new Set()
    const reps = []
    for (let id = 1; id < 8192; id++) {
      if (!noa.registry.getBlockSolidity(id)) continue
      // Pick reps by TOP face (noa dir 2 is +y); side faces are buried.
      let matId
      try { matId = noa.registry.getBlockFaceMaterial(id, 2) } catch { continue }
      if (!matId) continue
      const url = noa.registry.getMaterialData(matId)?.texture
      if (!url || seen.has(url)) continue
      seen.add(url)
      reps.push(id)
    }
    const w = Math.ceil(Math.sqrt(reps.length))
    const o = Math.floor(w / 2)
    reps.forEach((id, i) => noa.setBlock(id, px - o + (i % w), y, pz - o + Math.floor(i / w)))
    return reps.length
  }, [groundY, px, pz])

  await look(page, { heading: 0, pitch: Math.PI / 2 - 0.05 })
  await waitFrames(page, 8)
  await page.waitForFunction(() => window.noa.rendering.getScene().materials
    .filter((m) => m.name.startsWith('terrain-textured-')).every((m) => m.getEffect()),
  null, { timeout: 15_000, polling: 100 }).catch(() => {})
}

const fogState = (page) => page.evaluate(() => {
  const u = window.game.underwater
  const scene = window.noa.rendering.getScene()
  return {
    submerged: u.submerged,
    fogMode: scene.fogMode,
    fogDensity: scene.fogDensity,
    fogColor: [scene.fogColor.r, scene.fogColor.g, scene.fogColor.b],
    overlayEnabled: u.overlayEnabled,
    eyes: window.game.fluids.eyes,
  }
})

async function centrePatch(page) {
  const png = await page.screenshot({ clip: { x: 340, y: 120, width: 600, height: 340 } })
  const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true })
  let r = 0, g = 0, b = 0, n = 0, blue = 0
  for (let i = 0; i < data.length; i += info.channels) {
    r += data[i]; g += data[i + 1]; b += data[i + 2]; n++
    if (data[i] < 90) blue++
  }
  return { r: r / n, g: g / n, b: b / n, blueFrac: blue / n }
}

test.describe('under water', () => {
  test.afterEach(({ page }) => unpin(page))

  test('the fog mode is set before the terrain materials freeze', async ({ page, terrain }) => {
    await showEveryAtlasPage(page, terrain)
    const mats = await terrainDefines(page)
    // Guard against a vacuous .every() on an empty array.
    expect(mats.length).toBeGreaterThan(0)
    for (const m of mats) {
      expect(m.defines, `${m.name} never compiled`).not.toBeNull()
      expect(m.defines, `${m.name} has no FOG define -- fog was turned on after `
        + 'the material was frozen, so it will fog the clouds and not the world')
        .toContain('#define FOG')
    }
  })

  test('fog is off, and water-coloured, standing in air', async ({ page }) => {
    const s = await fogState(page)
    expect(s.eyes).toBeNull()
    expect(s.submerged).toBe(false)
    expect(s.fogDensity).toBe(0)
    expect(s.overlayEnabled).toBe(false)
    // Mode stays EXP2 (Scene.FOGMODE_EXP2 = 2): NONE stops Babylon binding fog uniforms.
    expect(s.fogMode).toBe(2)
    // Vanilla water tint #3F76E4.
    expect(s.fogColor[0]).toBeCloseTo(0x3f / 255, 2)
    expect(s.fogColor[1]).toBeCloseTo(0x76 / 255, 2)
    expect(s.fogColor[2]).toBeCloseTo(0xe4 / 255, 2)
  })

  test('going under turns the world blue, and surfacing clears it', async ({ page, terrain }) => {
    const ocean = await buildPool(page, terrain)

    await teleport(page, ocean.x + 0.5, ocean.surfaceY + 8, ocean.z + 0.5)
    await pin(page, ocean.x + 0.5, ocean.surfaceY + 8, ocean.z + 0.5)
    await look(page, { heading: 0, pitch: 0.55 })
    await waitFrames(page, 4)
    const above = await fogState(page)
    expect(above.submerged).toBe(false)
    expect(above.fogDensity).toBe(0)
    await shot(page, 'after-above')

    await submerge(page, ocean, 0.2)
    await look(page, { heading: 0, pitch: 0 })
    await waitFrames(page, 4)
    await shot(page, 'after-surface')

    await submerge(page, ocean)
    await look(page, { heading: 0, pitch: 0 })
    await waitFrames(page, 4)
    const under = await fogState(page)
    expect(under.eyes).toBe('water')
    expect(under.submerged).toBe(true)
    expect(under.overlayEnabled).toBe(true)
    expect(under.fogDensity).toBeGreaterThan(0.1)
    await shot(page, 'after-under')

    // Looking straight up from six under: the reported bug.
    await submerge(page, ocean)
    await look(page, { heading: 0, pitch: -Math.PI / 2 })
    await waitFrames(page, 4)
    await shot(page, 'after-under-up')

    // Red is the discriminator: fog converges on #3F76E4 (red 63), the sky is red 120. Measured 55 wet vs 93 dry; the dry frame includes a stone overhang, hence 0.7.
    const wet = await centrePatch(page)
    expect(wet.r, 'looking up from under water still shows sky').toBeLessThan(80)
    expect(wet.blueFrac, 'something up there is not water-coloured').toBeGreaterThan(0.9)
    expect(wet.b).toBeGreaterThan(wet.r)

    await teleport(page, ocean.x + 0.5, ocean.surfaceY + 8, ocean.z + 0.5)
    await pin(page, ocean.x + 0.5, ocean.surfaceY + 8, ocean.z + 0.5)
    await look(page, { heading: 0, pitch: -Math.PI / 2 })
    await waitFrames(page, 4)
    const dry = await fogState(page)
    expect(dry.submerged).toBe(false)
    expect(dry.fogDensity).toBe(0)
    expect(dry.overlayEnabled).toBe(false)
    const sky = await centrePatch(page)
    expect(sky.blueFrac, 'the view is still all water-coloured after surfacing')
      .toBeLessThan(0.7)
    expect(sky.r, 'the view is still fog-tinted after surfacing')
      .toBeGreaterThan(wet.r + 25)
  })

  test('the fog thins as your eyes adjust', async ({ page, terrain }) => {
    const ocean = await buildPool(page, terrain)
    await submerge(page, ocean)
    const entry = await page.evaluate(() => window.game.underwater.fogDensity)

    // Vanilla fades the entry fog over 30 s, 60% at five; four seconds proves the ramp.
    await waitTicks(page, 4 * 30)
    const later = await page.evaluate(() => ({
      density: window.game.underwater.fogDensity,
      since: window.game.underwater.sinceEntry,
    }))
    expect(later.since).toBeGreaterThan(3)
    expect(later.density).toBeLessThan(entry)
  })

  test('the water surface is drawn from underneath', async ({ page }) => {
    // Water's top face is single-sided; blocks.js disables backface culling on the alpha page. Checked on the material since fog hides the pixels.
    const culling = await page.evaluate(() => {
      const scene = window.noa.rendering.getScene()
      const water = window.game.fluids.ids.water
      const matId = window.noa.registry.getBlockFaceMaterial(water, 0)
      const url = window.noa.registry.getMaterialData(matId).texture
      const mat = scene.materials.find((m) =>
        m.name.startsWith('terrain-textured-') &&
        window.noa.registry.getMaterialData(+m.name.split('-')[2])?.texture === url)
      return mat ? { name: mat.name, backFaceCulling: mat.backFaceCulling } : null
    })
    expect(culling, 'water has no terrain material -- nothing meshed it').not.toBeNull()
    expect(culling.backFaceCulling).toBe(false)
  })
  // Sound: assert against the audio graph, not sounds.lastPlayed (see helpers/audio.js).

  test('the sound build carries the water sets, or says it does not', async ({ page }) => {
    const sets = await page.evaluate(() => window.game.sounds.manifest?.sets ?? {})
    if (!sets.underwaterLoop) {
      // Free set (what a deploy runs): sounds.js synthesises the underwater bed since no CC0 recording exists.
      const bed = await page.evaluate(() => window.game.sounds.underwaterBed)
      expect(bed.synthetic).toBe(true)
      return
    }
    // Vanilla has 18 swim variants.
    expect(sets.swim).toHaveLength(18)
    expect(sets.splash.length).toBeGreaterThan(1)
    expect(sets.underwaterEnter).toHaveLength(3)
    expect(sets.underwaterExit).toHaveLength(3)
    expect(sets.waterAmbient).toBeTruthy()
    expect(sets.lavaPop).toBeTruthy()
  })

  test('hitting the water splashes, and going under starts the bed', async ({ page, terrain }) => {
    const audio = await armAudio(page)
    try {
      const ocean = await buildPool(page, terrain)
      await teleport(page, ocean.x + 0.5, ocean.surfaceY + 4, ocean.z + 0.5)
      await pin(page, ocean.x + 0.5, ocean.surfaceY + 4, ocean.z + 0.5)
      await waitTicks(page, 3)
      await audio.clear()

      await submerge(page, ocean)
      await waitTicks(page, 6)
      const heard = (await audio.drain()).map((r) => r.name)

      const synthetic = await page.evaluate(() =>
        window.game.sounds.underwaterBed.synthetic)
      if (synthetic) {
        expect(await page.evaluate(() => window.game.sounds.underwaterBed.running))
          .toBe(true)
        return
      }

      expect(heard.some((n) => n.startsWith('liquid/splash')),
        `no splash in ${JSON.stringify(heard)}`).toBe(true)
      expect(heard.some((n) => n.startsWith('ambient/underwater/enter')),
        `no gulp going under in ${JSON.stringify(heard)}`).toBe(true)
      // Assert the bed's gain, not start(): its source is started once and never stopped.
      await waitTicks(page, 10)
      const bed = await page.evaluate(() => window.game.sounds.underwaterBed)
      expect(bed.running).toBe(true)
      expect(bed.synthetic, 'a vanilla build should be playing the real loop')
        .toBe(false)
      expect(bed.gain, 'the underwater bed is silent while submerged')
        .toBeGreaterThan(0.05)

      await audio.clear()
      await teleport(page, ocean.x + 0.5, ocean.surfaceY + 4, ocean.z + 0.5)
      await pin(page, ocean.x + 0.5, ocean.surfaceY + 4, ocean.z + 0.5)
      await waitTicks(page, 20)
      const out = (await audio.drain()).map((r) => r.name)
      expect(out.some((n) => n.startsWith('ambient/underwater/exit')),
        `no gulp surfacing in ${JSON.stringify(out)}`).toBe(true)
      expect(await page.evaluate(() => window.game.sounds.underwaterBed.gain),
        'the bed is still playing in open air').toBeLessThan(0.05)
    } finally {
      await audio.dispose()
    }
  })
})
