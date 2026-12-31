import { test, expect } from './fixtures.js'
import {
  waitTicks, waitFrames, teleport, look, useGamemode, doubleTapFly, setBlock,
  getBlock, ID, HEADING, worldSettled } from './helpers/world.js'
import { shot } from './helpers/shots.js'

// Torches (docs/REPORTED.md 3): cutout material, pass-through collision, the 22.5 degree tilt, attachment, and radial light off a non-cube emitter.
// Block ids are duplicated so a renumbering fails loudly.
const TORCH = 655
const WALL_TORCH = { north: 656, south: 657, east: 658, west: 659 }

const PY = 200
// Near spawn: setBlock into far chunks was sometimes dropped (webkit residency race).
const CX = 40
const CZ = 20
const MIDNIGHT = 18000

// Stone floor plus a stone wall on its -x side; air elsewhere.
async function torchRoom(page, r = 5) {
  // setBlock into an unloaded chunk is a silent no-op, so fly there and wait for the chunk first.
  await useGamemode(page, 'creative')
  await doubleTapFly(page)
  await teleport(page, CX + 0.5, PY + 2, CZ + 0.5)
  await page.waitForFunction(([x, y, z]) => {
    const w = window.noa.world
    const CS = w._chunkSize
    const c = w._storage.getChunkByIndexes(
      Math.floor(x / CS), Math.floor(y / CS), Math.floor(z / CS))
    return !!c && !c.isDisposed
  }, [CX, PY, CZ], { timeout: 20_000 })

  await page.evaluate(([cx, cz, y, rr, stone, air]) => {
    for (let dx = -rr; dx <= rr; dx++) {
      for (let dz = -rr; dz <= rr; dz++) {
        window.noa.setBlock(stone, cx + dx, y, cz + dz)
        for (let dy = 1; dy <= 5; dy++) window.noa.setBlock(air, cx + dx, y + dy, cz + dz)
      }
    }
    for (let dz = -rr; dz <= rr; dz++) {
      for (let dy = 1; dy <= 2; dy++) window.noa.setBlock(stone, cx - rr, y + dy, cz + dz)
    }
  }, [CX, CZ, PY, r, ID.stone, ID.air])
  await waitTicks(page, 4)
}

const drained = (page) => worldSettled(page, 15_000)

// Tilt from normals: extreme vertices of a turned box give its diagonal, not its axis.
const tiltDegrees = (page, id) => page.evaluate((blockId) => {
  // Through noa's id -> mesh table so this measures what the engine draws for that id.
  const mesh = window.noa.registry._blockMeshLookup[blockId]
  if (!mesh) return null
  const n = mesh.getVerticesData('normal')
  if (!n || n.length === 0) return null
  let best = null
  for (let i = 0; i < n.length; i += 3) {
    if (!best || n[i + 1] > best[1]) best = [n[i], n[i + 1], n[i + 2]]
  }
  const horizontal = Math.hypot(best[0], best[2])
  return {
    degrees: +((Math.atan2(horizontal, best[1]) * 180) / Math.PI).toFixed(2),
    lean: [Math.round(best[0] / (horizontal || 1)), 0, Math.round(best[2] / (horizontal || 1))],
  }
}, id)

test('a wall torch leans 22.5 degrees, away from its wall, on all four facings', async ({ page, terrain }) => {
  await terrain.keep([CX - 6, PY - 1, CZ - 6], [CX + 6, PY + 6, CZ + 6])
  await torchRoom(page)
  await page.evaluate(([cx, cz, y, ids]) => {
    window.noa.setBlock(ids.north, cx + 1, y + 1, cz + 1)
    window.noa.setBlock(ids.south, cx + 2, y + 1, cz + 1)
    window.noa.setBlock(ids.east, cx + 3, y + 1, cz + 1)
    window.noa.setBlock(ids.west, cx + 4, y + 1, cz + 1)
  }, [CX, CZ, PY, WALL_TORCH])
  await waitTicks(page, 6)
  await drained(page)

  // facing is the direction the torch points. East is -x here (FACINGS note in src/blockMeshes.js).
  const want = {
    wall_torch_north: [0, 0, -1],
    wall_torch_south: [0, 0, 1],
    wall_torch_east: [-1, 0, 0],
    wall_torch_west: [1, 0, 0],
  }

  const measured = {}
  for (const key of Object.keys(want)) {
    measured[key] = await tiltDegrees(page, WALL_TORCH[key.replace('wall_torch_', '')])
  }
  console.log('[tilt]', JSON.stringify(measured))

  // Non-empty first, or every assertion below passes vacuously.
  expect(Object.values(measured).filter(Boolean)).toHaveLength(4)

  for (const [key, lean] of Object.entries(want)) {
    // 22.5 is vanilla (block/template_torch_wall.json); tolerance is float noise.
    expect(measured[key].degrees).toBeCloseTo(22.5, 1)
    expect(measured[key].lean).toEqual(lean)
  }
})

