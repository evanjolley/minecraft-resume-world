import { test as base, expect } from '@playwright/test'
import { watchErrors } from './helpers/errors.js'
import { bootWorld, resetWorld, snapshotRegion, usePad } from './helpers/world.js'

// Fixtures: `page` (booted, reset), `terrain` (voxel undo), `errors` (cursor into the page-lifetime error log), `bootErrors`. Helpers live in helpers/world.js.
// One booted world per worker, reset between tests: boot is 6-10 s under swiftshader, so per-test boot would make the suite too slow to run.

const worldFixture = [async ({ browser }, use) => {
  const page = await browser.newPage()
  const errors = watchErrors(page)
  await bootWorld(page)
  const bootErrors = errors.list()
  // Boot-time facts later tests change and cannot undo (e.g. dimensions.loaded), snapshotted at boot.
  const bootInfo = {
    loadedWorlds: await page.evaluate(() => window.game.dimensions.loaded),
  }
  await use({ page, errors, bootErrors, bootInfo })
  await page.close()
}, { scope: 'worker' }]

export const test = base.extend({
  world: worldFixture,

  // Reset runs before each test, since a failed test skips after hooks.
  /* `test.use({ homeWorld: 'poi:omaha' })` keeps a describe in that world; see resetWorld. */
  homeWorld: ['overworld', { option: true }],

  page: async ({ world, homeWorld }, use) => {
    await resetWorld(world.page, { home: homeWorld })
    await use(world.page)
  },

  errors: async ({ world }, use) => use(world.errors),

  bootErrors: async ({ world }, use) => use(world.bootErrors),

  bootInfo: async ({ world }, use) => use(world.bootInfo),

  // Fixtures so teardown still runs when an assertion throws.
  flatGround: async ({ page }, use) => {
    let restore = null
    await use({
      async build(opts) {
        restore = await usePad(page, opts)
      },
    })
    if (restore) await restore()
  },

  terrain: async ({ page }, use) => {
    const undos = []
    await use({
      async keep(min, max) { undos.push(await snapshotRegion(page, min, max)) },
    })
    for (const undo of undos.reverse()) await undo()
  },
})

export { expect }
