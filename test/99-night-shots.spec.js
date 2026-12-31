/*
 * NIGHT PASS: the hub and every POI at midnight, from the spawn view, the
 * main interiors and a high view, on the real GPU (run with NO_GL_FLAGS=1).
 * Frames go to docs/pois/shots/night/<TAG>-<name>.png. Evidence, not
 * assertions; test/181-night-light.spec.js asserts.
 *
 *   WORLD_PORT=5271 NO_GL_FLAGS=1 SHOTS=1 TAG=after POI=harvard npx playwright test \
 *     -c test/playwright.config.js --project=chromium test/99-night-shots.spec.js
 */
import path from 'node:path'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { test, expect } from './fixtures.js'
import { waitTicks, waitFrames, look, leaveWorld } from './helpers/world.js'
import { NIGHT_VIEWS, toPoiWorld } from './helpers/nightViews.js'

const SHOTS = process.env.OUT_DIR
  ?? path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'pois', 'shots', 'night')
const TAG = process.env.TAG ?? 'after'
const ONLY = process.env.POI ?? ''
const MIDNIGHT = 18000

async function shoot(page, name, [x, y, z], heading, pitch) {
  await page.evaluate(([x, y, z]) => {
    const noa = window.noa
    const body = noa.ents.getPhysics(noa.playerEntity).body
    body.gravityMultiplier = 0
    noa.ents.setPosition(noa.playerEntity, [x, y, z])
    body.velocity[0] = body.velocity[1] = body.velocity[2] = 0
  }, [x, y, z])
  await look(page, { heading, pitch })
  await page.evaluate((t) => window.game.sky.setTime(t), MIDNIGHT)
  await page.waitForTimeout(Number(process.env.SETTLE ?? 3000))
  await waitFrames(page, 10)
  await page.screenshot({ path: path.join(SHOTS, `${TAG}-${name}.png`) })
}

async function photoMode(page) {
  await page.addStyleTag({ content: '#hud, #crosshair { display: none !important }' })
  await page.evaluate(() => {
    const noa = window.noa
    noa.world.setAddRemoveDistance([7, 4], [9, 5])
    const scene = noa.rendering.getScene()
    if (!window.__photoMode) {
      window.__photoMode = true
      scene.onBeforeRenderObservable.add(() => {
        scene.getTransformNodeByName('viewmodel')?.setEnabled(false); scene.getTransformNodeByName('fp-arm-root')?.setEnabled(false)
      })
    }
  })
}

async function go(page, id) {
  await page.evaluate(() => window.game.chat?.close?.())
  await page.keyboard.press('Slash')
  await page.keyboard.type(`tp ${id}`)
  await page.keyboard.press('Enter')
  await expect.poll(() => page.evaluate(() => window.game.travel.currentPlace()), { timeout: 20000 }).toBe(id)
  await waitTicks(page, 30)
  await photoMode(page)
}

test.describe('night pass', () => {
  test.beforeAll(() => fs.mkdirSync(SHOTS, { recursive: true }))
  test.describe.configure({ timeout: 600_000 })
  test.afterEach(async ({ page }) => {
    await page.evaluate(() => { window.noa.ents.getPhysics(window.noa.playerEntity).body.gravityMultiplier = 1 })
    await page.evaluate(() => window.game.sky.setTime(6000))
    await leaveWorld(page)
  })
  for (const id of Object.keys(NIGHT_VIEWS)) {
    test(id, async ({ page }) => {
      test.skip(!!ONLY && ONLY !== id)
      if (id === 'hub') await photoMode(page)
      else await go(page, id)
      for (const v of NIGHT_VIEWS[id]) {
        await shoot(page, v.name, toPoiWorld(id, v.at), v.heading, v.pitch)
      }
    })
  }
})
