import { test, expect } from './fixtures.js'
import {
  waitTicks, waitFrames, teleport, look, useGamemode, doubleTapFly, setBlock,
  getBlock, isFlying, ID,
} from './helpers/world.js'
import { shot, shotRegion } from './helpers/shots.js'

// Sixteen sign rotations. Vanilla: RotationSegment.convertToSegment(yaw + 180), i.e. Math.round(deg * 16/360) & 15; segment s faces noa's forward at s * 22.5 degrees.
// Checks: sixteen distinct ids, the half turn back toward the placer, and outline plus pick agreeing. Ids duplicated so a renumber fails loudly.
const SIGN_BASE = 660
const SEGMENTS = 16
const NAMED = { south: 0, west: 4, north: 8, east: 12 }

const PY = 200
const CX = 40
const CZ = 20

const forward = (h) => [Math.sin(h), 0, Math.cos(h)]

async function signFloor(page, r = 8) {
  await useGamemode(page, 'creative')
  // doubleTapFly toggles, so only call it when not already flying.
  if (!await isFlying(page)) await doubleTapFly(page)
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
        for (let dy = 1; dy <= 6; dy++) window.noa.setBlock(air, cx + dx, y + dy, cz + dz)
      }
    }
  }, [CX, CZ, PY, r, ID.stone, ID.air])
  await waitTicks(page, 4)
}

// Mesh bounding box in block pixels plus face normals, since a box alone cannot tell 22.5 from 67.5 degrees.
const meshOf = (page, id) => page.evaluate((blockId) => {
  const mesh = window.noa.registry._blockMeshLookup[blockId]
  if (!mesh) return null
  const p = mesh.getVerticesData('position')
  const n = mesh.getVerticesData('normal')
  if (!p) return null
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < p.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], p[i + k]); hi[k] = Math.max(hi[k], p[i + k])
    }
  }
  // Rank normals by area, not vertex count. Front and back have equal area, so facing is settled by the placement test.
  const idx = mesh.getIndices()
  const area = new Map()
  for (let t = 0; t < idx.length; t += 3) {
    const [a, b, c] = [idx[t], idx[t + 1], idx[t + 2]]
    if (Math.abs(n[a * 3 + 1]) > 0.01) continue
    const u = [p[b * 3] - p[a * 3], p[b * 3 + 1] - p[a * 3 + 1], p[b * 3 + 2] - p[a * 3 + 2]]
    const v = [p[c * 3] - p[a * 3], p[c * 3 + 1] - p[a * 3 + 1], p[c * 3 + 2] - p[a * 3 + 2]]
    const cr = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
    const k = `${n[a * 3].toFixed(4)},${n[a * 3 + 2].toFixed(4)}`
    area.set(k, (area.get(k) ?? 0) + Math.hypot(...cr) / 2)
  }
  const normals = [...area.entries()].sort((x, y) => y[1] - x[1])
    .map(([k, a]) => ({ n: k.split(',').map(Number), area: a }))
  // Mesh space is -0.5..0.5 in x and z; blocks.js boxes are 0..1.
  return {
    lo: [(lo[0] + 0.5) * 16, lo[1] * 16, (lo[2] + 0.5) * 16],
    hi: [(hi[0] + 0.5) * 16, hi[1] * 16, (hi[2] + 0.5) * 16],
    normals,
  }
}, id)

// Plant by looking and writing the canonical id, the only id installPlacementOrientation rewrites.
async function plant(page, heading, [x, y, z]) {
  await setBlock(page, ID.stone, x, y - 1, z)
  await look(page, { heading, pitch: 0.3 })
  await page.evaluate(([id, bx, by, bz]) => {
    window.noa.targetedBlock = { normal: [0, 1, 0], position: [bx, by - 1, bz] }
    window.noa._pickResult.position[1] = by
    window.noa.setBlock(id, bx, by, bz)
  }, [SIGN_BASE, x, y, z])
  return getBlock(page, x, y, z)
}

// A sign faces back at you, so look along segment s + 8 to face segment s.
async function plantFacing(page, segment, pos) {
  const step = (Math.PI * 2) / SEGMENTS
  return plant(page, ((segment + SEGMENTS / 2) % SEGMENTS) * step, pos)
}

