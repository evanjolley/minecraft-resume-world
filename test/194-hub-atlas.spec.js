/*
 * THE ATLAS HUB (docs/hub-redesign.md concept A): what the first frame and
 * the gates promise.
 *
 *   - a fresh visitor, and anyone sent back with /hub, looks north from the
 *     rim pitched up 14 degrees, at the globe
 *   - every gate's travel sign is what the crosshair lands on from the gate's
 *     threshold, and a right click there travels to that POI
 *   - one beam per gate, all in one mesh, each in its gate's colour
 *   - the globe floats over the fountain: a shell, a room inside, gold rings
 *   - at midnight the cornices, letters and ring studs carry block light
 */
import { test, expect } from './fixtures.js'
import { SURFACE_Y, bootWorld, waitTicks, waitFrames, leaveWorld, teleport, aim, targetedBlock, settleOnGround } from './helpers/world.js'
import { POIS, HUB } from '../src/poi.js'

const place = (page) => page.evaluate(() => window.game.travel.currentPlace())
const deg = (r) => r * 180 / Math.PI
const camera = (page) => page.evaluate(() => ({ heading: window.noa.camera.heading, pitch: window.noa.camera.pitch }))

async function waitForPlace(page, want, timeout = 8000) {
  await expect.poll(() => place(page), { timeout }).toBe(want)
  await page.waitForFunction(() => !window.game.travel.busy, null, { timeout })
  await waitTicks(page, 5)
}

/* The step from a sign out into the plaza, by the way its text faces. */
const OUT = { east: [-1, 0], west: [1, 0], south: [0, 1], north: [0, -1] }

