import { test, expect } from './fixtures.js'
import { useGamemode, waitTicks, waitFrames } from './helpers/world.js'
import { shot, shotRegion } from './helpers/shots.js'

// The sign as an item (sign reports 1 and 2): without item/oak_sign.png, flatItem was off and all three renderers drew a plank cube.
// Checks the sprite exists and is sign-shaped (transparent corners), the inventory icon is a sprite, and the viewmodel is in item mode.

const SPRITE = '/textures/item/oak_sign.png'

async function hold(page, key) {
  await page.evaluate((k) => {
    const g = window.game
    g.inventory.slots.fill(null)
    if (k) g.inventory.add(g.itemId(k), 1)
    g.inventory.select(0)
    g.inventory.emitChange()
  }, key)
  await page.waitForFunction(() => {
    const g = window.game
    return g.held.mode !== 'item' || g.held.item.getTotalVertices() > 0
  }, null, { timeout: 10_000, polling: 20 })
  await waitTicks(page, 3)
  await waitFrames(page, 3)
}

// Decoded in the page so a 404 from the dev server fails.
const alphaOf = (page, url) => page.evaluate(async (src) => {
  const res = await fetch(src)
  if (!res.ok) return { status: res.status }
  const bmp = await createImageBitmap(await res.blob())
  const c = new OffscreenCanvas(bmp.width, bmp.height)
  const ctx = c.getContext('2d')
  ctx.drawImage(bmp, 0, 0)
  const { data } = ctx.getImageData(0, 0, bmp.width, bmp.height)
  const opaque = []
  for (let y = 0; y < bmp.height; y++) {
    const row = []
    for (let x = 0; x < bmp.width; x++) row.push(data[(y * bmp.width + x) * 4 + 3] > 8)
    opaque.push(row)
  }
  return { status: res.status, w: bmp.width, h: bmp.height, opaque }
}, url)

test.describe('the sign item has art of its own', () => {
  test('the sprite is a board on a post, not a plank tile', async ({ page }) => {
    const sign = await alphaOf(page, SPRITE)
    const planks = await alphaOf(page, '/textures/oak_planks.png')

    expect(sign.status, `${SPRITE} did not serve`).toBe(200)
    expect(sign.w).toBe(16)
    expect(sign.h).toBe(16)

    // Vanilla's sprite is 132 opaque texels of 256; a band, since the count belongs to the pack.
    const count = sign.opaque.flat().filter(Boolean).length
    expect(count).toBeGreaterThan(100)
    expect(count).toBeLessThan(200)

    expect(planks.opaque.flat().every(Boolean)).toBe(true)

    for (const [x, y] of [[0, 0], [15, 0], [0, 15], [15, 15]]) {
      expect(sign.opaque[y][x], `sign sprite is opaque at ${x},${y}`).toBe(false)
    }

    // Vanilla: a 13-wide board at x 2..14 (row 6) and a 3-wide post at x 7..9 (row 13).
    const width = (row) => row.filter(Boolean).length
    expect(width(sign.opaque[6])).toBe(13)
    expect(width(sign.opaque[13])).toBe(3)
    expect(sign.opaque[6][1]).toBe(false)
    expect(sign.opaque[6][2]).toBe(true)
    expect(sign.opaque[13][6]).toBe(false)
    expect(sign.opaque[13][7]).toBe(true)
  })

  test('the inventory icon is a sprite, not a cube', async ({ page }) => {
    await useGamemode(page, 'creative')
    await page.evaluate(() => window.game.inventoryScreen.setOpen(true))
    await page.evaluate(() => window.game.inventoryScreen.creative.selectTab('search'))
    await page.fill('#creative-search', 'oak_sign')
    await waitTicks(page, 2)

    const icon = await page.evaluate(() => {
      const id = window.game.itemId('oak_sign')
      for (const cell of document.querySelectorAll('.creative-cell')) {
        if (Number(cell.dataset.item) !== id || cell.classList.contains('hidden')) continue
        const flat = cell.querySelector('.item-icon')
        const cube = cell.querySelector('.block-icon')
        return {
          found: true,
          flat: !!flat,
          faces: cube ? cube.querySelectorAll('.icon-face').length : 0,
          image: flat ? getComputedStyle(flat).backgroundImage : null,
        }
      }
      return { found: false }
    })

    expect(icon.found, 'no visible creative cell for oak_sign').toBe(true)
    // This checks shape only: a 404 background-image still passes here; pixels are the first test's job.
    expect(icon.faces).toBe(0)
    expect(icon.flat).toBe(true)
    expect(icon.image).toContain('item/oak_sign.png')

    await shotRegion(page, 'sign-item-inventory', 'centre')
    await page.evaluate(() => window.game.inventoryScreen.setOpen(false))
  })

  test('the hand holds a sprite, not a block', async ({ page }) => {
    await useGamemode(page, 'creative')
    await hold(page, 'oak_sign')

    const held = await page.evaluate(() => {
      const h = window.game.held
      return {
        mode: h.mode,
        block: h.block.isEnabled(),
        item: h.item.isEnabled(),
        texture: h.item.material?.diffuseTexture?.name ?? null,
      }
    })

    expect(held.mode).toBe('item')
    expect(held.block).toBe(false)
    expect(held.item).toBe(true)
    expect(held.texture).toContain('item/oak_sign.png')

    await shot(page, 'sign-item-in-hand')
  })
})
