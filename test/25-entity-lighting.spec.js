import { test, expect } from './fixtures.js'
import {
  waitTicks, teleport, settleOnGround, look, HEADING, SURFACE_Y, ID,
} from './helpers/world.js'
import { shot } from './helpers/shots.js'
import { HUB } from '../src/poi.js'

// Entity materials must follow the same light level as the sun; Babylon adds emissive, so a constant floor would never darken.

const NOON = 6000
const MIDNIGHT = 18000

const sample = (page) => page.evaluate(() => {
  const scene = window.noa.rendering.getScene()
  const named = (m) => ({ name: m.name, e: m.emissiveColor.r, a: m.ambientColor.r })
  const game = window.game
  const mats = [
    game.skinMaterial,
    game.held.item.material,
    ...scene.materials.filter((m) => /^skin-/.test(m.name)),
  ].filter(Boolean)
  return {
    light: scene.lights.find((l) => l.name === 'light')?.intensity ?? null,
    mats: mats.map(named),
  }
})

const atTime = async (page, t) => {
  await page.evaluate((v) => window.game.sky.setTime(v), t)
  await waitTicks(page, 3)
  return sample(page)
}

// Entity light is max(sky * daylight, blockLight), so the sky half is only visible where block light is 0; spawn has lamps.
const DARK_PLAYER = [HUB.spawnX + 20.5, SURFACE_Y, HUB.spawnZ + 9.5]
const DARK_EVAN = [HUB.spawnX - 29.5, SURFACE_Y, HUB.spawnZ + 10.5]

async function stageInTheDark(page) {
  await page.evaluate((at) => {
    window.game.aiEvan._setTalking?.(false)
    window.game.aiEvan.relocate(at)
  }, DARK_EVAN)
  await teleport(page, ...DARK_PLAYER)
  await settleOnGround(page)
  await waitTicks(page, 5)
  const lights = await page.evaluate(() => {
    const bl = window.blockLight
    const p = window.noa.ents.getPosition(window.noa.playerEntity)
    const e = window.game.aiEvan.position
    return { player: bl.getBlockLight(p[0], p[1], p[2]), evan: bl.getBlockLight(e[0], e[1], e[2]) }
  })
  expect(lights, 'the dark stage is lit -- a build moved a lamp next to it')
    .toEqual({ player: 0, evan: 0 })
}

const sendEvanHome = (page) => page.evaluate(() => {
  window.game.aiEvan.relocate(window.game.EVAN_DROP)
})

test.describe('entity lighting follows the day/night cycle', () => {
  test.beforeEach(async ({ page }) => { await stageInTheDark(page) })
  test.afterEach(async ({ page }) => { await sendEvanHome(page) })
  test('every entity material dims from noon to midnight, with the sun',
    async ({ page }) => {
      const noon = await atTime(page, NOON)
      const midnight = await atTime(page, MIDNIGHT)

      expect(noon.light, `sun intensity at noon was ${noon.light}`)
        .toBeGreaterThan(0.9)
      expect(midnight.light, `sun intensity at midnight was ${midnight.light}`)
        .toBeLessThan(0.3)

      expect(noon.mats.length,
        'found no entity materials at all -- this test proved nothing')
        .toBeGreaterThan(1)

      for (let i = 0; i < noon.mats.length; i++) {
        const [d, n] = [noon.mats[i], midnight.mats[i]]
        const where = `${d.name}: noon ${d.e.toFixed(3)}, midnight ${n.e.toFixed(3)}`

        // A constant floor gives a ratio of exactly 1; sky.js floors night at 0.18.
        expect(n.e, `${where} -- the emissive floor did not move`)
          .toBeLessThan(d.e * 0.5)
        expect(n.e, `${where} -- entities went pure black at midnight`)
          .toBeGreaterThan(0)

        // Vanilla entity shading floors at 0.4 of the light level (light.glsl `* 0.6 + 0.4`).
        expect(d.e, `${where} -- noon emissive is not 0.4 of the sun`)
          .toBeCloseTo(noon.light * 0.4, 2)
        expect(n.e, `${where} -- midnight emissive is not 0.4 of the sun`)
          .toBeCloseTo(midnight.light * 0.4, 2)

        // noa leaves ambientColor white and Babylon adds it, a second uncontrolled floor.
        expect(d.a, `${where} -- ambientColor is not zeroed`).toBe(0)
      }
    })

  test('the clock drives it continuously, not just at the two extremes',
    async ({ page }) => {
      // 12000 is vanilla sunset; past 12800 sky.js daylight has bottomed out.
      const noon = await atTime(page, NOON)
      const dusk = await atTime(page, 12000)
      const midnight = await atTime(page, MIDNIGHT)
      const e = (s) => s.mats[0].e
      expect(e(dusk), `noon ${e(noon).toFixed(3)}, dusk ${e(dusk).toFixed(3)},`
        + ` midnight ${e(midnight).toFixed(3)}`).toBeLessThan(e(noon))
      expect(e(dusk)).toBeGreaterThan(e(midnight))
    })

  test('the model and the ground darken together', async ({ page }) => {
    await page.keyboard.press('F5')
    await page.waitForFunction(() => !window.game.perspective.isFirstPerson)
    try {
      await atTime(page, NOON)
      await waitTicks(page, 2)
      await shot(page, 'entity-light-noon')

      await atTime(page, MIDNIGHT)
      await waitTicks(page, 2)
      await shot(page, 'entity-light-midnight')
    } finally {
      // resetWorld does not restore camera mode; F5 cycles.
      for (let i = 0; i < 3; i++) {
        if (await page.evaluate(() => window.game.perspective.isFirstPerson)) break
        await page.keyboard.press('F5')
      }
    }
  })
})

