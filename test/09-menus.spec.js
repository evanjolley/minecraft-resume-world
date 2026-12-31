import { test, expect } from './fixtures.js'
import { look, HEADING, position, waitTicks, measureClockRate } from './helpers/world.js'
import { shot } from './helpers/shots.js'

// A menu detaches your input only; the world keeps running (Minecraft server behaviour). Opened via game.menu.open() because the browser eats Escape to exit pointer lock and headless has no lock to lose.

const drift = async (page, keyMs = 800) => {
  const [x0, , z0] = await position(page)
  await page.keyboard.down('KeyW')
  await page.waitForTimeout(keyMs)
  await page.keyboard.up('KeyW')
  const [x1, , z1] = await position(page)
  return Math.hypot(x1 - x0, z1 - z0)
}

test.describe('menus', () => {
  test.beforeEach(async ({ page }) => {
    await look(page, { heading: HEADING.westPlusX })
  })

  test('the pause menu stops the player moving', async ({ page }) => {
    await page.evaluate(() => window.game.menu.open())
    await expect(page.locator('#pause')).toBeVisible()
    expect(await drift(page), 'moved while the pause menu was open').toBeLessThan(0.01)
  })

  test('the pause menu does NOT pause the world clock', async ({ page }) => {
    await page.evaluate(() => window.game.menu.open())
    const rate = await measureClockRate(page, 2000)
    expect(rate, `clock ran at ${rate.toFixed(2)} ticks/sec behind the menu`)
      .toBeGreaterThan(19)
  })

  test('closing the pause menu hands movement back', async ({ page }) => {
    await page.evaluate(() => window.game.menu.open())
    await waitTicks(page, 2)
    await page.evaluate(() => window.game.menu.close())
    await waitTicks(page, 2)
    expect(await drift(page), 'still frozen after the menu closed').toBeGreaterThan(1)
  })

  test('the inventory stops the player moving but keeps the world running',
    async ({ page }) => {
      await page.keyboard.press('KeyE')
      await expect(page.locator('#inventory')).toBeVisible()

      expect(await drift(page), 'moved with the inventory open').toBeLessThan(0.01)
      const rate = await measureClockRate(page, 2000)
      expect(rate, `clock ran at ${rate.toFixed(2)} ticks/sec behind the inventory`)
        .toBeGreaterThan(19)
    })

  test('holding W into a menu does not leave you running', async ({ page }) => {
    // noa receivesInputs re-copies input every tick, so zeroing movement fields is not enough.
    await page.keyboard.down('KeyW')
    await page.waitForTimeout(300)
    await page.evaluate(() => window.game.menu.open())
    await waitTicks(page, 3)

    const [x0, , z0] = await position(page)
    await page.waitForTimeout(500)
    const [x1, , z1] = await position(page)
    await page.keyboard.up('KeyW')

    expect(Math.hypot(x1 - x0, z1 - z0), 'coasted into the menu').toBeLessThan(0.01)
  })

  // Our tick handlers read noa.inputs.state directly (sneak camera drop, sprint FOV), so they must also stop behind a screen. Asserts the camera, since position passes either way.
  const eyeHeight = (page) => page.evaluate(() =>
    window.noa.ents.getState(window.noa.camera.cameraTarget, 'followsEntity').offset[1])
  const fov = (page) => page.evaluate(() => window.noa.rendering.camera.fov)

  test('sneaking behind a menu does not drop the camera', async ({ page }) => {
    const standing = await eyeHeight(page)
    await page.evaluate(() => window.game.menu.open())
    await page.keyboard.down('ShiftLeft')
    await waitTicks(page, 12)   // the drop eases in over a few ticks, not instantly
    const held = await eyeHeight(page)
    await page.keyboard.up('ShiftLeft')

    expect(held, 'the camera crouched behind an open menu').toBeCloseTo(standing, 3)
  })

  test('double-tapping sprint behind a menu does not widen the FOV', async ({ page }) => {
    // Sprint is set on the double-tap down event, whatever is open.
    const base = await fov(page)
    await page.evaluate(() => window.game.menu.open())
    await page.keyboard.press('KeyW')
    await page.keyboard.down('KeyW')
    await waitTicks(page, 20)   // FOV eases at 9/sec; 20 ticks is most of the way
    const widened = await fov(page)
    await page.keyboard.up('KeyW')

    expect(widened, 'the FOV sprinted behind an open menu').toBeCloseTo(base, 4)
  })

  test('a key held across the close does not act until it is pressed again',
    async ({ page }) => {
      // Minecraft calls KeyMapping.releaseAll() when a screen opens.
      await page.keyboard.down('KeyW')
      await page.waitForTimeout(200)
      await page.evaluate(() => window.game.menu.open())
      await waitTicks(page, 3)
      await page.evaluate(() => window.game.menu.close())
      await waitTicks(page, 3)

      const [x0, , z0] = await position(page)
      await page.waitForTimeout(500)
      const [x1, , z1] = await position(page)
      expect(Math.hypot(x1 - x0, z1 - z0), 'a held key resumed on its own')
        .toBeLessThan(0.01)

      // And the other half of the claim: it comes back when re-pressed.
      await page.keyboard.up('KeyW')
      await waitTicks(page, 2)
      expect(await drift(page), 'the key never came back').toBeGreaterThan(1)
    })

  test('the menu screens render', async ({ page }) => {
    await page.evaluate(() => window.game.menu.open())
    await waitTicks(page, 2)
    await shot(page, 'menu-pause')

    await page.getByRole('button', { name: 'Options...' }).click()
    await expect(page.locator('#options')).toBeVisible()
    await shot(page, 'menu-options')
    await page.getByRole('button', { name: 'Controls...' }).click()
    await page.getByRole('button', { name: 'Key Binds...' }).click()
    await expect(page.locator('#options')).toHaveAttribute('data-screen', 'keybinds')
    await shot(page, 'menu-controls')
    await page.evaluate(() => window.game.menu.close())
  })

})
