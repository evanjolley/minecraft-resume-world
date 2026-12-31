/*
 * POI VISUAL PASS: every POI from four corners plus its named close-ups,
 * on the real GPU (run with NO_GL_FLAGS=1). Frames go to docs/pois/shots/
 * (or OUT_DIR). Pick one POI with POI=<id>. Evidence, not assertions.
 *
 *   WORLD_PORT=5225 NO_GL_FLAGS=1 POI=harvard npx playwright test \
 *     -c test/playwright.config.js --project=chromium test/99-poi-verify-shots.spec.js
 */
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { test, expect } from './fixtures.js'
import { waitTicks, waitFrames, look, leaveWorld } from './helpers/world.js'
import { POI_BY_ID, poiGeometry, POI_GROUND_Y } from '../src/poi.js'

const SHOTS = process.env.OUT_DIR
  ?? path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'pois', 'shots')
const ONLY = process.env.POI ?? ''

/** heading: 0 looks +z, PI looks -z, PI/2 looks +x; pitch > 0 looks down. */
const N = Math.PI, S = 0, E = -Math.PI / 2, W = Math.PI / 2

function toWorld(id, lx, ly, lz) {
  const g = poiGeometry(POI_BY_ID[id])
  return [g.plot.x0 + lx - g.originX, POI_GROUND_Y + ly, g.plot.z0 + lz - g.originZ]
}

async function frame(page, id, name, [lx, ly, lz], heading, pitch = 0) {
  const [x, y, z] = toWorld(id, lx + 0.5, ly, lz + 0.5)
  await page.evaluate(([x, y, z]) => {
    const noa = window.noa
    const body = noa.ents.getPhysics(noa.playerEntity).body
    body.gravityMultiplier = 0
    noa.ents.setPosition(noa.playerEntity, [x, y, z])
    body.velocity[0] = body.velocity[1] = body.velocity[2] = 0
  }, [x, y, z])
  await look(page, { heading, pitch })
  await page.waitForTimeout(Number(process.env.SETTLE ?? 3000))
  await waitFrames(page, 10)
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) })
}

/** Four high corner views aimed at the plot's centre. */
async function corners(page, id, prefix, { cx, cz, h, out = 25, look: aim = 0 }) {
  const { w, d } = POI_BY_ID[id].size
  const pts = [['ne', -out, -out], ['nw', w + out, -out], ['sw', w + out, d + out], ['se', -out, d + out]]
  for (const [tag, x, z] of pts) {
    const dx = cx - x, dz = cz - z
    const dist = Math.hypot(dx, dz)
    await frame(page, id, `${prefix}-corner-${tag}`, [x, h, z], Math.atan2(dx, dz), Math.atan2(h - aim, dist))
  }
}

/** Photo mode: no hand, no HUD, a longer view so far corners are drawn. */
async function photoMode(page) {
  await page.addStyleTag({ content: '#hud, #crosshair { display: none !important }' })
  await page.evaluate(() => {
    const noa = window.noa
    noa.world.setAddRemoveDistance([7, 4], [9, 5])
    const scene = noa.rendering.getScene()
    if (!window.__photoMode) {
      window.__photoMode = true
      scene.onBeforeRenderObservable.add(() => {
        scene.getTransformNodeByName('viewmodel')?.setEnabled(false); scene.getTransformNodeByName('fp-arm-root')?.setEnabled(false)
      })
    }
  })
}

async function go(page, id) {
  // CITY_LIT_SCALE=0 builds the city with no lit windows (a lighting A/B).
  if (process.env.CITY_LIT_SCALE) await page.evaluate((v) => { globalThis.__cityLitScale = v }, Number(process.env.CITY_LIT_SCALE))
  await page.evaluate(() => window.game.chat?.close?.())
  await page.keyboard.press('Slash')
  const place = id.replace(/-rooms$/, '')
  await page.keyboard.type(`tp ${place}`)
  await page.keyboard.press('Enter')
  await expect.poll(() => page.evaluate(() => window.game.travel.currentPlace()), { timeout: 20000 }).toBe(place)
  await waitTicks(page, 30)
  await photoMode(page)
  // TIME=midnight, noon or a tick count. Set straight on the sky so no chat
  // line ends up in the shot.
  if (process.env.TIME) {
    const t = { noon: 6000, midnight: 18000 }[process.env.TIME] ?? Number(process.env.TIME)
    await page.evaluate((t) => window.game.sky.setTime(t), t)
    await waitTicks(page, 10)
  }
}

