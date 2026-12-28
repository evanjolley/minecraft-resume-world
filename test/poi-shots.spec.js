/*
 * POI PHOTOGRAPHS: the No Logo (Cable Building) and Patronus (One Post)
 * builds in src/builds/poi/, visited in their own POI worlds and shot from
 * several angles into docs/pois/shots/. Evidence, not assertions.
 *
 *   WORLD_PORT=5191 npx playwright test -c test/playwright.config.js test/poi-shots.spec.js
 *   POI_SHOTS=ny|sf to run one.
 */
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { test, expect } from './fixtures.js'
import { waitTicks, waitFrames, look } from './helpers/world.js'
import { POI_BY_ID, poiGeometry, POI_MARGIN } from '../src/poi.js'

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'pois', 'shots')

/** Plot-local -> world, for one POI's space. */
function toWorld(id, x, y, z) {
  const g = poiGeometry(POI_BY_ID[id])
  return [POI_MARGIN + x - g.originX, 136 + y, POI_MARGIN + z - g.originZ]
}

async function frame(page, name, id, [x, y, z], { heading = 0, pitch = 0, settle = 1800 } = {}) {
  const [wx, wy, wz] = toWorld(id, x + 0.5, y, z + 0.5)
  await page.evaluate(([x, y, z]) => {
    const noa = window.noa
    const body = noa.ents.getPhysics(noa.playerEntity).body
    body.gravityMultiplier = 0
    noa.ents.setPosition(noa.playerEntity, [x, y, z])
    body.velocity[0] = body.velocity[1] = body.velocity[2] = 0
  }, [wx, wy, wz])
  await look(page, { heading, pitch })
  await page.waitForTimeout(settle)
  await waitFrames(page, 6)
  await page.screenshot({ path: path.join(OUT, `${name}.png`), scale: 'css', type: 'png' })
}

const E = Math.PI / 2, S = 0, N = Math.PI
const ONLY = process.env.POI_SHOTS ?? ''

async function go(page, id) {
  const r = await page.evaluate((id) => window.game.travel.teleportToPoi(id), id)
  expect(r?.ok ?? true, r?.error).toBeTruthy()
  await waitTicks(page, 30)
}

test.describe('POI photographs', () => {
  test.describe.configure({ timeout: 900_000 })
  test.afterEach(async ({ page }) => {
    await page.evaluate(() => { window.noa.ents.getPhysics(window.noa.playerEntity).body.gravityMultiplier = 1 })
  })

  test('nologo-ny', async ({ page }) => {
    test.skip(!!ONLY && ONLY !== 'ny')
    await go(page, 'nologo-ny')
    await frame(page, 'ny-spawn', 'nologo-ny', [10, 0, 31], { heading: E, pitch: -0.3 })
    await frame(page, 'ny-corner', 'nologo-ny', [8, 3, 66], { heading: 2.45, pitch: -0.3 })
    await frame(page, 'ny-portico', 'nologo-ny', [25, 2, 31], { heading: E, pitch: -0.1 })
    await frame(page, 'ny-houston', 'nologo-ny', [62, 3, 86], { heading: N, pitch: -0.4 })
    await frame(page, 'ny-angelika', 'nologo-ny', [104, 2, 62], { heading: -2.4, pitch: -0.15 })
    await frame(page, 'ny-above', 'nologo-ny', [-20, 75, 105], { heading: 2.4, pitch: 0.6 })
    await frame(page, 'ny-office', 'nologo-ny', [44, 16, 18], { heading: E + 0.6, pitch: 0.2 })
    await frame(page, 'ny-court', 'nologo-ny', [65, 24, 30], { heading: S, pitch: 0.2 })
    await frame(page, 'ny-roof', 'nologo-ny', [60, 42, 44], { heading: E + 0.8, pitch: 0.2 })
  })

  test('patronus-sf', async ({ page }) => {
    test.skip(!!ONLY && ONLY !== 'sf')
    await go(page, 'patronus-sf')
    await frame(page, 'sf-spawn', 'patronus-sf', [30, 0, 22], { heading: 1.23, pitch: -0.35 })
    await frame(page, 'sf-market', 'patronus-sf', [55, 2, 70], { heading: 2.31, pitch: -0.45 })
    await frame(page, 'sf-plaza', 'patronus-sf', [44, 3, 46], { heading: 2.3, pitch: 0.3 })
    await frame(page, 'sf-above', 'patronus-sf', [0, 95, 125], { heading: 2.5, pitch: 0.6 })
    await frame(page, 'sf-lobby', 'patronus-sf', [98, 1, 55], { heading: -2.3, pitch: 0.05 })
    await frame(page, 'sf-office', 'patronus-sf', [96, 31, 52], { heading: -2.5, pitch: 0.05 })
    await frame(page, 'sf-office-view', 'patronus-sf', [80, 31, 45], { heading: N, pitch: 0.1 })
    /* The elevator: step into the open lobby car and arrive at the office. */
    await frame(page, 'sf-elevator', 'patronus-sf', [85, 1, 50], { heading: N, pitch: 0 })
    const [cx, cy, cz] = toWorld('patronus-sf', 85.5, 0, 44.5)
    await page.evaluate(([x, y, z]) => {
      const noa = window.noa
      noa.ents.getPhysics(noa.playerEntity).body.gravityMultiplier = 1
      noa.ents.setPosition(noa.playerEntity, [x, y, z])
    }, [cx, cy, cz])
    await page.waitForTimeout(1500)
    const at = await page.evaluate(() => window.noa.ents.getPosition(window.noa.playerEntity).map(Math.floor))
    const office = toWorld('patronus-sf', 92, 30, 51)
    expect(at, 'the lobby car takes you to the office').toEqual(office)
    await frame(page, 'sf-bart', 'patronus-sf', [56, -5, 31], { heading: S, pitch: 0.1 })
  })
})