// Block light on entities. Block ids duplicated from blocks.js so a renumber fails here.
const GLOWSTONE = 129

const CX = 20
const CZ = 20
const FLOOR = SURFACE_Y
const CEIL = FLOOR + 4
const R = 3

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

const setBlock = (page, id, x, y, z) =>
  page.evaluate(([i, a, b, c]) => window.noa.setBlock(i, a, b, c), [id, x, y, z])

// Read in one evaluate so the values are from the same tick. diffuse carries the face-shaded 0.6.
const samplePlayer = (page) => page.evaluate(() => {
  const noa = window.noa
  const p = noa.ents.getPosition(noa.playerEntity)
  const mat = window.game.skinMaterial
  return {
    light: window.blockLight.getBlockLight(p[0], p[1], p[2]),
    sky: window.blockLight.getSkyLight(p[0], p[1], p[2]),
    emissive: mat.emissiveColor.r,
    diffuse: mat.diffuseColor.r,
    sun: noa.rendering.getScene().lights.find((l) => l.name === 'light')?.intensity ?? null,
  }
})

const sampleEvan = (page) => page.evaluate(() => {
  const scene = window.noa.rendering.getScene()
  const mat = scene.materials.find((m) => /^skin-/.test(m.name))
  const p = window.game.aiEvan.position
  return {
    name: mat?.name ?? null,
    light: window.blockLight.getBlockLight(p[0], p[1], p[2]),
    emissive: mat ? mat.emissiveColor.r : null,
    diffuse: mat ? mat.diffuseColor.r : null,
    at: [...p],
  }
})

// Duplicated from blockLight.js LIGHT_FLOOR on purpose.
const LIGHT_FLOOR = 0.05

