import { test, expect } from './fixtures.js'
import { waitTicks, teleport, look, waitFrames, useGamemode, doubleTapFly, ID, HEADING, SURFACE_Y, worldSettled } from './helpers/world.js'
import { shot } from './helpers/shots.js'

// Glowstone falloff must be round: lit quads are split to one block so vertex light is not interpolated across a greedy-merged span (docs/REPORTED.md 5a). The chequered pad is the control.
const GLOWSTONE = 129

const PY = 200
const CX = 60
const CZ = 0
const R = 12
const MIDNIGHT = 18000

const CAM_UP = 13

// setBlock into an unloaded chunk is dropped silently, so wait for every pad chunk to exist.
async function padReady(page) {
  await teleport(page, CX + 0.5, SURFACE_Y + 2, CZ + 0.5)
  await page.waitForFunction(([cx, cz, r, y0, y1]) => {
    const w = window.noa.world
    const CS = w._chunkSize
    const c = (v) => Math.floor(v / CS)
    for (let i = c(cx - r - 1); i <= c(cx + r + 1); i++) {
      for (let j = c(y0); j <= c(y1); j++) {
        for (let k = c(cz - r - 1); k <= c(cz + r + 1); k++) {
          if (!w._storage.getChunkByIndexes(i, j, k)) return false
        }
      }
    }
    return true
  }, [CX, CZ, R, PY - 1, PY + 8], { timeout: 30_000 })
  await worldSettled(page)
}

async function flatPad(page) {
  await padReady(page)
  await page.evaluate(([cx, cz, y, r, stone, air]) => {
    for (let dx = -r; dx <= r; dx++) {
      for (let dz = -r; dz <= r; dz++) {
        window.noa.setBlock(stone, cx + dx, y, cz + dz)
        for (let dy = 1; dy <= 6; dy++) window.noa.setBlock(air, cx + dx, y + dy, cz + dz)
      }
    }
  }, [CX, CZ, PY, R, ID.stone, ID.air])
  await waitTicks(page, 4)
}

async function chequerPad(page) {
  await padReady(page)
  await page.evaluate(([cx, cz, y, r, stone, air]) => {
    for (let dx = -r; dx <= r; dx++) {
      for (let dz = -r; dz <= r; dz++) {
        window.noa.setBlock(stone, cx + dx, y, cz + dz)
        const raised = ((dx + dz) & 1) === 0
        window.noa.setBlock(raised ? stone : air, cx + dx, y + 1, cz + dz)
        for (let dy = 2; dy <= 6; dy++) window.noa.setBlock(air, cx + dx, y + dy, cz + dz)
      }
    }
  }, [CX, CZ, PY, R, ID.stone, ID.air])
  await waitTicks(page, 4)
}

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
            if (y !== py + 1 && y !== py + 2) continue
            if (x < cx - r - 1 || x > cx + r + 2) continue
            if (z < cz - r - 1 || z > cz + r + 2) continue
            const light = [0, 1, 2, 3].map((q) => +((1 - col[(v + q) * 4 + 3]) * 15).toFixed(1))
            out.push({
              x: x - cx,
              z: z - cz,
              y: y - py,
              w: Math.abs(wv[0]) + Math.abs(wv[1]) + Math.abs(wv[2]),
              h: Math.abs(hv[0]) + Math.abs(hv[1]) + Math.abs(hv[2]),
              // For an UP face noa's width runs along +z and height along +x (addPositionValues); signed vectors avoid caring.
              ux: wv[0], uz: wv[2], vx: hv[0], vz: hv[2],
              light,
            })
          }
        }
      }
    }
  }
  return out
}, [CX, CZ, R, PY])

const drained = (page) => worldSettled(page, 15_000)

async function settledQuads(page) {
  await drained(page)
  await waitTicks(page, 3)
  return topQuads(page)
}

const maxSpan = (quads) => quads.reduce((m, q) => Math.max(m, q.w, q.h), 0)

const litSpan = (quads) => quads.reduce(
  (m, q) => (q.light.some((l) => l > 0.05) ? Math.max(m, q.w, q.h) : m), 0)

