import { test, expect } from './fixtures.js'
import {
  chatCommand, grantOp, useGamemode, teleport, look, waitTicks, waitFrames,
  measureFps, settleOnGround, OP_PASSPHRASE, SURFACE_Y,
} from './helpers/world.js'
import { shot } from './helpers/shots.js'

// Weather (rain volume, cloud slab, storm clock, lightning), measured on the live window.game.weather only.
// A verifier that installs its own system ends up measuring a copy. /weather parsing is in 11-commands, cloud drift in 07-daynight.

const CLOUD_Y = 192.33
const CLOUD_CELL = 12
const CLOUD_DEPTH = 4

// Ramps are 0.01 per Minecraft tick in real time; noa ticks at 30 Hz, so a full ramp is about 150 ticks. 200 leaves room for a stalled frame.
const RAMP_TICKS = 200

const weatherState = (page) => page.evaluate(() => {
  const w = window.game.weather
  return {
    kind: w.kind,
    rainLevel: w.rainLevel,
    thunderLevel: w.thunderLevel,
    isRaining: w.isRaining(),
    isThundering: w.isThundering(),
  }
})

// Weather is op-gated and resetWorld deops between tests.
async function requestWeather(page, kind, duration = 12000) {
  await grantOp(page)
  const r = await page.evaluate(([k, d]) =>
    window.game.authority.requestWeather(k, d), [kind, duration])
  expect(r.ok, `requestWeather(${kind}) was refused: ${r.error}`).toBe(true)
}

// Poll the published level instead of waiting a fixed time.
async function stormArrives(page, kind) {
  await requestWeather(page, kind)
  await page.waitForFunction(([k]) => {
    const w = window.game.weather
    return k === 'thunder' ? w.isThundering() : w.rainLevel > 0.99
  }, [kind], { timeout: 30_000, polling: 50 })
}

async function skyClears(page) {
  await requestWeather(page, 'clear', 24000)
  await page.waitForFunction(() => window.game.weather.rainLevel === 0,
    null, { timeout: 30_000, polling: 50 })
}

// resetWorld does not reset weather. At file scope: a describe-level hook would run before any rain fell.
test.afterAll(async ({ world }) => {
  await skyClears(world.page)
  await world.page.evaluate(async (pass) => {
    const a = window.game.authority
    await a.requestOp(pass)
    await a.requestGamerule('doWeatherCycle', 'true')
    await a.requestDeop()
  }, OP_PASSPHRASE)
})

test.describe('weather', () => {
  test('main.js installed the weather system', async ({ page }) => {
    const installed = await page.evaluate(() =>
      typeof window.game.weather?.isRaining === 'function')
    expect(installed, 'window.game.weather is not the live system').toBe(true)
  })

  test('/weather takes vanilla\'s duration units', async ({ page }) => {
    await grantOp(page)
    const out = await chatCommand(page, '/weather thunder 1d')
    expect(out.map(l => l.text).join(' | '),
      'a duration in days was not accepted').toContain('Set the weather to rain & thunder')
  })

  test('doWeatherCycle false freezes the weather clock', async ({ page }) => {
    await grantOp(page)
    // doWeatherCycle gates only the countdown, as in vanilla; only timeLeft can see it.
    await chatCommand(page, '/gamerule doWeatherCycle false')
    const frozen = await page.evaluate(() => window.game.weather.timeLeft)
    await waitTicks(page, 40)
    const stillFrozen = await page.evaluate(() => window.game.weather.timeLeft)
    expect(stillFrozen, `clock ran from ${frozen} to ${stillFrozen} with the rule off`)
      .toBe(frozen)

    await chatCommand(page, '/gamerule doWeatherCycle true')
    const runningA = await page.evaluate(() => window.game.weather.timeLeft)
    await waitTicks(page, 40)
    const runningB = await page.evaluate(() => window.game.weather.timeLeft)
    // 40 noa ticks is about 27 Minecraft ticks.
    expect(runningB, `clock only moved ${(runningA - runningB).toFixed(1)} ticks`
      + ' with the rule back on').toBeLessThan(runningA - 10)
  })
})

