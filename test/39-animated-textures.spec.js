import path from 'node:path'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { test, expect } from './fixtures.js'
import { grantOp, look, teleport, waitFrames, waitTicks, pinPlayer as pin, unpinPlayer } from './helpers/world.js'

// Animated water and lava. atlasIndex is baked per vertex at mesh time, so every numeric check is followed by a pixel check.
// Control: the same crops with terrainAnim paused, compared against a measured noise floor. The ocean is found by scanning, not by fixed coordinates.

const DOCS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'water')

// Small enough that a moving cloud at the horizon cannot count.
const CROP = { x: 480, y: 240, width: 320, height: 240 }

const crop = (page) => page.screenshot({ clip: CROP })

// Compare decoded pixels, not compressed bytes.
async function pixelDiff(a, b) {
  const [ra, rb] = await Promise.all([
    sharp(a).raw().toBuffer(), sharp(b).raw().toBuffer(),
  ])
  let n = 0
  for (let i = 0; i < ra.length; i++) if (ra[i] !== rb[i]) n++
  return n / ra.length
}

// page.screenshot can return the previously presented frame. Retry a bounded number of times; a frozen animation still fails.
async function freshCrop(page, prev) {
  let shot = await crop(page)
  for (let i = 0; prev && i < 5 && (await pixelDiff(prev, shot)) === 0; i++) {
    await waitFrames(page, 2)
    shot = await crop(page)
  }
  return shot
}

// A 21x21 fluid shell at y=200 near spawn, built through authority.requestFill. The real ocean streams in too slowly under software GL.
const Y0 = 199
const Y1 = 206
const EYE = [0.5, 201.6, 0.5]
const R = 8

async function fluidRoom(page, terrain, kind) {
  // Teleport first: setBlock is a no-op on an unloaded chunk.
  await teleport(page, ...EYE)
  await pin(page, ...EYE)
  await waitFrames(page, 20)
  await grantOp(page)
  await terrain.keep([-R, Y0, -R], [R, Y1, R])
  // Stop the daylight cycle through the game rule (main.js resets sky.setRunning from it every tick). Measured effect is nil; kept so a slow machine cannot drift the sun into the control.
  // resetWorld restores game rules.
  await page.evaluate(async () => {
    await window.game.authority.requestGamerule('doDaylightCycle', 'false')
  })
  // The cloud layer sits at y 192.33, under this room, and shows through the water floor. It drifts
  // on the real clock like vanilla's, so a slow capture (software GL) saw it move between two
  // frozen crops. Hidden here because the crops measure texture frames, not clouds.
  await page.evaluate(() => { window.game.sky.clouds.mesh.setEnabled(false) })
  await page.evaluate(async ([k, lo, hi, r]) => {
    const id = window.game.fluids.ids[k]
    await window.game.authority.requestFill({ from: [-r, lo, -r], to: [r, hi, r], id })
    // The air pocket keeps the camera out of underwater fog.
    await window.game.authority.requestFill({ from: [-2, lo, -2], to: [2, hi, 2], id: 0 })
  }, [kind, Y0, Y1, R])
  await page.evaluate(async () => { await window.game.authority.requestDeop() })
}

test.afterEach(async ({ page }) => {
  await unpinPlayer(page)
  await page.evaluate(() => {
    window.game.terrainAnim.setPaused(false)
    window.game.sky.clouds.mesh.setEnabled(true)
  })
})

test('the atlas carries every frame the animation table claims', async ({ page }) => {
  const layout = await page.evaluate(() => window.game.terrainAnim.layout.map(p => ({
    file: p.file, names: p.names.length, layers: p.layers,
    anims: p.anims.map(a => ({ name: a.name, index: a.index, base: a.base, frames: a.frames })),
  })))

  // Frames are appended after each page's regular materials so meshed chunks stay valid.
  const water = layout.flatMap(p => p.anims).find(a => a.name === 'water_still')
  const lava = layout.flatMap(p => p.anims).find(a => a.name === 'lava_still')
  expect(water).toMatchObject({ frames: 32 })
  expect(lava).toMatchObject({ frames: 20 })
  for (const page_ of layout) {
    for (const a of page_.anims) expect(a.base).toBeGreaterThanOrEqual(page_.names)
    expect(page_.layers).toBeLessThanOrEqual(192)
  }

  expect(await page.evaluate(() => window.game.terrainAnim.framesLoaded('water_still'))).toBe(true)
  expect(await page.evaluate(() => window.game.terrainAnim.framesLoaded('lava_still'))).toBe(true)
})

test('the clock runs on its own, without anyone stepping it', async ({ page }) => {
  // The only test on the real clock: catches the tick handler never being wired.
  const before = await page.evaluate(() => window.game.terrainAnim.tick)
  await waitTicks(page, 20)
  const after = await page.evaluate(() => window.game.terrainAnim.tick)
  expect(after).toBeGreaterThan(before)
})

