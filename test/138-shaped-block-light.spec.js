import { test, expect } from './fixtures.js'
import {
  waitTicks, teleport, look, useGamemode, doubleTapFly, isFlying, ID, HEADING,
} from './helpers/world.js'

/*
 * SHAPED BLOCKS TAKE THE LIGHT OF THEIR CELL.
 *
 * Fences, signs, torches and every other non-cube block are noa thin
 * instances, and they used to take only Babylon's scene light: at midnight a
 * fence beside a torch was as black as one in a sealed cellar. Vanilla lights
 * a block model by max(block light, sky light x daylight) at its cell, the same
 * curve the terrain uses. src/instanceLight.js writes that into each instance.
 *
 * Two halves. The DATA: the light an instance is drawn with, read back from
 * its own matrix, is the cell's light. The PICTURE: the same fence, in the
 * same sealed room at midnight, is bright with a torch beside it and near
 * black without one -- which is the only thing a player can see.
 */

const PY = 200
const CX = 40
const CZ = 20
const MIDNIGHT = 18000

const blockId = (page, key) => page.evaluate((k) => window.game.ids[k], key)

/** A closed stone box, inside x/z CX-3..CX+3, y PY+1..PY+4. */
async function sealedRoom(page, terrain) {
  await terrain.keep([CX - 4, PY, CZ - 4], [CX + 4, PY + 5, CZ + 4])
  await useGamemode(page, 'creative')
  if (!await isFlying(page)) await doubleTapFly(page)
  await teleport(page, CX + 0.5, PY + 1, CZ + 2.5)
  await page.waitForFunction(([x, y, z]) => {
    const w = window.noa.world, CS = w._chunkSize
    const c = w._storage.getChunkByIndexes(Math.floor(x / CS), Math.floor(y / CS), Math.floor(z / CS))
    return !!c && !c.isDisposed
  }, [CX, PY, CZ], { timeout: 20_000 })
  await page.evaluate(([cx, cz, y, stone, air]) => {
    for (let dx = -4; dx <= 4; dx++) for (let dz = -4; dz <= 4; dz++) for (let dy = 0; dy <= 5; dy++) {
      const shell = Math.abs(dx) === 4 || Math.abs(dz) === 4 || dy === 0 || dy === 5
      window.noa.setBlock(shell ? stone : air, cx + dx, y + dy, cz + dz)
    }
  }, [CX, CZ, PY, ID.stone, ID.air])
  await waitTicks(page, 6)
}

/** Median luminance of a small crop around the screen centre, crosshair and all. */
async function centreLuma(page) {
  const buf = await page.screenshot({ clip: { x: 610, y: 300, width: 60, height: 120 } })
  return page.evaluate((url) => new Promise((resolve) => {
    const img = new Image()
    img.onload = () => {
      const c = document.createElement('canvas')
      c.width = img.width; c.height = img.height
      const g = c.getContext('2d'); g.drawImage(img, 0, 0)
      const d = g.getImageData(0, 0, c.width, c.height).data
      const l = []
      for (let i = 0; i < d.length; i += 4) l.push(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2])
      l.sort((a, b) => a - b)
      resolve(l[l.length >> 1])
    }
    img.src = url
  }), `data:image/png;base64,${buf.toString('base64')}`)
}

