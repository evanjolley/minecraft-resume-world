import { test, expect } from './fixtures.js'
import sharp from 'sharp'
import { teleport, look, waitFrames, waitTicks, useGamemode, HEADING, SURFACE_Y, worldSettled } from './helpers/world.js'
import { shot } from './helpers/shots.js'

// Fluid meshes must carry the noaSkyLight attribute through fluidGeometry's rebuild. Lava is the control: it emits at 15 regardless of sky.
// Block ids duplicated from blocks.js so a renumber breaks these tests.
const WATER = 636
const LAVA = 637
const GLOWSTONE = 129
const STONE = 3
const AIR = 0

const NOON = 6000

// Rigs stand on the ground: rigs at y=252 photographed black for an unrelated altitude-dependent reason. Floor height found at run time.
let Y = SURFACE_Y
const X0 = -30
const Z0 = -30
const R = 3
const GAP = 16

const CAVE = [X0, Z0]
const OPEN = [X0 + GAP, Z0]
const LAVAC = [X0, Z0 + GAP]

// Source block surface is (8 - level) / 9 = 8/9, which separates water vertices from the floor at Y + 1.
const surfaceY = () => Y + 8 / 9

async function groundLevel(page, spots) {
  return page.evaluate(([list, r]) => {
    let top = 0
    for (const [cx, cz] of list) {
      for (let dx = -r - 1; dx <= r + 1; dx++) {
        for (let dz = -r - 1; dz <= r + 1; dz++) {
          for (let y = 200; y > 60; y--) {
            if (window.noa.getBlock(cx + dx, y, cz + dz) !== 0) {
              if (y > top) top = y
              break
            }
          }
        }
      }
    }
    return top + 1
  }, [spots, R])
}

// setBlock is a silent no-op on unloaded chunks, so the player is teleported and pinned there and the build is verified by reading corners back.
async function buildRoom(page, [cx, cz], { fluid, roofed }) {
  await teleport(page, cx + 0.5, Y + 8, cz + 0.5)
  await pin(page, cx + 0.5, Y + 8, cz + 0.5)
  await page.waitForFunction(([x, z, y, r, f, roof, air, stone]) => {
    const set = (id, a, b, c) => window.noa.setBlock(id, a, b, c)
    for (let dx = -r - 2; dx <= r + 2; dx++) {
      for (let dz = -r - 2; dz <= r + 2; dz++) {
        // Clear up to +12 so leaves above the open room cannot lower its sky light.
        for (let dy = -2; dy <= 12; dy++) set(air, x + dx, y + dy, z + dz)
      }
    }
    for (let dx = -r - 1; dx <= r + 1; dx++) {
      for (let dz = -r - 1; dz <= r + 1; dz++) {
        const wall = Math.abs(dx) === r + 1 || Math.abs(dz) === r + 1
        set(stone, x + dx, y - 1, z + dz)
        const pool = !wall && Math.abs(dx) <= 1 && Math.abs(dz) <= 1
        set(pool ? f : stone, x + dx, y, z + dz)
        for (let dy = 1; dy <= 4; dy++) {
          if (wall) set(stone, x + dx, y + dy, z + dz)
        }
        if (roof) set(stone, x + dx, y + 5, z + dz)
      }
    }
    return window.noa.getBlock(x, y, z) === f &&
      window.noa.getBlock(x + r + 1, y + 2, z) === stone &&
      window.noa.getBlock(x - r - 1, y + 2, z) === stone &&
      (!roof || window.noa.getBlock(x, y + 5, z) === stone)
  }, [cx, cz, Y, R, fluid, roofed, AIR, STONE], { timeout: 30_000, polling: 100 })
}

const drained = (page) => worldSettled(page, 20_000)

// Both lanes are stored inverted (1 - level/15). withAttr is separate from n so a missing attribute cannot pass vacuously.
const poolLight = (page, [cx, cz]) => page.evaluate(([x, z, sy]) => {
  const out = { n: 0, withAttr: 0, sky: [], alpha: [], meshes: 0, mismatched: 0 }
  for (const chunk of Object.values(window.noa.world._storage.hash)) {
    if (!chunk || chunk.isDisposed || !chunk._terrainMeshes) continue
    for (const mesh of chunk._terrainMeshes) {
      const pos = mesh.getVerticesData('position')
      if (!pos) continue
      out.meshes++
      const skyBuf = mesh.getVerticesData('noaSkyLight')
      const col = mesh.getVerticesData('color')
      if (skyBuf && skyBuf.length !== pos.length / 3) out.mismatched++
      for (let v = 0; v < pos.length / 3; v++) {
        const wx = pos[v * 3] + chunk.x
        const wy = pos[v * 3 + 1] + chunk.y
        const wz = pos[v * 3 + 2] + chunk.z
        if (wx < x - 1.01 || wx > x + 2.01 || wz < z - 1.01 || wz > z + 2.01) continue
        if (Math.abs(wy - sy) > 0.05) continue
        out.n++
        if (skyBuf) { out.withAttr++; out.sky.push(skyBuf[v]) }
        if (col) out.alpha.push(col[v * 4 + 3])
      }
    }
  }
  const mean = (a) => (a.length ? a.reduce((s, q) => s + q, 0) / a.length : NaN)
  return { ...out, skyMean: mean(out.sky), alphaMean: mean(out.alpha) }
}, [cx, cz, surfaceY()])