test('lava ping-pongs through its explicit frame list', async ({ page }) => {
  // Lava's frame list runs 0..19 then 18..1, so frame is not tick % frames.
  const seq = await page.evaluate(() => {
    const { terrainAnim } = window.game
    const anim = terrainAnim.layout.flatMap(p => p.anims).find(a => a.name === 'lava_still')
    const out = []
    for (let t = 0; t < 76; t += 2) {
      const step = Math.floor(t / anim.frametime) % anim.order.length
      out.push(anim.order[step])
    }
    return out
  })
  expect(seq.slice(0, 20)).toEqual([...Array(20).keys()])
  expect(seq.slice(20)).toEqual([...Array(18).keys()].map(i => 18 - i))
})

test('water animates, and freezing it is the control that proves the measurement', async ({ page, terrain }) => {
  // CE has no water art: build-textures.mjs stands one ice tile in for water_still and loops it
  // across all 32 frame layers, so there is no animation on screen to measure. REFI (deploy, CI)
  // and vanilla both animate.
  const textures = readFileSync(new URL('../public/textures/.source', import.meta.url), 'utf8').trim()
  test.skip(textures === 'ce', 'the CE texture set has no water art, only a one-frame ice stand-in')
  await fluidRoom(page, terrain, 'water')
  await look(page, { heading: 0, pitch: 0 })
  await waitFrames(page, 20)

  // advance(ms) is the tick handler's own path; stepping by hand removes wall-clock dependence.
  const step = async (ms) => {
    await page.evaluate(n => window.game.terrainAnim.advance(n), ms)
    await waitFrames(page, 2)
  }

  const moving = []
  for (let i = 0; i < 4; i++) {
    moving.push(await crop(page))
    await step(8 * 50)
  }

  expect(await page.evaluate(() => window.game.terrainAnim.layerOf('water_still')))
    .toBeGreaterThan(0)

  // Strip written before the assertions so a failure leaves something to look at.
  await sharp({
    create: {
      width: CROP.width * moving.length, height: CROP.height,
      channels: 4, background: { r: 0, g: 0, b: 0, alpha: 1 },
    },
  })
    .composite(moving.map((buf, i) => ({ input: buf, left: i * CROP.width, top: 0 })))
    .png().toFile(path.join(DOCS, 'anim-water-frames.png'))

  // Every consecutive pair must differ.
  const deltas = []
  for (let i = 1; i < moving.length; i++) deltas.push(await pixelDiff(moving[i - 1], moving[i]))
  for (const [i, d] of deltas.entries()) {
    expect(d, `frames ${i}->${i + 1} identical (all: ${deltas.join(', ')})`).toBeGreaterThan(0.05)
  }

  await page.evaluate(() => window.game.terrainAnim.setPaused(true))
  await waitFrames(page, 3)

  // The capture noise floor is not zero (translucent depth-sort ties): chromium about 0.005, webkit about 0.001 of bytes. Moving pairs run 0.3 to 0.7.
  // Frozen must sit near the floor (cap 0.02) and far under this run's own moving deltas.
  const floor = await pixelDiff(await crop(page), await crop(page))
  const frozen = [await crop(page)]
  for (let i = 0; i < 3; i++) { await step(8 * 50); frozen.push(await crop(page)) }
  const held = []
  for (let i = 1; i < frozen.length; i++) held.push(await pixelDiff(frozen[i - 1], frozen[i]))

  const worst = Math.max(...held)
  expect(worst, `frozen water moved (floor ${floor}, pairs ${held.join(', ')})`)
    .toBeLessThan(0.02)
  expect(Math.min(...deltas) / worst,
    `frozen and moving are the same size, so this measures nothing ` +
    `(moving ${deltas.join(', ')}, frozen ${held.join(', ')})`)
    .toBeGreaterThan(20)
})

test('lava animates too, from the same one uniform', async ({ page, terrain }) => {
  await fluidRoom(page, terrain, 'lava')
  await look(page, { heading: 0, pitch: 0 })
  await waitFrames(page, 20)

  // Four frames waited: at two, webkit sometimes returned the previous presented frame.
  const shots = []
  for (let i = 0; i < 3; i++) {
    shots.push(await freshCrop(page, shots[i - 1]))
    await page.evaluate(() => window.game.terrainAnim.advance(6 * 50))
    await waitFrames(page, 4)
  }
  await sharp({
    create: {
      width: CROP.width * shots.length, height: CROP.height,
      channels: 4, background: { r: 0, g: 0, b: 0, alpha: 1 },
    },
  })
    .composite(shots.map((buf, i) => ({ input: buf, left: i * CROP.width, top: 0 })))
    .png().toFile(path.join(DOCS, 'anim-lava-frames.png'))

  for (let i = 1; i < shots.length; i++) {
    expect(await pixelDiff(shots[i - 1], shots[i]), `lava frame ${i} is identical`).toBeGreaterThan(0.05)
  }
})
