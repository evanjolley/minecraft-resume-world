import { test, expect } from './fixtures.js'
import {
  waitTicks, waitFrames, teleport, look, useGamemode, doubleTapFly, setBlock,
  getBlock, isFlying, ID,
} from './helpers/world.js'
import { shot, shotRegion } from './helpers/shots.js'

// Sign edit screen opens on place, copied from vanilla.

const PY = 200
const CX = 40
const CZ = 20
const SIGN_BASE = 660

const screen = (page) => page.evaluate(() => {
  const s = window.game.signScreen
  return { open: s.isOpen, at: s.editingAt, lines: s.lines() }
})

const focusedLine = (page) => page.evaluate(() =>
  document.activeElement?.classList?.contains('sign-edit-line')
    ? Number(document.activeElement.dataset.line) : -1)

const textVertices = (page, x, y, z) => page.evaluate(([a, b, c]) => {
  const mesh = window.noa.rendering.getScene().getMeshByName(`sign-text-${a},${b},${c}`)
  return mesh ? mesh.getTotalVertices() : 0
}, [x, y, z])

async function signFloor(page, r = 6) {
  await useGamemode(page, 'creative')
  if (!await isFlying(page)) await doubleTapFly(page)
  await teleport(page, CX + 0.5, PY + 2, CZ + 0.5)
  await page.waitForFunction(([x, y, z]) => {
    const w = window.noa.world
    const CS = w._chunkSize
    const c = w._storage.getChunkByIndexes(
      Math.floor(x / CS), Math.floor(y / CS), Math.floor(z / CS))
    return !!c && !c.isDisposed
  }, [CX, PY, CZ], { timeout: 20_000 })
  await page.evaluate(([cx, cz, y, rr, stone, air]) => {
    for (let dx = -rr; dx <= rr; dx++) {
      for (let dz = -rr; dz <= rr; dz++) {
        window.noa.setBlock(stone, cx + dx, y, cz + dz)
        for (let dy = 1; dy <= 6; dy++) window.noa.setBlock(air, cx + dx, y + dy, cz + dz)
      }
    }
  }, [CX, CZ, PY, r, ID.stone, ID.air])
  await waitTicks(page, 4)
}

// Through real input, not noa.setBlock: vanilla opens the screen from the item, not the block write.
async function placeSign(page, [x, y, z], heading = null) {
  await setBlock(page, ID.stone, x, y - 1, z)
  // A sign faces back at whoever placed it, so look the way the photo will.
  if (heading !== null) await look(page, { heading, pitch: 0.2 })
  await page.evaluate(([bx, by, bz]) => {
    const g = window.game
    g.inventory.slots.fill(null)
    g.inventory.add(g.itemId('oak_sign'), 1)
    g.inventory.select(0)
    g.inventory.emitChange()
    window.noa.targetedBlock = {
      position: [bx, by - 1, bz], adjacent: [bx, by, bz],
      normal: [0, 1, 0], blockID: window.noa.getBlock(bx, by - 1, bz),
    }
    window.noa._pickResult.position[1] = by
    window.noa.inputs.down.emit('alt-fire')
  }, [x, y, z])
  await waitTicks(page, 3)
}

async function type(page, text) {
  for (const ch of text) await page.keyboard.press(ch === ' ' ? 'Space' : ch)
  await waitTicks(page, 2)
}