test.describe('cloud layer', () => {
  const readClouds = (page) => page.evaluate(() => {
    const scene = window.noa.rendering.getScene()
    const c = window.game.sky.clouds
    return {
      named: scene.meshes.filter(m => m.name === 'clouds').length,
      withCloudMat: scene.meshes.filter(m => m.material?.name === 'cloud-mat').length,
      cells: c.cells,
      quads: c.quads,
      height: c.height,
      cell: c.cell,
      depth: c.depth,
      registered: !!c.mesh.metadata?.noa_added_to_scene,
    }
  })

  test('the whole sky is one mesh, registered with noa\'s octree',
    async ({ page }) => {
      const c = await readClouds(page)
      expect(c.named, `${c.named} meshes named 'clouds'`).toBe(1)
      expect(c.withCloudMat, `${c.withCloudMat} meshes using cloud-mat`).toBe(1)
      // A mesh not in noa's octree is silently never drawn.
      expect(c.registered, 'the cloud mesh is not in noa\'s octree').toBe(true)
    })

  test('it is a 3D slab of 12-block cells at vanilla\'s altitude',
    async ({ page }) => {
      const c = await readClouds(page)
      expect(c.cell, `cell size ${c.cell}`).toBe(CLOUD_CELL)
      expect(c.depth, `slab thickness ${c.depth}`).toBe(CLOUD_DEPTH)
      expect(Math.abs(c.height - CLOUD_Y), `clouds sit at y=${c.height}`)
        .toBeLessThan(0.001)
      // Boxes naively cost six faces a cell; fewer proves shared faces were dropped.
      expect(c.quads, `${c.quads} quads for ${c.cells} cells`
        + ` (uncalled-for would be ${c.cells * 6})`).toBeLessThan(c.cells * 6)
    })

  test('the layer holds world altitude through a jump', async ({ page }) => {
    const sample = await page.evaluate(() => new Promise((resolve) => {
      const noa = window.noa
      const mesh = window.game.sky.clouds.mesh
      const ys = []
      const body = noa.ents.getPhysics(noa.playerEntity).body
      let n = 0
      const fn = () => {
        if (n === 2) body.applyImpulse([0, 8, 0])
        // Mesh position is in noa's rebased local frame; the world altitude must hold still.
        const g = noa.localToGlobal([mesh.position.x, mesh.position.y, mesh.position.z], [])
        ys.push(g[1])
        if (++n >= 40) { noa.off('tick', fn); resolve(ys) }
      }
      noa.on('tick', fn)
    }))
    const spread = Math.max(...sample) - Math.min(...sample)
    expect(spread, `layer moved ${spread.toExponential(2)} blocks over a jump`)
      .toBeLessThan(0.001)
  })

  test('the clouds look like Minecraft\'s', async ({ page }) => {
    await look(page, { pitch: -0.30 })
    await shot(page, 'clouds-noon')
    await look(page, { pitch: -0.75 })
    await shot(page, 'clouds-underside')
  })
})