const PLAN = {
  omaha: async (page) => {
    // Millard North sits at x 340 in the district (omaha.js MILLARD).
    const M = 340
    const at = (from, to) => Math.atan2(to[0] - from[0], to[2] - from[2])
    const pitchTo = (from, to) => Math.atan2(from[1] - to[1], Math.hypot(to[0] - from[0], to[2] - from[2]))
    const aim = async (name, from, to) => frame(page, 'omaha', name, from, at(from, to), pitchTo(from, to))
    await frame(page, 'omaha', 'omaha-spawn', [330, 1, 127], E, -0.12)
    await aim('omaha-spawn-high', [345, 30, 127], [200, 25, 127])
    await frame(page, 'omaha', 'omaha-arrival', [M + 5, 1, 122], W, -0.12)
    await aim('omaha-water-tower', [290, 3, 127], [230, 28, 127])
    await aim('omaha-water-tower-letters', [262, 31, 127], [230, 31, 127])
    await aim('omaha-expressway', [150, 14, 160], [100, 6, 127])
    await frame(page, 'omaha', 'omaha-expressway-ramp', [138, 1, 115], E, -0.1)
    await aim('omaha-desert-dome', [235, 8, 140], [235, 25, 190])
    await frame(page, 'omaha', 'omaha-dome-inside', [235, 1, 165], S, -0.35)
    await frame(page, 'omaha', 'omaha-kingdoms', [243, -9, 190], S - 0.5, 0)
    await frame(page, 'omaha', 'omaha-old-market', [247, 2, 258], E, 0.02)
    await aim('omaha-mutual', [120, 2, 62], [205, 60, 62])
    await aim('omaha-mutual-letters', [205, 58, 120], [205, 58, 79])
    await aim('omaha-slides', [120, 3, 76], [135, 2, 74])
    await aim('omaha-bridge', [140, 12, 260], [40, 25, 207])
    await aim('omaha-bridge-approach', [150, 2, 140], [150, 12, 190])
    await frame(page, 'omaha', 'omaha-state-line', [48, 17, 207], E, 0.25)
  },
  // Inside Millard North and the district's other interiors (POI=omaha-rooms, TIME=midnight).
  'omaha-rooms': async (page) => {
    const M = 340
    const at = (from, to) => Math.atan2(to[0] - from[0], to[2] - from[2])
    const aim = async (name, from, to, pitch = -0.08) => frame(page, 'omaha', name, from, at(from, to), pitch)
    await aim('rooms-gym', [M + 73, 0, 22], [M + 106, 0, 44])
    await aim('rooms-classroom', [M + 50, 0, 24], [M + 46, 0, 16])
    await aim('rooms-hallway', [M + 55, 0, 18], [M + 55, 0, 60], 0)
    await aim('rooms-cafeteria', [M + 68, 0, 78], [M + 100, 0, 56])
    await aim('rooms-library', [M + 119, 0, 78], [M + 142, 0, 56])
    await aim('rooms-lab', [M + 77, 0, 106], [M + 70, 0, 87])
    await aim('rooms-auditorium', [M + 156, 6, 62], [M + 190, 2, 62], 0.1)
    await aim('rooms-back-hall', [M + 70, 0, 82], [M + 140, 0, 82], 0)
    await aim('rooms-commons', [M + 44, 0, 124], [M + 60, 3, 113], -0.15)
    await aim('rooms-stairwell', [M + 59, 0, 100], [M + 64, 3, 106], -0.25)
    await aim('rooms-aux-gym', [M + 77, 0, 189], [M + 136, 2, 197])
    await aim('rooms-band', [M + 120, 0, 184], [M + 104, 0, 160])
    await aim('rooms-pool', [M + 118, 0, 21], [M + 143, 0, 41])
    await aim('rooms-kingdoms', [235, -9, 170], [235, -9, 200])
    await aim('rooms-mutual-lobby', [167, 0, 54], [180, 2, 70])
  },
  harvard: async (page) => {
    const X = 106   // harvard.js DX: the Science Center frame sits 106 in, Memorial Hall east of it
    await corners(page, 'harvard', 'harvard', { cx: 150, cz: 100, h: 60, out: 10 })
    await frame(page, 'harvard', 'harvard-arrival', [93 + X, 1, 152], N, -0.12)
    await frame(page, 'harvard', 'harvard-from-oxford', [3 + X, 2, 120], N + 0.6, -0.3)
    await frame(page, 'harvard', 'harvard-arcade', [120 + X, 1, 92], N, -0.05)
    await frame(page, 'harvard', 'harvard-cabot', [44 + X, 2, 76], W, 0.05)
    await frame(page, 'harvard', 'harvard-trusses', [150 + X, 30, 46], -Math.PI / 2, 0.6)
    await frame(page, 'harvard', 'harvard-lecture-hall', [128 + X, 1, 52], W, -0.1)
    await frame(page, 'harvard', 'harvard-memorial-hall', [150, 6, 150], E - 0.5, -0.25)
    await frame(page, 'harvard', 'harvard-memorial-west', [135, 3, 97], E, -0.3)
    await frame(page, 'harvard', 'harvard-holworthy', [222, 3, 192], N - 0.3, -0.15)
    // the Yard additions (docs/pois/harvard-additions.md)
    await frame(page, 'harvard', 'harvard-yard', [240, 2, 205], -0.5, -0.12)
    await frame(page, 'harvard', 'harvard-tercentenary', [175, 2, 238], N, -0.35)
    await frame(page, 'harvard', 'harvard-widener-steps', [175, 7, 266], N, -0.05)
    await frame(page, 'harvard', 'harvard-roof-lookout', [15 + X, 46, 84], S - 0.785, -0.05)
    await frame(page, 'harvard', 'harvard-square', [318, 2, 258], S, -0.1)
  },
  bilibili: async (page) => {
    await corners(page, 'bilibili', 'bilibili', { cx: 96, cz: 58, h: 60, out: 15 })
    await frame(page, 'bilibili', 'bilibili-arrival', [101, 1.6, 84], Math.PI + 0.3, -0.2)
    await frame(page, 'bilibili', 'bilibili-studio', [95, 9.5, 38], N, -0.1)
    await frame(page, 'bilibili', 'bilibili-chart', [95, 6, 68], S, -0.1)
  },
  'the-climb': async (page) => {
    await corners(page, 'the-climb', 'climb', { cx: 37, cz: 38, h: 50, out: 20, look: 25 })
  },
  'nologo-ny': async (page) => {
    await corners(page, 'nologo-ny', 'ny', { cx: 78, cz: 110, h: 45, out: 15, look: 15 })
    await frame(page, 'nologo-ny', 'ny-spawn', [30, 1, 101], W, -0.35)
    await frame(page, 'nologo-ny', 'ny-portico', [44, 1, 101], W, -0.2)
    await frame(page, 'nologo-ny', 'ny-houston', [83, 1, 144], N, -0.45)
    await frame(page, 'nologo-ny', 'ny-mercer', [124, 1, 88], E + 0.35, -0.4)
    await frame(page, 'nologo-ny', 'ny-angelika', [124, 2, 132], -2.4, -0.15)
    await frame(page, 'nologo-ny', 'ny-houston-south', [60, 1, 130], S + 0.4, -0.3)
    await frame(page, 'nologo-ny', 'ny-court', [85, 24, 100], S, 0.2)
    await frame(page, 'nologo-ny', 'ny-office', [65, 16, 100], W, 0.1)
  },
  'patronus-sf': async (page) => {
    // The plot is padded 20 east and 48 north (PAD in patronus-sf.js).
    await corners(page, 'patronus-sf', 'sf', { cx: 100, cz: 98, h: 45, out: 30, look: 40 })
    await frame(page, 'patronus-sf', 'sf-spawn', [50, 0, 70], 1.23, -0.35)
    await frame(page, 'patronus-sf', 'sf-plaza', [64, 3, 94], 2.3, 0.3)
    await frame(page, 'patronus-sf', 'sf-lobby', [118, 1, 103], -2.3, 0.05)
    await frame(page, 'patronus-sf', 'sf-face', [106, 30, 8], S, -0.35)
    await frame(page, 'patronus-sf', 'sf-post-north', [60, 1, 64], N + 0.5, -0.35)
    await frame(page, 'patronus-sf', 'sf-market-east', [52, 1, 64], E + 0.6, -0.3)
  },
}

