import { test, expect } from './fixtures.js'
import {
  aim, useGamemode, waitFrames, waitTicks,
} from './helpers/world.js'
import { shot } from './helpers/shots.js'

// Held item. The key tests recompute Minecraft's transform chain in plain right-handed maths and compare it with the engine's world matrix, since a half-turn error is invisible in a screenshot.

// Right-handed, column vectors, camera down -Z: deliberately not the engine's conventions.
const d = (x) => (x * Math.PI) / 180
const mul = (A, B) => A.map((r) => [0, 1, 2].map(j => r[0] * B[0][j] + r[1] * B[1][j] + r[2] * B[2][j]))
const app = (M, v) => [0, 1, 2].map(i => M[i][0] * v[0] + M[i][1] * v[1] + M[i][2] * v[2])
const Rx = (a) => [[1, 0, 0], [0, Math.cos(d(a)), -Math.sin(d(a))], [0, Math.sin(d(a)), Math.cos(d(a))]]
const Ry = (a) => [[Math.cos(d(a)), 0, Math.sin(d(a))], [0, 1, 0], [-Math.sin(d(a)), 0, Math.cos(d(a))]]
const Rz = (a) => [[Math.cos(d(a)), -Math.sin(d(a)), 0], [Math.sin(d(a)), Math.cos(d(a)), 0], [0, 0, 1]]

const display = ({ rotation: [rx, ry, rz] }) => mul(Rx(rx), mul(Ry(ry), Rz(rz)))

const CORNERS = []
for (const x of [-0.5, 0.5]) for (const y of [-0.5, 0.5]) for (const z of [-1 / 32, 1 / 32]) CORNERS.push([x, y, z])

const MESH_CORNERS = CORNERS.map(([x, y, z]) => [x, y, -z])

// ItemInHandRenderer first person at rest: translate(0.56, -0.52, -0.72), then ItemTransform.apply.
function mcFirstPerson(v, disp) {
  let p = app(display(disp), v.map(c => c * disp.scale))
  p = [p[0] + disp.translation[0] / 16 + 0.56,
       p[1] + disp.translation[1] / 16 - 0.52,
       p[2] + disp.translation[2] / 16 - 0.72]
  return [p[0] / -p[2], p[1] / -p[2]]
}

// ItemInHandLayer third person, converted to playerModel.js's frame (x, y, z negated).
function mcThirdPerson(v, disp) {
  let p = app(display(disp), v.map(c => c * disp.scale))
  p = [p[0] + disp.translation[0] / 16 + 1 / 16,
       p[1] + disp.translation[1] / 16 + 2 / 16,
       p[2] + disp.translation[2] / 16 - 10 / 16]
  p = app(Rx(-90), app(Ry(180), p))
  return p.map(c => -16 * c)
}

/* Verbatim from the vanilla model files. See DISPLAY in src/itemModel.js. */
const GENERATED_FIRST = { rotation: [0, -90, 25], translation: [1.13, 3.2, 1.13], scale: 0.68 }
const HANDHELD_FIRST = GENERATED_FIRST
const GENERATED_THIRD = { rotation: [0, 0, 0], translation: [0, 3, 1], scale: 0.55 }
const HANDHELD_THIRD = { rotation: [0, -90, 55], translation: [0, 4, 0.5], scale: 0.85 }

async function hold(page, key) {
  await page.evaluate((k) => {
    const g = window.game
    g.inventory.slots.fill(null)
    if (k) g.inventory.add(typeof k === 'number' ? k : g.itemId(k), 1)
    g.inventory.select(0)
    g.inventory.emitChange()
  }, key)
  // The equip dip (about seven ticks) lowers the viewmodel up to 0.6, so wait for it to finish.
  await page.waitForFunction(() => {
    const e = window.game.held.equip
    const slot = window.game.inventory.slots[window.game.inventory.selected]
    return e.shownId === (slot?.id ?? null) && e.progress <= 1e-6
  }, null, { timeout: 10_000, polling: 20 })
  await page.waitForFunction(() => {
    const g = window.game
    return g.held.mode !== 'item' || g.held.item.getTotalVertices() > 0
  }, null, { timeout: 10_000, polling: 20 })
  await waitTicks(page, 3)
  await waitFrames(page, 3)
}

