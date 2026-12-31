import { test, expect } from './fixtures.js'
import sharp from 'sharp'
import { teleport, look, waitFrames, HEADING } from './helpers/world.js'
import { shot } from './helpers/shots.js'

// Water translucency, on a cliff rig in the sky (y 244) clear of other specs' scaffolding.
const Y = 244
const X0 = 40
const Z0 = 40
const EDGE = X0 + 6
const DROP = 8

const ID = {
  air: 0, stone: 3, gold: 86,
  water: 636,
  water_1: 639, water_7: 645, water_falling: 646,
}

// setBlock is a silent no-op on unloaded chunks, so build inside the poll and read corners back.
async function buildCliff(page) {
  await teleport(page, X0 + 8.5, Y + 4, Z0 + 0.5)

  await page.waitForFunction(([y, x0, z0, edge, drop]) => {
    const noa = window.noa
    const set = (id, x, yy, z) => noa.setBlock(id, x, yy, z)
    for (let x = x0 - 3; x <= x0 + 21; x++) {
      for (let z = z0 - 10; z <= z0 + 16; z++) {
        for (let dy = -drop - 2; dy <= 6; dy++) set(0, x, y + dy, z)
      }
    }
    for (let x = x0 - 1; x <= edge; x++) {
      for (let z = z0 - 4; z <= z0 + 4; z++) set(3, x, y - 1, z)
    }
    for (let x = x0 - 1; x <= edge; x++) {
      for (let dy = 0; dy < 3; dy++) { set(3, x, y + dy, z0 - 4); set(3, x, y + dy, z0 + 4) }
    }
    for (let z = z0 - 4; z <= z0 + 4; z++) {
      for (let dy = 0; dy < 3; dy++) set(3, x0 - 1, y + dy, z)
    }
    for (let x = x0 - 1; x <= x0 + 18; x++) {
      for (let z = z0 - 8; z <= z0 + 8; z++) set(3, x, y - drop - 1, z)
    }
    for (let x = x0 - 2; x <= x0 + 19; x++) {
      for (let dy = 0; dy < 4; dy++) {
        set(3, x, y - drop - 1 + dy, z0 - 9); set(3, x, y - drop - 1 + dy, z0 + 9)
      }
    }
    for (let z = z0 - 9; z <= z0 + 9; z++) {
      for (let dy = 0; dy < 4; dy++) {
        set(3, x0 - 2, y - drop - 1 + dy, z); set(3, x0 + 19, y - drop - 1 + dy, z)
      }
    }
    set(3, x0 + 9, y - 3, z0 + 12)

    return [[x0, y - 1, z0], [edge, y - 1, z0], [x0, y - 1, z0 - 3], [edge, y - 1, z0 + 3],
      [x0, y - drop - 1, z0], [x0 + 18, y - drop - 1, z0]]
      .every(([a, b, c]) => noa.getBlock(a, b, c) === 3)
  }, [Y, X0, Z0, EDGE, DROP], { timeout: 30_000, polling: 100 })
}

// Pin the camera in mid-air; unpinned it falls before the screenshot. Torn down in afterEach.
const pin = (page, x, y, z) => page.evaluate(([a, b, c]) => {
  const noa = window.noa
  if (window.__pin) noa.off('tick', window.__pin)
  window.__pin = () => {
    noa.ents.setPosition(noa.playerEntity, [a, b, c])
    const body = noa.ents.getPhysics(noa.playerEntity).body
    body.velocity[0] = body.velocity[1] = body.velocity[2] = 0
  }
  noa.on('tick', window.__pin)
}, [x, y, z])

const unpin = (page) => page.evaluate(() => {
  if (!window.__pin) return
  window.noa.off('tick', window.__pin)
  window.__pin = null
})

async function patch(page, clip) {
  const png = await page.screenshot({ clip })
  const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true })
  let r = 0, g = 0, b = 0, n = 0
  for (let i = 0; i < data.length; i += info.channels) {
    r += data[i]; g += data[i + 1]; b += data[i + 2]; n++
  }
  return [r / n, g / n, b / n]
}

test.describe('water is translucent', () => {
  test.afterEach(({ page }) => unpin(page))

  // Alpha is tested by photographing one water block against gold and against sky; the two must differ.
  const WALL = [EDGE + 1, Y - 3, Z0]

  async function photographWaterAgainst(page, backdropId) {
    await buildCliff(page)
    await page.evaluate(([x, y, z, back]) => {
      window.noa.setBlock(636, x, y, z)
      window.noa.setBlock(back, x, y, z - 1)
    }, [...WALL, backdropId])

    const eye = [WALL[0] + 0.5, WALL[1] - 1.4, WALL[2] + 3.5]
    await teleport(page, ...eye)
    await pin(page, ...eye)
    await look(page, { heading: HEADING.northMinusZ, pitch: 0 })
    await waitFrames(page, 6)
    return patch(page, { x: 632, y: 344, width: 16, height: 16 })
  }

  test('what is behind water changes what you see', async ({ page }) => {
    const onGold = await photographWaterAgainst(page, ID.gold)
    const onSky = await photographWaterAgainst(page, ID.air)

    const spread = Math.max(...onGold.map((c, i) => Math.abs(c - onSky[i])))
    expect(spread, `gold ${onGold.map(Math.round)} vs sky ${onSky.map(Math.round)}`)
      .toBeGreaterThan(24)

    for (const p of [onGold, onSky]) expect(p[2]).toBeGreaterThan(p[0])
  })
})