test('the face you click picks the torch, not the way you are looking', async ({ page, terrain }) => {
  await terrain.keep([CX - 6, PY - 1, CZ - 6], [CX + 6, PY + 6, CZ + 6])
  await torchRoom(page)

  // Via noa.targetedBlock, as installPlacementOrientation reads it. Heading points the wrong way on purpose: torches use the clicked face, stairs use the look direction.
  const placed = await page.evaluate(([cx, cz, y, torch, stone]) => {
    const noa = window.noa
    const out = {}
    const at = [cx, y + 1, cz]
    // Surround the cell, since an unsupported torch pops straight back off.
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      noa.setBlock(stone, at[0] + dx, at[1], at[2] + dz)
    }
    noa.camera.heading = 0
    // noa's normal points from the clicked block toward the empty cell.
    const cases = {
      floor: [[at[0], at[1] - 1, at[2]], [0, 1, 0]],
      wallAtMinusX: [[at[0] - 1, at[1], at[2]], [1, 0, 0]],
      wallAtPlusX: [[at[0] + 1, at[1], at[2]], [-1, 0, 0]],
      wallAtMinusZ: [[at[0], at[1], at[2] - 1], [0, 0, 1]],
      wallAtPlusZ: [[at[0], at[1], at[2] + 1], [0, 0, -1]],
    }
    for (const [name, [position, normal]] of Object.entries(cases)) {
      noa.targetedBlock = { position, normal, adjacent: at }
      noa._pickResult.position[1] = at[1] + 0.5
      noa.setBlock(torch, at[0], at[1], at[2])
      out[name] = noa.getBlock(at[0], at[1], at[2])
      noa.setBlock(0, at[0], at[1], at[2])
    }
    noa.targetedBlock = null
    return out
  }, [CX, CZ, PY, TORCH, ID.stone])

  console.log('[place]', JSON.stringify(placed))

  expect(placed.floor).toBe(TORCH)
  // East is -x here, so the x cases are mirrored from the wiki.
  expect(placed.wallAtMinusX).toBe(WALL_TORCH.west)
  expect(placed.wallAtPlusX).toBe(WALL_TORCH.east)
  expect(placed.wallAtMinusZ).toBe(WALL_TORCH.south)
  expect(placed.wallAtPlusZ).toBe(WALL_TORCH.north)
})

test('a torch does not stop you, and a slab in the same place does', async ({ page, terrain }) => {
  await terrain.keep([CX - 6, PY - 1, CZ - 6], [CX + 6, PY + 6, CZ + 6])
  await torchRoom(page)
  await useGamemode(page, 'survival')

  // Control walk into an oak slab top (357): rise over the 0.6 step height, same non-cube path, so the only difference is the pass-through opt-out.
  const OAK_SLAB_TOP = 357

  const walkThrough = async (id) => {
    await page.evaluate(([cx, cz, y, blockId, air]) => {
      window.noa.setBlock(air, cx, y + 1, cz)
      window.noa.setBlock(blockId, cx, y + 1, cz)
    }, [CX, CZ, PY, id, ID.air])
    await waitTicks(page, 3)
    await teleport(page, CX + 0.5, PY + 1, CZ + 2.5)
    await look(page, { heading: HEADING.northMinusZ, pitch: 0 })
    await waitTicks(page, 3)
    await page.keyboard.down('KeyW')
    await waitTicks(page, 22)
    await page.keyboard.up('KeyW')
    await waitTicks(page, 3)
    return page.evaluate(() =>
      window.noa.ents.getPositionData(window.noa.playerEntity).position[2])
  }

  const throughTorch = await walkThrough(TORCH)
  const throughSlab = await walkThrough(OAK_SLAB_TOP)
  console.log(`[collision] z after walking at a torch: ${throughTorch.toFixed(3)}`)
  console.log(`[collision] z after walking at a slab:  ${throughSlab.toFixed(3)}`)

  expect(throughTorch).toBeLessThan(CZ - 0.2)
  // Without the control, a player who never moved would pass.
  expect(throughSlab).toBeGreaterThan(CZ + 0.5)
})

