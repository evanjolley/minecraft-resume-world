// Atlas hub (docs/hub-redesign.md concept A): spawn view, gate signs, beams, globe and night lighting.
import { test, expect } from './fixtures.js'
import { SURFACE_Y, bootWorld, waitTicks, waitFrames, leaveWorld, teleport, aim, targetedBlock, settleOnGround, worldSettled, position } from './helpers/world.js'
import { POIS, HUB } from '../src/poi.js'

const place = (page) => page.evaluate(() => window.game.travel.currentPlace())
const deg = (r) => r * 180 / Math.PI
const camera = (page) => page.evaluate(() => ({ heading: window.noa.camera.heading, pitch: window.noa.camera.pitch }))

async function waitForPlace(page, want, timeout = 8000) {
  await expect.poll(() => place(page), { timeout }).toBe(want)
  await page.waitForFunction(() => !window.game.travel.busy, null, { timeout })
  await waitTicks(page, 5)
}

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
    expect(facings.map(s => s.id)).toEqual(POIS.map(p => p.id))
    for (const s of facings) {
      const facing = s.key.replace('oak_wall_sign_', '')
      const [ox, oz] = OUT[facing]
      const feet = [s.at[0] + 0.5 + ox * 2, SURFACE_Y, s.at[2] + 0.5 + oz * 2]
      // Back from a trip the hub's chunks are still loading; settling on a threshold that is not there yet
      // drops the player below it (CI saw the bilibili ray leave from four blocks under the rim). So wait for
      // the world to finish its chunk jobs, stand again, and check the feet are on the rim before aiming.
      await teleport(page, ...feet)
      await worldSettled(page)
      await teleport(page, ...feet)
      await settleOnGround(page)
      const stood = await position(page)
      expect(stood[1], `${s.id}: standing on the threshold`).toBeCloseTo(SURFACE_Y, 1)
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

  test('one beam per gate, in its colour, two draws for all of them', async ({ page }) => {
    await waitFrames(page, 15)
    const out = await page.evaluate(async () => {
      const { HUB_MARKS, HUB_BEACONS } = await window.__src('builds/hub.js')
      const { BEACON_ID } = await window.__src('blocks.js')
      const list = window.game.beams.list()
      const ms = window.game.beams.meshes
      return {
        list, marks: HUB_MARKS,
        beacons: HUB_BEACONS.map(b => window.noa.getBlock(...b.at) === BEACON_ID),
        instances: ms.map(m => m.thinInstanceCount), enabled: ms.every(m => m.isEnabled()),
        meshes: window.noa.rendering.getScene().meshes.filter(x => x.name.startsWith('beacon-')).length,
        portals: { n: window.game.beams.portals.thinInstanceCount, on: window.game.beams.portals.isEnabled() },
      }
    })
    expect(out.list.map(b => b.id)).toEqual(POIS.map(p => p.id))
    for (const b of out.list) expect(b.colour, b.id).toEqual(out.marks[b.id].beam)
    expect(out.beacons.every(Boolean)).toBe(true)
    /* Two meshes (core and glow) whatever the beam count. */
    expect(out.instances).toEqual([POIS.length, POIS.length])
    expect(out.enabled).toBe(true)
    expect(out.meshes).toBe(2)
    expect(out.portals).toEqual({ n: POIS.length, on: true })
    const at = out.list[0].at
    const id = await page.evaluate((at) => { const id = window.noa.getBlock(...at); window.noa.setBlock(0, ...at); return id }, at)
    await waitFrames(page, 15)
    expect(await page.evaluate(() => window.game.beams.list().length)).toBe(POIS.length - 1)
    await page.evaluate(([id, at]) => window.noa.setBlock(id, ...at), [id, at])
    await waitFrames(page, 15)
    expect(await page.evaluate(() => window.game.beams.list().length)).toBe(POIS.length)
    await page.evaluate(() => window.game.travel.teleportToPoi('omaha'))
    await waitForPlace(page, 'omaha')
    await waitFrames(page, 15)
    expect(await page.evaluate(() => window.game.beams.list().length)).toBe(0)
    expect(await page.evaluate(() => window.game.beams.portals.isEnabled())).toBe(false)
  })

  test('the globe floats over the fountain behind the gates, solid, with two gold rings', async ({ page }) => {
    const out = await page.evaluate(async () => {
      const { BLOCK_BY_ID } = await window.__src('blocks.js')
      const { GLOBE: G } = await window.__src('builds/hub.js')
      const key = (x, y, z) => BLOCK_BY_ID.get(window.noa.getBlock(x, 136 + y, z))?.key ?? 'air'
      let shell = 0, gold = 0
      for (let y = 0; y <= G.y + G.r + 4; y++) {
        for (let z = G.z - G.r - 4; z <= G.z + G.r + 4; z++) {
          for (let x = G.x - G.r - 4; x <= G.x + G.r + 4; x++) {
            const k = key(x, y, z)
            const r = Math.hypot(x - G.x, y - G.y, z - G.z)
            if (r > G.r - 0.5 && r <= G.r + 0.5 && k !== 'air') shell++
            if (k === 'gold_block') gold++
          }
        }
      }
      // No water column or glass sleeve: from the pool up to the south pole only the unbroken gold ring crosses.
      const stub = []
      for (let y = 0; y < G.y - G.r; y++) {
        for (let i = 0; i < 9; i++) {
          const x = G.x + (i % 3) - 1, z = G.z + Math.floor(i / 3) - 1
          if (!['air', 'gold_block'].includes(key(x, y, z))) stub.push([x, y, z, key(x, y, z)])
        }
      }
      return {
        G, shell, gold, stub, room: key(G.x, G.y, G.z), pole: key(G.x, G.y - G.r, G.z),
        under: key(G.x + 4, G.y - G.r - 2, G.z), front: key(G.x, G.y, G.z + G.r),
      }
    })
    expect(out.G.z, 'behind the back row of gates').toBeLessThan(-40)
    expect(out.shell, 'globe surface blocks').toBeGreaterThan(400)
    expect(out.room, 'solid inside, no hidden room').toBe('smooth_quartz')
    expect(out.stub, 'nothing between the pool and the south pole').toEqual([])
    expect(out.pole, 'the south pole is closed').not.toBe('air')
    expect(out.under, 'clear under the globe').toBe('air')
    expect(out.front).not.toBe('air')
    expect(out.gold, 'ring blocks').toBeGreaterThan(100)
  })

  test('the plaza centre is a low fountain with a clear walk round it', async ({ page }) => {
    const out = await page.evaluate(async () => {
      const { BLOCK_BY_ID } = await window.__src('blocks.js')
      const { FOUNTAIN: F } = await window.__src('builds/hub.js')
      const key = (x, y, z) => BLOCK_BY_ID.get(window.noa.getBlock(x, 136 + y, z))?.key ?? 'air'
      const cells = Array.from({ length: 21 * 21 }, (_, i) => [F.x + (i % 21) - 10, F.z + Math.floor(i / 21) - 10])
        .map(([x, z]) => ({ x, z, r: Math.hypot(x - F.x, z - F.z) }))
      const ring = cells.filter(c => c.r > F.r + 0.5 && c.r < F.r + 3.5)
      const basin = cells.filter(c => c.r <= F.r)
      const blocked = ring.filter(c => key(c.x, 0, c.z) !== 'air' || key(c.x, 1, c.z) !== 'air').map(c => [c.x, c.z])
      const pool = basin.filter(c => key(c.x, 0, c.z) === 'water').length
      // Only the pedestal and cup stand above y 2, so the back gates' windows stay in view from spawn.
      const tall = basin.filter(c => c.r > 1.5 && key(c.x, 2, c.z) !== 'air').length
      // No jet: the cup holds still water over its lantern and the air above it is clear.
      const above = []
      for (let y = F.cupTop + 1; y <= 16; y++) if (key(F.x, y, F.z) !== 'air') above.push([y, key(F.x, y, F.z)])
      return { F, blocked, pool, tall, above, cup: key(F.x, F.cupTop, F.z), lamp: key(F.x, F.cupTop - 1, F.z) }
    })
    expect(out.pool, 'water in the outer basin').toBeGreaterThan(40)
    expect(out.cup, 'still water in the cup').toBe('water')
    expect(out.lamp, 'a lantern under the cup').toBe('sea_lantern')
    expect(out.above, 'clear above the cup').toEqual([])
    expect(out.tall, 'nothing but the centre above y 2').toBe(0)
    expect(out.blocked, 'the ring round the rim is walkable').toEqual([])
  })

  test('at midnight the signs, windows and cornices carry block light', async ({ page }) => {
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
          window: bl.getBlockLight(x + ox, y + 4, z + oz),
          cornice: bl.getBlockLight(x + ox, y + 8, z + oz),
        }
      })
    })
    for (const r of out) {
      expect(r.sign, `${r.id} sign`).toBeGreaterThanOrEqual(12)
      expect(r.window, `${r.id} window`).toBeGreaterThanOrEqual(9)
      expect(r.cornice, `${r.id} cornice`).toBeGreaterThanOrEqual(12)
    }
  })
})
