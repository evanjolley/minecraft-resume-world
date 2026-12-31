import { test, expect } from './fixtures.js'
import { waitTicks, teleport, look, settleOnGround, HEADING, SURFACE_Y, ID, measureFps } from './helpers/world.js'
import { shot } from './helpers/shots.js'

// Block light: does glowstone light anything but itself (docs/REPORTED.md 5).
const GLOWSTONE = 129
const MIDNIGHT = 18000
const NOON = 6000

const CX = 20
const CZ = 20
const FLOOR = SURFACE_Y
/** Inside radius. A 7x7 floor leaves room for a full 15-level falloff to die. */
const R = 3
const CEIL = FLOOR + 4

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

const lightAt = (page, x, y, z) =>
  page.evaluate(([a, b, c]) => window.blockLight.getBlockLight(a, b, c), [x, y, z])

const setBlock = (page, id, x, y, z) =>
  page.evaluate(([i, a, b, c]) => window.noa.setBlock(i, a, b, c), [id, x, y, z])

async function buildRoom(page) {
  await page.evaluate(([cx, cz, floor, ceil, r, stone, air]) => {
    for (let dx = -r - 1; dx <= r + 1; dx++) {
      for (let dz = -r - 1; dz <= r + 1; dz++) {
        for (let y = floor; y <= ceil; y++) {
          const wall = dx === -r - 1 || dx === r + 1 || dz === -r - 1 || dz === r + 1
          const cap = y === floor || y === ceil
          window.noa.setBlock(wall || cap ? stone : air, cx + dx, y, cz + dz)
        }
      }
    }
  }, [CX, CZ, FLOOR, CEIL, R, ID.stone, ID.air])
  await waitTicks(page, 4)
}

async function standInside(page) {
  await teleport(page, CX + 0.5, FLOOR + 1, CZ + 0.5)
  await settleOnGround(page)
  await look(page, { heading: HEADING.northMinusZ, pitch: 0.35 })
  await waitTicks(page, 3)
}

test('a glowstone floods light that falls off one level per block', async ({ page, terrain }) => {
  await terrain.keep([CX - 6, FLOOR, CZ - 6], [CX + 6, CEIL, CZ + 6])
  await buildRoom(page)
  await page.evaluate(([cx, cz, y, air]) => {
    for (let dx = 0; dx <= 20; dx++) window.noa.setBlock(air, cx + dx, y, cz)
  }, [CX, CZ, FLOOR + 1, ID.air])
  await waitTicks(page, 2)

  await setBlock(page, GLOWSTONE, CX, FLOOR + 1, CZ)
  await waitTicks(page, 2)

  // The emitter's own voxel is its full level; each step out is one less.
  expect(await lightAt(page, CX, FLOOR + 1, CZ)).toBe(15)
  expect(await lightAt(page, CX + 1, FLOOR + 1, CZ)).toBe(14)
  expect(await lightAt(page, CX + 5, FLOOR + 1, CZ)).toBe(10)
  expect(await lightAt(page, CX + 14, FLOOR + 1, CZ)).toBe(1)
  // 15 blocks out is where vanilla's nibble runs out, and it must be dark.
  expect(await lightAt(page, CX + 15, FLOOR + 1, CZ)).toBe(0)
  expect(await lightAt(page, CX + 16, FLOOR + 1, CZ)).toBe(0)
})

test('taking the glowstone away takes its light with it', async ({ page, terrain }) => {
  await terrain.keep([CX - 6, FLOOR, CZ - 6], [CX + 6, CEIL, CZ + 6])
  await buildRoom(page)
  await setBlock(page, GLOWSTONE, CX, FLOOR + 1, CZ)
  await waitTicks(page, 2)
  expect(await lightAt(page, CX + 2, FLOOR + 1, CZ)).toBe(13)

  await setBlock(page, ID.air, CX, FLOOR + 1, CZ)
  await waitTicks(page, 2)
  // Propagation only raises values, so removal needs its own BFS.
  expect(await lightAt(page, CX, FLOOR + 1, CZ)).toBe(0)
  expect(await lightAt(page, CX + 2, FLOOR + 1, CZ)).toBe(0)
})

test('a wall stops light, and knocking a hole in it lets light through', async ({ page, terrain }) => {
  await terrain.keep([CX - 6, FLOOR, CZ - 6], [CX + 6, CEIL, CZ + 6])
  await buildRoom(page)
  await setBlock(page, GLOWSTONE, CX, FLOOR + 1, CZ)
  await waitTicks(page, 2)

  const outside = [CX + R + 2, FLOOR + 1, CZ]
  expect(await lightAt(page, ...outside)).toBe(0)

  await setBlock(page, ID.air, CX + R + 1, FLOOR + 1, CZ)
  await waitTicks(page, 2)
  // 4 blocks through the doorway: 15 - 5 = 10.
  expect(await lightAt(page, ...outside)).toBe(10)

  await setBlock(page, ID.stone, CX + R + 1, FLOOR + 1, CZ)
  await waitTicks(page, 2)
  expect(await lightAt(page, ...outside)).toBe(0)
})