async function patch(page, clip) {
  const png = await page.screenshot({ clip })
  const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true })
  let r = 0, g = 0, b = 0, n = 0
  for (let i = 0; i < data.length; i += info.channels) {
    r += data[i]; g += data[i + 1]; b += data[i + 2]; n++
  }
  return [r / n, g / n, b / n]
}

const luma = ([r, g, b]) => (r + g + b) / 3 / 255

const EYE_UP = 3.0
const POOL_CROP = { x: 640 - 80, y: 360 - 80, width: 160, height: 160 }

const pin = (page, x, y, z) => page.evaluate(([a, b, c]) => {
  const noa = window.noa
  if (window.__pin69) noa.off('tick', window.__pin69)
  window.__pin69 = () => {
    noa.ents.setPosition(noa.playerEntity, [a, b, c])
    const body = noa.ents.getPhysics(noa.playerEntity).body
    body.velocity[0] = body.velocity[1] = body.velocity[2] = 0
  }
  noa.on('tick', window.__pin69)
}, [x, y, z])

const unpin = (page) => page.evaluate(() => {
  if (window.__pin69) window.noa.off('tick', window.__pin69)
  window.__pin69 = null
}).catch(() => {})

async function photographPool(page, [cx, cz], name) {
  const eye = [cx + 0.5, Y + EYE_UP, cz + 0.5]
  await teleport(page, ...eye)
  await pin(page, ...eye)
  await look(page, { heading: HEADING.northMinusZ, pitch: Math.PI / 2 - 0.02 })
  await waitFrames(page, 8)
  await shot(page, name)
  return patch(page, POOL_CROP)
}

const setTime = (page, t) => page.evaluate((v) => window.game.sky.setTime(v), t)
const setBlock = (page, id, x, y, z) =>
  page.evaluate(([i, a, b, c]) => window.noa.setBlock(i, a, b, c), [id, x, y, z])

async function prepare(page, spots) {
  await useGamemode(page, 'creative')
  await setTime(page, NOON)
  const high = SURFACE_Y + 24
  await teleport(page, spots[0][0] + 0.5, high, spots[0][1] + 0.5)
  await pin(page, spots[0][0] + 0.5, high, spots[0][1] + 0.5)
  await page.waitForFunction(([list]) => list.every(([cx, cz]) => {
    for (let y = 200; y > 60; y--) if (window.noa.getBlock(cx, y, cz) !== 0) return true
    return false
  }), [spots], { timeout: 30_000, polling: 200 })
  Y = await groundLevel(page, spots)
  return Y
}

const box = ([cx, cz]) => [[cx - R - 3, Y - 2, cz - R - 3], [cx + R + 3, Y + 13, cz + R + 3]]

test.afterEach(({ page }) => unpin(page))

test('a pool in a sealed room carries the sky lane through the fluid rebuild', async ({ page, terrain }) => {
  await prepare(page, [CAVE, OPEN])
  await terrain.keep(...box(CAVE))
  await terrain.keep(...box(OPEN))

  // Sealed room built last: building a second rig after it re-floods sky light through its roof (blockLight incremental propagation artefact).
  await buildRoom(page, OPEN, { fluid: WATER, roofed: false })
  await buildRoom(page, CAVE, { fluid: WATER, roofed: true })
  await waitTicks(page, 8)
  await drained(page)

  const cave = await poolLight(page, CAVE)
  const open = await poolLight(page, OPEN)
  const caveSky = await page.evaluate(([x, z, y]) =>
    window.blockLight.getSkyLight(x, y, z), [CAVE[0], CAVE[1], Y])
  const openSky = await page.evaluate(([x, z, y]) =>
    window.blockLight.getSkyLight(x, y, z), [OPEN[0], OPEN[1], Y])

  console.log(`[voxels] sky at the sealed pool ${caveSky}, at the open pool ${openSky}`)
  console.log(`[cave]  ${cave.n} surface vertices, ${cave.withAttr} carrying noaSkyLight, mean ${cave.skyMean.toFixed(4)}`)
  console.log(`[open]  ${open.n} surface vertices, ${open.withAttr} carrying noaSkyLight, mean ${open.skyMean.toFixed(4)}`)
  console.log(`[meshes] ${cave.meshes} terrain meshes, ${cave.mismatched} with a sky attribute of the wrong length`)

  // Non-empty first, or every assertion below passes on nothing.
  expect(cave.n, 'surface vertices found over the sealed pool').toBeGreaterThan(0)
  expect(open.n, 'surface vertices found over the open pool').toBeGreaterThan(0)

  expect(caveSky).toBe(0)
  expect(openSky).toBe(15)

  expect(cave.withAttr, 'sealed-pool vertices carrying noaSkyLight').toBe(cave.n)
  expect(cave.skyMean).toBeGreaterThan(0.99)

  expect(cave.skyMean).toBeCloseTo(1 - caveSky / 15, 2)
  if (open.withAttr > 0) expect(open.skyMean).toBeCloseTo(1 - openSky / 15, 2)

  if (open.withAttr > 0) expect(open.skyMean).toBeLessThan(0.01)

  expect(cave.mismatched, 'meshes with a stale-length sky attribute').toBe(0)

})

