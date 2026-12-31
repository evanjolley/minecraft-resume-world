/*
 * NIGHT LIGHT: at midnight the hub and every POI's spawn view and main
 * interiors are lit by blocks, not left to the sky. For each view in
 * helpers/nightViews.js it reads block light (window.blockLight) over the
 * air round the camera, and for spawn views it also counts lit pixels.
 * Shots for a person to look at: test/99-night-shots.spec.js.
 *
 * Thresholds sit under what the 2026-12-30 night pass measured, so a lamp
 * removed or a room left black fails here first.
 */
import { test, expect } from './fixtures.js'
import { waitTicks, waitFrames, look, leaveWorld, worldSettled } from './helpers/world.js'
import { NIGHT_VIEWS, toPoiWorld } from './helpers/nightViews.js'

const MIDNIGHT = 18000
/* Share of air voxels in an 11 x 3 x 11 box round the camera's feet that
 * have block light of 4 or more, per view kind. */
const MIN_LIT_AIR = { spawn: 0.25, interior: 0.6, outdoor: 0 }
/* Share of screen pixels brighter than luma 40 in the spawn view. */
const MIN_LIT_PIXELS = 0.08

async function go(page, id) {
  if (id === 'hub') return
  await page.evaluate(() => window.game.chat?.close?.())
  await page.keyboard.press('Slash')
  await page.keyboard.type(`tp ${id}`)
  await page.keyboard.press('Enter')
  await expect.poll(() => page.evaluate(() => window.game.travel.currentPlace()), { timeout: 20000 }).toBe(id)
  await waitTicks(page, 30)
}

async function place(page, [x, y, z], heading, pitch) {
  await page.evaluate(([x, y, z]) => {
    const noa = window.noa
    const body = noa.ents.getPhysics(noa.playerEntity).body
    body.gravityMultiplier = 0
    noa.ents.setPosition(noa.playerEntity, [x, y, z])
    body.velocity[0] = body.velocity[1] = body.velocity[2] = 0
  }, [x, y, z])
  await look(page, { heading, pitch })
  await waitTicks(page, 10)
  await worldSettled(page, 60_000)
}

/** Share of air voxels near the feet with block light >= 4. */
const litAir = (page, [x, y, z]) => page.evaluate(([x, y, z]) => {
  const noa = window.noa, bl = window.blockLight
  const fx = Math.floor(x), fy = Math.floor(y), fz = Math.floor(z)
  let air = 0, lit = 0
  for (let dx = -5; dx <= 5; dx++) for (let dz = -5; dz <= 5; dz++) for (let dy = -1; dy <= 1; dy++) {
    if (noa.getBlock(fx + dx, fy + dy, fz + dz) !== 0) continue
    air++
    if (bl.getBlockLight(fx + dx, fy + dy, fz + dz) >= 4) lit++
  }
  return air ? lit / air : 0
}, [x, y, z])

async function litPixels(page) {
  return page.evaluate(() => {
    const src = window.noa.container.canvas
    const c = document.createElement('canvas')
    c.width = 160; c.height = 90
    const g = c.getContext('2d')
    g.drawImage(src, 0, 0, c.width, c.height)
    const d = g.getImageData(0, 0, c.width, c.height).data
    let n = 0
    for (let i = 0; i < d.length; i += 4) if (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2] > 40) n++
    return n / (c.width * c.height)
  })
}

test.describe('night light', () => {
  test.describe.configure({ timeout: 240_000 })
  test.afterEach(async ({ page }) => {
    await page.evaluate(() => { window.noa.ents.getPhysics(window.noa.playerEntity).body.gravityMultiplier = 1 })
    await page.evaluate(() => window.game.sky.setTime(6000))
    await leaveWorld(page)
  })
  for (const id of Object.keys(NIGHT_VIEWS)) {
    test(`${id} is lit at midnight`, async ({ page }) => {
      await go(page, id)
      await page.evaluate((t) => window.game.sky.setTime(t), MIDNIGHT)
      const report = []
      for (const v of NIGHT_VIEWS[id]) {
        if (v.kind === 'outdoor') continue
        const at = toPoiWorld(id, v.at)
        await place(page, at, v.heading, v.pitch)
        const air = await litAir(page, at)
        let px = null
        if (v.kind === 'spawn') {
          await page.evaluate((t) => window.game.sky.setTime(t), MIDNIGHT)
          await waitFrames(page, 10)
          px = await litPixels(page)
        }
        report.push({ view: v.name, air: +air.toFixed(2), px: px === null ? null : +px.toFixed(3) })
        expect.soft(air, `${v.name}: share of lit air round the camera`).toBeGreaterThanOrEqual(MIN_LIT_AIR[v.kind])
        if (px !== null) expect.soft(px, `${v.name}: share of lit pixels`).toBeGreaterThanOrEqual(MIN_LIT_PIXELS)
      }
      console.log(id, JSON.stringify(report))
    })
  }
})
