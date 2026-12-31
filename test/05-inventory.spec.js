import { test, expect } from './fixtures.js'
import { ID, waitTicks } from './helpers/world.js'
import { shotRegion } from './helpers/shots.js'

const slots = (page) => page.evaluate(() => window.game.inventory.slots.map(
  s => (s ? [s.id, s.count] : null)))
const carried = (page) => page.evaluate(() => {
  const c = window.game.inventory.carried
  return c ? [c.id, c.count] : null
})
const add = (page, id, n) => page.evaluate(([i, c]) => window.game.inventory.add(i, c), [id, n])
const click = (page, index, button) =>
  page.evaluate(([i, b]) => window.game.inventory.clickSlot(i, b), [index, button])

test.describe('inventory model', () => {
  test('adding to an existing stack tops it up instead of fragmenting', async ({ page }) => {
    await add(page, ID.dirt, 32)
    await add(page, ID.dirt, 20)
    const s = await slots(page)
    expect(s[0]).toEqual([ID.dirt, 52])
    expect(s[1]).toBeNull()
  })

  test('a stack stops at 64 and the remainder starts a new one', async ({ page }) => {
    await add(page, ID.dirt, 100)
    const s = await slots(page)
    expect(s[0]).toEqual([ID.dirt, 64])
    expect(s[1]).toEqual([ID.dirt, 36])
  })

  test('add() reports what would not fit once all 36 slots are full', async ({ page }) => {
    const left = await page.evaluate(() => {
      const inv = window.game.inventory
      inv.add(2, 36 * 64)
      return inv.add(2, 10)
    })
    expect(left).toBe(10)
  })

  test('right-clicking a stack takes half, rounded up', async ({ page }) => {
    await add(page, ID.dirt, 7)
    await click(page, 0, 'right')
    // Minecraft rounds the picked-up half UP, so 7 splits 4/3, not 3/4.
    expect(await carried(page)).toEqual([ID.dirt, 4])
    expect((await slots(page))[0]).toEqual([ID.dirt, 3])
  })

  test('left-clicking the same type merges the carried stack back in', async ({ page }) => {
    await add(page, ID.dirt, 7)
    await click(page, 0, 'right')
    await click(page, 0, 'left')
    expect(await carried(page)).toBeNull()
    expect((await slots(page))[0]).toEqual([ID.dirt, 7])
  })

  test('merging stops at 64 and keeps the overflow on the pointer', async ({ page }) => {
    await page.evaluate(() => {
      const inv = window.game.inventory
      inv.slots[0] = { id: 2, count: 60 }
      inv.carried = { id: 2, count: 20 }
      inv.emitChange()
    })
    await click(page, 0, 'left')
    expect((await slots(page))[0]).toEqual([ID.dirt, 64])
    expect(await carried(page)).toEqual([ID.dirt, 16])
  })

  test('left-clicking a different type swaps rather than refusing', async ({ page }) => {
    // How Minecraft lets you rearrange a full inventory with no free slot.
    await page.evaluate(() => {
      const inv = window.game.inventory
      inv.slots[0] = { id: 2, count: 5 }
      inv.carried = { id: 5, count: 3 }
      inv.emitChange()
    })
    await click(page, 0, 'left')
    expect((await slots(page))[0]).toEqual([ID.planks, 3])
    expect(await carried(page)).toEqual([ID.dirt, 5])
  })

  test('right-clicking with a full hand drops exactly one item', async ({ page }) => {
    await page.evaluate(() => {
      window.game.inventory.carried = { id: 2, count: 5 }
      window.game.inventory.emitChange()
    })
    await click(page, 3, 'right')
    expect((await slots(page))[3]).toEqual([ID.dirt, 1])
    expect(await carried(page)).toEqual([ID.dirt, 4])
  })
})

