/*
 * BILIBILI SKYLINE PASS: the Lujiazui skyline from the Bund promenade at
 * noon, sunset and midnight, the Great Wall ridge, and the arrival, at the
 * PLAYER'S load distance (no photo-mode widening, so pop-in would show).
 * Logs draw calls and frame time at each spot. Evidence, not assertions.
 *
 *   WORLD_PORT=5441 NO_GL_FLAGS=1 npx playwright test -c test/playwright.config.js \
 *     --project=chromium 99-poi-bili-skyline-shots
 */
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { test, expect } from './fixtures.js'
import { waitTicks, waitFrames, look } from './helpers/world.js'
import { POI_BY_ID, poiGeometry, POI_GROUND_Y } from '../src/poi.js'

const SHOTS = process.env.OUT_DIR
  ?? path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'pois', 'shots')
const E = -Math.PI / 2

function toWorld(lx, ly, lz) {
  const g = poiGeometry(POI_BY_ID.bilibili)
  return [g.plot.x0 + lx - g.originX, POI_GROUND_Y + ly, g.plot.z0 + lz - g.originZ]
}

async function stats(page) {
  return page.evaluate(() => new Promise((resolve) => {
    const calls = [], dt = []
    let last = performance.now()
    const step = (t) => {
      dt.push(t - last); last = t
      calls.push(window.game.frameStats?.drawCalls ?? 0)
      if (dt.length < 90) requestAnimationFrame(step)
      else {
        dt.sort((a, b) => a - b); calls.sort((a, b) => a - b)
        resolve({ drawCalls: calls[calls.length >> 1], frameP50: +dt[dt.length >> 1].toFixed(1), frameP95: +dt[Math.floor(dt.length * 0.95)].toFixed(1) })
      }
    }
    requestAnimationFrame(step)
  }))
}

async function frame(page, name, [lx, ly, lz], heading, pitch = 0) {
  const [x, y, z] = toWorld(lx + 0.5, ly, lz + 0.5)
  await page.evaluate(([x, y, z]) => {
    const noa = window.noa
    const body = noa.ents.getPhysics(noa.playerEntity).body
    body.gravityMultiplier = 0
    noa.ents.setPosition(noa.playerEntity, [x, y, z])
    body.velocity[0] = body.velocity[1] = body.velocity[2] = 0
  }, [x, y, z])
  await look(page, { heading, pitch })
  await page.waitForTimeout(Number(process.env.SETTLE ?? 4000))
  await waitFrames(page, 10)
  const s = await stats(page)
  console.log(`[bili-shots] ${name}: ${JSON.stringify(s)}`)
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) })
}

test('bilibili skyline and wall', async ({ page }) => {
  test.setTimeout(600_000)
  await page.addStyleTag({ content: '#hud, #crosshair { display: none !important }' })
  await page.evaluate(() => {
    const scene = window.noa.rendering.getScene()
    scene.onBeforeRenderObservable.add(() => {
      scene.getTransformNodeByName('viewmodel')?.setEnabled(false); scene.getTransformNodeByName('fp-arm-root')?.setEnabled(false)
    })
  })
  await page.keyboard.press('Slash')
  await page.keyboard.type('tp bilibili')
  await page.keyboard.press('Enter')
  await expect.poll(() => page.evaluate(() => window.game.travel.currentPlace()), { timeout: 20000 }).toBe('bilibili')
  await waitTicks(page, 30)
  for (const [tag, t] of [['noon', 6000], ['sunset', 12300], ['midnight', 18000]]) {
    await page.evaluate((t) => window.game.sky.setTime(t), t)
    await waitTicks(page, 10)
    // from the forecourt's east end, across the promenade and the river
    await frame(page, `bilibili-skyline-${tag}`, [104, 12, 84], E + 0.1, -0.12)
    // and on the promenade itself, close under the towers
    await frame(page, `bilibili-promenade-${tag}`, [48, 4.6, 92], E + 0.35, -0.38)
  }
  await page.evaluate(() => window.game.sky.setTime(6000))
  await waitTicks(page, 10)
  await frame(page, 'bilibili-great-wall', [128, 14, 70], Math.PI * 0.82, -0.1)
  await frame(page, 'bilibili-great-wall-walk', [170, 20, 50], Math.PI, -0.05)
  await frame(page, 'bilibili-arrival-new', [106, 1.6, 102], 197 * Math.PI / 180, -0.2)
  await page.evaluate(() => window.game.sky.setTime(18000))
  await waitTicks(page, 10)
  await frame(page, 'bilibili-great-wall-midnight', [128, 14, 70], Math.PI * 0.82, -0.1)
})