test('two glowstones do not add up, they take the max', async ({ page, terrain }) => {
  await terrain.keep([CX - 6, FLOOR, CZ - 6], [CX + 6, CEIL, CZ + 6])
  await buildRoom(page)
  await setBlock(page, GLOWSTONE, CX - 2, FLOOR + 1, CZ)
  await setBlock(page, GLOWSTONE, CX + 2, FLOOR + 1, CZ)
  await waitTicks(page, 2)
  // Midpoint is 2 from each. Vanilla is a max, not a sum: 13, never 26 or 15.
  expect(await lightAt(page, CX, FLOOR + 1, CZ)).toBe(13)

  // The reseed branch of the removal BFS.
  await setBlock(page, ID.air, CX - 2, FLOOR + 1, CZ)
  await waitTicks(page, 2)
  expect(await lightAt(page, CX, FLOOR + 1, CZ)).toBe(13)
  expect(await lightAt(page, CX - 2, FLOOR + 1, CZ)).toBe(11)
})

test('a glowstone in a dark room brightens the room', async ({ page, terrain }) => {
  await terrain.keep([CX - 6, FLOOR, CZ - 6], [CX + 6, CEIL, CZ + 6])
  await buildRoom(page)
  await page.evaluate((t) => window.game.sky.setTime(t), MIDNIGHT)
  await standInside(page)

  const dark = await brightness(page)
  await shot(page, 'block-light-room-dark')

  await setBlock(page, GLOWSTONE, CX, FLOOR + 1, CZ - 2)
  await waitTicks(page, 4)
  const lit = await brightness(page)
  await shot(page, 'block-light-room-glowstone')

  // Unlit and lit rooms are far apart, so this is not a tuned threshold.
  expect(lit).toBeGreaterThan(dark * 1.5)
})

// Roofed room: sky light must not leak in at noon.
test('the same room at noon is dark too, because it has a roof', async ({ page, terrain }) => {
  await terrain.keep([CX - 6, FLOOR, CZ - 6], [CX + 6, CEIL, CZ + 6])
  await buildRoom(page)
  await page.evaluate((t) => window.game.sky.setTime(t), NOON)
  await standInside(page)
  const noon = await brightness(page)
  await shot(page, 'block-light-room-noon-dark')

  await page.evaluate((t) => window.game.sky.setTime(t), MIDNIGHT)
  await waitTicks(page, 3)
  const night = await brightness(page)
  console.log(`[roof] sealed room at noon ${noon.toFixed(4)}, at midnight ${night.toFixed(4)}`)

  // Noon and night readings must match; a black screen alone would satisfy noon is dark.
  expect(noon).toBeLessThan(night * 1.3)
  expect(noon).toBeGreaterThan(night * 0.7)

  await page.evaluate((t) => window.game.sky.setTime(t), NOON)
  await teleport(page, CX + 10.5, FLOOR + 1, CZ + 10.5)
  await settleOnGround(page)
  await look(page, { heading: HEADING.northMinusZ, pitch: 0.35 })
  await waitTicks(page, 3)
  const outside = await brightness(page)
  console.log(`[roof] outdoors at the same noon ${outside.toFixed(4)}`)
  expect(outside).toBeGreaterThan(noon * 3)
})

test('an edit next to many emitters stays under a frame', async ({ page, terrain }) => {
  await terrain.keep([CX - 6, FLOOR, CZ - 6], [CX + 6, CEIL, CZ + 6])
  await buildRoom(page)
  await standInside(page)

  const before = await measureFps(page, 1500)

  // Eight emitters: the worst case docs/lighting.md flagged.
  await page.evaluate(([cx, cz, y, glow]) => {
    for (const [dx, dz] of [[-2, -2], [2, -2], [-2, 2], [2, 2], [0, -3], [0, 3], [-3, 0], [3, 0]]) {
      window.noa.setBlock(glow, cx + dx, y, cz + dz)
    }
  }, [CX, CZ, FLOOR + 1, GLOWSTONE])
  await waitTicks(page, 4)

  const edits = await page.evaluate(([cx, cz, y, stone, air]) => {
    const times = []
    for (let n = 0; n < 12; n++) {
      window.noa.setBlock(n % 2 ? stone : air, cx + 1, y, cz + 1)
      times.push(window.blockLight.lastEditMs())
    }
    times.sort((a, b) => a - b)
    return { median: times[times.length >> 1], worst: times[times.length - 1] }
  }, [CX, CZ, FLOOR + 1, ID.stone, ID.air])

  const after = await measureFps(page, 1500)
  console.log(`block light: fps ${before.toFixed(1)} -> ${after.toFixed(1)}, `
    + `edit median ${edits.median.toFixed(2)}ms worst ${edits.worst.toFixed(2)}ms, `
    + `mesh pass ${(await page.evaluate(() => window.blockLight.lastMeshMs())).toFixed(2)}ms`)

  // 16ms is one frame at 60Hz. Propagation runs synchronously inside setBlock,
  // so anything above this is a visible hitch every time a torch is placed.
  expect(edits.worst).toBeLessThan(16)
  // Shader work is one max(); the vertex pass only runs on remesh.
  expect(after).toBeGreaterThan(before * 0.75)
})
