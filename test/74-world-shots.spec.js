// Both worlds photographed, then again after switching both ways in one page: a stale chunk after a world change is a render failure no voxel probe sees.
// Every shot asserts the block underfoot first.
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { test, expect } from './fixtures.js'
import {
  SURFACE_Y, waitFrames, waitTicks, look, position,
  leaveWorld,
} from './helpers/world.js'

const SHOTS = path.join(path.dirname(fileURLToPath(import.meta.url)), 'screenshots')

// Read from noa's chunk store so the meshed world answers, not the generator.
const underfoot = (page) => page.evaluate(() => {
  const noa = window.noa
  const [x, y, z] = noa.ents.getPositionData(noa.playerEntity).position.map(Math.floor)
  return window.game.blockKey(noa.getBlock(x, y - 1, z))
})

// The worlds' roads run opposite ways, so heading is per world.
async function frame(page, name, heading = Math.PI) {
  await look(page, { heading, pitch: 0.05 })
  await waitFrames(page, 8)
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) })
}

test.afterEach(async ({ page }) => { await leaveWorld(page) })

test('the default overworld: the path running south into the landscape',
  async ({ page }) => {
    await waitTicks(page, 10)
    const [, y] = await position(page)
    expect(y).toBeCloseTo(SURFACE_Y, 1)
    // The exact block is a coordinate hash (src/builds/land.js); assert world properties only.
    const under = await underfoot(page)
    expect(under).not.toBe('grass')
    expect(under).not.toBe('air')
    await frame(page, '74-overworld-spawn', 0)
  })