test.describe('entity lighting reads block light at the entity', () => {
  test.afterEach(async ({ page }) => { await sendEvanHome(page) })

  test('a glowstone lights the player in a dark sealed room, and taking it'
    + ' away puts him back', async ({ page, terrain }) => {
    await terrain.keep([CX - R - 1, FLOOR, CZ - R - 1], [CX + R + 1, CEIL, CZ + R + 1])
    await buildRoom(page)
    await page.evaluate((v) => window.game.sky.setTime(v), MIDNIGHT)
    await teleport(page, CX + 0.5, FLOOR + 1, CZ + 0.5)
    await settleOnGround(page)
    await waitTicks(page, 3)

    const dark = await samplePlayer(page)
    expect(dark.light, 'the sealed room already had block light in it').toBe(0)
    expect(dark.sun, `sun intensity at midnight was ${dark.sun}`).toBeLessThan(0.3)
    expect(dark.sky, 'the sealed room let sky light in').toBe(0)
    expect(dark.emissive, `emissive ${dark.emissive.toFixed(4)} at sky 0`)
      .toBeCloseTo(LIGHT_FLOOR * 0.4, 3)
    expect(dark.diffuse, `diffuse ${dark.diffuse.toFixed(4)} at sky 0`)
      .toBeCloseTo(0.6 * LIGHT_FLOOR / dark.sun, 2)

    await setBlock(page, GLOWSTONE, CX + 1, FLOOR + 1, CZ)
    await waitTicks(page, 3)
    const lit = await samplePlayer(page)

    expect(lit.light, 'the glowstone did not reach the voxel he is standing in')
      .toBeGreaterThan(0)
    // Emissive must equal ENTITY_FLOOR (0.4) of the stored light level / MAX_LIGHT (15).
    expect(lit.emissive,
      `block light ${lit.light}, emissive ${lit.emissive.toFixed(3)}`)
      .toBeCloseTo(lit.light / 15 * 0.4, 2)
    expect(lit.emissive, 'the glowstone did not brighten him at all')
      .toBeGreaterThan(dark.emissive * 3)
    expect(lit.diffuse, `diffuse gain was ${lit.diffuse.toFixed(3)}`)
      .toBeCloseTo(0.6 * (lit.light / 15) / lit.sun, 1)

    await setBlock(page, ID.air, CX + 1, FLOOR + 1, CZ)
    await waitTicks(page, 3)
    const out = await samplePlayer(page)
    expect(out.light, 'removing the glowstone left light behind').toBe(0)
    expect(out.emissive, 'he stayed lit after the glowstone was gone')
      .toBeCloseTo(dark.emissive, 3)
    expect(out.diffuse).toBeCloseTo(dark.diffuse, 3)
  })

  test('Evan is lit by the glowstone next to HIM, and the player is not',
    async ({ page, terrain }) => {
      // Each entity needs its own probe: a shared player probe would pass the test above.
      await page.evaluate((v) => window.game.sky.setTime(v), MIDNIGHT)
      await teleport(page, CX + 0.5, FLOOR + 2, CZ + 0.5)
      await page.evaluate((at) => window.game.aiEvan.relocate(at), DARK_EVAN)
      await waitTicks(page, 5)
      await page.waitForFunction(() => window.game.aiEvan.grounded, null, { timeout: 5_000 })

      const before = await sampleEvan(page)
      expect(before.name, 'found no skin-<id> material -- no NPC in the scene')
        .toMatch(/^skin-/)
      expect(before.light, 'something was already lighting Evan').toBe(0)

      const [ex, ey, ez] = before.at
      const fx = Math.floor(ex), fy = Math.floor(ey), fz = Math.floor(ez)
      await terrain.keep([fx - 2, fy - 1, fz - 2], [fx + 2, fy + 1, fz + 2])
      // A ring of four so the NPC stays lit if he steps.
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        await setBlock(page, GLOWSTONE, fx + dx, fy, fz + dz)
      }
      await waitTicks(page, 4)

      const lit = await sampleEvan(page)
      const player = await samplePlayer(page)
      expect(lit.light, 'the glowstones did not reach his feet').toBeGreaterThan(0)
      expect(lit.emissive,
        `Evan: block light ${lit.light}, emissive ${lit.emissive.toFixed(3)}`)
        .toBeCloseTo(lit.light / 15 * 0.4, 2)
      expect(lit.emissive, 'Evan did not brighten -- his material has no probe,'
        + ' or it is pointed at the player').toBeGreaterThan(before.emissive * 3)

      expect(player.light, 'the player is standing in the glowstones too --'
        + ' this test proved nothing').toBe(0)
      expect(player.emissive, `player emissive ${player.emissive.toFixed(3)}`)
        .toBeCloseTo(player.sun * 0.4, 2)
    })

  test('the payoff, in two frames: a model in a dark room, with the glowstone'
    + ' and without it', async ({ page, terrain }) => {
    await terrain.keep([CX - R - 1, FLOOR, CZ - R - 1], [CX + R + 1, CEIL, CZ + R + 1])
    await buildRoom(page)
    await page.evaluate((v) => window.game.sky.setTime(v), MIDNIGHT)
    await page.keyboard.press('F5')
    await page.waitForFunction(() => !window.game.perspective.isFirstPerson)
    try {
      await teleport(page, CX + 0.5, FLOOR + 1, CZ + 0.5)
      await settleOnGround(page)
      await look(page, { heading: HEADING.northMinusZ, pitch: 0.2 })
      await waitTicks(page, 3)
      await shot(page, 'entity-block-light-off')

      await setBlock(page, GLOWSTONE, CX + 1, FLOOR + 1, CZ)
      await waitTicks(page, 4)
      await shot(page, 'entity-block-light-on')

      await setBlock(page, ID.air, CX + 1, FLOOR + 1, CZ)
      await waitTicks(page, 3)
    } finally {
      for (let i = 0; i < 3; i++) {
        if (await page.evaluate(() => window.game.perspective.isFirstPerson)) break
        await page.keyboard.press('F5')
      }
    }
  })
})
