import { test, expect } from './fixtures.js'
import { shotRegion } from './helpers/shots.js'

// Health and food are stored in half units (20 = 10 icons).
const count = (page, sel) => page.locator(sel).count()

test.describe('HUD', () => {
  test('the health bar is 10 hearts, not 20', async ({ page }) => {
    expect(await count(page, '#hearts .icon-slot')).toBe(10)
  })

  test('the hunger bar is 10 food icons', async ({ page }) => {
    expect(await count(page, '#hunger .icon-slot')).toBe(10)
  })

  test('the hotbar has 9 slots', async ({ page }) => {
    expect(await count(page, '#hotbar .hotbar-slot')).toBe(9)
  })

  test('the inventory screen has all 36 slots, hotbar included', async ({ page }) => {
    // 27 grid + the 9 hotbar slots, which are the same slots as the hotbar.
    expect(await count(page, '#inv-panel .slot')).toBe(36)
  })

  test('half a heart of damage still renders as a half heart', async ({ page }) => {
    await page.evaluate(() => window.game.survival.damage(1))
    const opacities = await page.locator('#hearts .icon-slot .fill')
      .evaluateAll(els => els.map(e => ({ img: e.style.backgroundImage, op: e.style.opacity })))

    expect(opacities.slice(0, 9).every(o => o.img.includes('heart_full.png'))).toBe(true)
    expect(opacities[9].img).toContain('heart_half.png')
    expect(opacities[9].op).toBe('1')
  })

  test('taking damage empties hearts from the right', async ({ page }) => {
    await page.evaluate(() => window.game.survival.damage(6))
    const shown = await page.locator('#hearts .icon-slot .fill')
      .evaluateAll(els => els.map(e => e.style.opacity !== '0'))
    expect(shown).toEqual([...Array(7).fill(true), ...Array(3).fill(false)])
  })

  // Gui.renderSelectedItemName draws at screenHeight - 59 and the hotbar at screenHeight - 22, so the name sits 50..59 GUI px up; hearts at 30..39. Scale is read back off the 22 px hotbar sprite.
  const HOTBAR_GUI_H = 22
  const NAME_BOTTOM = 50, NAME_TOP = 59
  const ARMOR_TOP = 49

  const intersects = (a, b) =>
    a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top

  const boxes = (page) => page.evaluate(() => {
    const box = (sel) => {
      const { top, bottom, left, right, height } = document.querySelector(sel).getBoundingClientRect()
      return { top, bottom, left, right, height }
    }
    return {
      held: box('#held-name'), hearts: box('#hearts'), hunger: box('#hunger'),
      armor: box('#armor-row'), hotbar: box('#hotbar'),
    }
  })

  const showHeldName = async (page) => {
    await page.evaluate(() => {
      const inv = window.game.inventory
      inv.add(5, 64)
      inv.add(4, 12)
      inv.selected = 1
      inv.emitChange()
    })
    await expect(page.locator('#held-name')).toHaveText('Cobblestone')
  }

  test('the held item name is drawn where Minecraft draws it', async ({ page }) => {
    await showHeldName(page)
    const r = await boxes(page)
    const gui = r.hotbar.height / HOTBAR_GUI_H

    expect((r.hotbar.bottom - r.held.bottom) / gui, 'the name is not on vanilla\'s row')
      .toBeCloseTo(NAME_BOTTOM, 3)
    expect((r.hotbar.bottom - r.held.top) / gui).toBeCloseTo(NAME_TOP, 3)

    expect(intersects(r.held, r.hearts), 'the name overlaps the hearts').toBe(false)
    expect(intersects(r.held, r.hunger), 'the name overlaps the hunger row').toBe(false)

    // Vanilla leaves 11 GUI px here.
    expect((r.hearts.top - r.held.bottom) / gui, 'no clear GUI pixel above the hearts')
      .toBeGreaterThanOrEqual(1)
  })

  test('the name holds its row when the armor bar appears', async ({ page }) => {
    // The name is anchored to the screen bottom, so armor (40..49) does not push it up.
    await showHeldName(page)
    const before = await boxes(page)
    await page.evaluate(() => document.getElementById('armor-row').classList.remove('hidden'))
    const after = await boxes(page)
    const gui = after.hotbar.height / HOTBAR_GUI_H

    expect(after.held.bottom, 'the armor row shoved the name').toBe(before.held.bottom)
    expect((after.hotbar.bottom - after.armor.top) / gui).toBeCloseTo(ARMOR_TOP, 3)
    expect(intersects(after.held, after.armor), 'the name overlaps the armor row').toBe(false)
  })

  test('the HUD strip looks like Minecraft', async ({ page }) => {
    await page.evaluate(() => {
      window.game.inventory.add(5, 64)
      window.game.inventory.add(4, 12)
      window.game.survival.damage(3)
    })
    await shotRegion(page, 'hud-strip', 'hud')
  })

  test('the held item name looks right above the bar', async ({ page }) => {
    await page.evaluate(() => window.game.survival.damage(3))
    await showHeldName(page)
    await shotRegion(page, 'hud-held-name', 'hud')
  })
})
