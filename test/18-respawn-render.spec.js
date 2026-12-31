import sharp from 'sharp'
import { test, expect } from './fixtures.js'
import { waitFrames, teleport, SURFACE_Y, DROP_X, DROP_Z, ID, waitForChunksIdle } from './helpers/world.js'

// Respawn must hand back an already-drawn world.

// noa names terrain meshes chunk_<requestID>_<terrainID>.
const terrainMeshCount = (page) => page.evaluate(() =>
  window.noa.rendering.getScene().meshes.filter((m) => m.name.startsWith('chunk_')).length)

// Avoids the hotbar, held arm and horizon: grass at spawn looking level.
const LOWER_CENTRE = { x: 200, y: 430, width: 500, height: 170 }

async function groundPatch(page) {
  const png = await page.screenshot({ clip: LOWER_CENTRE })
  const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true })
  let r = 0, g = 0, b = 0, n = 0
  for (let i = 0; i < data.length; i += info.channels) {
    r += data[i]; g += data[i + 1]; b += data[i + 2]; n++
  }
  return { r: r / n, g: g / n, b: b / n }
}

// The perimeter is sealed and bedrock unbreakable, so the void is only reachable by teleport.
async function dieByFalling(page) {
  await page.evaluate(() => {
    const noa = window.noa
    // Two blocks above island.js VOID_Y of -70.
    noa.ents.setPosition(noa.playerEntity, [0.5, -68, 0.5])
    const body = noa.ents.getPhysics(noa.playerEntity).body
    body.velocity[0] = body.velocity[1] = body.velocity[2] = 0
    // Must be released before death, or respawn.js restores gravity 0.
    body.gravityMultiplier = 0
    window.game.survival.clearFallTracking()
  })

  // Hub chunks under the void are all air and never mesh, so bring a floor.
  // Polled because setBlock into a chunk noa has not created yet goes nowhere.
  await page.waitForFunction((stone) => {
    let all = true
    for (let cx = -2; cx <= 2; cx++) for (let cz = -2; cz <= 2; cz++) for (const y of [-80, -110]) {
      const x = cx * 32 + 16, z = cz * 32 + 16
      if (window.noa.getBlock(x, y, z) !== stone) { window.noa.setBlock(stone, x, y, z); all = false }
    }
    return all
  }, ID.stone, { timeout: 30_000, polling: 250 })

  // Wait for queues to empty and the count to stop moving, or eviction during the linger reads as lost chunks.
  await waitForChunksIdle(page, 30_000)
  await page.evaluate(() => { window.__meshSettle = undefined })
  await page.waitForFunction(() => {
    const n = window.noa.rendering.getScene().meshes
      .filter((m) => m.name.startsWith('chunk_')).length
    const prev = window.__meshSettle
    window.__meshSettle = { n, hits: prev && prev.n === n ? prev.hits + 1 : 0 }
    return n > 20 && window.__meshSettle.hits >= 8
  }, null, { timeout: 60_000, polling: 250 })

  const meshes = await terrainMeshCount(page)

  await page.evaluate(() => {
    window.noa.ents.getPhysics(window.noa.playerEntity).body.gravityMultiplier = 1
  })
  await page.waitForFunction(() => window.game.survival.dead, null,
    { timeout: 30_000, polling: 20 })
  return meshes
}

async function dieByFallDamage(page) {
  await teleport(page, DROP_X, SURFACE_Y + 60, DROP_Z)
  await page.waitForFunction(() => window.game.survival.dead, null,
    { timeout: 30_000, polling: 20 })
}

// Long enough to read and find the button.
const LINGER_MS = 4000

test.describe('respawning into a world that is already drawn', () => {
  test('lingering on the death screen does not unload the world', async ({ page }) => {
    const before = await dieByFalling(page)
    expect(before, 'no terrain meshed before the test even started').toBeGreaterThan(20)

    await page.waitForTimeout(LINGER_MS)

    const after = await terrainMeshCount(page)
    expect(after, `chunks went ${before} -> ${after} while the death screen was up`)
      .toBeGreaterThanOrEqual(before)
  })

  test('the first frame after respawn has ground under you, not sky',
    async ({ page }) => {
      await dieByFallDamage(page)
      await page.waitForTimeout(LINGER_MS)

      await page.locator('#respawn-btn').click()
      await waitFrames(page, 1)

      // Blue separates grass (b about 85) from the clear colour (b about 245).
      const px = await groundPatch(page)
      const where = `rgb(${px.r.toFixed(0)}, ${px.g.toFixed(0)}, ${px.b.toFixed(0)})`
      expect(px.b, `looking at sky through the floor: ${where}`).toBeLessThan(150)
      expect(px.g, `nothing green under foot: ${where}`).toBeGreaterThan(px.b)
    })

  test('the corpse stays where it died instead of sinking out of the world',
    async ({ page }) => {
      await dieByFalling(page)
      const y0 = await page.evaluate(() =>
        window.noa.ents.getPositionData(window.noa.playerEntity).position[1])
      await page.waitForTimeout(LINGER_MS)
      const y1 = await page.evaluate(() =>
        window.noa.ents.getPositionData(window.noa.playerEntity).position[1])

      expect(Math.abs(y1 - y0), `corpse fell ${(y0 - y1).toFixed(0)} more blocks while dead`)
        .toBeLessThan(0.5)
    })
})
