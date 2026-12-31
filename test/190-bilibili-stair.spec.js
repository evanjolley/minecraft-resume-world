import { test, expect } from './fixtures.js'
import { waitTicks, look, teleport, position, useGamemode, settleOnGround } from './helpers/world.js'

// Slab-and-block stair, half a block a step, must walk up without jumping (vanilla maxUpStep 0.6).
test('bilibili: the slab and block stair walks to the top without jumping', async ({ page }) => {
  test.setTimeout(90_000)
  const res = await page.evaluate(() => window.game.travel.teleportToPoi('bilibili'))
  expect(res.ok, res.error).toBe(true)
  await expect.poll(() => page.evaluate(() => window.game.travel.currentPlace()), { timeout: 30_000 }).toBe('bilibili')
  await useGamemode(page, 'adventure')
  const [x, y, z, ground, topY] = await page.evaluate(async () => {
    const mod = await window.__src('builds/poi/bilibili.js')
    const { POI_BY_ID, poiGeometry, POI_GROUND_Y } = await window.__src('poi.js')
    const g = poiGeometry(POI_BY_ID.bilibili)
    const steps = (mod.STUDIO.y0 + 1) * 2
    const footZ = mod.TV.z1 + steps + 1
    const pad = mod.PAD ?? { x: 0, z: 0 }                    // the set sits at PAD in the grown plot
    return [g.plot.x0 + pad.x + 45 - g.originX, POI_GROUND_Y + 1, g.plot.z0 + pad.z + footZ - g.originZ + 0.5,
      POI_GROUND_Y, POI_GROUND_Y + mod.STUDIO.y0 + 1]
  })
  await teleport(page, x, y, z)
  await settleOnGround(page)
  const start = await position(page)
  expect(start[1], 'starts on the forecourt').toBeLessThan(ground + 1.01)
  await look(page, { heading: Math.PI, pitch: 0 })          // north, up the stair
  await page.keyboard.down('KeyW')
  let top = false
  let best = start[1]
  const t0 = Date.now()
  while (Date.now() - t0 < 12_000) {
    await waitTicks(page, 5)
    const p = await position(page)
    best = Math.max(best, p[1])
    if (p[1] >= topY - 0.02) { top = true; break }
  }
  await page.keyboard.up('KeyW')
  const end = await position(page)
  expect(top, `stopped at y ${end[1].toFixed(2)} (best ${best.toFixed(2)}, top ${topY}) z ${end[2].toFixed(2)}`).toBe(true)
})
