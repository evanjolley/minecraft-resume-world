import { test, expect } from './fixtures.js'
import { OP_PASSPHRASE, waitTicks, bootWorld } from './helpers/world.js'
import { typeCommand, arrivedAt } from './helpers/play.js'

/*
 * src/vista.ts: Patronus SF's far landmarks exist only in SF, survive
 * repeated trips without piling up, come back after a resumed load straight
 * into SF (persist.attach enters the dimension with no trip), and are drawn
 * on their real compass bearings.
 */

const vistaMeshes = (page) => page.evaluate(() => {
  const scene = window.noa.rendering.getScene()
  return {
    meshes: scene.meshes.filter(m => m.name.startsWith('vista')).length,
    materials: scene.materials.filter(m => m.name.startsWith('vista')).length,
    state: window.game.vista.state(),
  }
})
const ready = (page) => expect.poll(() => page.evaluate(() => window.game.vista.state().meshes), { timeout: 15_000 }).toBe(2)

test.describe('vista', () => {
  test.beforeEach(async ({ page }) => {
    await page.evaluate((pass) => window.game.authority.requestOp(pass), OP_PASSPHRASE)
  })

  test('built in SF, gone elsewhere, stable across trips', async ({ page }) => {
    test.setTimeout(120_000)
    const hub = await vistaMeshes(page)
    expect(hub.meshes + hub.materials).toBe(0)
    let first = null
    for (let i = 0; i < 2; i++) {
      await typeCommand(page, '/tp patronus-sf'); await arrivedAt(page, 'patronus-sf')
      await ready(page)
      const sf = await vistaMeshes(page)
      expect(sf.meshes).toBe(2); expect(sf.materials).toBe(2)
      first ??= sf.state.vertices
      expect(sf.state.vertices).toBe(first)
      await typeCommand(page, '/tp harvard'); await arrivedAt(page, 'harvard')
      await waitTicks(page, 3)
      const away = await vistaMeshes(page)
      expect(away.meshes + away.materials).toBe(0)
    }
    await typeCommand(page, '/hub'); await arrivedAt(page, 'hub')
  })

  test('landmarks sit on their bearings (within 5 degrees)', async ({ page }) => {
    await typeCommand(page, '/tp patronus-sf'); await arrivedAt(page, 'patronus-sf')
    await ready(page)
    const { drawn, def } = await page.evaluate(async () => {
      const def = (await import('/src/vistas/patronus-sf.ts')).default
      return { drawn: window.game.vista.landmarks(), def: def.landmarks.map(l => ({ id: l.id, bearing: l.bearing, distance: l.distance })) }
    })
    const want = { 'golden-gate': 304, alcatraz: 337, 'telegraph-hill': 350, 'nob-hill': 294, 'russian-hill': 312, 'bay-bridge': 66 }
    for (const [id, b] of Object.entries(want)) {
      const d = drawn.find(x => x.id === id)
      expect(d, id).toBeTruthy()
      const off = Math.abs(((d.bearing - b + 540) % 360) - 180)
      expect(off, `${id} drawn at ${d.bearing.toFixed(1)}`).toBeLessThan(5)
      expect(Math.abs(d.distance - def.find(x => x.id === id).distance) / d.distance, `${id} distance`).toBeLessThan(0.15)
    }
    await typeCommand(page, '/hub'); await arrivedAt(page, 'hub')
  })

})

/* A fresh page that opts in to persistence before it loads, as
 * test/61-persistence.spec.js does, so the shared page is never touched. */
test('vista is present after a resumed load straight into SF', async ({ browser }) => {
  test.setTimeout(180_000)
  const ctx = await browser.newContext()
  const page = await ctx.newPage()
  try {
    await page.addInitScript(() => localStorage.setItem('world:persist', '1'))
    await bootWorld(page)
    await page.evaluate((pass) => window.game.authority.requestOp(pass), OP_PASSPHRASE)
    await typeCommand(page, '/tp patronus-sf'); await arrivedAt(page, 'patronus-sf', 60_000)
    await page.evaluate(() => window.game.persist.saveLocal())
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.waitForFunction(() => !!(window.noa && window.game?.vista), null, { timeout: 60_000, polling: 100 })
    await expect.poll(() => page.evaluate(() => window.game.dimensions.active), { timeout: 60_000 }).toBe('poi:patronus-sf')
    await ready(page)
  } finally {
    await ctx.close()
  }
})
