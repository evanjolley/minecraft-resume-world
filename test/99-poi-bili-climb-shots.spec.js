/*
 * THE BILIBILI AND CLIMB POIS, PHOTOGRAPHED in their own spaces.
 *
 * Travels with /tp like a visitor, checks the build is stamped (a block
 * only that build places), then flies a camera round it. Frames go to
 * docs/pois/shots/ (or OUT_DIR) for somebody to LOOK at.
 */
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { test, expect } from './fixtures.js'
import { waitTicks, waitFrames, look, teleport, useGamemode, doubleTapFly, leaveWorld } from './helpers/world.js'
import { POI_BY_ID, poiGeometry, POI_GROUND_Y } from '../src/poi.js'

const SHOTS = process.env.OUT_DIR
  ?? path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'pois', 'shots')

const place = (page) => page.evaluate(() => window.game.travel.currentPlace())

async function tp(page, id) {
  await page.evaluate(() => window.game.chat?.close?.())
  await page.keyboard.press('Slash')
  await page.keyboard.type(`tp ${id}`)
  await page.keyboard.press('Enter')
  await expect.poll(() => place(page), { timeout: 15_000 }).toBe(id)
  await waitTicks(page, 20)
}

/** Plot-local -> world. */
function W(id, lx, ly, lz) {
  const g = poiGeometry(POI_BY_ID[id])
  return [g.plot.x0 + lx - g.originX, POI_GROUND_Y + ly, g.plot.z0 + lz - g.originZ]
}

const blockAt = (page, [x, y, z]) => page.evaluate(([x, y, z]) => window.game.blockKey(window.noa.getBlock(x, y, z)), [x, y, z])

/** heading: 0 looks +z, PI looks -z, PI/2 looks +x. */
async function frame(page, id, name, [lx, ly, lz], heading, pitch = 0) {
  const [x, y, z] = W(id, lx, ly, lz)
  await teleport(page, x + 0.5, y, z + 0.5)
  await waitTicks(page, 20)
  await look(page, { heading, pitch })
  await waitFrames(page, 30)
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) })
}

test.describe('POI shots', () => {
  test.afterEach(async ({ page }) => { await leaveWorld(page) })

  test('bilibili', async ({ page }) => {
    test.setTimeout(900_000)
    await tp(page, 'bilibili')
    await useGamemode(page, 'creative')
    await doubleTapFly(page)
    await frame(page, 'bilibili', 'bilibili-arrival', [101, 1.6, 98], Math.PI, -0.1)
    await expect.poll(() => blockAt(page, W('bilibili', 96, 11, 46)), { timeout: 15_000 }).toBe('sea_lantern')
    await frame(page, 'bilibili', 'bilibili-front-high', [101, 22, 112], Math.PI, -0.2)
    await frame(page, 'bilibili', 'bilibili-forecourt', [101, 2, 76], Math.PI, -0.35)
    await frame(page, 'bilibili', 'bilibili-studio', [100, 9.5, 56], Math.PI, -0.1)
    await frame(page, 'bilibili', 'bilibili-chart', [100, 6, 86], 0, -0.1)
    await frame(page, 'bilibili', 'bilibili-chart-top', [134, 29.5, 107], -Math.PI * 0.75, -0.25)
    await frame(page, 'bilibili', 'bilibili-from-side', [156, 30, 76], -Math.PI / 2 - 0.4, -0.3)
  })

  test('the climb', async ({ page }) => {
    test.setTimeout(900_000)
    await tp(page, 'the-climb')
    await frame(page, 'the-climb', 'climb-arrival', [6, 1.6, 2], 0.35, -0.2)
    await expect.poll(() => blockAt(page, W('the-climb', 36, 56 + 2, 39)), { timeout: 15_000 }).toBe('diamond_block')
    await useGamemode(page, 'creative')
    await doubleTapFly(page)
    await frame(page, 'the-climb', 'climb-from-ne', [-30, 30, -25], Math.atan2(66, 64), -0.25)
    await frame(page, 'the-climb', 'climb-from-se', [-30, 30, 100], Math.atan2(66, -61), -0.25)
    await frame(page, 'the-climb', 'climb-from-far', [110, 40, 110], Math.atan2(-74, -71), -0.15)
    await frame(page, 'the-climb', 'climb-stage2-capitol', [56, 10, 22], Math.atan2(9, 7), -0.15)
    await frame(page, 'the-climb', 'climb-stage4-piano', [30, 23, 60], Math.atan2(-15, 6), -0.15)
    await frame(page, 'the-climb', 'climb-summit', [33, 58, 43], Math.PI * 0.75, -0.2)
  })
})
