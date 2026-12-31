import { test, expect } from './fixtures.js'
import { ID, grantOp, useGamemode, waitTicks, doubleTapFly, isFlying } from './helpers/world.js'

// Far moves wait for the floor under them (src/floorHold.js). noa only gates physics on the feet's chunk and never un-queues a chunk marked for removal, so the floor here is the top face of the chunk below (y=191).

const X = 20, Z = 20, FLOOR_Y = 191

async function setup(page, terrain) {
  await terrain.keep([X, FLOOR_Y, Z], [X, FLOOR_Y, Z])
  await grantOp(page)
  await page.evaluate(([x, y, z, id]) => window.noa.setBlock(id, x, y, z), [X, FLOOR_Y, Z, ID.stone])
  await waitTicks(page, 2)
}

async function tpOntoDoomedFloor(page, { delayMs }) {
  return page.evaluate(async ([x, y, z, delayMs, block]) => {
    const { noa, game } = window
    const w = noa.world
    const [i, j, k] = w._coordsToChunkIndexes(x, y, z)
    const real = w.setChunkData
    const mine = (id) => id.startsWith(`${i}|${j}|${k}|`)
    /* Tests boot with saving off, so reinsert the block when the chunk reloads. */
    w.setChunkData = function (id, data, ...rest) {
      if (!mine(id)) return real.call(this, id, data, ...rest)
      w.setChunkData = real
      const s = w._chunkSize
      data.set(x - i * s, y - j * s, z - k * s, block)
      if (delayMs) setTimeout(() => real.call(this, id, data, ...rest), delayMs)
      else real.call(this, id, data, ...rest)
    }
    w._chunksToRemove.add(i, j, k)
    const r = await game.authority.requestTeleport(x + 0.5, y + 1, z + 0.5)
    if (!r.ok) throw new Error(JSON.stringify(r))
    const t0 = performance.now()
    let low = Infinity
    while (performance.now() - t0 < delayMs + 1500) {
      low = Math.min(low, noa.ents.getPosition(noa.playerEntity)[1])
      await new Promise(r => setTimeout(r, 16))
    }
    w.setChunkData = real
    return { at: [...noa.ents.getPosition(noa.playerEntity)], low, holding: game.floorHold.holding }
  }, [X, FLOOR_Y, Z, delayMs, ID.stone])
}

test.describe('far moves wait for a live floor', () => {
  test('/tp onto a floor whose chunk is queued for removal: you stay on it', async ({ page, terrain }) => {
    await setup(page, terrain)
    const r = await tpOntoDoomedFloor(page, { delayMs: 0 })
    expect(r.at[1], JSON.stringify(r)).toBeCloseTo(FLOOR_Y + 1, 2)
    expect(r.low, JSON.stringify(r)).toBeGreaterThan(FLOOR_Y + 0.99)
    expect(r.holding).toBe(false)
  })

  test('/tp onto a floor whose chunk is removed and comes back late: held, then on it', async ({ page, terrain }) => {
    await setup(page, terrain)
    const r = await tpOntoDoomedFloor(page, { delayMs: 800 })
    expect(r.at[1], JSON.stringify(r)).toBeCloseTo(FLOOR_Y + 1, 2)
    expect(r.low, JSON.stringify(r)).toBeGreaterThan(FLOOR_Y + 0.99)
    expect(r.holding).toBe(false)
  })

  test('/tp into open air over live chunks falls at once', async ({ page }) => {
    await grantOp(page)
    const r = await page.evaluate(async () => {
      const { noa, game } = window
      await game.authority.requestTeleport(-20.5, 150, 11.5)
      const held = game.floorHold.holding
      await new Promise(r => setTimeout(r, 300))
      return { held, y: noa.ents.getPosition(noa.playerEntity)[1] }
    })
    expect(r.held).toBe(false)
    expect(r.y).toBeLessThan(149.5)
  })

  test('a flying player is not held, and keeps flying', async ({ page }) => {
    await useGamemode(page, 'creative')
    await doubleTapFly(page)
    expect(await isFlying(page)).toBe(true)
    const r = await page.evaluate(async () => {
      const { noa, game } = window
      await game.authority.requestTeleport(-20.5, 170, 11.5)
      const held = game.floorHold.holding
      await new Promise(r => setTimeout(r, 500))
      const b = noa.ents.getPhysics(noa.playerEntity).body
      return { held, flying: game.flight.flying, g: b.gravityMultiplier, y: noa.ents.getPosition(noa.playerEntity)[1] }
    })
    expect(r).toMatchObject({ held: false, flying: true, g: 0 })
    expect(r.y).toBeGreaterThan(169.5)
  })
})