test.describe('inventory screen', () => {
  test('E opens the inventory and Escape closes it', async ({ page }) => {
    expect(await page.locator('#inventory').isHidden()).toBe(true)
    await page.keyboard.press('KeyE')
    await expect(page.locator('#inventory')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.locator('#inventory')).toBeHidden()
  })

  test('a real right-click on a slot cell splits the stack', async ({ page }) => {
    // Cell N in the DOM maps to slot N.
    await add(page, ID.dirt, 8)
    await page.keyboard.press('KeyE')
    await expect(page.locator('#inventory')).toBeVisible()

    // Hotbar cells are appended after the 27 grid cells.
    await page.locator('#inv-panel .slot').nth(27).click({ button: 'right' })

    expect(await carried(page)).toEqual([ID.dirt, 4])
    expect((await slots(page))[0]).toEqual([ID.dirt, 4])
  })

  test('the inventory screen renders its slots, counts and character', async ({ page }) => {
    // Visual: icons are CSS-transformed cubes.
    await add(page, ID.planks, 64)
    await add(page, ID.cobblestone, 17)
    await add(page, ID.dirt, 3)
    await page.keyboard.press('KeyE')
    await expect(page.locator('#inventory')).toBeVisible()
    await waitTicks(page, 2)
    await shotRegion(page, 'inventory-screen', 'centre')
  })
})

// Shift-click asserts vanilla AbstractContainerMenu.moveItemStackTo / doClick and the quickMoveStack overrides, not the wiki (wrong on several cases). Real Shift plus real clicks, since a synthetic mousedown passes when unwired.

const nulls = (n) => new Array(n).fill(null)

/** Non-block item ids are positional, so ask the page rather than hardcode. */
const itemId = (page, key) => page.evaluate(k => window.game.itemId(k), key)

const armor = (page) => page.evaluate(() => window.game.inventory.armor.map(
  s => (s ? [s.id, s.count] : null)))
/** Exact inventory state: `[[slot, id, count], ...]`, everything else empty. */
const setSlots = (page, spec) => page.evaluate((rows) => {
  const inv = window.game.inventory
  inv.slots.fill(null)
  for (const [i, id, count] of rows) inv.slots[i] = { id, count }
  inv.emitChange()
}, spec)

const openInventory = async (page) => {
  await page.keyboard.press('KeyE')
  await expect(page.locator('#inventory')).toBeVisible()
}

// Grid cells (9-35) then hotbar (0-8), the vanilla menu order.
const mainCell = (page, panel, slot) =>
  page.locator(`${panel} .gui-slot-main`).nth(slot < 9 ? 27 + slot : slot - 9)

const areaCell = (page, panel, area, index) =>
  page.locator(`${panel} .gui-slot-${area}`).nth(index)

/** A real shift-click. Shift on the keyboard, so the mousedown the screen
 *  listens to carries a genuine `shiftKey`. */
const shiftClick = async (page, cell, button = 'left') => {
  await page.keyboard.down('Shift')
  try {
    await cell.click({ button })
  } finally {
    await page.keyboard.up('Shift')
  }
}