const drawn = (page) => page.evaluate(() => {
  const h = window.game.held
  return {
    block: h.block.isEnabled(), item: h.item.isEnabled(), arm: h.arm.isEnabled(),
    mode: h.mode,
  }
})

// Does not walk ancestors: perspective.js disables the whole player model in first person.
const handDrawn = (page) => page.evaluate(() => {
  const h = window.game.perspective.hand
  return { block: h.block.isEnabled(false), item: h.item.isEnabled(false), mode: h.mode }
})

const projectFirstPerson = (page, corners) => page.evaluate((cs) => {
  const mesh = window.game.held.item
  mesh.computeWorldMatrix(true)
  const m = mesh.getWorldMatrix().multiply(window.noa.rendering.camera.getViewMatrix()).m
  return cs.map(([x, y, z]) => {
    const vx = x * m[0] + y * m[4] + z * m[8] + m[12]
    const vy = x * m[1] + y * m[5] + z * m[9] + m[13]
    const vz = x * m[2] + y * m[6] + z * m[10] + m[14]
    return [vx / vz, vy / vz]
  })
}, corners)

const inArmPivot = (page, corners) => page.evaluate((cs) => {
  const mesh = window.game.perspective.hand.item
  const pivot = window.game.perspective.model.parts.armRight.pivot
  mesh.computeWorldMatrix(true)
  pivot.computeWorldMatrix(true)
  const m = mesh.getWorldMatrix().multiply(pivot.getWorldMatrix().clone().invert()).m
  return cs.map(([x, y, z]) => [
    x * m[0] + y * m[4] + z * m[8] + m[12],
    x * m[1] + y * m[5] + z * m[9] + m[13],
    x * m[2] + y * m[6] + z * m[10] + m[14],
  ])
}, corners)

async function perspective(page, want) {
  for (let i = 0; i < 3 && await page.evaluate(() => window.game.perspective.mode) !== want; i++) {
    await page.keyboard.press('F5')
    await waitTicks(page, 2)
  }
  await waitFrames(page, 3)
  expect(await page.evaluate(() => window.game.perspective.mode)).toBe(want)
}