test.describe('a sign takes the angle it was planted at', () => {
  test('sixteen headings give sixteen different signs', async ({ page }) => {
    await signFloor(page)

    // Headings in the middle of each bucket; boundaries round by float noise.
    const step = (Math.PI * 2) / SEGMENTS
    const placed = []
    for (let i = 0; i < SEGMENTS; i++) {
      const id = await plant(page, i * step, [CX - 6 + i, PY + 1, CZ + 5])
      placed.push({ i, heading: i * step, id })
    }

    expect(placed).toHaveLength(SEGMENTS)
    expect(placed.every(p => p.id >= SIGN_BASE && p.id < SIGN_BASE + SEGMENTS),
      JSON.stringify(placed)).toBe(true)

    const distinct = new Set(placed.map(p => p.id))
    expect(distinct.size, JSON.stringify(placed)).toBe(SEGMENTS)

    // The board normal must point back along the look direction.
    for (const { heading, id } of placed) {
      const seg = id - SIGN_BASE
      const n = forward(seg * step)
      const f = forward(heading)
      const dot = n[0] * f[0] + n[2] * f[2]
      expect(dot, `heading ${heading.toFixed(3)} -> segment ${seg} faces the wrong way`)
        .toBeLessThan(-0.9)
    }
  })

  test('the four compass segments are exactly where they always were',
    async ({ page }) => {
      // The four compass segments must match 76-signs: one block wide, 4/3 px thick, axis-aligned.
      const seen = []
      for (const [name, seg] of Object.entries(NAMED)) {
        const mesh = await meshOf(page, SIGN_BASE + seg)
        expect(mesh, `no mesh for ${name} (segment ${seg})`).not.toBeNull()
        const want = forward(seg * (Math.PI * 2) / SEGMENTS)
        // Both largest horizontal faces lie parallel to the segment vector; |dot| covers front and back.
        for (const { n } of mesh.normals.slice(0, 2)) {
          const dot = n[0] * want[0] + n[1] * want[2]
          expect(Math.abs(dot), `${name}: a board face is not square to it`)
            .toBeCloseTo(1, 9)
        }
        // segmentNormal snaps sin(PI) to zero so these are exact.
        const face = mesh.normals[0].n
        expect(Math.abs(face[0]) % 1, name).toBeCloseTo(0, 12)
        expect(Math.abs(face[1]) % 1, name).toBeCloseTo(0, 12)
        seen.push(name)
      }
      expect(seen).toHaveLength(4)

      const south = await meshOf(page, SIGN_BASE + NAMED.south)
      expect(south.hi[0] - south.lo[0]).toBeCloseTo(16, 5)
      expect(south.hi[2] - south.lo[2]).toBeCloseTo(4 / 3, 5)
    })

  test('an off-axis sign is genuinely off-axis', async ({ page }) => {
    // A 22.5 degree board spans 16*cos(22.5) + (4/3)*sin(22.5) in both x and z, which separates it from 45 degrees.
    const rad = (deg) => (deg * Math.PI) / 180
    const spanFor = (deg) => 16 * Math.abs(Math.cos(rad(deg))) + (4 / 3) * Math.abs(Math.sin(rad(deg)))

    let checked = 0
    for (const seg of [1, 2, 3, 5, 7, 9, 11, 13, 15]) {
      const mesh = await meshOf(page, SIGN_BASE + seg)
      expect(mesh, `no mesh for segment ${seg}`).not.toBeNull()
      const deg = seg * 22.5
      // z span is spanFor(deg + 90).
      expect(mesh.hi[0] - mesh.lo[0], `segment ${seg} x span`)
        .toBeCloseTo(spanFor(deg), 4)
      expect(mesh.hi[2] - mesh.lo[2], `segment ${seg} z span`)
        .toBeCloseTo(spanFor(deg + 90), 4)
      expect(mesh.hi[0] - mesh.lo[0], `segment ${seg} is axis-aligned in x`)
        .toBeGreaterThan(4 / 3 + 0.01)
      expect(mesh.hi[2] - mesh.lo[2], `segment ${seg} is axis-aligned in z`)
        .toBeGreaterThan(4 / 3 + 0.01)

      // Spans cannot tell +22.5 from -22.5; check the normal direction. Negating deg in signRotation otherwise passes, with text on the wrong side.
      const want = forward((deg * Math.PI) / 180)
      for (const { n } of mesh.normals.slice(0, 2)) {
        const dot = n[0] * want[0] + n[1] * want[2]
        // meshOf rounds normals to four decimals; the wrong-way mutation lands at 0.707.
        expect(Math.abs(dot), `segment ${seg} turned the wrong way`).toBeCloseTo(1, 3)
      }
      checked++
    }
    expect(checked).toBe(9)
  })

  test('every rotation is aimed at through the same box, and the outline is that box',
    async ({ page }) => {
      // Vanilla SignBlock.SHAPE is box(4,0,4,12,16,12), shared by all sixteen states.
      const VANILLA = [4 / 16, 0, 4 / 16, 12 / 16, 1, 12 / 16]
      const boxes = await page.evaluate(([base, n]) => {
        const out = []
        for (let s = 0; s < n; s++) {
          out.push({
            s,
            target: window.game.shapes.targetShapeBoxesFor(base + s) ?? null,
            collide: window.game.shapes.shapeBoxesFor(base + s) ?? null,
          })
        }
        return out
      }, [SIGN_BASE, SEGMENTS])

      expect(boxes).toHaveLength(SEGMENTS)
      for (const { s, target, collide } of boxes) {
        expect(target, `segment ${s} declares no outline`).not.toBeNull()
        expect(target, `segment ${s} outline`).toHaveLength(1)
        for (let k = 0; k < 6; k++) {
          expect(target[0][k], `segment ${s} outline component ${k}`)
            .toBeCloseTo(VANILLA[k], 9)
        }
        expect(collide, `segment ${s} collides, and a sign must not`).toBeNull()
      }

      // The crosshair must find a 22.5 degree sign and the wireframe must be the box it used (highlight.js and targeting.js both read targetShapeBoxesFor).
      await signFloor(page)
      const [x, y, z] = [CX, PY + 1, CZ - 3]
      const id = await plantFacing(page, 2, [x, y, z])
      expect(id, 'the specimen is not an off-axis sign').toBe(SIGN_BASE + 2)

      // Pitch down at the board (y + 0.58 .. 1.08); a level eye at 1.62 looks over it. atan(0.8 / 3.5) from 3.5 blocks back.
      await teleport(page, x + 0.5, y, z + 3.5)
      await look(page, { heading: Math.PI, pitch: Math.atan2(0.8, 3.5) })
      await waitTicks(page, 3)
      await waitFrames(page, 3)

      const aimed = await page.evaluate(() => {
        const noa = window.noa
        const mesh = noa.rendering.getScene().meshes.find(m => m.name === 'block-highlight')
        const t = noa.targetedBlock
        const b = mesh?.getBoundingInfo?.()
        return {
          id: t ? t.blockID : 0,
          at: t ? [...t.position] : null,
          enabled: !!mesh && mesh.isEnabled(),
          // Local mesh coordinates so noa origin rebasing cannot move them.
          lo: b ? [b.minimum.x, b.minimum.y, b.minimum.z] : null,
          hi: b ? [b.maximum.x, b.maximum.y, b.maximum.z] : null,
        }
      })

      expect(aimed.id, `the crosshair found ${JSON.stringify(aimed)}`).toBe(SIGN_BASE + 2)
      expect(aimed.at).toEqual([x, y, z])
      expect(aimed.enabled, 'no outline was drawn').toBe(true)
      // An outline from the rotated mesh would be 16.5 px across instead of vanilla's 8.
      for (const k of [0, 1, 2]) {
        expect(aimed.hi[k] - aimed.lo[k], `outline span on axis ${k}`)
          .toBeCloseTo(k === 1 ? 1 : 0.5, 4)
      }

      await shotRegion(page, 'sign-rotation-outline', 'centre')
    })
})