const torchDrops = (page) => page.evaluate((id) =>
  window.game.drops.list.filter((d) => d.id === id).length, TORCH)

test('mine the wall and the wall torch pops as an item', async ({ page, terrain }) => {
  await terrain.keep([CX - 6, PY - 1, CZ - 6], [CX + 6, PY + 6, CZ + 6])
  await torchRoom(page)
  await useGamemode(page, 'survival')
  await teleport(page, CX + 2.5, PY + 1, CZ + 1.5)

  // A torch on the wall's +x face points west (+x here).
  const WALL_X = CX - 5
  await setBlock(page, WALL_TORCH.west, WALL_X + 1, PY + 1, CZ)
  await waitTicks(page, 4)
  expect(await getBlock(page, WALL_X + 1, PY + 1, CZ)).toBe(WALL_TORCH.west)

  const before = await torchDrops(page)
  await page.evaluate(([x, y, z]) => window.game.authority.requestBlockChange(
    { id: 0, position: [x, y, z], cause: 'break' }), [WALL_X, PY + 1, CZ])
  await waitTicks(page, 6)

  const after = await torchDrops(page)
  console.log(`[attach] torch items on the floor: before ${before}, after ${after}`)
  await page.evaluate(() => window.game.sky.setTime(6000))
  await look(page, { heading: HEADING.eastMinusX, pitch: 0.45 })
  await waitFrames(page, 6)
  await shot(page, 'torch-popped')

  expect(await getBlock(page, WALL_X + 1, PY + 1, CZ)).toBe(ID.air)
  // Count TORCH items only; the wall itself drops cobblestone.
  expect(before).toBe(0)
  expect(after).toBe(1)
})

test('a floor torch pops when the block under it goes', async ({ page, terrain }) => {
  await terrain.keep([CX - 6, PY - 1, CZ - 6], [CX + 6, PY + 6, CZ + 6])
  await torchRoom(page)
  await useGamemode(page, 'survival')
  await teleport(page, CX + 2.5, PY + 1, CZ + 2.5)

  await setBlock(page, TORCH, CX, PY + 1, CZ)
  await waitTicks(page, 4)
  expect(await getBlock(page, CX, PY + 1, CZ)).toBe(TORCH)

  await page.evaluate(([x, y, z]) => window.game.authority.requestBlockChange(
    { id: 0, position: [x, y, z], cause: 'break' }), [CX, PY, CZ])
  await waitTicks(page, 6)
  expect(await getBlock(page, CX, PY + 1, CZ)).toBe(ID.air)
})

// Lifted from 58-glowstone-radial.spec.js so the number is comparable.
const topQuads = (page) => page.evaluate(([cx, cz, r, py]) => {
  const world = window.noa.world
  const CS = world._chunkSize
  const cdiv = (v) => Math.floor(v / CS)
  const out = []
  for (let ci = cdiv(cx - r) - 1; ci <= cdiv(cx + r) + 1; ci++) {
    for (let cj = cdiv(py - 2); cj <= cdiv(py + 8); cj++) {
      for (let ck = cdiv(cz - r) - 1; ck <= cdiv(cz + r) + 1; ck++) {
        const chunk = world._storage.getChunkByIndexes(ci, cj, ck)
        if (!chunk || chunk.isDisposed || !chunk._terrainMeshes) continue
        for (const mesh of chunk._terrainMeshes) {
          const pos = mesh.getVerticesData('position')
          const norm = mesh.getVerticesData('normal')
          const col = mesh.getVerticesData('color')
          if (!pos || !norm || !col) continue
          for (let f = 0; f * 4 < pos.length / 3; f++) {
            const v = f * 4
            if (norm[v * 3 + 1] < 0.5) continue
            const corner = [0, 1, 2].map((a) => pos[v * 3 + a])
            const wv = [0, 1, 2].map((a) => pos[(v + 1) * 3 + a] - corner[a])
            const hv = [0, 1, 2].map((a) => pos[(v + 3) * 3 + a] - corner[a])
            const x = chunk.x + corner[0]
            const y = chunk.y + corner[1]
            const z = chunk.z + corner[2]
            if (y !== py + 1) continue
            if (x < cx - r - 1 || x > cx + r + 2) continue
            if (z < cz - r - 1 || z > cz + r + 2) continue
            out.push({
              x: x - cx,
              z: z - cz,
              w: Math.abs(wv[0]) + Math.abs(wv[1]) + Math.abs(wv[2]),
              h: Math.abs(hv[0]) + Math.abs(hv[1]) + Math.abs(hv[2]),
              light: [0, 1, 2, 3].map((q) => +((1 - col[(v + q) * 4 + 3]) * 15).toFixed(1)),
            })
          }
        }
      }
    }
  }
  return out
}, [CX, CZ, 5, PY])

