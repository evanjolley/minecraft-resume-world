import { test, expect } from './fixtures.js'
import { waitTicks, waitFrames, position } from './helpers/world.js'

// Dropped item sprites must upload invertY true, share one scene texture with the held item, and block drops stay invertY false (atlas UVs).

const dropTexture = (page, key) => page.evaluate(async (k) => {
  const scene = window.noa.rendering.getScene()
  const mesh = scene.getMeshByName(`drop-${k}`)
  if (!mesh) return null
  const tex = mesh.material?.diffuseTexture ?? null
  if (!tex) return { name: null }
  return { name: tex.name, invertY: tex.invertY }
}, key)

// Counts Texture objects in the scene, not a cache Map, so a second cache cannot hide.
const uploadsOf = (page, file) => page.evaluate((f) =>
  window.noa.rendering.getScene().textures.filter(t => (t.name ?? '').includes(f)).length,
  file)

const hold = async (page, key) => {
  await page.evaluate((k) => {
    const g = window.game
    g.inventory.slots.fill(null)
    g.inventory.add(g.itemId(k), 1)
    g.inventory.select(0)
    g.inventory.emitChange()
  }, key)
  await waitTicks(page, 2)
  await waitFrames(page, 3)
}

const dropOne = async (page, key) => {
  const count = await page.evaluate((k) => {
    const g = window.game
    const p = [...window.noa.ents.getPosition(window.noa.playerEntity)]
    g.drops.spawn(g.itemId(k), 1, [p[0], p[1] + 0.3, p[2]], [0, 0, 0], 0.5)
    return g.drops.count
  }, key)
  // Frames, not ticks: itemEntity.js builds the base mesh lazily in beforeRender.
  await waitTicks(page, 2)
  await waitFrames(page, 3)
  return count
}

test.describe('a dropped item sprite is the right way up', () => {
  test('the sprite is invertY true and shares the held item texture',
    async ({ page }) => {
      await position(page)
      expect(await dropTexture(page, 'stick'),
        'a drop-stick mesh existed before anything was dropped').toBeNull()

      // Hold first so the hand's upload exists to be shared.
      await hold(page, 'stick')
      expect(await uploadsOf(page, 'item/stick.png'),
        'holding a stick uploaded no sprite, so there is nothing to share')
        .toBe(1)

      expect(await dropOne(page, 'stick'),
        'nothing landed on the floor').toBeGreaterThan(0)

      const t = await dropTexture(page, 'stick')
      expect(t, 'dropping a stick built no mesh').not.toBeNull()
      expect(t.name).toContain('item/stick.png')
      expect(t.invertY,
        'the dropped sprite was uploaded upside down -- invertY again')
        .toBe(true)
      expect(await uploadsOf(page, 'item/stick.png'),
        'the floor and the hand are two uploads of one PNG')
        .toBe(1)
    })

  test('a dropped BLOCK is still invertY false, which the atlas wants',
    async ({ page }) => {
      await dropOne(page, 'stone')
      const t = await dropTexture(page, 'stone')
      expect(t, 'dropping stone built no mesh').not.toBeNull()
      expect(t.invertY,
        'the block drop got the item sprite convention and is now the wrong way up')
        .toBe(false)
    })
})