test.describe('the held item', () => {
  test('a non-block item gets a mesh, and the block cube is not drawn', async ({ page }) => {
    await hold(page, 'diamond_axe')
    expect(await drawn(page)).toEqual({ block: false, item: true, arm: false, mode: 'item' })
    expect(await page.evaluate(() => window.game.held.item.getTotalVertices()))
      .toBeGreaterThan(100)
  })

  test('a block, a tool and an empty hand show exactly one thing each', async ({ page }) => {
    const ids = { grass: 1 }
    await hold(page, ids.grass)
    expect(await drawn(page)).toEqual({ block: true, item: false, arm: false, mode: 'block' })

    await hold(page, 'diamond_axe')
    expect(await drawn(page)).toEqual({ block: false, item: true, arm: false, mode: 'item' })

    await hold(page, null)
    expect(await drawn(page)).toEqual({ block: false, item: false, arm: true, mode: 'empty' })

    await hold(page, 'iron_ingot')
    expect(await drawn(page)).toEqual({ block: false, item: true, arm: false, mode: 'item' })
  })

  test('the extruded mesh is built once per sprite, not per frame', async ({ page }) => {
    await hold(page, 'diamond_axe')
    await hold(page, 'iron_ingot')
    const before = await page.evaluate(() => ({ ...window.game.itemModelStats }))

    await hold(page, 'diamond_axe')
    await waitFrames(page, 30)
    const after = await page.evaluate(() => ({ ...window.game.itemModelStats }))

    expect(after.builds, 'a cached sprite must not be extruded again').toBe(before.builds)
    expect(after.hits).toBeGreaterThan(before.hits)

    await hold(page, 'stick')
    await waitFrames(page, 10)
    expect(await page.evaluate(() => window.game.itemModelStats.builds)).toBe(before.builds + 1)
  })

  test('first person matches the Minecraft chain', async ({ page }) => {
    await useGamemode(page, 'creative')
    await aim(page, {})

    for (const [key, disp] of [['diamond_axe', HANDHELD_FIRST], ['iron_ingot', GENERATED_FIRST]]) {
      await hold(page, key)
      const got = await projectFirstPerson(page, MESH_CORNERS)
      CORNERS.forEach((v, i) => {
        const want = mcFirstPerson(v, disp)
        expect(got[i][0], `${key} corner ${v} x`).toBeCloseTo(want[0], 4)
        expect(got[i][1], `${key} corner ${v} y`).toBeCloseTo(want[1], 4)
      })
    }
  })

  test('third person matches the Minecraft chain', async ({ page }) => {
    for (const [key, disp] of [['diamond_sword', HANDHELD_THIRD], ['iron_ingot', GENERATED_THIRD]]) {
      await hold(page, key)
      const got = await inArmPivot(page, MESH_CORNERS)
      CORNERS.forEach((v, i) => {
        const want = mcThirdPerson(v, disp)
        for (const axis of [0, 1, 2]) {
          expect(got[i][axis], `${key} corner ${v} axis ${axis}`).toBeCloseTo(want[axis], 3)
        }
      })
    }
  })

  // handheld and generated share firstperson_righthand; they differ only in third person.
  test('a sword is held along the blade and an ingot is not', async ({ page }) => {
    await hold(page, 'diamond_sword')
    const sword = await inArmPivot(page, MESH_CORNERS)
    await hold(page, 'iron_ingot')
    const ingot = await inArmPivot(page, MESH_CORNERS)
    expect(sword).not.toEqual(ingot)

    const spread = (pts, axis) => Math.max(...pts.map(p => p[axis])) - Math.min(...pts.map(p => p[axis]))
    expect(spread(ingot, 1), 'a generated item is flat in the fist').toBeLessThan(1)
    expect(spread(sword, 1), 'a handheld item stands out of that plane').toBeGreaterThan(8)
  })

  test('the third person fist shows one thing at a time too', async ({ page }) => {
    await hold(page, 1)
    expect(await handDrawn(page)).toEqual({ block: true, item: false, mode: 'block' })
    await hold(page, 'diamond_axe')
    expect(await handDrawn(page)).toEqual({ block: false, item: true, mode: 'item' })
    await hold(page, null)
    expect(await handDrawn(page)).toEqual({ block: false, item: false, mode: 'empty' })
  })

  // gamemode.js snapshots the held meshes once at install, so heldItem.js must reuse one mesh.
  test('a spectator holding a tool is invisible', async ({ page }) => {
    await hold(page, 'diamond_axe')
    await useGamemode(page, 'spectator')
    expect(await page.evaluate(() => window.game.held.item.isVisible)).toBe(false)
    await useGamemode(page, 'creative')
    expect(await page.evaluate(() => window.game.held.item.isVisible)).toBe(true)
  })

  test('screenshots: a tool, a flat item, at rest, mid-swing and from behind',
    async ({ page, errors }) => {
      const since = errors.mark()
      await useGamemode(page, 'creative')
      await aim(page, {})

      await hold(page, 'diamond_axe')
      await shot(page, 'held-tool-first-person')

      await page.mouse.down({ button: 'left' })
      await page.waitForTimeout(120)
      await shot(page, 'held-tool-swinging')
      await page.mouse.up({ button: 'left' })
      await waitTicks(page, 12)

      await hold(page, 'iron_ingot')
      await shot(page, 'held-ingot-first-person')

      await perspective(page, 'third-back')
      await hold(page, 'diamond_sword')
      await shot(page, 'held-sword-third-person')
      await hold(page, 'iron_ingot')
      await shot(page, 'held-ingot-third-person')
      await perspective(page, 'first')

      expect(errors.since(since)).toEqual([])
    })
})
