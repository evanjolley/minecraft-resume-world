/*
 * The invisible `light` block (blocks.js LIGHT_ID): vanilla's light source
 * with no body. It emits 15, draws nothing, stops nothing and cannot be
 * targeted. Builds use it to light tall rooms without a fixture in the way.
 */
import { test, expect } from './fixtures.js'
import { waitTicks, SURFACE_Y, ID } from './helpers/world.js'
import { BLOCK_TYPES } from '../src/blocks.js'
import { EMISSION } from '../src/blockLight.js'

const LIGHT = BLOCK_TYPES.find(b => b.key === 'light')
const CX = 26, CZ = 20, FLOOR = SURFACE_Y, R = 3

test('the light block is defined invisible and passable, and emits 15', () => {
  expect(LIGHT).toMatchObject({ invisible: true, passable: true })
  expect(EMISSION.light).toBe(15)
})

test('in the world it lights its cell, has no body and no faces, and cannot be picked', async ({ page, terrain }) => {
  await terrain.keep([CX - R - 1, FLOOR, CZ - R - 1], [CX + R + 1, FLOOR + 4, CZ + R + 1])
  // a sealed stone room, the light block in the middle of the air
  await page.evaluate(([cx, cz, floor, r, stone, air, light]) => {
    for (let dx = -r - 1; dx <= r + 1; dx++) for (let dz = -r - 1; dz <= r + 1; dz++) for (let y = floor; y <= floor + 4; y++) {
      const shell = Math.abs(dx) === r + 1 || Math.abs(dz) === r + 1 || y === floor || y === floor + 4
      window.noa.setBlock(shell ? stone : air, cx + dx, y, cz + dz)
    }
    window.noa.setBlock(light, cx, floor + 2, cz)
  }, [CX, CZ, FLOOR, R, ID.stone, ID.air, LIGHT.id])
  await waitTicks(page, 4)
  const got = await page.evaluate(([id, cx, cz, y]) => ({
    solid: window.noa.registry.getBlockSolidity(id),
    opaque: window.noa.registry.getBlockOpacity(id),
    material: [0, 1, 2, 3, 4, 5].map(f => window.noa.registry.getBlockFaceMaterial(id, f)),
    mesh: !!window.noa.registry._blockMeshLookup[id],
    targetable: window.noa.blockTargetIdCheck(id),
    here: window.blockLight.getBlockLight(cx, y, cz),
    next: window.blockLight.getBlockLight(cx + 1, y, cz),
    floor: window.blockLight.getBlockLight(cx, y - 1, cz),
  }), [LIGHT.id, CX, CZ, FLOOR + 2])
  expect(got).toEqual({ solid: false, opaque: false, material: [0, 0, 0, 0, 0, 0], mesh: false, targetable: false, here: 15, next: 14, floor: 14 })
})