test.describe('what sixteen rotations look like', () => {
  test('photographs: a fan of signs, each planted at its own angle',
    async ({ page }) => {
      await signFloor(page)
      // Eight labelled signs, every other segment, for the eye.
      const step = (Math.PI * 2) / SEGMENTS
      const placed = []
      for (let i = 0; i < 8; i++) {
        const seg = i * 2
        const x = CX - 7 + i * 2
        const id = await plantFacing(page, seg, [x, PY + 1, CZ])
        placed.push(id - SIGN_BASE)
        await page.evaluate(([bx, by, bz, label]) => {
          window.game.signs.setSignText(bx, by, bz, [label, 'deg', String(Number(label) * 22.5)])
        }, [x, PY + 1, CZ, String(seg)])
      }
      expect(placed).toEqual([0, 2, 4, 6, 8, 10, 12, 14])
      await waitTicks(page, 4)

      // Level with the boards; a shot from above looks over an 8 px board.
      await teleport(page, CX - 0.5, PY + 1, CZ + 6)
      await look(page, { heading: Math.PI, pitch: Math.atan2(0.8, 6) })
      await waitTicks(page, 3)
      await waitFrames(page, 3)
      await shot(page, 'sign-rotation-fan-south')

      // Close enough to read the labels (docs/builds/README.md: a derivation is not a check).
      await teleport(page, CX - 4.5, PY + 1, CZ + 2.6)
      await look(page, { heading: Math.PI, pitch: Math.atan2(0.8, 2.6) })
      await waitTicks(page, 3)
      await waitFrames(page, 3)
      await shotRegion(page, 'sign-rotation-labels', 'centre')

      // Pitch is positive to look down here.
      await teleport(page, CX - 0.5, PY + 5, CZ + 5)
      await look(page, { heading: Math.PI, pitch: 0.75 })
      await waitFrames(page, 4)
      await shot(page, 'sign-rotation-fan-above')
    })
})