test('a torch lights the floor around it, and the falloff is split per block', async ({ page, terrain }) => {
  await terrain.keep([CX - 6, PY - 1, CZ - 6], [CX + 6, PY + 6, CZ + 6])
  await torchRoom(page)
  await page.evaluate((t) => window.game.sky.setTime(t), MIDNIGHT)
  await setBlock(page, TORCH, CX, PY + 1, CZ)
  await waitTicks(page, 8)
  await drained(page)
  await waitTicks(page, 3)

  const quads = await topQuads(page)
  const lit = quads.filter((q) => q.light.some((l) => l > 0.05))
  const litSpan = lit.reduce((m, q) => Math.max(m, q.w, q.h), 0)
  console.log(`[light] up-facing quads: ${quads.length}, lit: ${lit.length}, widest lit quad: ${litSpan}`)
  console.log(`[light] brightest corner seen: ${Math.max(...quads.flatMap((q) => q.light))}`)

  expect(quads.length).toBeGreaterThan(0)
  expect(lit.length).toBeGreaterThan(20)
  // 0530c18 splits lit quads to one block; it keys on the light field, so a non-cube emitter must inherit it.
  expect(litSpan).toBe(1)
})

async function meanColour(page, clip) {
  const buf = await page.screenshot({ clip })
  return page.evaluate((url) => new Promise((resolve) => {
    const img = new Image()
    img.onload = () => {
      const c = document.createElement('canvas')
      c.width = img.width
      c.height = img.height
      const ctx = c.getContext('2d')
      ctx.drawImage(img, 0, 0)
      const d = ctx.getImageData(0, 0, c.width, c.height).data
      let r = 0, g = 0, b = 0
      for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2] }
      const n = d.length / 4
      resolve([r / n, g / n, b / n].map((v) => +v.toFixed(1)))
    }
    img.src = url
  }), `data:image/png;base64,${buf.toString('base64')}`)
}

test('the cutout material is on the torch and on nothing else', async ({ page }) => {
  // The 2x2 post samples only painted texels, so opaque and cutout look the same. Assert the flag instead: torch has cutout, the slab and stair variants sharing the cache do not.
  const flags = await page.evaluate(([torch, slab]) => {
    const look = (id) => {
      const mesh = window.noa.registry._blockMeshLookup[id]
      if (!mesh || !mesh.material) return null
      return {
        hasAlpha: !!mesh.material.diffuseTexture?.hasAlpha,
        backFaceCulling: mesh.material.backFaceCulling,
        material: mesh.material.name,
      }
    }
    return { torch: look(torch), slab: look(slab) }
  }, [TORCH, 356])

  console.log('[cutout]', JSON.stringify(flags))

  expect(flags.torch).not.toBeNull()
  expect(flags.slab).not.toBeNull()

  expect(flags.torch.hasAlpha).toBe(true)
  expect(flags.torch.backFaceCulling).toBe(false)
  expect(flags.slab.hasAlpha).toBe(false)
  expect(flags.slab.backFaceCulling).toBe(true)
  expect(flags.torch.material).not.toBe(flags.slab.material)
})