test.describe('shift-click', () => {
  // resetWorld does not clear armor, offhand or crafting; a leftover helmet would soften 08-death fall damage.
  test.afterEach(async ({ page }) => {
    await page.evaluate(() => {
      const inv = window.game.inventory
      inv.armor.fill(null)
      inv.offhand.fill(null)
      inv.carried = null
      inv.emitChange()
    })
  })

  test('the hotbar goes to the top of the grid and the grid comes back to the hotbar', async ({ page }) => {
    // Hotbar goes to containers 9-36, grid to 36-45. Container 9 is slot 9; container 36 is slot 0.
    await setSlots(page, [[0, ID.dirt, 12]])
    await openInventory(page)

    await shiftClick(page, mainCell(page, '#inv-panel', 0))
    let s = await slots(page)
    expect(s[9]).toEqual([ID.dirt, 12])
    expect(s[0]).toBeNull()

    await shiftClick(page, mainCell(page, '#inv-panel', 9))
    s = await slots(page)
    expect(s[0]).toEqual([ID.dirt, 12])
    expect(s[9]).toBeNull()
  })

  test('a partial stack is topped up before any empty slot is used', async ({ page }) => {
    // Two passes: fill compatible stacks first, then empty slots.
    await setSlots(page, [[0, ID.dirt, 40], [20, ID.dirt, 30]])
    await openInventory(page)

    await shiftClick(page, mainCell(page, '#inv-panel', 0))

    const s = await slots(page)
    expect(s[20]).toEqual([ID.dirt, 64])
    expect(s[9]).toEqual([ID.dirt, 6])
    expect(s[0]).toBeNull()
  })

  test('a full target range leaves the source stack exactly where it was', async ({ page }) => {
    // moveItemStackTo returns false, quickMoveStack returns ItemStack.EMPTY,
    // and nothing at all happens -- no partial move, no drop on the floor.
    await page.evaluate((cobble) => {
      const inv = window.game.inventory
      inv.slots.fill(null)
      for (let i = 9; i < 36; i++) inv.slots[i] = { id: cobble, count: 64 }
      inv.slots[0] = { id: 2, count: 10 }
      inv.emitChange()
    }, ID.cobblestone)
    await openInventory(page)

    await shiftClick(page, mainCell(page, '#inv-panel', 0))

    expect((await slots(page))[0]).toEqual([ID.dirt, 10])
  })

  test('shift-clicking never touches the stack on the pointer', async ({ page }) => {
    // QUICK_MOVE never touches the carried stack.
    await page.evaluate((cobble) => {
      const inv = window.game.inventory
      inv.slots.fill(null)
      inv.slots[0] = { id: 2, count: 10 }
      inv.carried = { id: cobble, count: 5 }
      inv.emitChange()
    }, ID.cobblestone)
    await openInventory(page)

    await shiftClick(page, mainCell(page, '#inv-panel', 0))

    expect((await slots(page))[9]).toEqual([ID.dirt, 10])
    expect(await carried(page)).toEqual([ID.cobblestone, 5])
  })

  test('the right button quick-moves exactly like the left one', async ({ page }) => {
    // Vanilla's guard is `button == 0 || button == 1`. There is no separate
    // shift-right-click behaviour in a crafting or inventory screen.
    await setSlots(page, [[0, ID.dirt, 12]])
    await openInventory(page)

    await shiftClick(page, mainCell(page, '#inv-panel', 0), 'right')

    expect((await slots(page))[9]).toEqual([ID.dirt, 12])
  })

  test('an armor piece lands in its own slot, not the first free one', async ({ page }) => {
    // moveItemStackTo(stack, i, i + 1, false) -- a range of exactly one slot,
    // chosen by the item. Slot 9 is free and stays free.
    const helmet = await itemId(page, 'diamond_helmet')
    await setSlots(page, [[3, helmet, 1]])
    await openInventory(page)

    await shiftClick(page, mainCell(page, '#inv-panel', 3))

    expect(await armor(page)).toEqual([[helmet, 1], null, null, null])
    expect((await slots(page))[9]).toBeNull()
    expect((await slots(page))[3]).toBeNull()
  })

  test('boots go to the boots slot, which is the far end of the armor column', async ({ page }) => {
    // Vanilla slot is 8 - EquipmentSlot index (FEET 0 .. HEAD 3), counted backwards.
    const boots = await itemId(page, 'diamond_boots')
    await setSlots(page, [[0, boots, 1]])
    await openInventory(page)

    await shiftClick(page, mainCell(page, '#inv-panel', 0))

    expect(await armor(page)).toEqual([null, null, null, [boots, 1]])
  })

  test('a second helmet falls through to the ordinary move rather than swapping', async ({ page }) => {
    // The armor branch is guarded on `!slots.get(8 - index).hasItem()`, so an
    // occupied slot drops the click through to the plain hotbar->grid move.
    const helmet = await itemId(page, 'diamond_helmet')
    await page.evaluate((id) => {
      const inv = window.game.inventory
      inv.slots.fill(null)
      inv.slots[0] = { id, count: 1 }
      inv.armor[0] = { id, count: 1 }
      inv.emitChange()
    }, helmet)
    await openInventory(page)

    await shiftClick(page, mainCell(page, '#inv-panel', 0))

    expect(await armor(page)).toEqual([[helmet, 1], null, null, null])
    expect((await slots(page))[9]).toEqual([helmet, 1])
  })

  test('an armor slot empties into the inventory', async ({ page }) => {
    const helmet = await itemId(page, 'diamond_helmet')
    await page.evaluate((id) => {
      const inv = window.game.inventory
      inv.slots.fill(null)
      inv.armor[0] = { id, count: 1 }
      inv.emitChange()
    }, helmet)
    await openInventory(page)

    await shiftClick(page, areaCell(page, '#inv-panel', 'armor', 0))

    expect(await armor(page)).toEqual(nulls(4))
    expect((await slots(page))[9]).toEqual([helmet, 1])
  })

  test('shift-clicking an empty slot does nothing at all', async ({ page }) => {
    await setSlots(page, [[0, ID.dirt, 5]])
    await openInventory(page)

    await shiftClick(page, mainCell(page, '#inv-panel', 20))

    expect((await slots(page))[0]).toEqual([ID.dirt, 5])
    expect((await slots(page))[20]).toBeNull()
  })
})
