import { test, expect } from './fixtures.js'
import { useGamemode, waitTicks, teleport, look, settleOnGround } from './helpers/world.js'
import { shot } from './helpers/shots.js'

// Item icons are asserted as geometry (face count, size, offset) read through the real creative picker, plus the hover tooltip.

const openPicker = async (page) => {
  await useGamemode(page, 'creative')
  await page.evaluate(() => window.game.inventoryScreen.setOpen(true))
  await waitTicks(page, 2)
}
const closeScreen = (page) => page.evaluate(() => window.game.inventoryScreen.setOpen(false))

const search = async (page, query) => {
  await page.evaluate(() => window.game.inventoryScreen.creative.selectTab('search'))
  await page.fill('#creative-search', query)
  await waitTicks(page, 1)
}

// matrix3d m41/m42/m43 are x, y (down the screen) and z.
const icons = (page) => page.evaluate(() => {
  const byId = new Map(window.game.creative.PICKER_ITEMS.map(i => [i.id, i.key]))
  const out = {}
  for (const cell of document.querySelectorAll('.creative-cell')) {
    if (!cell.dataset.item || cell.classList.contains('hidden')) continue
    const icon = cell.querySelector('.block-icon')
    if (!icon) continue
    out[byId.get(Number(cell.dataset.item))] = {
      // The CSS custom property reads back unresolved, so measure the icon.
      unit: parseFloat(getComputedStyle(icon).width) * 0.58,
      crop: getComputedStyle(icon.querySelector('.icon-front')).backgroundSize,
      faces: [...icon.querySelectorAll('.icon-face')].map((f) => {
        const s = getComputedStyle(f)
        const m = new DOMMatrix(s.transform)
        return {
          cls: [...f.classList].find(c => c !== 'icon-face'),
          texture: f.style.backgroundImage,
          w: Math.round(parseFloat(s.width) * 100) / 100,
          h: Math.round(parseFloat(s.height) * 100) / 100,
          x: Math.round(m.m41 * 100) / 100,
          y: Math.round(m.m42 * 100) / 100,
          z: Math.round(m.m43 * 100) / 100,
        }
      }),
    }
  }
  return out
})

const face = (icon, cls) => icon.faces.find(f => f.cls === `icon-${cls}`)

// One search per key: the list draws only 45 cells.
const iconFor = async (page, key) => {
  await search(page, key)
  const found = (await icons(page))[key]
  expect(found, `no visible cell for ${key}`).toBeTruthy()
  return found
}

