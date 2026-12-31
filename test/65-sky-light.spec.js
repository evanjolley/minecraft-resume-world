import { test, expect } from './fixtures.js'
import { waitTicks, teleport, look, settleOnGround, useGamemode, HEADING, SURFACE_Y, ID, worldSettled } from './helpers/world.js'
import { shot } from './helpers/shots.js'

// Sky light (docs/REPORTED.md 5b): 15 under open sky, no decay downward, one level per block sideways, and a roofed voxel is dark at noon.
// Block ids duplicated from blocks.js so a renumber breaks these tests.
const GLOWSTONE = 129
const NOON = 6000
const MIDNIGHT = 18000

const CX = -30
const CZ = 34
const FLOOR = SURFACE_Y

const sky = (page, x, y, z) =>
  page.evaluate(([a, b, c]) => window.blockLight.getSkyLight(a, b, c), [x, y, z])

const block = (page, x, y, z) =>
  page.evaluate(([a, b, c]) => window.blockLight.getBlockLight(a, b, c), [x, y, z])

const setBlock = (page, id, x, y, z) =>
  page.evaluate(([i, a, b, c]) => window.noa.setBlock(i, a, b, c), [id, x, y, z])

const drained = (page) => worldSettled(page, 20_000)

async function brightness(page) {
  const buf = await page.screenshot()
  return page.evaluate((url) => new Promise((resolve) => {
    const img = new Image()
    img.onload = () => {
      const c = document.createElement('canvas')
      c.width = img.width
      c.height = img.height
      const ctx = c.getContext('2d')
      ctx.drawImage(img, 0, 0)
      const d = ctx.getImageData(0, 0, c.width, c.height).data
      let sum = 0
      for (let i = 0; i < d.length; i += 4) sum += (d[i] + d[i + 1] + d[i + 2]) / 3
      resolve(sum / (d.length / 4) / 255)
    }
    img.src = url
  }), `data:image/png;base64,${buf.toString('base64')}`)
}

const setTime = (page, t) => page.evaluate((v) => window.game.sky.setTime(v), t)

test('open sky is 15 and solid ground is 0, at noon and at midnight alike', async ({ page }) => {
  await drained(page)
  const above = await sky(page, CX, FLOOR + 2, CZ)
  const higher = await sky(page, CX, FLOOR + 12, CZ)
  const under = await sky(page, CX, FLOOR - 6, CZ)
  console.log(`[open] sky at +2 ${above}, at +12 ${higher}, at -6 ${under}`)
  expect(above).toBe(15)
  expect(higher).toBe(15)
  expect(under).toBe(0)

  // Sky light is stored without the clock; daylight is applied in the shader and entityLight.js, so the store must not change at midnight.
  await setTime(page, MIDNIGHT)
  await waitTicks(page, 3)
  expect(await sky(page, CX, FLOOR + 2, CZ)).toBe(15)
  await setTime(page, NOON)
  await waitTicks(page, 3)
})

const SHAFT = 24

// Roofed control 20 blocks away (past the 15 sideways reach), measured before and after so a no-op engine cannot pass.
const FAR = 20

test('a deep shaft open to the sky is 15 all the way down', async ({ page, terrain }) => {
  await useGamemode(page, 'creative')
  await terrain.keep([CX - 2, FLOOR - SHAFT - 2, CZ - 2], [CX + 2, FLOOR + 2, CZ + 2])
  const roofedBefore = await sky(page, CX + FAR, FLOOR - SHAFT, CZ)

  await page.evaluate(([x, z, top, depth, air]) => {
    for (let y = top; y > top - depth; y--) window.noa.setBlock(air, x, y, z)
  }, [CX, CZ, FLOOR - 1, SHAFT, ID.air])
  await waitTicks(page, 6)
  await drained(page)

  const column = []
  for (let d = 0; d < SHAFT; d++) column.push(await sky(page, CX, FLOOR - 1 - d, CZ))
  const roofedAfter = await sky(page, CX + FAR, FLOOR - SHAFT, CZ)
  console.log(`[shaft] ${SHAFT} deep, sky by depth: ${column.join(',')}`)
  console.log(`[shaft] roofed control ${FAR} blocks east: ${roofedBefore} -> ${roofedAfter}`)

  expect(column.length).toBe(SHAFT)
  for (const v of column) expect(v).toBe(15)

  expect(roofedBefore).toBe(0)
  expect(roofedAfter).toBe(0)
})

const TUNNEL = 10