test.describe('rain', () => {
  test('rain ramps to full in five seconds', async ({ page }) => {
    await skyClears(page)
    await requestWeather(page, 'rain')
    await waitTicks(page, RAMP_TICKS)
    const w = await weatherState(page)
    expect(w.rainLevel, `rain level ${w.rainLevel.toFixed(2)} after the ramp`)
      .toBeGreaterThan(0.95)
    expect(w.isRaining, 'a world at full rain level does not read as raining')
      .toBe(true)
  })

  test('the volume is one mesh drawing from a pool that recycles',
    async ({ page, flatGround }) => {
      // Spawn is under forest canopy with no open 21x21 patch, so build one.
      await flatGround.build()
      await stormArrives(page, 'rain')

      // particles.js sweeps an eighth of the 441 columns per frame after a vertical move; wait for the sweep.
      await waitFrames(page, 16)
      const r = await page.evaluate(() => {
        const rain = window.game.weather.rain
        const scene = window.noa.rendering.getScene()
        const meshes = scene.meshes.filter(m => m.name === 'rain')
        return {
          meshes: meshes.length,
          verts: meshes[0].getTotalVertices(),
          live: rain.live,
          capacity: rain.capacity,
          recycled: rain.recycled,
          open: rain.openColumns,
          columns: rain.columns,
          at: [...window.noa.ents.getPositionData(window.noa.playerEntity).position],
        }
      })
      expect(r.meshes, `${r.meshes} meshes named 'rain'`).toBe(1)
      expect(r.live, `${r.live} live drops of a ${r.capacity} pool`)
        .toBeLessThanOrEqual(r.capacity)
      // Slots are swap-removed and refilled, never allocated: recycled must climb while the buffer stays capacity x 4.
      expect(r.recycled, 'no slot was ever reused').toBeGreaterThan(0)
      expect(r.verts, `buffer is ${r.verts} verts for a ${r.capacity} pool`)
        .toBe(r.capacity * 4)
      expect(r.open, `${r.open} of ${r.columns} columns unsheltered under open sky,`
        + ` standing at ${r.at.map(v => v.toFixed(1)).join(', ')}`)
        .toBe(r.columns)

      await look(page, { heading: 0.8, pitch: -0.05 })
      await shot(page, 'rain')
    })

  test('the rain bed plays while it is raining', async ({ page }) => {
    await stormArrives(page, 'rain')
    // Autoplay gate: AudioContext needs a trusted gesture; KeyZ is unbound (helpers/audio.js).
    await page.keyboard.press('KeyZ')
    await page.waitForFunction(() => window.game.sounds.state === 'running',
      null, { timeout: 15_000, polling: 50 })
    const bed = await page.evaluate(() => window.game.weather.ambience.running)
    expect(bed, 'the rain ambience bed never started').toBe(true)
  })

  test('no rain falls under a roof, and the player reads as sheltered',
    async ({ page, terrain }) => {
      await stormArrives(page, 'rain')
      const roof = await page.evaluate(async () => {
        const p = window.noa.ents.getPositionData(window.noa.playerEntity).position
        return {
          x: Math.floor(p[0]), y: Math.floor(p[1]), z: Math.floor(p[2]),
          top: Math.floor(p[1]) + 4,
        }
      })
      await terrain.keep(
        [roof.x - 4, roof.top, roof.z - 4], [roof.x + 4, roof.top, roof.z + 4])
      await grantOp(page)
      await page.evaluate(async ({ x, z, top }) => {
        await window.game.authority.requestFill({
          from: [x - 4, top, z - 4], to: [x + 4, top, z + 4], id: window.game.itemId('planks'),
        })
      }, roof)

      // Wait in frames: the footprint rescan is an eighth per rendered frame. 24 frames is three sweeps.
      await waitFrames(page, 24)

      const sheltered = await page.evaluate(({ x, z, top }) => {
        const rain = window.game.weather.rain
        const pos = rain.mesh.getVerticesData('position')
        const col = rain.mesh.getVerticesData('color')
        // Positions are world coordinates. Retired slots are blanked by alpha, so check alpha or you count ghosts.
        let under = 0, above = 0
        const strays = []
        for (let i = 0, c = 0; i < pos.length; i += 12, c += 16) {
          if (col[c + 3] <= 0) continue
          // Quad centre, not corner 0, since drops are billboarded.
          const px = (pos[i] + pos[i + 3]) / 2
          const py = pos[i + 1]
          const pz = (pos[i + 2] + pos[i + 5]) / 2
          if (!(px >= x - 4 && px < x + 5 && pz >= z - 4 && pz < z + 5)) continue
          if (py < top) { under++; strays.push([+px.toFixed(2), +py.toFixed(2), +pz.toFixed(2)]) }
          else above++
        }
        return { under, above, strays: strays.slice(0, 5), sheltered: rain.sheltered }
      }, roof)

      // Assert the sample first, or no rain at all passes.
      expect(sheltered.above,
        'no drops landed on the roof either, so the count below proves nothing')
        .toBeGreaterThan(0)
      expect(sheltered.under, `${sheltered.under} drops under the roof`
        + ` (${sheltered.above} landing on top of it): ${JSON.stringify(sheltered.strays)}`)
        .toBe(0)
      // Vanilla muffles rain audio when the heightmap above is higher than you; that is separate from the drops.
      expect(sheltered.sheltered, 'the player does not read as sheltered under a roof')
        .toBe(true)

      await look(page, { heading: 0.8, pitch: -0.05 })
      await shot(page, 'rain-sheltered')
    })

  // Clear, rain, clear: the recovery number proves the cost is the rain.
  test('rain costs less than a third of the frame rate', async ({ page }) => {
    await skyClears(page)
    const clearA = await measureFps(page, 2000)

    await stormArrives(page, 'rain')
    const raining = await measureFps(page, 2000)

    await skyClears(page)
    const clearB = await measureFps(page, 2000)

    const worst = Math.min(clearA, clearB)
    expect(raining, `${clearA.toFixed(1)} / ${clearB.toFixed(1)} fps clear,`
      + ` ${raining.toFixed(1)} fps raining (software GL)`)
      .toBeGreaterThan(worst * 0.66)
  })
})