test.describe('placing a sign opens somewhere to type', () => {
  test('the screen opens on place, on line 1, with the sign it is editing',
    async ({ page }) => {
      await signFloor(page)
      const at = [CX + 2, PY + 1, CZ + 2]
      await placeSign(page, at)

      const s = await screen(page)
      expect(s.open, 'placing a sign opened no screen').toBe(true)
      expect(s.at, 'the screen is editing a different block').toEqual(at)
      expect(s.lines, 'a new sign is not blank').toEqual(['', '', '', ''])
      expect(await focusedLine(page)).toBe(0)
      const id = await getBlock(page, ...at)
      expect(id).toBeGreaterThanOrEqual(SIGN_BASE)
      await page.evaluate(() => window.game.signScreen.close())
    })

  test('a sign that arrives any other way opens nothing', async ({ page }) => {
    await signFloor(page)
    const at = [CX - 2, PY + 1, CZ + 2]
    await setBlock(page, ID.stone, at[0], at[1] - 1, at[2])
    // A screen hung off setBlock would open once per sign while a build stamps a plot.
    await setBlock(page, SIGN_BASE, ...at)
    await waitTicks(page, 3)
    expect(await getBlock(page, ...at), 'the sign was not placed').toBeGreaterThanOrEqual(SIGN_BASE)
    expect((await screen(page)).open, '/setblock opened the edit screen').toBe(false)
  })

  test('four lines, arrow keys between them, and the sign draws as you type',
    async ({ page }) => {
      await signFloor(page)
      const at = [CX, PY + 1, CZ + 2]
      await placeSign(page, at)
      expect((await screen(page)).open).toBe(true)

      expect(await textVertices(page, ...at), 'a blank sign already has glyphs')
        .toBe(0)

      await type(page, 'AB')
      // Two characters = two quads = eight vertices (signText.js uses a vertex buffer, not a texture).
      expect(await textVertices(page, ...at), 'typing drew nothing on the sign')
        .toBe(8)

      await page.keyboard.press('ArrowDown')
      expect(await focusedLine(page), 'ArrowDown did not move to line 2').toBe(1)
      await type(page, 'CDE')
      expect(await textVertices(page, ...at)).toBe(8 + 12)

      await page.keyboard.press('ArrowUp')
      expect(await focusedLine(page), 'ArrowUp did not come back to line 1').toBe(0)

      for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowDown')
      expect(await focusedLine(page)).toBe(3)

      const s = await screen(page)
      expect(s.lines).toEqual(['AB', 'CDE', '', ''])

      await shotRegion(page, 'sign-edit-typing', 'centre')
      await page.evaluate(() => window.game.signScreen.close())
    })

  test('the words survive the screen closing', async ({ page }) => {
    await signFloor(page)
    const at = [CX + 4, PY + 1, CZ]
    await placeSign(page, at)
    await type(page, 'HI')
    await page.evaluate(() => window.game.signScreen.close())
    await waitTicks(page, 2)
    expect((await screen(page)).open).toBe(false)
    expect(await textVertices(page, ...at), 'closing the screen wiped the sign')
      .toBe(8)
  })
})

test.describe('the edit screen is a screen', () => {
  test('inputLock knows about it, and its peers therefore do', async ({ page }) => {
    await signFloor(page)
    await placeSign(page, [CX + 3, PY + 1, CZ + 3])

    const while_open = await page.evaluate(() => ({
      any: window.game.inputLock.anyScreenOpen(),
      other: window.game.inputLock.otherScreenOpen('sign'),
      locked: window.game.inputLock.locked,
      has: window.game.inputLock.has('sign'),
    }))
    expect(while_open.has, 'the screen never told inputLock it was open').toBe(true)
    expect(while_open.any).toBe(true)
    expect(while_open.locked, 'the player can still walk while typing').toBe(true)
    expect(while_open.other).toBe(false)

    // chat.js returns early when otherScreenOpen(chat), so T types into the sign.
    await page.keyboard.press('KeyT')
    await waitTicks(page, 2)
    expect(await page.evaluate(() => window.game.chat.isOpen ?? false),
      'T opened chat on top of the sign screen').toBe(false)
    // press(KeyT) sends the unshifted character.
    expect((await screen(page)).lines[0], 'T did not reach the sign').toBe('t')

    // E proves the capture phase: inputLock filterEvents already suppresses movement keys.
    await page.keyboard.press('KeyE')
    await waitTicks(page, 2)
    expect(await page.evaluate(() => window.game.inventoryScreen.isOpen ?? false),
      'typing an E opened the inventory over the sign screen').toBe(false)
    expect((await screen(page)).lines[0], 'E did not reach the sign').toBe('te')

    await page.evaluate(() => window.game.signScreen.close())
    await waitTicks(page, 2)
    expect(await page.evaluate(() => window.game.inputLock.anyScreenOpen()),
      'closing the screen left the lock held').toBe(false)
  })
})

// 50-inventory-escape fake pointer lock: headless Chromium never grants real pointer lock.

const ESC_COOLDOWN_MS = 1250

