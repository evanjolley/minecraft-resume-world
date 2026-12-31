import { test, expect } from './fixtures.js'
import {
  waitTicks, waitFrames, teleport, look, useGamemode, doubleTapFly,
  getBlock, isFlying, targetedBlock, ID,
} from './helpers/world.js'

// A multi-block painting is outlined as one rectangle (breaking any cell removes the whole painting). Vanilla paintings are entities, so there is nothing to transcribe.
// Measured off the LinesMesh: vertex bounds for size, position for the anchor.

const PY = 200
const CX = -40
const CZ = 70

const PAINTING = { north: 680, south: 681, east: 682, west: 683 }

async function room(page, r = 6) {
  await useGamemode(page, 'creative')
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
        for (let dy = 1; dy <= 7; dy++) window.noa.setBlock(air, cx + dx, y + dy, cz + dz)
      }
    }
    for (let i = -rr; i <= rr; i++) {
      for (let dy = 1; dy <= 6; dy++) window.noa.setBlock(stone, cx + i, y + dy, cz - rr)
    }
  }, [CX, CZ, PY, r, ID.stone, ID.air])
  await waitTicks(page, 4)
}

const outline = (page) => page.evaluate(() => {
  const mesh = window.noa.rendering.getScene().getMeshByName('block-highlight')
  if (!mesh || !mesh.isEnabled()) return null
  const p = mesh.getVerticesData('position')
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < p.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], p[i + k]); hi[k] = Math.max(hi[k], p[i + k])
    }
  }
  return {
    vertices: p.length / 3,
    lo, hi,
    size: [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]],
    position: [mesh.position.x, mesh.position.y, mesh.position.z],
  }
})

// Aim at a cell centre by solving from the real camera target. heading 0 faces +z, pi/2 faces +x; pitch is positive downward.
const lookAtCell = async (page, cell) => {
  // noa's camera target follows the player with lag, so re-solve until two passes read the same eye (bounded).
  let prev = null
  for (let i = 0; i < 8; i++) {
    const eye = await aimOnce(page, cell)
    if (prev && eye.every((v, k) => Math.abs(v - prev[k]) < 1e-3)) return
    prev = eye
  }
}

const aimOnce = async (page, [x, y, z]) => {
  const angles = await page.evaluate(([a, b, c]) => {
    const noa = window.noa
    const eye = noa.camera.getTargetPosition
      ? [...noa.camera.getTargetPosition()]
      : (() => {
        const p = [...noa.ents.getPosition(noa.playerEntity)]
        p[1] += noa.ents.getState(noa.camera.cameraTarget, 'followsEntity').offset[1]
        return p
      })()
    const dx = (a + 0.5) - eye[0], dy = (b + 0.5) - eye[1], dz = (c + 0.5) - eye[2]
    return { eye, heading: Math.atan2(dx, dz), pitch: Math.atan2(-dy, Math.hypot(dx, dz)) }
  }, [x, y, z])
  await look(page, angles)
  return angles.eye
}

const localOf = (page, [x, y, z]) => page.evaluate(([a, b, c]) => {
  const out = [0, 0, 0]
  window.noa.globalToLocal([a, b, c], null, out)
  return out
}, [x, y, z])

// 87-paintings' two-step: blocks, then the art.
const hang = (page, [x, y, z], facing, name, id) => page.evaluate(
  ([a, b, c, f, n, blockId]) => {
    const normal = { north: [0, 0, -1], south: [0, 0, 1], west: [1, 0, 0], east: [-1, 0, 0] }[f]
    const right = [-normal[2], 0, normal[0]]
    const v = { millard_north: [3, 2], kebab: [1, 1] }[n]
    for (let u = 0; u < v[0]; u++) {
      for (let h = 0; h < v[1]; h++) {
        window.noa.setBlock(blockId, a + right[0] * u, b + h, c + right[2] * u)
      }
    }
    return window.game.paintings.registerPainting(a, b, c, f, n)
  }, [x, y, z, facing, name, id])

test.describe('a painting is outlined as a painting', () => {
  test('the outline is the whole 3x2 rectangle, anchored at its bottom-left',
    async ({ page }) => {
      await room(page)
      // South-facing, so the rectangle grows toward -x and up. Aim at the far corner so a per-cell outline cannot pass by accident.
      const anchor = [CX + 1, PY + 2, CZ - 5]
      await hang(page, anchor, 'south', 'millard_north', PAINTING.south)
      await waitTicks(page, 3)

      const aimAt = [anchor[0] - 2, anchor[1] + 1, anchor[2]]
      expect(await getBlock(page, ...aimAt), 'the far cell of the painting is missing')
        .toBe(PAINTING.south)

      await teleport(page, aimAt[0] + 0.5, aimAt[1] - 1, aimAt[2] + 3.5)
      await waitTicks(page, 2)
      await lookAtCell(page, aimAt)
      await waitFrames(page, 3)

      // Sample first: the crosshair is on the intended cell and the outline exists.
      const t = await targetedBlock(page)
      expect(t?.position, 'the crosshair is not on the far cell of the painting')
        .toEqual(aimAt)

      const o = await outline(page)
      expect(o, 'no selection outline is being drawn').not.toBeNull()
      expect(o.vertices, 'the outline mesh has no geometry').toBeGreaterThan(0)

      // Without the paintingOutline call in highlight.js this reads 1 x 1 x 0.0625.
      expect(o.size[0]).toBeCloseTo(3, 5)
      expect(o.size[1]).toBeCloseTo(2, 5)
      expect(o.size[2]).toBeCloseTo(1 / 16, 5)

      // And anchored on the painting's anchor; tolerance covers highlight.js's VIEW_OFFSET (distance/4096).
      const want = await localOf(page, anchor)
      expect(o.position[0]).toBeCloseTo(want[0], 1)
      expect(o.position[1]).toBeCloseTo(want[1], 1)
      expect(o.position[2]).toBeCloseTo(want[2], 1)
    })

  test('a 1x1 painting and a plain block are still outlined as one cell',
    async ({ page }) => {
      await room(page)
      // A 1x1 painting must not grow.
      const anchor = [CX - 3, PY + 2, CZ - 5]
      await hang(page, anchor, 'south', 'kebab', PAINTING.south)
      await waitTicks(page, 3)

      await teleport(page, anchor[0] + 0.5, anchor[1] - 1, anchor[2] + 3.5)
      await waitTicks(page, 2)
      await lookAtCell(page, anchor)
      await waitFrames(page, 3)

      expect((await targetedBlock(page))?.position).toEqual(anchor)
      const o = await outline(page)
      expect(o, 'no selection outline is being drawn').not.toBeNull()
      expect(o.size[0]).toBeCloseTo(1, 5)
      expect(o.size[1]).toBeCloseTo(1, 5)

      // The outline mesh rebuilds only on key change, so a stone block right after must not keep the painting wireframe.
      const stone = [anchor[0] + 6, anchor[1], anchor[2] - 1]
      expect(await getBlock(page, ...stone), 'nothing to aim at').toBe(ID.stone)
      await teleport(page, stone[0] + 0.5, stone[1] - 1, stone[2] + 3.5)
      await waitTicks(page, 2)
      await lookAtCell(page, stone)
      await waitFrames(page, 3)

      expect((await targetedBlock(page))?.position).toEqual(stone)
      const cube = await outline(page)
      expect(cube.size[0]).toBeCloseTo(1, 5)
      expect(cube.size[1]).toBeCloseTo(1, 5)
      expect(cube.size[2]).toBeCloseTo(1, 5)
    })
})