const report = (tag, quads) => {
  const lit = quads.filter((q) => q.light.some((l) => l > 0.05))
  console.log(`[${tag}] up-facing quads over the 25x25 pad: ${quads.length}, of which lit: ${lit.length}`)
  console.log(`[${tag}] widest quad: ${maxSpan(quads)} blocks; widest LIT quad: ${litSpan(quads)} blocks`)
  for (const q of lit.slice(0, 10)) {
    console.log(`[${tag}]   quad at (${q.x},${q.z}) y+${q.y} ${q.w}x${q.h} corners ${q.light.join('/')}`)
  }
}

async function hover(page) {
  await useGamemode(page, 'creative')
  await teleport(page, CX + 0.5, PY + CAM_UP, CZ + 0.5)
  await doubleTapFly(page)
  await teleport(page, CX + 0.5, PY + CAM_UP, CZ + 0.5)
  await look(page, { heading: HEADING.northMinusZ, pitch: Math.PI / 2 - 0.01 })
  await waitFrames(page, 4)
}

// Straight down, equal pixel radius is equal world distance.
async function ringSamples(page, radius = 150, size = 28) {
  const { width, height } = page.viewportSize()
  const cx = width / 2, cy = height / 2
  const offsets = [[radius, 0], [-radius, 0], [0, radius], [0, -radius]]
  const out = []
  for (const [dx, dy] of offsets) {
    const buf = await page.screenshot({
      clip: { x: cx + dx - size / 2, y: cy + dy - size / 2, width: size, height: size },
    })
    out.push(await page.evaluate((url) => new Promise((resolve) => {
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
        resolve(+(sum / (d.length / 4) / 255).toFixed(4))
      }
      img.src = url
    }), `data:image/png;base64,${buf.toString('base64')}`))
  }
  return out
}

test('on a flat floor, no quad light touches is wider than a block', async ({ page, terrain }) => {
  await terrain.keep([CX - R, PY - 1, CZ - R], [CX + R, PY + 6, CZ + R])
  await flatPad(page)
  await page.evaluate((t) => window.game.sky.setTime(t), MIDNIGHT)
  await page.evaluate(([id, x, y, z]) => window.noa.setBlock(id, x, y, z), [GLOWSTONE, CX, PY + 1, CZ])
  await waitTicks(page, 8)

  const quads = await settledQuads(page)
  report('flat', quads)

  expect(quads.length).toBeGreaterThan(0)
  expect(quads.length).toBeGreaterThan(400)
  expect(litSpan(quads)).toBe(1)
})

test('chequer the same floor and every lit quad is one block wide', async ({ page, terrain }) => {
  await terrain.keep([CX - R, PY - 1, CZ - R], [CX + R, PY + 6, CZ + R])
  await chequerPad(page)
  await page.evaluate((t) => window.game.sky.setTime(t), MIDNIGHT)
  await page.evaluate(([id, x, y, z]) => window.noa.setBlock(id, x, y, z), [GLOWSTONE, CX, PY + 2, CZ])
  await waitTicks(page, 8)

  const quads = await settledQuads(page)
  report('chequer', quads)

  expect(quads.length).toBeGreaterThan(100)
  expect(maxSpan(quads)).toBe(1)
  expect(litSpan(quads)).toBe(1)
})

test('flat pad: the falloff around a glowstone, photographed from above', async ({ page, terrain }) => {
  await terrain.keep([CX - R, PY - 1, CZ - R], [CX + R, PY + 6, CZ + R])
  await flatPad(page)
  await page.evaluate((t) => window.game.sky.setTime(t), MIDNIGHT)
  await page.evaluate(([id, x, y, z]) => window.noa.setBlock(id, x, y, z), [GLOWSTONE, CX, PY + 1, CZ])
  await waitTicks(page, 8)
  await hover(page)
  await shot(page, 'glowstone-flat-top')
  console.log(`[flat] ring +x/-x/+z/-z: ${(await ringSamples(page)).join(' / ')}`)

  await teleport(page, CX + 0.5, PY + 4, CZ + 9)
  await look(page, { heading: HEADING.northMinusZ, pitch: 0.55 })
  await waitFrames(page, 4)
  await shot(page, 'glowstone-flat-low')
})

test('chequered pad: the same falloff where nothing can merge', async ({ page, terrain }) => {
  await terrain.keep([CX - R, PY - 1, CZ - R], [CX + R, PY + 6, CZ + R])
  await chequerPad(page)
  await page.evaluate((t) => window.game.sky.setTime(t), MIDNIGHT)
  await page.evaluate(([id, x, y, z]) => window.noa.setBlock(id, x, y, z), [GLOWSTONE, CX, PY + 2, CZ])
  await waitTicks(page, 8)
  await hover(page)
  await shot(page, 'glowstone-chequer-top')
  console.log(`[chequer] ring +x/-x/+z/-z: ${(await ringSamples(page)).join(' / ')}`)
})