const installFakePointerLock = (page) => page.evaluate((cooldown) => {
  const el = window.noa.container.element
  let held = null
  let lastEscape = -Infinity
  window.__fakePL = { get locked() { return held === el }, restore: null }
  const change = () => document.dispatchEvent(new Event('pointerlockchange'))
  const realExit = document.exitPointerLock
  Object.defineProperty(document, 'pointerLockElement', {
    configurable: true, get: () => held,
  })
  el.requestPointerLock = () => {
    if (performance.now() - lastEscape < cooldown) return
    setTimeout(() => { held = el; change() }, 20)
  }
  document.exitPointerLock = () => { held = null; change() }
  const onEsc = (e) => {
    if (e.code !== 'Escape') return
    lastEscape = performance.now()
    if (held !== el) return
    held = null
    change()
    e.stopImmediatePropagation()
    e.preventDefault()
  }
  window.addEventListener('keydown', onEsc, true)
  window.__fakePL.restore = () => {
    window.removeEventListener('keydown', onEsc, true)
    delete document.pointerLockElement
    delete el.requestPointerLock
    document.exitPointerLock = realExit
    delete window.__fakePL
  }
}, ESC_COOLDOWN_MS)

const locked = (page) => page.evaluate(() => window.__fakePL.locked)
const menuOpen = (page) => page.evaluate(() => window.game.menu.isOpen)

test.describe('Escape out of the sign screen', () => {
  test('Escape closes it and gives the crosshair back, not the pause menu',
    async ({ page }) => {
      await signFloor(page)
      await installFakePointerLock(page)
      try {
        await page.evaluate(() => window.noa.container.setPointerLock(true))
        await page.waitForFunction(() => window.__fakePL.locked, null, { timeout: 5000 })

        const at = [CX - 3, PY + 1, CZ - 3]
        await placeSign(page, at)
        expect((await screen(page)).open, 'nothing opened to escape from').toBe(true)
        expect(await locked(page), 'the edit screen kept the mouse captured')
          .toBe(false)

        await type(page, 'OK')

        await page.keyboard.press('Escape')
        await waitTicks(page, 2)
        expect((await screen(page)).open, 'Escape did not close the screen').toBe(false)
        // signScreen.js stops Escape in the capture phase, and tells inputLock before releasing the lock, so the menu stays shut.
        expect(await menuOpen(page),
          'Escape closed the sign screen AND opened the pause menu behind it')
          .toBe(false)

        // Past the cooldown, with room for the 150 ms retry loop.
        await page.waitForFunction(() => window.__fakePL.locked, null, { timeout: 4000 })
          .catch(() => {})
        await waitTicks(page, 2)
        expect(await menuOpen(page), 'the pause menu opened while re-locking').toBe(false)
        expect(await locked(page),
          'Escape left the player without their crosshair -- the reported bug')
          .toBe(true)
        expect(await textVertices(page, ...at)).toBe(8)
      } finally {
        await page.evaluate(() => window.__fakePL?.restore?.())
      }
    })
})

test.describe('what the edit screen looks like', () => {
  test('the screen with words being typed, and the sign they landed on',
    async ({ page }) => {
      await signFloor(page)
      const at = [CX, PY + 1, CZ - 3]
      await placeSign(page, at, Math.PI)
      // Back off so the board is visible behind the panel.
      await teleport(page, at[0] + 0.5, at[1], at[2] + 3.5)
      await look(page, { heading: Math.PI, pitch: Math.atan2(0.8, 3.5) })
      await waitTicks(page, 2)
      await type(page, 'EVAN')
      await page.keyboard.press('ArrowDown')
      await type(page, 'JOLLEY')
      await page.keyboard.press('ArrowDown')
      await page.keyboard.press('ArrowDown')
      await type(page, '2026')
      await waitFrames(page, 3)
      await shot(page, 'sign-edit-screen')

      await page.keyboard.press('Escape')
      await waitTicks(page, 3)
      // atan(0.8 / 3.5) aims at the board middle; a floor-level camera looks over it.
      await teleport(page, at[0] + 0.5, at[1], at[2] + 3.5)
      await look(page, { heading: Math.PI, pitch: Math.atan2(0.8, 3.5) })
      await waitTicks(page, 3)
      await waitFrames(page, 3)
      await shotRegion(page, 'sign-edit-finished', 'centre')

      const s = await screen(page)
      expect(s.open).toBe(false)
      expect(await textVertices(page, ...at)).toBe((4 + 6 + 4) * 4)
    })
})