test.describe('the icon draws the block\'s real shape', () => {
  test('a cube is three full faces, a slab is half as tall, a stair is two boxes',
    async ({ page }) => {
      await openPicker(page)
      // Prismarine slabs and stairs are cut from prismarine_bricks.
      const cube = await iconFor(page, 'prismarine_bricks')
      const slab = await iconFor(page, 'prismarine_brick_slab')
      const stairs = await iconFor(page, 'prismarine_brick_stairs')
      await closeScreen(page)

      expect(cube.faces).toHaveLength(3)
      for (const f of cube.faces) {
        expect(f.w).toBeCloseTo(cube.unit, 1)
        expect(f.h).toBeCloseTo(cube.unit, 1)
      }

      expect(slab.faces).toHaveLength(3)
      expect(face(slab, 'front').h).toBeCloseTo(cube.unit / 2, 1)
      expect(face(slab, 'front').w).toBeCloseTo(cube.unit, 1)
      // Screen y grows downward.
      expect(face(slab, 'top').y - face(cube, 'top').y).toBeCloseTo(cube.unit / 2, 1)

      // A stair is two half-height boxes: six faces.
      expect(stairs.faces).toHaveLength(6)
      for (const f of stairs.faces.filter(f => f.cls !== 'icon-top')) {
        expect(f.h).toBeCloseTo(cube.unit / 2, 1)
      }
      const [low, high] = stairs.faces.filter(f => f.cls === 'icon-top')
        .sort((a, b) => b.y - a.y)
      expect(low.y - high.y).toBeCloseTo(cube.unit / 2, 1)
      expect(low.w * low.h).toBeCloseTo(cube.unit * cube.unit, 0)
      expect(high.w * high.h).toBeCloseTo((cube.unit * cube.unit) / 2, 0)
    })

  test('the texture is CUT to the box, the way the real mesh cuts it', async ({ page }) => {
    await openPicker(page)
    const crops = {
      cube: (await iconFor(page, 'prismarine_bricks')).crop,
      slab: (await iconFor(page, 'prismarine_brick_slab')).crop,
    }
    await closeScreen(page)

    // A bottom slab side shows the bottom half of the texture (blockMeshes.js UV rule).
    expect(crops.cube).toBe('100% 100%')
    expect(crops.slab).toBe('100% 200%')
  })

  const textures = (icon) => Object.fromEntries(icon.faces.map(f => [f.cls, f.texture]))

  test('a block with a front shows it, on the face vanilla shows it on',
    async ({ page }) => {
      await openPicker(page)
      // Obsidian: stone matches more than the 45 drawn cells.
      const stone = textures(await iconFor(page, 'obsidian'))
      const furnace = textures(await iconFor(page, 'furnace'))
      await shot(page, 'furnace-icon')
      await closeScreen(page)

      expect(furnace['icon-front']).toContain('furnace_front')
      expect(furnace['icon-side']).toContain('furnace_side')
      expect(furnace['icon-top']).toContain('furnace_top')
      expect(new Set(Object.values(stone)).size).toBe(1)
    })

  test('every block with a distinct front draws it', async ({ page }) => {
    await openPicker(page)
    const wrong = await page.evaluate(async () => {
      const { BLOCK_TYPES } = await window.__src('blocks.js')
      const { createItemIcon } = await window.__src('blockIcon.js')
      const out = []
      // Facing variants share `front` but have no item.
      const withFront = BLOCK_TYPES.filter(d => d.front && !d.baseKey)
      for (const b of withFront) {
        const front = createItemIcon(b.id, 32).querySelector('.icon-front')
        if (!front.style.backgroundImage.includes(`${b.front}.png`)) out.push(b.key)
      }
      return { wrong: out, count: withFront.length }
    })
    await closeScreen(page)
    expect(wrong.wrong).toEqual([])
    expect(wrong.count).toBeGreaterThanOrEqual(16)
  })

  test('a stair family, seen', async ({ page }) => {
    await openPicker(page)
    await search(page, 'stairs')
    await shot(page, 'creative-stair-shapes')
    await closeScreen(page)
  })

  test('the picker lists one entry per family, not ten', async ({ page }) => {
    await openPicker(page)
    await search(page, 'prismarine_brick')
    const keys = await page.evaluate(() => {
      const byId = new Map(window.game.creative.PICKER_ITEMS.map(i => [i.id, i.key]))
      return [...document.querySelectorAll('.creative-cell')]
        .filter(c => c.dataset.item).map(c => byId.get(Number(c.dataset.item)))
    })
    await closeScreen(page)
    expect(keys.filter(k => /_(top|north|south|east|west)_?/.test(k))).toEqual([])
    expect(keys.filter(k => k.startsWith('prismarine_brick_stairs')))
      .toEqual(['prismarine_brick_stairs'])
  })
})

const STAIRS_AT = { x: -2, y: 137, z: -3 }