async function hubFrame(page, name, [x, y, z], heading, pitch = 0) {
  await page.evaluate(([x, y, z]) => {
    const noa = window.noa
    const body = noa.ents.getPhysics(noa.playerEntity).body
    body.gravityMultiplier = 0
    noa.ents.setPosition(noa.playerEntity, [x, y, z])
    body.velocity[0] = body.velocity[1] = body.velocity[2] = 0
  }, [x + 0.5, 136 + y, z + 0.5])
  await look(page, { heading, pitch })
  await page.waitForTimeout(2500)
  await waitFrames(page, 10)
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) })
}

test.describe('POI visual pass', () => {
  test('hub', async ({ page }) => {
    test.skip(!!ONLY && ONLY !== 'hub')
    test.setTimeout(300_000)
    await photoMode(page)
    const times = process.env.TIME ? [[Number(process.env.TIME), Number(process.env.TIME) > 12000 ? 'night' : 'day']] : [[6000, 'day'], [18000, 'night']]
    for (const [t, tag] of times) {
      await page.evaluate((t) => window.game.sky.setTime(t), t)
      await hubFrame(page, `hub-${tag}`, [0, 1, 11], N, 0.1)
      await hubFrame(page, `hub-${tag}-aerial`, [0, 28, 34], N, 0.7)
      await hubFrame(page, `hub-${tag}-sign`, [9, 1, 0], W - 0.45, 0.05)
    }
    await page.evaluate(() => window.game.sky.setTime(6000))
  })

  test.describe.configure({ timeout: 900_000 })
  test.afterEach(async ({ page }) => {
    await page.evaluate(() => { window.noa.ents.getPhysics(window.noa.playerEntity).body.gravityMultiplier = 1 })
    await leaveWorld(page)
  })
  for (const id of Object.keys(PLAN)) {
    test(id, async ({ page }) => {
      test.skip(!!ONLY && ONLY !== id)
      await go(page, id)
      await PLAN[id](page)
    })
  }
})