test.describe('Atlas hub', () => {
  test.afterEach(async ({ page }) => {
    await page.evaluate(() => window.game.sky.setTime(6000))
    await leaveWorld(page)
  })

  test('a first visit looks north from the rim, pitched up 14 degrees', async ({ browser }) => {
    test.setTimeout(90_000)
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } })
    const fresh = await ctx.newPage()
    try {
      await bootWorld(fresh)
      expect(await place(fresh)).toBe('hub')
      const cam = await camera(fresh)
      expect(deg(cam.heading)).toBeCloseTo(HUB.facing, 0)
      expect(deg(cam.pitch)).toBeCloseTo(HUB.pitch, 0)
      expect(HUB.pitch).toBe(-14)
      /* Straight ahead and up: the globe, not the floor. */
      const ahead = await fresh.evaluate(() => {
        const t = window.noa.targetedBlock
        return t ? [...t.position] : null
      })
      expect(ahead, 'nothing within reach dead ahead at spawn').toBeNull()
    } finally { await ctx.close() }
  })

  test('/hub puts you back on the rim at the same pitch', async ({ page }) => {
    await page.evaluate(() => window.game.travel.teleportToPoi('the-climb'))
    await waitForPlace(page, 'the-climb')
    await page.evaluate(() => { window.noa.camera.pitch = 0.4; window.noa.camera.heading = 1 })
    await page.evaluate(() => window.game.travel.teleportToHub())
    await waitForPlace(page, 'hub')
    const cam = await camera(page)
    expect(deg(cam.heading)).toBeCloseTo(HUB.facing, 0)
    expect(deg(cam.pitch)).toBeCloseTo(HUB.pitch, 0)
  })

  test('every gate sign is under the crosshair from its threshold, and a right click travels', async ({ page }) => {
    test.setTimeout(180_000)
    const facings = await page.evaluate(async () => {
      const { BLOCK_BY_ID } = await window.__src('blocks.js')
      return window.game.travel.signs().map(s => ({
        id: s.id, at: s.at, key: BLOCK_BY_ID.get(window.noa.getBlock(...s.at))?.key,
      }))
    })
    /* In POIS order, left to right from spawn. */
    expect(facings.map(s => s.id)).toEqual(POIS.map(p => p.id))
    for (const s of facings) {
      const facing = s.key.replace('oak_wall_sign_', '')
      const [ox, oz] = OUT[facing]
      /* Two blocks out on the threshold, looking straight at the sign. */
      const feet = [s.at[0] + 0.5 + ox * 2, SURFACE_Y, s.at[2] + 0.5 + oz * 2]
      await teleport(page, ...feet)
      await settleOnGround(page)
      const heading = Math.atan2(-ox, -oz)
      await aim(page, { heading, pitch: 0.12 })
      const t = await targetedBlock(page)
      expect(t?.position, `${s.id}: the crosshair from the threshold`).toEqual(s.at)
      const { width, height } = page.viewportSize()
      await page.mouse.click(width / 2, height / 2, { button: 'right' })
      await waitForPlace(page, s.id)
      await page.evaluate(() => window.game.travel.teleportToHub())
      await waitForPlace(page, 'hub')
    }
  })

  test('one beam per gate, in its colour, all in one mesh', async ({ page }) => {
    await waitFrames(page, 15)
    const out = await page.evaluate(async () => {
      const { HUB_MARKS, HUB_BEACONS } = await window.__src('builds/hub.js')
      const { BEACON_ID } = await window.__src('blocks.js')
      const list = window.game.beams.list()
      const m = window.game.beams.mesh
      return {
        list, marks: HUB_MARKS,
        beacons: HUB_BEACONS.map(b => window.noa.getBlock(...b.at) === BEACON_ID),
        instances: m.thinInstanceCount, enabled: m.isEnabled(),
        meshes: window.noa.rendering.getScene().meshes.filter(x => x.name === 'beacon-beams').length,
      }
    })
    expect(out.list.map(b => b.id)).toEqual(POIS.map(p => p.id))
    for (const b of out.list) expect(b.colour, b.id).toEqual(out.marks[b.id].beam)
    expect(out.beacons.every(Boolean)).toBe(true)
    expect(out.instances).toBe(POIS.length)
    expect(out.enabled).toBe(true)
    expect(out.meshes).toBe(1)
    /* Mining a beacon puts its beam out; putting it back lights it again. */
    const at = out.list[0].at
    const id = await page.evaluate((at) => { const id = window.noa.getBlock(...at); window.noa.setBlock(0, ...at); return id }, at)
    await waitFrames(page, 15)
    expect(await page.evaluate(() => window.game.beams.list().length)).toBe(POIS.length - 1)
    await page.evaluate(([id, at]) => window.noa.setBlock(id, ...at), [id, at])
    await waitFrames(page, 15)
    expect(await page.evaluate(() => window.game.beams.list().length)).toBe(POIS.length)
    /* Away from the hub there are none. */
    await page.evaluate(() => window.game.travel.teleportToPoi('omaha'))
    await waitForPlace(page, 'omaha')
    await waitFrames(page, 15)
    expect(await page.evaluate(() => window.game.beams.list().length)).toBe(0)
  })

  test('the globe floats over the fountain, hollow, with two gold rings', async ({ page }) => {
    const out = await page.evaluate(async () => {
      const { BLOCK_BY_ID } = await window.__src('blocks.js')
      const key = (x, y, z) => BLOCK_BY_ID.get(window.noa.getBlock(x, 136 + y, z))?.key ?? 'air'
      const C = [0, 16, -14]
      let shell = 0, gold = 0, studs = 0
      for (let y = 0; y <= 30; y++) {
        for (let z = -28; z <= 0; z++) {
          for (let x = -14; x <= 14; x++) {
            const k = key(x, y, z)
            const r = Math.hypot(x - C[0], y - C[1], z - C[2])
            if (r > 7.5 && r <= 8.5 && k !== 'air') shell++
            if (k === 'gold_block') gold++
            if (k === 'pearlescent_froglight' && r > 10) studs++
          }
        }
      }
      return {
        shell, gold, studs,
        room: key(...C), column: key(0, 4, -14), under: key(0, 6, -10),
        front: key(0, 16, -6),
      }
    })
    expect(out.shell, 'globe surface blocks').toBeGreaterThan(600)
    expect(out.room, 'the room inside').toBe('air')
    expect(out.column, 'the water column').toBe('water')
    expect(out.under, 'clear under the globe').toBe('air')
    expect(out.front).not.toBe('air')
    expect(out.gold, 'ring blocks').toBeGreaterThan(100)
    /* Eight a ring; the upright ring's lowest one is inside the water column. */
    expect(out.studs).toBe(15)
  })

  test('at midnight the cornices, letters and ring studs carry block light', async ({ page }) => {
    await page.evaluate(() => window.game.sky.setTime(18000))
    await waitFrames(page, 10)
    const out = await page.evaluate(async () => {
      const bl = window.blockLight
      const signs = window.game.travel.signs()
      const { BLOCK_BY_ID } = await window.__src('blocks.js')
      const OUT = { east: [-1, 0], west: [1, 0], south: [0, 1], north: [0, -1] }
      return signs.map(s => {
        const f = BLOCK_BY_ID.get(window.noa.getBlock(...s.at)).key.replace('oak_wall_sign_', '')
        const [ox, oz] = OUT[f]
        const [x, y, z] = s.at
        return {
          id: s.id,
          sign: bl.getBlockLight(x, y, z),
          letter: bl.getBlockLight(x + ox, y + 4, z + oz),   // the air in front of the letter's middle
          cornice: bl.getBlockLight(x + ox, y + 8, z + oz),  // and of the cornice
        }
      }).concat([{ id: 'stud', sign: 15, letter: 15, cornice: bl.getBlockLight(12, 136 + 16, -14) }])
    })
    for (const r of out) {
      expect(r.sign, `${r.id} sign`).toBeGreaterThanOrEqual(12)
      expect(r.letter, `${r.id} letter`).toBeGreaterThanOrEqual(9)
      expect(r.cornice, `${r.id} cornice`).toBeGreaterThanOrEqual(12)
    }
  })
})