test('picking stairs from the list places them oriented, four ways',
  async ({ page, terrain, browserName }) => {
    await terrain.keep([STAIRS_AT.x, STAIRS_AT.y, STAIRS_AT.z],
      [STAIRS_AT.x + 3, STAIRS_AT.y, STAIRS_AT.z])

    await openPicker(page)
    await search(page, 'prismarine_brick_stairs')
    const nth = await page.evaluate(() => {
      const byId = new Map(window.game.creative.PICKER_ITEMS.map(i => [i.id, i.key]))
      return [...document.querySelectorAll('.creative-cell')]
        .findIndex(c => byId.get(Number(c.dataset.item)) === 'prismarine_brick_stairs')
    })
    const box = await page.locator('.creative-cell').nth(nth).boundingBox()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    if (browserName === 'webkit') {
      /* Playwright WebKit sends no middle-button events, so dispatch mousedown. */
      await page.locator('.creative-cell').nth(nth).dispatchEvent('mousedown', { button: 1 })
    } else {
      await page.mouse.down({ button: 'middle' })
      await page.mouse.up({ button: 'middle' })
    }
    await page.mouse.move(400, 600)
    await page.locator('#creative-panel .gui-slot-main').first().click()
    await closeScreen(page)

    const held = await page.evaluate(async () => {
      const { BLOCK_TYPES } = await window.__src('blocks.js')
      const stack = window.game.inventory.slots[0]
      return BLOCK_TYPES.find(b => b.id === stack.id)?.key
    })
    expect(held).toBe('prismarine_brick_stairs')

    const placed = await page.evaluate(async ({ x, y, z }) => {
      const noa = window.noa
      const { BLOCK_BY_ID } = await window.__src('blocks.js')
      const id = window.game.inventory.slots[0].id
      const out = []
      for (const [i, heading] of [0, Math.PI / 2, Math.PI, 3 * Math.PI / 2].entries()) {
        noa._pickResult.position[1] = y
        noa.targetedBlock = { position: [x + i, y - 1, z], normal: [0, 1, 0], adjacent: [x + i, y, z] }
        noa.camera.heading = heading
        noa.setBlock(id, x + i, y, z)
        out.push(BLOCK_BY_ID.get(noa.getBlock(x + i, y, z)).shape)
      }
      noa.targetedBlock = null
      noa.camera.heading = 0
      return out
    }, STAIRS_AT)

    expect(placed).toEqual(['stairs_south_bottom', 'stairs_west_bottom',
      'stairs_north_bottom', 'stairs_east_bottom'])

    await teleport(page, STAIRS_AT.x + 1.5, STAIRS_AT.y + 2, STAIRS_AT.z + 6)
    await settleOnGround(page)
    // Pitch is positive downward.
    await look(page, { heading: Math.PI, pitch: 0.15 })
    await waitTicks(page, 3)
    await shot(page, 'stairs-placed-from-picker')
  })

const tip = (page) => page.evaluate(() => {
  const el = document.getElementById('gui-tooltip')
  if (!el || el.classList.contains('hidden')) return null
  const box = el.getBoundingClientRect()
  const style = getComputedStyle(el)
  const inner = getComputedStyle(el.querySelector('.tip-inner'))
  return {
    lines: [...el.querySelectorAll('.tip-line')].map(l => l.textContent),
    left: Math.round(box.left), top: Math.round(box.top),
    right: Math.round(box.right), bottom: Math.round(box.bottom),
    background: style.backgroundColor,
    borderTop: inner.borderTopColor === 'rgba(0, 0, 0, 0)'
      ? inner.borderImageSource : inner.borderTopColor,
  }
})

const hover = async (page, selector, nth = 0) => {
  const box = await page.locator(selector).nth(nth).boundingBox()
  const at = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) }
  await page.mouse.move(at.x, at.y)
  return at
}