// Bilinear sample at voxel centres (+0.5), which are mirror-symmetric about the emitter; lattice points are not.
function sampleAt(quads, x, z) {
  for (const q of quads) {
    const det = q.ux * q.vz - q.uz * q.vx
    if (!det) continue
    const dx = x - q.x, dz = z - q.z
    const s = (dx * q.vz - dz * q.vx) / det
    const t = (q.ux * dz - q.uz * dx) / det
    if (s < 0 || s > 1 || t < 0 || t > 1) continue
    const [l0, l1, l2, l3] = q.light
    return (1 - s) * (1 - t) * l0 + s * (1 - t) * l1 + s * t * l2 + (1 - s) * t * l3
  }
  return null
}

const RADII = [2, 4, 6, 8]

const ring = (quads, r) => [[r, 0], [-r, 0], [0, r], [0, -r]]
  .map(([dx, dz]) => sampleAt(quads, dx + 0.5, dz + 0.5))

test('on a flat floor, the falloff is the same in all four directions', async ({ page, terrain }) => {
  await terrain.keep([CX - R, PY - 1, CZ - R], [CX + R, PY + 6, CZ + R])
  await flatPad(page)
  await page.evaluate((t) => window.game.sky.setTime(t), MIDNIGHT)
  await page.evaluate(([id, x, y, z]) => window.noa.setBlock(id, x, y, z), [GLOWSTONE, CX, PY + 1, CZ])
  await waitTicks(page, 8)

  const quads = await settledQuads(page)
  expect(quads.length).toBeGreaterThan(0)

  const rings = RADII.map((r) => ring(quads, r))
  RADII.forEach((r, i) => {
    const [px, mx, pz, mz] = rings[i]
    console.log(`[radial] r=${r}  +x ${px} / -x ${mx} / +z ${pz} / -z ${mz}`)
  })

  for (let i = 0; i < RADII.length; i++) {
    const [px, mx, pz, mz] = rings[i]
    for (const v of [px, mx, pz, mz]) expect(v).not.toBeNull()
    expect(Math.abs(px - mx)).toBeLessThan(0.05)
    expect(Math.abs(pz - mz)).toBeLessThan(0.05)
    expect(Math.abs(px - pz)).toBeLessThan(0.05)
  }

  expect(litSpan(quads)).toBe(1)

  const near = rings[0][0]
  const far = rings[RADII.length - 1][0]
  console.log(`[radial] r=2 ${near} vs r=8 ${far}`)
  expect(near).toBeGreaterThan(8)
  expect(far).toBeGreaterThan(0)
  expect(near).toBeGreaterThan(far + 3)
})

const totalTerrainVerts = (page) => page.evaluate(() => {
  let verts = 0, meshes = 0
  for (const chunk of Object.values(window.noa.world._storage.hash)) {
    if (!chunk || chunk.isDisposed || !chunk._terrainMeshes) continue
    for (const mesh of chunk._terrainMeshes) {
      const pos = mesh.getVerticesData('position')
      if (!pos) continue
      verts += pos.length / 3
      meshes++
    }
  }
  return { verts, meshes }
})

// Budget: lit quads are split only where light reaches.
test('a few glowstones do not blow the terrain vertex budget', async ({ page }) => {
  await useGamemode(page, 'creative')
  await teleport(page, 0.5, SURFACE_Y + 2, 0.5)
  await page.evaluate(() => window.game.sky.setTime(18000))
  await waitTicks(page, 20)
  await drained(page)
  const before = await totalTerrainVerts(page)

  const at = await page.evaluate((id) => {
    const p = window.noa.entities.getPosition(window.noa.playerEntity)
    const out = []
    for (const [dx, dz] of [[6, 0], [-6, 4], [0, -7]]) {
      const x = Math.floor(p[0]) + dx, z = Math.floor(p[2]) + dz
      let y = Math.floor(p[1]) + 3
      while (y > Math.floor(p[1]) - 6 && window.noa.getBlock(x, y - 1, z) === 0) y--
      window.noa.setBlock(id, x, y, z)
      out.push([x, y, z])
    }
    return out
  }, GLOWSTONE)
  await waitTicks(page, 10)
  await drained(page)

  const after = await totalTerrainVerts(page)
  const added = after.verts - before.verts
  console.log(`[budget] glowstones at ${JSON.stringify(at)}`)
  console.log(`[budget] terrain verts ${before.verts} -> ${after.verts} (+${added}, ${((added / before.verts) * 100).toFixed(1)}%) over ${after.meshes} meshes`)
  console.log(`[budget] ${(added / at.length).toFixed(0)} vertices per emitter`)
  console.log(`[budget] last chunk's vertex-light pass: ${await page.evaluate(() => window.blockLight.lastMeshMs())} ms`)

  expect(before.verts).toBeGreaterThan(0)
  // Per emitter: a glowstone lights a disc about 31 blocks across, about 4 * 31 * 31 / 2 vertices. A percentage of flat superflat terrain is meaningless.
  expect(added / at.length).toBeLessThan(3000)
})

