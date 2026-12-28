/*
 * POI BUILDS, EACH IN ITS OWN WORLD, PHOTOGRAPHED.
 *
 * Each module in src/builds/poi/ is stamped alone into a superflat sized to
 * its meta.size (test/helpers/poiStamp.js) and registered as a dimension at
 * runtime, the same trick test/helpers/previewWorld.js uses. The frames go to
 * docs/pois/shots/ (or OUT_DIR). Evidence, not assertions, beyond "it stamped
 * and placed blocks".
 */
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { test, expect } from './fixtures.js'
import { waitTicks, waitFrames, look, teleport, useGamemode, doubleTapFly, HEADING } from './helpers/world.js'
import { poiWorldXYZ, POI_MARGIN, POI_ORIGIN_X, POI_ORIGIN_Z } from './helpers/poiLayout.js'

const SHOTS = process.env.OUT_DIR
  ?? path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'pois', 'shots')

async function enterPoi(page, id) {
  const res = await page.evaluate(async ([id, M, ox, oz]) => {
    const mod = await import('/test/helpers/poiStamp.js')
    const { island, dimensions: dims } = mod
    const name = `preview-poi-${id}`
    const { meta } = mod.POIS[id]
    const sx = M + meta.spawn.x - ox, sz = M + meta.spawn.z - oz
    island.WORLDS[name] = {
      sizeX: meta.size.x + 2 * M, sizeZ: meta.size.z + 2 * M,
      originX: ox, originZ: oz, surfaceY: 136, drop: 2, spawnX: sx, spawnZ: sz,
    }
    if (!dims.DIMENSIONS[name]) {
      dims.DIMENSIONS[name] = {
        name, id: 'minecraft:overworld',
        generate: () => mod.poiPatch(id), sky: null, fog: { density: 0 },
      }
    }
    const t0 = performance.now()
    const r = await window.game.dimensions.enter(name)
    return { ...r, ms: performance.now() - t0, placed: window.game.terrain?.placed }
  }, [id, POI_MARGIN, POI_ORIGIN_X, POI_ORIGIN_Z])
  if (!res.ok) throw new Error(`enterPoi ${id}: ${res.error}`)
  return res
}

async function frame(page, name, [x, y, z], { heading = 0, pitch = 0 } = {}) {
  const [wx, wy, wz] = poiWorldXYZ(x, y, z)
  await teleport(page, wx + 0.5, wy, wz + 0.5)
  await waitTicks(page, 20)
  await look(page, { heading, pitch })
  await waitFrames(page, 30)
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) })
}

const E = HEADING.eastMinusX, W = HEADING.westPlusX, N = HEADING.northMinusZ, S = HEADING.southPlusZ

test.describe('POI builds in isolation', () => {
  test('omaha: Millard North High School', async ({ page }) => {
    test.setTimeout(400_000)
    await enterPoi(page, 'omaha')
    await useGamemode(page, 'creative')
    await doubleTapFly(page)
    await frame(page, 'omaha-arrival', [5, 1, 122], { heading: W, pitch: -0.12 })
    await frame(page, 'omaha-three-quarter', [14, 8, 80], { heading: W + 0.6, pitch: -0.05 })
    await frame(page, 'omaha-canopy', [30, 1, 125], { heading: W, pitch: -0.25 })
    await frame(page, 'omaha-commons', [47, 1, 120], { heading: W, pitch: -0.15 })
    await frame(page, 'omaha-corridor', [54, 1, 60], { heading: N, pitch: 0 })
    await frame(page, 'omaha-gym', [80, 8, 26], { heading: S + 0.3, pitch: 0.35 })
    await frame(page, 'omaha-natatorium', [96, 6, 22], { heading: S + 0.2, pitch: 0.4 })
    await frame(page, 'omaha-stadium', [40, 12, 196], { heading: W + 0.5, pitch: 0.2 })
    await frame(page, 'omaha-aerial', [-20, 55, 110], { heading: W, pitch: 0.55 })
    await frame(page, 'omaha-aerial-se', [10, 50, 250], { heading: W + 2.4, pitch: 0.4 })
  })

  test('harvard: Science Center and plaza', async ({ page }) => {
    test.setTimeout(400_000)
    await enterPoi(page, 'harvard')
    await useGamemode(page, 'creative')
    await doubleTapFly(page)
    await frame(page, 'harvard-arrival', [93, 1, 152], { heading: N, pitch: -0.12 })
    await frame(page, 'harvard-fountain', [93, 2, 136], { heading: N + 0.3, pitch: 0.05 })
    await frame(page, 'harvard-plaza-wide', [150, 6, 140], { heading: N + 0.9, pitch: -0.1 })
    await frame(page, 'harvard-from-oxford', [3, 2, 120], { heading: N + 0.6, pitch: -0.3 })
    await frame(page, 'harvard-arcade', [120, 1, 92], { heading: N, pitch: -0.05 })
    await frame(page, 'harvard-cabot', [50, 1, 90], { heading: N + 0.4, pitch: 0 })
    await frame(page, 'harvard-lecture-hall', [128, 1, 52], { heading: W, pitch: -0.1 })
    await frame(page, 'harvard-courtyard', [54, 2, 57], { heading: N, pitch: -0.2 })
    await frame(page, 'harvard-aerial', [100, 60, 175], { heading: N, pitch: 0.55 })
    await frame(page, 'harvard-aerial-sw', [170, 50, 170], { heading: N + 0.7, pitch: 0.45 })
  })
})