test.describe('hovering an item names it', () => {
  test('every container on the survival screen has one', async ({ page }) => {
    await useGamemode(page, 'survival')
    await page.evaluate(() => {
      const inv = window.game.inventory
      const stone = window.game.creative.PICKER_ITEMS.find(i => i.key === 'stone').id
      inv.add(stone, 5)
      inv.slots[9] = { id: stone, count: 1 }
      const helmet = window.game.creative.PICKER_ITEMS.find(i => i.key === 'iron_helmet')
      inv.armor[0] = { id: helmet.id, count: 1 }
      inv.emitChange()
    })
    await page.evaluate(() => window.game.inventoryScreen.setOpen(true))
    await waitTicks(page, 2)

    const named = async (selector, nth) => {
      await hover(page, selector, nth)
      return (await tip(page))?.lines[0]
    }
    expect(await named('#inv-panel .gui-slot-main', 27)).toBe('Stone')
    expect(await named('#inv-panel .gui-slot-main', 0)).toBe('Stone')
    expect(await named('#inv-panel .gui-slot-armor', 0)).toBe('Iron Helmet')

    await hover(page, '#inv-panel .gui-slot-main', 27)
    await shot(page, 'inventory-tooltip')

    await hover(page, '#inv-panel .gui-slot-main', 26)
    expect(await tip(page)).toBeNull()
    await closeScreen(page)
  })

  test('it sits where vanilla puts it, in vanilla\'s colours', async ({ page }) => {
    await useGamemode(page, 'survival')
    await page.evaluate(() => {
      window.game.inventory.add(window.game.creative.PICKER_ITEMS.find(i => i.key === 'stone').id, 1)
    })
    await page.evaluate(() => window.game.inventoryScreen.setOpen(true))
    await waitTicks(page, 2)

    const at = await hover(page, '#inv-panel .gui-slot-main', 27)
    const t = await tip(page)
    await closeScreen(page)

    // Vanilla tooltip: text 12 GUI px right of and above the cursor, box 4 px wider each side. At SCALE 2: 16 right, 32 up.
    expect(t.left).toBe(at.x + 16)
    expect(t.top).toBe(at.y - 32)
    // 0xF0100010 and 0x505000FF, sampled off vanilla's tooltip sprites.
    expect(t.background).toBe('rgba(16, 0, 16, 0.94)')
    expect(t.borderTop).toContain('rgba(80, 0, 255, 0.314)')
  })

  test('near an edge it flips and stays on screen', async ({ page }) => {
    const size = page.viewportSize()
    try {
      await useGamemode(page, 'creative')
      await page.evaluate(() => window.game.inventoryScreen.setOpen(true))
      await waitTicks(page, 2)
      // 1.19.3 (22w42a) flips long tooltips instead of cutting them at the edge.
      await page.setViewportSize({ width: 520, height: 400 })
      await waitTicks(page, 2)

      const at = await hover(page, '.creative-cell', 8)
      const t = await tip(page)
      expect(t).not.toBeNull()
      expect(t.right).toBeLessThanOrEqual(520)
      expect(t.left).toBeGreaterThanOrEqual(0)
      expect(t.top).toBeGreaterThanOrEqual(0)
      expect(t.right).toBeLessThanOrEqual(at.x)
      await closeScreen(page)
    } finally {
      await page.setViewportSize(size)
      await waitTicks(page, 2)
    }
  })

  test('the creative list names the item, and carrying a stack silences it',
    async ({ page }) => {
      await openPicker(page)
      await search(page, 'prismarine_brick_stairs')

      const nth = await page.evaluate(() => {
        const byId = new Map(window.game.creative.PICKER_ITEMS.map(i => [i.id, i.key]))
        return [...document.querySelectorAll('.creative-cell')]
          .findIndex(c => byId.get(Number(c.dataset.item)) === 'prismarine_brick_stairs')
      })
      expect(nth).toBeGreaterThanOrEqual(0)
      await hover(page, '.creative-cell', nth)
      expect((await tip(page)).lines).toEqual(['Prismarine Brick Stairs'])
      await shot(page, 'creative-tooltip')

      // Vanilla shows no tooltip while carrying a stack.
      await page.evaluate(() => {
        window.game.inventory.carried = { id: 3, count: 1 }
        window.game.inventory.emitChange()
      })
      await hover(page, '.creative-cell', nth + 1)
      expect(await tip(page)).toBeNull()

      await page.evaluate(() => {
        window.game.inventory.carried = null
        window.game.inventory.emitChange()
      })
      await closeScreen(page)
    })

  test('closing the screen takes the tooltip with it', async ({ page }) => {
    await openPicker(page)
    await hover(page, '.creative-cell', 0)
    expect(await tip(page)).not.toBeNull()
    await closeScreen(page)
    expect(await tip(page)).toBeNull()
  })
})