test('five torches in a dark room, photographed', async ({ page, terrain }) => {
  await terrain.keep([CX - 6, PY - 1, CZ - 6], [CX + 6, PY + 6, CZ + 6])
  await torchRoom(page)
  await useGamemode(page, 'creative')
  await doubleTapFly(page)

  // Closed room, a torch on each wall and the floor; a wall torch without a wall does not survive placement.
  const R = 5
  await page.evaluate(([cx, cz, y, r, stone, floorTorch, ids]) => {
    const noa = window.noa
    for (let dx = -r; dx <= r; dx++) {
      for (let dz = -r; dz <= r; dz++) {
        for (let dy = 1; dy <= 4; dy++) {
          const edge = dx === -r || dx === r || dz === -r || dz === r
          noa.setBlock(edge || dy === 4 ? stone : 0, cx + dx, y + dy, cz + dz)
        }
      }
    }
    noa.setBlock(floorTorch, cx, y + 1, cz)
    noa.setBlock(ids.west, cx - r + 1, y + 2, cz)
    noa.setBlock(ids.east, cx + r - 1, y + 2, cz)
    noa.setBlock(ids.south, cx, y + 2, cz - r + 1)
    noa.setBlock(ids.north, cx, y + 2, cz + r - 1)
  }, [CX, CZ, PY, R, ID.stone, TORCH, WALL_TORCH])
  await waitTicks(page, 8)
  await drained(page)

  const standing = await page.evaluate(([cx, cz, y, r]) => [
    window.noa.getBlock(cx, y + 1, cz),
    window.noa.getBlock(cx - r + 1, y + 2, cz),
    window.noa.getBlock(cx + r - 1, y + 2, cz),
    window.noa.getBlock(cx, y + 2, cz - r + 1),
    window.noa.getBlock(cx, y + 2, cz + r - 1),
  ], [CX, CZ, PY, R])
  console.log(`[room] the five ids standing: ${standing.join(', ')}`)
  expect(standing).toEqual([
    TORCH, WALL_TORCH.west, WALL_TORCH.east, WALL_TORCH.south, WALL_TORCH.north,
  ])

  // Directional light follows setTime over several frames; poll the light itself, a fixed wait flaked.
  await page.evaluate((t) => window.game.sky.setTime(t), MIDNIGHT)
  await page.waitForFunction(() => {
    const light = window.noa.rendering.getScene().lights
      .find((l) => l.intensity !== undefined)
    return light && light.intensity < 0.25
  }, null, { timeout: 15_000 })
  await teleport(page, CX + 0.5, PY + 2, CZ + 3.2)
  await look(page, { heading: HEADING.northMinusZ, pitch: 0.1 })
  await waitFrames(page, 8)
  await shot(page, 'torch-cave-floor')

  // One shot per wall, square-on, so the lean is not foreshortened.
  const views = [
    ['west', HEADING.eastMinusX, [CX + 2.5, CZ + 0.5]],
    ['east', HEADING.westPlusX, [CX - 2.5, CZ + 0.5]],
    ['south', HEADING.northMinusZ, [CX + 0.5, CZ + 2.5]],
    ['north', HEADING.southPlusZ, [CX + 0.5, CZ - 2.5]],
  ]
  for (const [name, heading, [px, pz]] of views) {
    await teleport(page, px, PY + 1.6, pz)
    await look(page, { heading, pitch: -0.05 })
    await waitFrames(page, 8)
    await shot(page, `torch-wall-${name}`)
  }

  // Crop aimed at the floor torch, sampled with and without it. Aiming at the wall measured only the wall.
  await teleport(page, CX + 0.5, PY + 2, CZ + 2)
  await look(page, { heading: HEADING.northMinusZ, pitch: 0.6 })
  await waitFrames(page, 6)
  const { width, height } = page.viewportSize()
  const clip = { x: width / 2 - 60, y: height / 2 - 40, width: 120, height: 120 }
  const withTorch = await meanColour(page, clip)
  await setBlock(page, ID.air, CX, PY + 1, CZ)
  await waitTicks(page, 6)
  await drained(page)
  await waitFrames(page, 6)
  const without = await meanColour(page, clip)

  console.log(`[drawn] crop with torch ${withTorch.join('/')}, without ${without.join('/')}`)
  const mean = (c) => (c[0] + c[1] + c[2]) / 3
  expect(mean(withTorch) + mean(without)).toBeGreaterThan(1)
  expect(mean(withTorch)).toBeGreaterThan(mean(without) + 5)
})
