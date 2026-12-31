import { test, expect } from './fixtures.js'
import { waitTicks, useGamemode, SURFACE_Y, ID, worldSettled } from './helpers/world.js'

// blockLight.js offCount counts voxels not at the channel default (15 for sky); chunkIsOff gates writeVertexLight. A false gate leaves the inverted sky lane unwritten, which renders as full daylight with no visible error.
// Assert actual is non-zero first: two nulls would compare equal.

const audit = (page, x, y, z) =>
  page.evaluate(([a, b, c]) => window.blockLight.skyGateAudit(a, b, c), [x, y, z])

const drained = (page) => worldSettled(page, 30_000)

/** Chunk x[-64,-33] z[-32,-1], clear of other specs' rigs. */
const CX = -60
const CZ = -6
const F = SURFACE_Y + 1

test('the sky gate counter equals the shadow actually stored, at seed time', async ({ page }) => {
  await drained(page)
  const a = await audit(page, CX, F, CZ)
  console.log(`[gate] at seed: counted ${a.counted}, actually off the default ${a.actual}`)
  expect(a.actual, 'no sky buffer for this chunk -- this test proved nothing').not.toBeNull()
  expect(a.actual, 'the chunk holds no shadow at all, so equality is vacuous')
    .toBeGreaterThan(0)
  expect(a.counted).toBe(a.actual)
})

test('and still equals it after a room is sealed and a patch is mined',
  async ({ page, terrain }) => {
    await useGamemode(page, 'creative')
    await terrain.keep([CX - 4, F - 2, CZ - 4], [CX + 4, F + 6, CZ + 4])
    await terrain.keep([-56, SURFACE_Y - 8, -24], [-40, SURFACE_Y + 8, -8])
    const before = await audit(page, CX, F, CZ)

    await page.evaluate(([cx, cz, y0, stone, air]) => {
      const ceil = y0 + 4
      for (let dx = -2; dx <= 2; dx++) {
        for (let dz = -2; dz <= 2; dz++) {
          for (let y = y0; y <= ceil; y++) {
            const wall = dx === -2 || dx === 2 || dz === -2 || dz === 2
            const cap = y === y0 || y === ceil
            window.noa.setBlock(wall || cap ? stone : air, cx + dx, y, cz + dz)
          }
        }
      }
    }, [CX, CZ, F, ID.stone, ID.air])
    await waitTicks(page, 6)
    await drained(page)
    const sealed = await audit(page, CX, F, CZ)

    const mined = await page.evaluate(([top, air]) => {
      let n = 0
      for (let x = -56; x <= -41; x++) {
        for (let z = -24; z <= -9; z++) {
          for (let y = top; y > top - 10; y--) {
            if (window.noa.getBlock(x, y, z) !== 0) {
              window.noa.setBlock(air, x, y, z); n++; break
            }
          }
        }
      }
      return n
    }, [SURFACE_Y + 5, ID.air])
    await waitTicks(page, 10)
    await drained(page)
    const after = await audit(page, CX, F, CZ)

    console.log(`[gate] seed ${before.counted}/${before.actual}`
      + ` -> sealed ${sealed.counted}/${sealed.actual}`
      + ` -> mined ${mined} voxels ${after.counted}/${after.actual}`)

    expect(mined).toBeGreaterThan(100)
    expect(sealed.actual).toBeGreaterThan(before.actual)
    expect(after.actual).toBeLessThan(sealed.actual)

    expect(sealed.counted).toBe(sealed.actual)
    expect(after.counted).toBe(after.actual)
  })