test('a fence and a sign beside a torch at midnight are lit; in a dark room they are dark', async ({ page, terrain }) => {
  test.slow()
  await sealedRoom(page, terrain)
  const fence = await blockId(page, 'oak_fence')
  const torch = await blockId(page, 'torch')
  const sign = await blockId(page, 'oak_sign')
  expect(fence && torch, 'block ids').toBeTruthy()

  // The fence on a stone plinth so it sits at eye level, two blocks ahead.
  const F = [CX, PY + 2, CZ - 1]
  await page.evaluate(([f, fid, stone]) => {
    window.noa.setBlock(stone, f[0], f[1] - 1, f[2])
    window.noa.setBlock(fid, f[0], f[1], f[2])
  }, [F, fence, ID.stone])
  const S = [CX - 2, PY + 1, CZ - 1]
  await page.evaluate(([s, sid]) => { window.noa.targetedBlock = null; window.noa.setBlock(sid, ...s) }, [S, sign])
  // Placement turns it to face the player, so it lands as one of the sixteen.
  expect(await page.evaluate((q) => window.game.blockKey(window.noa.getBlock(...q)), S)).toMatch(/^oak_sign/)
  await page.evaluate((t) => window.game.sky.setTime(t), MIDNIGHT)
  await waitTicks(page, 10)

  const lightAt = (p) => page.evaluate((q) => {
    window.blockLight.settle()
    return window.blockLight.instanceLightAt(...q)
  }, p)

  // DARK: a sealed room has no sky light and no block light.
  expect(await lightAt(F)).toEqual({ block: 0, sky: 0 })
  expect(await lightAt(S)).toEqual({ block: 0, sky: 0 })

  await teleport(page, CX + 0.5, PY + 1, CZ + 2.5)
  await look(page, { heading: HEADING.northMinusZ, pitch: 0 })
  await waitTicks(page, 8)
  const dark = await centreLuma(page)

  // LIT: a torch beside both. The instances take it with no remesh of their own.
  const T = [CX - 1, PY + 1, CZ - 1]
  /*
   * No target while placing: blockMeshes.js orients a scripted placement by
   * the block the player is looking at, and the fence ahead turns a torch
   * into a wall torch with nothing behind it, which breaks at once.
   */
  await page.evaluate(([t, tid]) => {
    window.noa.targetedBlock = null
    window.noa.setBlock(tid, t[0], t[1], t[2])
  }, [T, torch])
  expect(await page.evaluate((t) => window.noa.getBlock(...t), T)).toBe(torch)
  await waitTicks(page, 10)
  const fl = await lightAt(F)
  expect(fl.block, 'fence beside a torch').toBeGreaterThanOrEqual(11)
  expect((await lightAt(S)).block, 'sign beside a torch').toBe(13)
  // The torch's own post is drawn at its emission.
  expect((await lightAt(T)).block, 'the torch post').toBe(14)
  expect(fl.block).toBe(await page.evaluate((q) => window.blockLight.getBlockLight(...q), F))

  await teleport(page, CX + 0.5, PY + 1, CZ + 2.5)
  await look(page, { heading: HEADING.northMinusZ, pitch: 0 })
  await waitTicks(page, 8)
  const lit = await centreLuma(page)
  console.log(`  fence at midnight: dark room luma ${dark.toFixed(1)}, beside a torch ${lit.toFixed(1)}`)
  expect(dark, 'the fence in a dark room is dark').toBeLessThan(25)
  expect(lit, 'the fence beside a torch is lit').toBeGreaterThan(Math.max(50, dark * 3))

  // And the torch going out takes it away again.
  await page.evaluate(([t]) => window.noa.setBlock(0, t[0], t[1], t[2]), [T])
  await waitTicks(page, 10)
  expect(await lightAt(F)).toEqual({ block: 0, sky: 0 })
})

test('under open sky a shaped block follows the clock like the ground does', async ({ page, terrain }) => {
  await terrain.keep([CX - 2, PY, CZ - 2], [CX + 2, PY + 6, CZ + 2])
  await useGamemode(page, 'creative')
  if (!await isFlying(page)) await doubleTapFly(page)
  await teleport(page, CX + 0.5, PY + 2, CZ + 2.5)
  await page.waitForFunction(([x, y, z]) => {
    const w = window.noa.world, CS = w._chunkSize
    const c = w._storage.getChunkByIndexes(Math.floor(x / CS), Math.floor(y / CS), Math.floor(z / CS))
    return !!c && !c.isDisposed
  }, [CX, PY, CZ], { timeout: 20_000 })
  const fence = await blockId(page, 'oak_fence')
  await page.evaluate(([cx, cz, y, fid, stone, air]) => {
    for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) for (let dy = 0; dy <= 6; dy++)
      window.noa.setBlock(dy === 0 ? stone : air, cx + dx, y + dy, cz + dz)
    window.noa.setBlock(fid, cx, y + 1, cz)
  }, [CX, CZ, PY, fence, ID.stone, ID.air])
  await waitTicks(page, 6)
  const l = await page.evaluate((q) => { window.blockLight.settle(); return window.blockLight.instanceLightAt(...q) }, [CX, PY + 1, CZ])
  expect(l).toEqual({ block: 0, sky: 15 })
})
