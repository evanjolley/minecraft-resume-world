/*
 * VISTA EVIDENCE: Patronus SF's far landmarks from the lookout deck and the street
 * spawn at noon, sunset and midnight, plus draw calls and frame time with the vista off and on.
 * Real GPU, opt-in:
 *
 *   NO_GL_FLAGS=1 SHOTS=1 WORLD_PORT=5401 npx playwright test -c test/playwright.config.js \
 *     --project=chromium 99-vista-shots
 *
 * Frames go to docs/pois/shots/vista/. Evidence, not assertions.
 */
import path from 'node:path'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { test, expect } from './fixtures.js'
import { waitTicks, waitFrames, look, leaveWorld } from './helpers/world.js'
import { toPoiWorld } from './helpers/nightViews.js'

const OUT = process.env.OUT_DIR
  ?? path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'pois', 'shots', 'vista')
/** Compass bearing to look() heading: heading 0 looks +z (south), PI/2 +x (west). */
const heading = (b) => (b + 180) * Math.PI / 180
/* From the lookout deck at eye height, and from the street at spawn. */
const DECK = [4, 45, 118]
const VIEWS = [['lookout-golden-gate', 70, 0.05, DECK], ['lookout-bay-bridge', 125, 0.05, DECK], ['street-spawn', 64 + 180, -0.2, [50, 0, 70]]]
const TIMES = [['noon', 6000], ['sunset', 12200], ['midnight', 18000]]

const frameCost = (page) => page.evaluate(() => new Promise((resolve) => {
  const scene = window.noa.rendering.getScene(), engine = scene.getEngine()
  const draws = [], cpu = [], dt = []
  const render = scene.render.bind(scene)
  scene.render = (...a) => { const t = performance.now(); render(...a); cpu.push(performance.now() - t); const n = engine._drawCalls.current; draws.push(n - prev); prev = n }
  let prev = engine._drawCalls.current
  let last = performance.now()
  const step = (t) => {
    dt.push(t - last); last = t
    if (dt.length < 120) return requestAnimationFrame(step)
    scene.render = render
    const med = (a) => [...a].sort((x, y) => x - y)[a.length >> 1]
    resolve({ frameMs: +med(dt).toFixed(1), renderMs: +med(cpu).toFixed(2), drawCalls: med(draws), active: scene.getActiveMeshes().length })
  }
  requestAnimationFrame(step)
}))

test('vista shots and cost at Patronus SF', async ({ page }) => {
  test.setTimeout(300_000)
  fs.mkdirSync(OUT, { recursive: true })
  await page.evaluate(() => window.game.chat?.close?.())
  await page.keyboard.press('Slash'); await page.keyboard.type('tp patronus-sf'); await page.keyboard.press('Enter')
  await expect.poll(() => page.evaluate(() => window.game.travel.currentPlace()), { timeout: 20000 }).toBe('patronus-sf')
  await expect.poll(() => page.evaluate(() => window.game.vista.state().meshes)).toBe(2)
  await page.addStyleTag({ content: '#hud, #crosshair, #chat { display: none !important }' })
  await page.evaluate(([x, y, z]) => {
    const noa = window.noa, body = noa.ents.getPhysics(noa.playerEntity).body
    body.gravityMultiplier = 0
    noa.ents.setPosition(noa.playerEntity, [x, y, z])
    body.velocity.fill(0)
    noa.world.setAddRemoveDistance([7, 4], [9, 5])
    const scene = noa.rendering.getScene()
    scene.onBeforeRenderObservable.add(() => {
      scene.getTransformNodeByName('viewmodel')?.setEnabled(false); scene.getTransformNodeByName('fp-arm-root')?.setEnabled(false)
    })
  }, toPoiWorld('patronus-sf', DECK))
  await waitTicks(page, 60)

  const cost = {}
  await look(page, { heading: heading(70), pitch: 0.05 })
  await page.evaluate(() => window.game.sky.setTime(6000))
  for (const on of [false, true]) {
    await page.evaluate((on) => window.noa.rendering.getScene().meshes
      .filter(m => m.name.startsWith('vista')).forEach(m => m.setEnabled(on)), on)
    await waitFrames(page, 20)
    cost[on ? 'after' : 'before'] = await frameCost(page)
  }
  console.log('VISTA COST', JSON.stringify(cost))

  for (const [tname, t] of TIMES) {
    await page.evaluate((t) => window.game.sky.setTime(t), t)
    for (const [vname, b, pitch, at] of VIEWS) {
      await page.evaluate((p) => window.noa.ents.setPosition(window.noa.playerEntity, p), toPoiWorld('patronus-sf', at))
      await look(page, { heading: heading(b), pitch })
      await page.waitForTimeout(1500)
      await waitFrames(page, 10)
      await page.screenshot({ path: path.join(OUT, `${vname}-${tname}.png`) })
    }
  }
  await page.evaluate(() => {
    window.noa.ents.getPhysics(window.noa.playerEntity).body.gravityMultiplier = 1
    window.game.sky.setTime(6000)
  })
  await leaveWorld(page)
})
