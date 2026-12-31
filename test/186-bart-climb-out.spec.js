import { test, expect } from './fixtures.js'
import { waitTicks, look, teleport, position, useGamemode, settleOnGround } from './helpers/world.js'

/*
 * patronus-sf: a visitor who drops into the BART octagon in front of One
 * Post can walk back out. Evan got stuck there on the live site (adventure
 * mode, so no blocks and no flying): the pit floor was three below the first
 * tier and the rim a slab above the street, more than a jump at both.
 *
 * Movement only: adventure mode, dropped on the pit floor, then hold forward
 * and jump toward the north stair. Within ten seconds the feet must be at
 * street level. Coordinates come from the build's own meta.places.bart, so
 * the spec reads the same on a padded plot or the old one.
 */
for (const mode of ['adventure', 'survival']) {
  test(`patronus-sf: a ${mode} player in the BART pit walks out to the plaza`, async ({ page }) => {
    test.setTimeout(90_000)
    const res = await page.evaluate(() => window.game.travel.teleportToPoi('patronus-sf'))
    expect(res.ok, res.error).toBe(true)
    await expect.poll(() => page.evaluate(() => window.game.travel.currentPlace()), { timeout: 30_000 }).toBe('patronus-sf')
    await useGamemode(page, mode)
    const [x, y, z, street] = await page.evaluate(async () => {
      const mod = await window.__src('builds/poi/patronus-sf.js')
      const { POI_BY_ID, poiGeometry, POI_GROUND_Y } = await window.__src('poi.js')
      const g = poiGeometry(POI_BY_ID['patronus-sf'])
      const b = mod.meta.places.bart
      return [g.plot.x0 + b.x - g.originX + 0.5, POI_GROUND_Y + b.y + 0.2, g.plot.z0 + b.z - g.originZ + 0.5, POI_GROUND_Y]
    })
    await teleport(page, x, y, z)
    await settleOnGround(page)
    const start = await position(page)
    expect(start[1], 'starts down in the pit').toBeLessThan(street - 4)
    await look(page, { heading: Math.PI, pitch: 0 })          // north, toward the stair
    await page.keyboard.down('KeyW')
    await page.keyboard.down('Space')
    let out = false
    const t0 = Date.now()
    while (Date.now() - t0 < 10_000) {
      await waitTicks(page, 5)
      if ((await position(page))[1] >= street - 0.01) { out = true; break }
    }
    await page.keyboard.up('Space')
    await page.keyboard.up('KeyW')
    const end = await position(page)
    expect(out, `stuck at y ${end[1].toFixed(2)} (street ${street}) after ${Date.now() - t0} ms`).toBe(true)
    expect(await page.evaluate(() => window.game.gamemode?.current?.() ?? null)).not.toBe('creative')
  })
}