test('block light still reaches the same pool, through the colour buffer', async ({ page, terrain }) => {
  await prepare(page, [CAVE])
  await terrain.keep(...box(CAVE))
  await buildRoom(page, CAVE, { fluid: WATER, roofed: true })
  await waitTicks(page, 8)
  await drained(page)

  const dark = await poolLight(page, CAVE)
  await setBlock(page, GLOWSTONE, CAVE[0] + 2, Y + 1, CAVE[1] + 2)
  await waitTicks(page, 8)
  await drained(page)
  const lit = await poolLight(page, CAVE)
  const level = await page.evaluate(([x, z, y]) =>
    window.blockLight.getBlockLight(x, y, z), [CAVE[0], CAVE[1], Y + 1])

  console.log(`[alpha] pool vertices ${dark.n} -> ${lit.n}`)
  console.log(`[alpha] mean vertex alpha ${dark.alphaMean.toFixed(4)} -> ${lit.alphaMean.toFixed(4)} (block light at the pool ${level})`)
  console.log(`[alpha] sky lane over the same edit ${dark.skyMean.toFixed(4)} -> ${lit.skyMean.toFixed(4)}`)

  expect(dark.n).toBeGreaterThan(0)
  expect(lit.n).toBeGreaterThan(0)
  expect(dark.alphaMean).toBeGreaterThan(0.99)
  expect(level).toBeGreaterThan(0)
  expect(lit.alphaMean).toBeLessThan(0.9)
  expect(lit.skyMean).toBeGreaterThan(0.99)
})

test('water is dark in a sealed room at noon, lit by a glowstone, and unchanged outdoors', async ({ page, terrain }) => {
  await prepare(page, [CAVE, OPEN])
  await terrain.keep(...box(CAVE))
  await terrain.keep(...box(OPEN))

  await buildRoom(page, OPEN, { fluid: WATER, roofed: false })
  await buildRoom(page, CAVE, { fluid: WATER, roofed: true })
  await waitTicks(page, 8)
  await drained(page)

  const outdoors = await photographPool(page, OPEN, 'fluid-sky-water-outdoor-noon')
  const cave = await photographPool(page, CAVE, 'fluid-sky-water-cave-noon')

  await setBlock(page, GLOWSTONE, CAVE[0] + 2, Y + 1, CAVE[1] + 2)
  await waitTicks(page, 8)
  await drained(page)
  const caveLit = await photographPool(page, CAVE, 'fluid-sky-water-cave-glowstone')

  console.log(`[water] outdoor pool at noon ${outdoors.map(Math.round)} luma ${luma(outdoors).toFixed(4)}`)
  console.log(`[water] sealed pool at noon  ${cave.map(Math.round)} luma ${luma(cave).toFixed(4)}`)
  console.log(`[water] sealed + glowstone   ${caveLit.map(Math.round)} luma ${luma(caveLit).toFixed(4)}`)

  expect(luma(cave)).toBeLessThan(luma(outdoors) / 2)
  expect(luma(caveLit)).toBeGreaterThan(luma(cave))
  for (const p of [outdoors, cave, caveLit]) expect(p[2]).toBeGreaterThan(p[0])
})

test('lava lights itself in a sealed room, which sky light has no say in', async ({ page, terrain }) => {
  await prepare(page, [LAVAC])
  await terrain.keep(...box(LAVAC))
  await buildRoom(page, LAVAC, { fluid: LAVA, roofed: true })
  await waitTicks(page, 8)
  await drained(page)

  const pool = await poolLight(page, LAVAC)
  const emitted = await page.evaluate(([x, z, y]) =>
    window.blockLight.getBlockLight(x, y, z), [LAVAC[0], LAVAC[1], Y + 1])
  const seen = await photographPool(page, LAVAC, 'fluid-sky-lava-cave-noon')

  console.log(`[lava] ${pool.n} surface vertices, ${pool.withAttr} carrying noaSkyLight, sky mean ${pool.skyMean.toFixed(4)}`)
  console.log(`[lava] block light in the air above it ${emitted}, alpha mean ${pool.alphaMean.toFixed(4)}`)
  console.log(`[lava] patch ${seen.map(Math.round)} luma ${luma(seen).toFixed(4)}`)

  expect(pool.n).toBeGreaterThan(0)
  expect(pool.withAttr).toBe(pool.n)
  expect(pool.skyMean).toBeGreaterThan(0.99)

  expect(emitted).toBeGreaterThan(10)
  expect(pool.alphaMean).toBeLessThan(0.2)
  expect(seen[0]).toBeGreaterThan(seen[2])
  expect(luma(seen)).toBeGreaterThan(0.2)
})