test('sky light entering a side tunnel falls off one level per block', async ({ page, terrain }) => {
  await useGamemode(page, 'creative')
  const Y = FLOOR - 12
  await terrain.keep([CX - 2, Y - 2, CZ - 2], [CX + TUNNEL + 2, FLOOR + 2, CZ + 2])
  await page.evaluate(([x, z, top, y, len, air]) => {
    for (let yy = top; yy >= y; yy--) window.noa.setBlock(air, x, yy, z)
    for (let d = 1; d <= len; d++) window.noa.setBlock(air, x + d, y, z)
  }, [CX, CZ, FLOOR - 1, Y, TUNNEL, ID.air])
  await waitTicks(page, 8)
  await drained(page)

  const run = []
  for (let d = 0; d <= TUNNEL; d++) run.push(await sky(page, CX + d, Y, CZ))
  console.log(`[tunnel] sky along the tunnel: ${run.join(',')}`)

  expect(run.length).toBe(TUNNEL + 1)
  expect(run[0]).toBe(15)
  for (let d = 1; d <= TUNNEL; d++) expect(run[d]).toBe(Math.max(0, 15 - d))
  expect(run[TUNNEL]).toBe(15 - TUNNEL)
  expect(run.some((v) => v === 0 || v < 6)).toBe(true)
})

test('a roofed voxel is dark at noon, and a block dropped on open ground darkens the column under it', async ({ page, terrain }) => {
  await useGamemode(page, 'creative')
  await terrain.keep([CX - 4, FLOOR - 4, CZ - 4], [CX + 4, FLOOR + 6, CZ + 4])
  await setTime(page, NOON)

  await waitTicks(page, 3)
  await drained(page)
  const openAtNoon = await sky(page, CX, FLOOR + 1, CZ)

  await page.evaluate(([x, z, y, stone]) => {
    for (let dx = -2; dx <= 2; dx++) {
      for (let dz = -2; dz <= 2; dz++) window.noa.setBlock(stone, x + dx, y, z + dz)
    }
  }, [CX, CZ, FLOOR + 3, ID.stone])
  await waitTicks(page, 6)
  await drained(page)

  const roofedAtNoon = await sky(page, CX, FLOOR + 1, CZ)
  console.log(`[roof] under open sky ${openAtNoon}, under a roof ${roofedAtNoon}`)
  expect(openAtNoon).toBe(15)
  // The 5x5 roof centre gets 13 sideways, so direct light must be gone.
  expect(roofedAtNoon).toBeLessThan(15)
  expect(roofedAtNoon).toBeLessThanOrEqual(13)

  const probeY = FLOOR + 2
  const before = await sky(page, CX + 3, probeY, CZ + 3)
  await setBlock(page, ID.stone, CX + 3, FLOOR + 5, CZ + 3)
  await waitTicks(page, 6)
  await drained(page)
  const after = await sky(page, CX + 3, probeY, CZ + 3)
  console.log(`[column] one block at +5 took (${CX + 3},${probeY},${CZ + 3}) from ${before} to ${after}`)
  expect(before).toBe(15)
  expect(after).toBeLessThan(15)
})

// The flat preset is four blocks of ground over void, so rooms are built on the ground, not dug.
const RX = 4
const CEIL = FLOOR + 4

async function digCave(page) {
  await page.evaluate(([x, z, floor, ceil, r, air, stone]) => {
    for (let dx = -r - 1; dx <= r + 1; dx++) {
      for (let dz = -r - 1; dz <= r + 1; dz++) {
        for (let y = floor; y <= ceil; y++) {
          const wall = dx === -r - 1 || dx === r + 1 || dz === -r - 1 || dz === r + 1
          window.noa.setBlock(wall || y === ceil ? stone : air, x + dx, y, z + dz)
        }
      }
    }
  }, [CX, CZ, FLOOR, CEIL, RX, ID.air, ID.stone])
  await waitTicks(page, 8)
  await drained(page)
}

test('a cave at noon is dark, and a glowstone in it is not', async ({ page, terrain }) => {
  await useGamemode(page, 'creative')
  await terrain.keep([CX - 8, FLOOR - 10, CZ - 8], [CX + 8, FLOOR + 6, CZ + 8])
  await setTime(page, NOON)
  await waitTicks(page, 3)

  await teleport(page, CX + 0.5, FLOOR, CZ + 0.5)
  await settleOnGround(page)
  await look(page, { heading: HEADING.northMinusZ, pitch: 0.25 })
  await waitTicks(page, 3)
  await drained(page)
  const outdoors = await brightness(page)
  await shot(page, 'sky-outdoors-noon')

  await digCave(page)
  await teleport(page, CX + 0.5, FLOOR, CZ + 0.5)
  await settleOnGround(page)
  await look(page, { heading: HEADING.northMinusZ, pitch: 0.25 })
  await waitTicks(page, 3)
  await drained(page)
  const caveDark = await brightness(page)
  const caveSky = await sky(page, CX, FLOOR, CZ)
  await shot(page, 'sky-cave-noon-dark')

  await setBlock(page, GLOWSTONE, CX + 2, FLOOR, CZ - 2)
  await waitTicks(page, 8)
  await drained(page)
  const caveLit = await brightness(page)
  const caveBlock = await block(page, CX, FLOOR, CZ)
  await shot(page, 'sky-cave-noon-glowstone')

  console.log(`[payoff] meadow at noon ${outdoors.toFixed(4)}`)
  console.log(`[payoff] cave at noon ${caveDark.toFixed(4)} (sky ${caveSky})`)
  console.log(`[payoff] same cave + glowstone ${caveLit.toFixed(4)} (block ${caveBlock})`)

  expect(caveSky).toBe(0)
  expect(caveDark).toBeLessThan(outdoors)
  expect(caveBlock).toBeGreaterThan(0)
  expect(caveLit).toBeGreaterThan(caveDark)
})

