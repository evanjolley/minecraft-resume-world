import { test, expect } from './fixtures.js'
import {
  SURFACE_Y, SPAWN, teleport, position, waitTicks, settleOnGround, DROP_X, DROP_Z,
} from './helpers/world.js'
import { shot } from './helpers/shots.js'

/*
 * Mirrors island.js. Moved from -60 to -70 because the imported world's
 * bedrock runs y=-64..-60, so the old line sat inside solid rock. The void is
 * now genuinely below the world floor -- and, with barriers around the patch,
 * is no longer somewhere you can WALK to. It is reachable by /tp and by this
 * teleport, which is exactly how you reach it in Minecraft.
 */
const VOID_Y = -70

const survival = (page) => page.evaluate(() => ({
  health: window.game.survival.health,
  food: window.game.survival.food,
  dead: window.game.survival.dead,
}))

const waitForDeath = (page) =>
  page.waitForFunction(() => window.game.survival.dead, null, { timeout: 15_000, polling: 20 })

test.describe('death and respawn', () => {
  test('falling into the void kills you rather than teleporting you home',
    async ({ page }) => {
      await teleport(page, 0.5, VOID_Y + 4, 0.5)
      await waitForDeath(page)

      const s = await survival(page)
      expect(s.dead).toBe(true)
      expect(s.health).toBe(0)
      await expect(page.locator('#death')).toBeVisible()
    })

  test('input is frozen while dead, so W does not steer your corpse',
    async ({ page }) => {
      await teleport(page, 0.5, VOID_Y + 4, 0.5)
      await waitForDeath(page)

      // The reference-counted lock, and the component it detaches. Checking
      // only the flag would pass against the version where holding W into
      // death kept you running -- receivesInputs re-copies input state every
      // tick, so zeroing movement fields is not enough.
      expect(await page.evaluate(() => window.game.inputLock.locked)).toBe(true)
      expect(await page.evaluate(() => window.noa.ents
        .hasComponent(window.noa.playerEntity, window.noa.ents.names.receivesInputs)))
        .toBe(false)

      const [x0, , z0] = await position(page)
      await page.keyboard.down('KeyW')
      await page.waitForTimeout(600)
      await page.keyboard.up('KeyW')
      const [x1, , z1] = await position(page)

      // Only horizontal: you keep falling through the void while dead.
      expect(Math.hypot(x1 - x0, z1 - z0), `drifted ${Math.hypot(x1 - x0, z1 - z0)} blocks`)
        .toBeLessThan(0.01)
    })

  test('the death screen shows, and is what hands the cursor back', async ({ page }) => {
    await teleport(page, 0.5, VOID_Y + 4, 0.5)
    await waitForDeath(page)
    // Visual: "You Died!" over a live world, Minecraft's red wash.
    await shot(page, 'death-screen')
    await expect(page.locator('#respawn-btn')).toBeVisible()
  })

  test('respawning restores full health, spawn position and movement',
    async ({ page }) => {
      await teleport(page, 0.5, VOID_Y + 4, 0.5)
      await waitForDeath(page)

      await page.locator('#respawn-btn').click()
      await waitTicks(page, 2)

      const s = await survival(page)
      expect(s.dead).toBe(false)
      expect(s.health).toBe(20)
      expect(s.food).toBe(20)

      await settleOnGround(page)
      const [x, y, z] = await position(page)
      expect(y).toBeCloseTo(SURFACE_Y, 1)
      /* SPAWN from the helper, not a literal, even though it is (0.5, 0.5)
       * again. It was the south end of a road for a day, while the timeline
       * was the default world, and this test did not have to change either
       * time -- which is the argument for reading the one place the number is
       * recorded rather than writing it out. See the note on SPAWN in
       * test/helpers/world.js. */
      expect(x).toBeCloseTo(SPAWN[0], 2)
      expect(z).toBeCloseTo(SPAWN[2], 2)

      // And the input lock is actually released, not just the flag flipped.
      const [bx, , bz] = await position(page)
      await page.keyboard.down('KeyW')
      await page.waitForTimeout(600)
      await page.keyboard.up('KeyW')
      const [ax, , az] = await position(page)
      expect(Math.hypot(ax - bx, az - bz), 'still frozen after respawn')
        .toBeGreaterThan(1)
    })

  test('respawning does not bill you for the fall you already died from',
    async ({ page }) => {
      // The subtle one: teleporting home leaves your downward momentum and
      // survival.js's peak-height tracking intact, so without the resets you
      // land at spawn and immediately take fall damage from the void drop.
      await teleport(page, 0.5, VOID_Y + 4, 0.5)
      await waitForDeath(page)
      await page.locator('#respawn-btn').click()
      await settleOnGround(page)
      await page.waitForTimeout(500)

      expect((await survival(page)).health).toBe(20)
    })

  test('a survivable fall costs nothing and a long one costs half a heart per block',
    async ({ page }) => {
      // Minecraft 1.21: ceil(distance - 3) half-hearts, so 3 blocks is free
      // and 3.4 already costs one (calculateFallDamage rounds up).
      //
      // Deliberately OFF the integer boundaries. survival.js starts tracking
      // the peak on the first AIRBORNE tick, which is already a centimetre
      // below the teleport height -- drop from exactly 10 and it measures
      // 9.93 and charges 6 instead of 7. Testing at 10.5 is testing the rule;
      // testing at 10.0 is testing the sampling jitter.
      await teleport(page, DROP_X, SURFACE_Y + 3, DROP_Z)
      await settleOnGround(page)
      expect((await survival(page)).health, 'a 3-block fall hurt').toBe(20)

      await teleport(page, DROP_X, SURFACE_Y + 3.4, DROP_Z)
      await settleOnGround(page)
      expect((await survival(page)).health, 'a 3.4-block fall did not cost one half-heart').toBe(19)
      await page.evaluate(() => window.game.survival.heal(20))

      await teleport(page, DROP_X, SURFACE_Y + 10.5, DROP_Z)
      await settleOnGround(page)
      const hurt = (await survival(page)).health
      // ceil(10.49 - 3) = 8 half-hearts.
      expect(hurt, `health after a 10.5-block fall was ${hurt}`).toBe(12)
    })
})