const WIDE = 20

// T-junction guard: every quad wider than one block must carry zero light at all four corners, so no seam can show.
test('light stopping mid-floor leaves the merged quads beyond it seamless', async ({ page, terrain }) => {
  await terrain.keep([CX - WIDE, PY - 1, CZ - WIDE], [CX + WIDE, PY + 6, CZ + WIDE])
  await page.evaluate(([cx, cz, y, r, stone, air]) => {
    for (let dx = -r; dx <= r; dx++) {
      for (let dz = -r; dz <= r; dz++) {
        window.noa.setBlock(stone, cx + dx, y, cz + dz)
        for (let dy = 1; dy <= 6; dy++) window.noa.setBlock(air, cx + dx, y + dy, cz + dz)
      }
    }
  }, [CX, CZ, PY, WIDE, ID.stone, ID.air])
  await waitTicks(page, 4)
  await page.evaluate((t) => window.game.sky.setTime(t), MIDNIGHT)
  await page.evaluate(([id, x, y, z]) => window.noa.setBlock(id, x, y, z), [GLOWSTONE, CX, PY + 1, CZ])
  await waitTicks(page, 8)
  await drained(page)
  await waitTicks(page, 3)

  const quads = await page.evaluate(([cx, cz, r, py]) => {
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
              const y = chunk.y + corner[1]
              if (y !== py + 1) continue
              const x = chunk.x + corner[0], z = chunk.z + corner[2]
              if (x < cx - r - 1 || x > cx + r + 2) continue
              if (z < cz - r - 1 || z > cz + r + 2) continue
              out.push({
                x: x - cx,
                z: z - cz,
                w: Math.abs(wv[0]) + Math.abs(wv[1]) + Math.abs(wv[2]),
                h: Math.abs(hv[0]) + Math.abs(hv[1]) + Math.abs(hv[2]),
                light: [0, 1, 2, 3].map((q) => +((1 - col[(v + q) * 4 + 3]) * 15).toFixed(2)),
              })
            }
          }
        }
      }
    }
    return out
  }, [CX, CZ, WIDE, PY])

  const wide = quads.filter((q) => q.w > 1 || q.h > 1)
  const unit = quads.filter((q) => q.w === 1 && q.h === 1)
  const lit = quads.filter((q) => q.light.some((l) => l > 0))
  console.log(`[tjunction] ${quads.length} up-facing quads: ${unit.length} unit, ${wide.length} still merged`)
  console.log(`[tjunction] widest ${maxSpan(quads)} blocks; widest LIT ${litSpan(quads)}; lit quads ${lit.length}`)
  for (const q of wide.slice(0, 6)) {
    console.log(`[tjunction]   merged quad at (${q.x},${q.z}) ${q.w}x${q.h} corners ${q.light.join('/')}`)
  }

  expect(quads.length).toBeGreaterThan(0)
  expect(wide.length).toBeGreaterThan(0)
  expect(unit.length).toBeGreaterThan(100)
  expect(maxSpan(quads)).toBeGreaterThan(3)

  for (const q of wide) expect(Math.max(...q.light)).toBe(0)
  expect(litSpan(quads)).toBe(1)

  await hover(page)
  await shot(page, 'glowstone-wide-top')
  await teleport(page, CX + 0.5, PY + 4, CZ + 16)
  await look(page, { heading: HEADING.northMinusZ, pitch: 0.4 })
  await waitFrames(page, 4)
  await shot(page, 'glowstone-wide-low')
})
