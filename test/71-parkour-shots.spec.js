import { test } from './fixtures.js'
import {
  SURFACE_Y, teleport, BUILT_WORLD, enterWorld, leaveWorld, waitForChunksIdle,
} from './helpers/world.js'
import { shot } from './helpers/shots.js'
import { GROUND_Y, ORIGIN_X, ORIGIN_Z, plot } from '../src/builds/plots.js'

/*
 * Photographs of stage 8 (San Francisco) in the archived road world, split
 * out of 71-parkour.spec.js. They assert nothing and each one pays a world
 * switch, so they run under `npm run test:shots` and not in `npm test`.
 * Each waits for the chunk queues to drain rather than a fixed sleep, so the
 * picture is of the finished world.
 */
const SF = plot('parkour')
const wx = (x) => SF.x0 + x - ORIGIN_X
const wz = (z) => SF.z0 + z - ORIGIN_Z
const wy = (y) => GROUND_Y + y

const inTheCourse = () => {
  test.beforeEach(async ({ page }) => { await enterWorld(page, BUILT_WORLD) })
  test.afterEach(async ({ page }) => { await leaveWorld(page) })
}

test.describe('what stage 8 looks like', () => {
  inTheCourse()

  test('from the road, at eye level', async ({ page }) => {
    /* Far enough up the road to see the bridge broadside rather than to have
     * a nose against the ramp. z = 24 put the camera inside the approach and
     * z = 12 put it under the deck; z = 4 is the north end of the bay, where
     * both towers and the whole span are in frame at once. */
    await teleport(page, 63 - ORIGIN_X + 0.5, SURFACE_Y + 1, wz(-8) + 0.5)
    await page.evaluate(() => {
      // atan2(dx, dz): +x and +z is east-south-east, which from eight blocks
      // north of the plot puts both towers and the whole span in frame.
      window.noa.camera.heading = Math.PI / 2 - 0.62
      window.noa.camera.pitch = -0.22
    })
    await waitForChunksIdle(page)
    await shot(page, 'sf-from-road')
    await page.evaluate(() => { window.noa.camera.pitch = 0 })
  })

  test('walking up from spawn, which is how everybody meets it', async ({ page }) => {
    /* THE FIRST THING ANY VISITOR SEES. Spawn is patch (63, 120) and this
     * stage's south edge is patch z = 117, so the bridge ramp lands three
     * blocks in front of where the world drops you. If this frame does not
     * read, nothing else on the plot gets looked at. */
    await teleport(page, 63 - ORIGIN_X + 0.5, SURFACE_Y + 1, 121 - ORIGIN_Z + 0.5)
    await page.evaluate(() => {
      /* PI - 0.5, not PI + 0.5. noa's direction vector is (sin h, cos h),
       * so adding to a northward heading swings you WEST, across the road
       * and into stage 7 -- which is what the first version of this shot
       * photographed. Subtracting swings east, onto this plot. */
      window.noa.camera.heading = Math.PI - 0.5
      window.noa.camera.pitch = -0.12
    })
    await waitForChunksIdle(page)
    await shot(page, 'sf-from-spawn')
    await page.evaluate(() => { window.noa.camera.pitch = 0 })
  })

  test('from the top of the course', async ({ page }) => {
    // Standing on the summit paving, at the table, looking back down the
    // whole timeline -- the bridge, the terrace and the course all at once.
    await teleport(page, wx(52) + 0.5, wy(14) + 0.2, wz(18) + 0.5)
    await page.evaluate(() => {
      window.noa.camera.heading = -Math.PI / 2
      window.noa.camera.pitch = 0.18
    })
    await waitForChunksIdle(page)
    await shot(page, 'sf-from-summit')
    await page.evaluate(() => { window.noa.camera.pitch = 0 })
  })

  test('from inside the cafe', async ({ page }) => {
    // Standing at the door looking at the counter, the urn and the four
    // pennants -- which is the whole interior and the whole point of it.
    await teleport(page, wx(12) + 0.5, wy(0), wz(24) + 0.5)
    await page.evaluate(() => { window.noa.camera.heading = Math.PI / 2 })
    await waitForChunksIdle(page)
    await shot(page, 'sf-cafe-inside')
  })

  test('from above', async ({ page }) => {
    await teleport(page, wx(8) + 0.5, wy(34), wz(14) + 0.5)
    /* GRAVITY OFF FOR THE DURATION, and it is not a nicety: the first draft
     * of this shot teleported to forty blocks up and photographed a death
     * screen, because the player is a physics body and forty blocks is four
     * seconds of falling and thirty-seven half-hearts. */
    await page.evaluate(() => {
      const noa = window.noa
      const body = noa.ents.getPhysics(noa.playerEntity).body
      body.gravityMultiplier = 0
      body.velocity[0] = body.velocity[1] = body.velocity[2] = 0
      noa.camera.heading = Math.PI / 2
      noa.camera.pitch = 0.85
    })
    await waitForChunksIdle(page)
    await shot(page, 'sf-from-above')
    await page.evaluate(() => {
      window.noa.ents.getPhysics(window.noa.playerEntity).body.gravityMultiplier = 1
      window.noa.camera.pitch = 0
    })
  })
})
