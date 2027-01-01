// Block light in daylight, after vanilla's LightTexture: full sky at noon already tops out the lightmap, so a lamp adds no glow outdoors by day. By night it does.
import { test, expect } from './fixtures.js'
import { waitTicks, waitFrames, look, worldSettled, SURFACE_Y, ID } from './helpers/world.js'
import { BLOCK_TYPES } from '../src/blocks.js'

const LIGHT = BLOCK_TYPES.find(b => b.key === 'light')
const NOON = 6000
const MIDNIGHT = 18000
const CX = 26, CZ = -14, FLOOR = SURFACE_Y, R = 5, OPEN = 12

/* Mean luma of the middle of the screenshot, where the floor round the light fills the view. A screenshot, not a
 * canvas read: the old bug was a see-through canvas, which only shows once the page composites it. */
async function floorLuma(page) {
  const { width, height } = page.viewportSize()
  const buf = await page.screenshot({ clip: { x: width * 0.25, y: height * 0.17, width: width * 0.5, height: height * 0.5 } })
  return page.evaluate((url) => new Promise((resolve) => {
    const img = new Image()
    img.addEventListener('load', () => {
      const c = document.createElement('canvas')
      c.width = img.width; c.height = img.height
      const g = c.getContext('2d')
      g.drawImage(img, 0, 0)
      const d = g.getImageData(0, 0, c.width, c.height).data
      let sum = 0
      for (let i = 0; i < d.length; i += 4) sum += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]
      resolve(sum / (d.length / 4))
    })
    img.src = url
  }), `data:image/png;base64,${buf.toString('base64')}`)
}

// Terrain must stay opaque: vertex alpha carries block light, and leaking it let the canvas background through.
const canvasAlpha = (page) => page.evaluate(() => {
  const gl = window.noa.container.canvas.getContext('webgl2') ?? window.noa.container.canvas.getContext('webgl')
  const px = new Uint8Array(4)
  gl.readPixels(gl.drawingBufferWidth >> 1, gl.drawingBufferHeight >> 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px)
  return px[3]
})

async function setLight(page, on) {
  await page.evaluate(([x, y, z, id]) => window.noa.setBlock(id, x, y, z), [CX, FLOOR + 1, CZ, on ? LIGHT.id : ID.air])
  await waitTicks(page, 4)
  await worldSettled(page)
  await waitFrames(page, 6)
}

const SHOTS = process.env.DAYLIGHT_SHOTS

async function reading(page, time, on) {
  await page.evaluate((t) => window.game.sky.setTime(t), time)
  await setLight(page, on)
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/daylight-spec-${time === NOON ? 'noon' : 'night'}-${on ? 'on' : 'off'}.png` })
  return floorLuma(page)
}

test.describe('block light by day', () => {
  test.describe.configure({ timeout: 120_000 })

  test.afterEach(async ({ page }) => {
    await page.evaluate(() => { window.noa.ents.getPhysics(window.noa.playerEntity).body.gravityMultiplier = 1 })
    await page.evaluate(() => window.game.sky.setTime(6000))
  })

  test('a lamp on open ground adds nothing at noon and lights the floor at midnight', async ({ page, terrain }) => {
    await terrain.keep([CX - R, FLOOR, CZ - R], [CX + R, FLOOR + OPEN, CZ + R])
    await page.evaluate(([cx, cz, floor, r, open, stone, air]) => {
      const noa = window.noa
      const body = noa.ents.getPhysics(noa.playerEntity).body
      body.gravityMultiplier = 0
      noa.ents.setPosition(noa.playerEntity, [cx + 0.5, floor + 5, cz + 0.5])
      body.velocity[0] = body.velocity[1] = body.velocity[2] = 0
      for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) {
        noa.setBlock(stone, cx + dx, floor, cz + dz)
        for (let y = floor + 1; y <= floor + open; y++) noa.setBlock(air, cx + dx, y, cz + dz)
      }
    }, [CX, CZ, FLOOR, R, OPEN, ID.stone, ID.air])
    await look(page, { heading: 0, pitch: 1.5 })
    await worldSettled(page)
    // Open sky over the lamp's cell, or this would test a shadow instead.
    expect(await page.evaluate(([x, y, z]) => window.blockLight.getSkyLight(x, y, z), [CX + 1, FLOOR + 1, CZ])).toBe(15)

    const noonOff = await reading(page, NOON, false)
    const noonOn = await reading(page, NOON, true)
    const nightOn = await reading(page, MIDNIGHT, true)
    const nightAlpha = await canvasAlpha(page)
    const nightOff = await reading(page, MIDNIGHT, false)
    console.log(`[daylight] noon off ${noonOff.toFixed(2)} on ${noonOn.toFixed(2)}, midnight off ${nightOff.toFixed(2)} on ${nightOn.toFixed(2)}`)

    expect(Math.abs(noonOn - noonOff)).toBeLessThan(noonOff * 0.01 + 0.5)
    expect(nightOn).toBeGreaterThan(nightOff * 2)
    expect(nightAlpha).toBe(255)
  })
})
