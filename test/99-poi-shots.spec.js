/*
 * POI BUILDS, EACH IN ITS OWN WORLD, PHOTOGRAPHED.
 *
 * Each module in src/builds/poi/ lives in its own dimension `poi:<id>`
 * (src/poi.js); this spec travels there with /tp, the way a visitor does,
 * and photographs it from build-local coordinates. Frames go to
 * docs/pois/shots/ (or OUT_DIR). Evidence, not assertions.
 */
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { test, expect } from './fixtures.js'
import { waitTicks, waitFrames, look, teleport, HEADING, leaveWorld } from './helpers/world.js'
import { POIS, poiGeometry } from '../src/poi.js'

const SHOTS = process.env.OUT_DIR
  ?? path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'pois', 'shots')

let G = null
/** POI-local (x, y, z) -> world, in the POI's own dimension. */
const poiWorldXYZ = (x, y, z) => [G.plot.x0 + x - G.originX, 136 + y, G.plot.z0 + z - G.originZ]

async function enterPoi(page, id) {
  G = poiGeometry(POIS.find(p => p.id === id))
  await page.evaluate(() => window.game.chat?.close?.())
  await page.keyboard.press('Slash')
  await page.keyboard.type(`tp ${id}`)
  await page.keyboard.press('Enter')
  await expect.poll(() => page.evaluate(() => window.game.travel.currentPlace()), { timeout: 20000 }).toBe(id)
  await waitTicks(page, 30)
}

async function frame(page, name, [x, y, z], { heading = 0, pitch = 0 } = {}) {
  const [wx, wy, wz] = poiWorldXYZ(x, y, z)
  // hold altitude for the high frames: no gravity while photographing
  await page.evaluate(() => { window.noa.ents.getPhysics(window.noa.playerEntity).body.gravityMultiplier = 0 })
  await teleport(page, wx + 0.5, wy, wz + 0.5)
  await waitTicks(page, 12)
  await look(page, { heading, pitch })
  await waitFrames(page, 12)
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) })
}

const E = HEADING.eastMinusX, W = HEADING.westPlusX, N = HEADING.northMinusZ, S = HEADING.southPlusZ

test.describe('POI builds in their own worlds', () => {
  test.afterEach(async ({ page }) => {
    await page.evaluate(() => { window.noa.ents.getPhysics(window.noa.playerEntity).body.gravityMultiplier = 1 })
    await leaveWorld(page)
  })
  test('omaha: Millard North High School', async ({ page }) => {
    test.setTimeout(900_000)
    await enterPoi(page, 'omaha')
    await frame(page, 'omaha-arrival', [5, 1, 122], { heading: W, pitch: -0.12 })
    await frame(page, 'omaha-three-quarter', [14, 8, 80], { heading: W + 0.6, pitch: -0.05 })
    await frame(page, 'omaha-canopy', [30, 1, 125], { heading: W, pitch: -0.25 })
    await frame(page, 'omaha-commons', [47, 1, 120], { heading: W, pitch: -0.15 })
    await frame(page, 'omaha-gym', [80, 8, 26], { heading: S + 0.3, pitch: 0.35 })
    await frame(page, 'omaha-stadium', [40, 12, 196], { heading: W + 0.5, pitch: 0.2 })
    await frame(page, 'omaha-aerial', [-20, 55, 110], { heading: W, pitch: 0.55 })
  })

  test('harvard: Science Center and plaza', async ({ page }) => {
    test.setTimeout(900_000)
    await enterPoi(page, 'harvard')
    await frame(page, 'harvard-arrival', [93, 1, 152], { heading: N, pitch: -0.12 })
    await frame(page, 'harvard-fountain', [93, 2, 136], { heading: N + 0.3, pitch: 0.05 })
    await frame(page, 'harvard-from-oxford', [3, 2, 120], { heading: N + 0.6, pitch: -0.3 })
    await frame(page, 'harvard-arcade', [120, 1, 92], { heading: N, pitch: -0.05 })
    await frame(page, 'harvard-cabot', [50, 1, 90], { heading: N + 0.4, pitch: 0 })
    await frame(page, 'harvard-lecture-hall', [128, 1, 52], { heading: W, pitch: -0.1 })
    await frame(page, 'harvard-aerial', [100, 60, 175], { heading: N, pitch: 0.55 })
    await frame(page, 'harvard-aerial-sw', [170, 50, 170], { heading: N + 0.7, pitch: 0.45 })
  })
})
