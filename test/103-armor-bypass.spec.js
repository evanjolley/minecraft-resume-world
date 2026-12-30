import { test, expect } from './fixtures.js'

/*
 * WHICH HITS ARMOR IGNORES, held against vanilla 1.21's damage_type tag
 * `bypasses_armor` (data/minecraft/tags/damage_type/bypasses_armor.json).
 *
 * The tag is restated here, not imported, so that editing armor.js cannot
 * quietly move the target with it. Each vanilla id maps to the cause name
 * this game raises for it; ids the game never raises map to null and are
 * listed anyway, so the whole tag is visible in one place.
 */
const VANILLA_BYPASSES_ARMOR = {
  on_fire: 'onFire',
  in_wall: null,
  cramming: null,
  drown: 'drown',
  fly_into_wall: null,
  generic: 'generic',
  wither: 'wither',
  dragon_breath: null,
  starve: 'starve',
  fall: 'fall',
  freeze: null,
  stalagmite: null,
  magic: 'magic',
  indirect_magic: null,
  out_of_world: 'void',
  generic_kill: null,
  sonic_boom: null,
  outside_border: null,
}
const BYPASSING = Object.values(VANILLA_BYPASSES_ARMOR).filter(Boolean)

/* Causes the game raises that vanilla does NOT let past armor. */
const ARMORED = ['lava']

const FULL_DIAMOND = ['diamond_helmet', 'diamond_chestplate', 'diamond_leggings', 'diamond_boots']

test.afterEach(async ({ page }) => {
  await page.evaluate(() => {
    window.game.inventory.armor.fill(null)
    window.game.survival.reset()
  })
})

test('the bypass set is exactly the vanilla tag, for the causes this game has', async ({ page }) => {
  const set = await page.evaluate(async () =>
    [...(await window.__src('armor.js')).BYPASSES_ARMOR].sort())
  expect(set).toEqual([...BYPASSING].sort())
})

test('full diamond does nothing for a bypassing cause and cuts lava to 3', async ({ page }) => {
  const result = await page.evaluate(async ([pieces, bypassing, armored]) => {
    const { createArmorReduction } = await window.__src('armor.js')
    const inv = { armor: pieces.map(k => ({ id: window.game.itemId(k), count: 1 })) }
    const reduce = createArmorReduction(inv)
    const out = {}
    for (const c of [...bypassing, ...armored]) out[c] = reduce(10, c)
    return out
  }, [FULL_DIAMOND, BYPASSING, ARMORED])

  for (const c of BYPASSING) expect(result[c], `${c} must ignore armor`).toBe(10)
  // 20 points, 8 toughness: f = 4, g = clamp(20 - 10/4, 4, 20) = 17.5,
  // 10 * (1 - 17.5/25) = 3.
  for (const c of ARMORED) expect(result[c], `${c} must be reduced by armor`).toBeCloseTo(3, 4)
})

test('a real fall in diamond boots costs the full amount, through survival.damage', async ({ page }) => {
  const lost = await page.evaluate((pieces) => {
    const { inventory, survival, itemId } = window.game
    pieces.forEach((k, i) => { inventory.armor[i] = { id: itemId(k), count: 1 } })
    survival.health = 20
    survival.damage(6, 'fall')
    const fall = 20 - survival.health
    survival.health = 20
    survival.damage(6, 'lava')
    const lava = 20 - survival.health
    return { fall, lava }
  }, FULL_DIAMOND)
  expect(lost.fall, 'armor must not soften a fall').toBeCloseTo(6, 4)
  expect(lost.lava, 'armor must soften lava').toBeLessThan(6)
})
