import { test, expect } from './fixtures.js'
import { waitTicks, waitForChunksIdle } from './helpers/world.js'

/*
 * Pictures of the climb's mode signs and a checkpoint anchor, for a person
 * to look at (docs/pois/the-climb.md). Run with a real GPU:
 *   SHOTS=1 NO_GL_FLAGS=1 npx playwright test -c test/playwright.config.js test/192-climb-modes-shots.spec.js --project chromium
 */
const OUT = 'docs/pois/shots'

test('the climb: mode signs and a checkpoint anchor', async ({ page }) => {
  test.setTimeout(120_000)
  const res = await page.evaluate(() => window.game.travel.teleportToPoi('the-climb'))
  expect(res.ok).toBe(true)
  await page.evaluate(() => window.game.climb.ready)
  const L = await page.evaluate(() => window.game.climb.layout())
  const put = (p, heading, pitch) => page.evaluate(async ([p, heading, pitch]) => {
    const { noa } = window
    noa.ents.setPosition(noa.playerEntity, p)
    noa.camera.heading = heading
    noa.camera.pitch = pitch
  }, [p, heading, pitch])

  /* The walk in, looking at the two signs in front of the start pad. */
  const e = L.signs.easy
  await put([e[0] + 1.5, e[1], e[2] - 4.5], 0, 0.25)
  await waitForChunksIdle(page)
  await waitTicks(page, 30)
  await page.screenshot({ path: `${OUT}/climb-mode-signs.png` })

  /* Landing 2, easy mode, just after setting the checkpoint. */
  await page.evaluate(() => {
    const c = window.game.climb
    const L = c.layout()
    c.use(L.signs.easy)
    c.use(L.checkpoints[2].anchor)
  })
  /* Two and a half blocks south of the anchor, looking north and down at it. */
  const a = L.checkpoints[2].anchor
  await put([a[0] + 0.5, a[1] + 1, a[2] + 3], Math.PI, 0.75)
  await waitForChunksIdle(page)
  await waitTicks(page, 10)
  await page.evaluate(() => {
    const c = window.game.climb
    c.use(c.layout().checkpoints[2].anchor)
  })
  await waitTicks(page, 3)
  await page.screenshot({ path: `${OUT}/climb-checkpoint-anchor.png` })
})