test.describe('thunder', () => {
  test('a thunderstorm darkens the world past rain alone', async ({ page }) => {
    await stormArrives(page, 'thunder')
    const storm = await page.evaluate(() => ({
      light: window.noa.rendering.light.intensity,
      thunder: window.game.weather.thunderLevel,
    }))
    const w = await weatherState(page)
    expect(w.isThundering, 'a thunderstorm does not read as thundering').toBe(true)
    // At noon rain alone takes light to about 0.8; only thunder goes lower.
    expect(storm.light, `light ${storm.light.toFixed(3)} at thunder level`
      + ` ${storm.thunder.toFixed(2)}`).toBeLessThan(0.75)
  })

  test('lightning washes the sky and the light', async ({ page }) => {
    await stormArrives(page, 'thunder')
    const read = () => page.evaluate(() => ({
      sky: window.noa.rendering.getScene().clearColor.asArray().slice(0, 3),
      light: window.noa.rendering.light.intensity,
    }))
    const dark = await read()

    // Forced strike (natural odds about one per 500 ticks), sampled on the next tick: the flash lasts two Minecraft ticks.
    const lit = await page.evaluate(() => new Promise((resolve) => {
      window.game.weather.strike()
      const fn = () => {
        window.noa.off('tick', fn)
        resolve({
          sky: window.noa.rendering.getScene().clearColor.asArray().slice(0, 3),
          light: window.noa.rendering.light.intensity,
          bolts: window.game.weather.bolts,
        })
      }
      window.noa.on('tick', fn)
    }))

    expect(lit.sky[2], `sky blue ${dark.sky[2].toFixed(2)} -> ${lit.sky[2].toFixed(2)}`)
      .toBeGreaterThan(dark.sky[2] + 0.1)
    expect(lit.light, `light ${dark.light.toFixed(2)} -> ${lit.light.toFixed(2)}`)
      .toBeGreaterThan(dark.light + 0.15)
    expect(lit.bolts, 'strike() did not count a bolt').toBeGreaterThan(0)

    await look(page, { heading: 0.8, pitch: -0.05 })
    // Held open with a tick handler; a software-GL screenshot outlasts a two-tick flash.
    await page.evaluate(() => {
      window.__flash = () => window.game.weather.strike()
      window.noa.on('tick', window.__flash)
    })
    await waitTicks(page, 3)
    await shot(page, 'thunder')
    await page.evaluate(() => { window.noa.off('tick', window.__flash) })
  })
})

test.describe('the sky from elsewhere', () => {
  test('the clouds from above and at dusk', async ({ page }) => {
    await skyClears(page)
    await useGamemode(page, 'spectator')
    await teleport(page, 0, 235, 0)
    await waitTicks(page, 20)
    await look(page, { heading: 0.6, pitch: 0.55 })
    await shot(page, 'clouds-above')

    await useGamemode(page, 'survival')
    await teleport(page, 0, SURFACE_Y + 1, 0)
    await settleOnGround(page)
    // 12200 is just past sunset, where cloud tint and sky gradient disagree most.
    await page.evaluate(() => window.game.sky.setTime(12200))
    await waitTicks(page, 20)
    await look(page, { pitch: -0.32 })
    await shot(page, 'clouds-sunset')
  })
})