const TOWER = 20

test('the bottom of a deep shaft is as bright as the top', async ({ page, terrain }) => {
  await useGamemode(page, 'creative')
  await terrain.keep([CX - 6, FLOOR - 2, CZ - 6], [CX + 6, FLOOR + TOWER + 2, CZ + 6])
  await setTime(page, NOON)

  await page.evaluate(([x, z, floor, roof, top, r, air, stone]) => {
    for (let dx = -r - 1; dx <= r + 1; dx++) {
      for (let dz = -r - 1; dz <= r + 1; dz++) {
        for (let y = floor; y <= roof; y++) {
          const wall = dx === -r - 1 || dx === r + 1 || dz === -r - 1 || dz === r + 1
          window.noa.setBlock(wall ? stone : air, x + dx, y, z + dz)
        }
        const hole = Math.abs(dx) <= 1 && Math.abs(dz) <= 1
        if (!hole) window.noa.setBlock(stone, x + dx, roof, z + dz)
      }
    }
    for (let dx = -2; dx <= 2; dx++) {
      for (let dz = -2; dz <= 2; dz++) {
        if (Math.abs(dx) <= 1 && Math.abs(dz) <= 1) continue
        for (let y = roof; y <= top; y++) window.noa.setBlock(stone, x + dx, y, z + dz)
      }
    }
  }, [CX, CZ, FLOOR, FLOOR + 4, FLOOR + TOWER, 3, ID.air, ID.stone])
  await waitTicks(page, 10)
  await drained(page)

  const underShaft = await sky(page, CX, FLOOR, CZ)
  const atTop = await sky(page, CX, FLOOR + TOWER, CZ)
  const inCorner = await sky(page, CX + 3, FLOOR, CZ + 3)
  console.log(`[tower] ${TOWER} tall: top ${atTop}, bottom of the shaft ${underShaft}, sealed corner ${inCorner}`)

  await teleport(page, CX + 3.5, FLOOR, CZ + 3.5)
  await settleOnGround(page)
  await look(page, { heading: HEADING.northMinusZ, pitch: 0 })
  await waitTicks(page, 3)
  await shot(page, 'sky-shaft-lit-to-the-bottom')

  expect(atTop).toBe(15)
  expect(underShaft).toBe(15)
  expect(inCorner).toBeLessThan(15)
})


// Sky light is 15 everywhere outdoors, so the quad split must key on light variation, not lit bounds, or greedy meshing is undone.
test('sky light leaves greedy meshing alone outdoors', async ({ page }) => {
  // The test flattens one chunk itself: spawn's hub builds are thousands of vertices on their own.
  await useGamemode(page, 'creative')
  const CS = await page.evaluate(() => window.noa.world._chunkSize)
  const ci = [Math.floor(CX / CS), Math.floor(FLOOR / CS), Math.floor(CZ / CS)]
  await teleport(page, CX + 0.5, FLOOR + 3, CZ + 0.5)
  await page.waitForFunction(([i, j, k]) => {
    const c = window.noa.world._storage.getChunkByIndexes(i, j, k)
    return !!c && !c.isDisposed
  }, ci, { timeout: 20_000 })
  await page.evaluate(([[i, j, k], cs, floor, stone, air]) => {
    for (let x = i * cs; x < (i + 1) * cs; x++)
      for (let z = k * cs; z < (k + 1) * cs; z++)
        for (let y = j * cs; y < (j + 1) * cs; y++)
          window.noa.setBlock(y <= floor ? stone : air, x, y, z)
  }, [ci, CS, FLOOR, ID.stone, ID.air])
  await setTime(page, NOON)
  await waitTicks(page, 20)
  await drained(page)

  const { verts, meshes } = await page.evaluate(([i, j, k]) => {
    const c = window.noa.world._storage.getChunkByIndexes(i, j, k)
    let v = 0, m = 0
    for (const mesh of c?._terrainMeshes ?? []) {
      const pos = mesh.getVerticesData('position')
      if (!pos) continue
      v += pos.length / 3
      m++
    }
    return { verts: v, meshes: m }
  }, ci)
  console.log(`[budget] ${verts} vertices over ${meshes} meshes in one flat sky-lit chunk`)
  console.log(`[budget] last chunk's vertex-light pass: ${await page.evaluate(() => window.blockLight.lastMeshMs())} ms`)
  console.log(`[budget] last chunk's flood: ${await page.evaluate(() => window.blockLight.lastSeedMs())} ms`)
  expect(await sky(page, CX, FLOOR + 1, CZ), 'the floor is not under open sky').toBe(15)

  expect(meshes).toBeGreaterThan(0)
  expect(verts).toBeGreaterThan(0)
  // A shattered 32x32 top face alone is about 4,225 vertices.
  expect(verts).toBeLessThan(1500)
})
