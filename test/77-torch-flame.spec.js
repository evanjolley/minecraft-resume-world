import { test, expect } from './fixtures.js'
import {
  waitTicks, waitFrames, teleport, look, useGamemode, doubleTapFly, setBlock, getBlock,
  ID, HEADING, isFlying,
} from './helpers/world.js'
import { shot, shotRegion } from './helpers/shots.js'

// torch.png has no .mcmeta in 1.21.8; vanilla flame is TorchBlock.animateTick FLAME particles. Motion tests compare frames, screenshots are for humans.

/** Mid-air, the same reasoning 66-torch gives for its room: nothing to break. */
const PY = 200
const CX = 40
const CZ = 20
const MIDNIGHT = 18000

// Duplicated from blocks.js on purpose so a renumber fails loudly.
const TORCH = 655
const WALL_TORCH = { north: 656, south: 657, east: 658, west: 659 }

const flames = (page) => page.evaluate(() => window.game.particles.flames)
const blockParticles = (page) => page.evaluate(
  () => window.game.particles.live - window.game.particles.flames)

// Wait for the chunk to exist first: noa.setBlock into an unloaded chunk is a silent no-op.
async function room(page, terrain, r = 8) {
  // Register the box before writing so the fixture restores it on failure (specs share one world). x+62 covers the falloff pad.
  await terrain.keep([CX - r - 1, PY - 1, CZ - r - 1], [CX + 62, PY + 8, CZ + r + 1])
  await useGamemode(page, 'creative')
  // doubleTapFly toggles, and specs share one world.
  if (!await isFlying(page)) await doubleTapFly(page)
  await teleport(page, CX + 0.5, PY + 2, CZ + 0.5)
  await page.waitForFunction(([x, y, z]) => {
    const w = window.noa.world
    const CS = w._chunkSize
    const c = w._storage.getChunkByIndexes(
      Math.floor(x / CS), Math.floor(y / CS), Math.floor(z / CS))
    return !!c && !c.isDisposed
  }, [CX, PY, CZ], { timeout: 20_000 })

  await page.evaluate(([cx, cz, y, rr, stone, air]) => {
    for (let dx = -rr; dx <= rr; dx++) {
      for (let dz = -rr; dz <= rr; dz++) {
        window.noa.setBlock(stone, cx + dx, y, cz + dz)
        for (let dy = 1; dy <= 6; dy++) window.noa.setBlock(air, cx + dx, y + dy, cz + dz)
      }
    }
    for (let dz = -rr; dz <= rr; dz++) {
      for (let dy = 1; dy <= 3; dy++) window.noa.setBlock(stone, cx - rr, y + dy, cz + dz)
    }
  }, [CX, CZ, PY, r, ID.stone, ID.air])
  await waitTicks(page, 4)
}

// The emitter samples a 31-block box, so leftover torches skew per-torch counts.
async function clearTorches(page, r = 8) {
  await page.evaluate(([cx, cz, y, rr, air, torch]) => {
    for (let dx = -rr; dx <= rr; dx++) {
      for (let dz = -rr; dz <= rr; dz++) {
        for (let dy = 0; dy <= 7; dy++) {
          const id = window.noa.getBlock(cx + dx, y + dy, cz + dz)
          if (id >= torch && id <= torch + 4) window.noa.setBlock(air, cx + dx, y + dy, cz + dz)
        }
      }
    }
  }, [CX, CZ, PY, r, ID.air, TORCH])
  await drained(page)
}

// Wait, never sleep: particles.js clamps dt to 0.05s, so on software GL flames outlive their torch by seconds.
const drained = (page) => page.waitForFunction(
  () => window.game.particles.flames === 0, null, { timeout: 20_000 })

const night = (page) => page.evaluate((t) => window.game.sky.setTime(t), MIDNIGHT)

// Peak, not one sample: spawning is Poisson and a single read is zero about 5% of the time.
const peakFlames = (page, ms = 1500) => page.evaluate((duration) => new Promise((resolve) => {
  let peak = 0, total = 0, n = 0
  const t0 = performance.now()
  const step = () => {
    const f = window.game.particles.flames
    if (f > peak) peak = f
    total += f; n++
    if (performance.now() - t0 < duration) requestAnimationFrame(step)
    else resolve({ peak, mean: +(total / n).toFixed(2), samples: n })
  }
  requestAnimationFrame(step)
}), ms)

test('the torch flame is particles, and the torch texture is not animated', async ({ page, terrain }) => {
  await room(page, terrain)
  await night(page)

  const layers = await page.evaluate(() => ({
    lava: window.game.terrainAnim.layerOf('lava_still'),
    torch: window.game.terrainAnim.layerOf('torch'),
  }))
  expect(layers.lava).toBeGreaterThanOrEqual(0)
  expect(layers.torch).toBe(-1)

  await setBlock(page, TORCH, CX, PY + 1, CZ)
  await teleport(page, CX + 2.5, PY + 1, CZ + 0.5)
  await waitTicks(page, 10)

  const { peak, mean, samples } = await peakFlames(page, 2500)
  // Low bar: CPU raster runs about 5 fps.
  expect(samples).toBeGreaterThan(3)
  expect(peak).toBeGreaterThan(0)
  console.log(`  one torch at 2 blocks: peak ${peak} live flames, mean ${mean}`)
})

test('one torch burns at roughly vanilla\'s rate, and stops existing at distance', async ({ page, terrain }) => {
  await room(page, terrain)
  await night(page)
  await setBlock(page, TORCH, CX, PY + 1, CZ)
  await teleport(page, CX + 0.5, PY + 1, CZ + 0.5)
  await waitTicks(page, 20)

  // Vanilla: 667*(1/16^3+1/32^3) = 0.183 picks/tick, about 4 live flames. Band is wide for Poisson spread and the dt clamp inflating counts on slow GL (about 12).
  const { peak, mean } = await peakFlames(page, 2500)
  console.log(`  one torch underfoot: peak ${peak}, mean ${mean} (vanilla predicts ~4)`)
  expect(peak).toBeGreaterThanOrEqual(1)
  expect(peak).toBeLessThanOrEqual(30)

  // Pick distribution is zero past 31 blocks. The landing pad stops the player falling toward island torches.
  await page.evaluate(([x, y, z, stone]) => {
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) window.noa.setBlock(stone, x + dx, y, z + dz)
    }
  }, [CX + 60, PY, CZ, ID.stone])
  await teleport(page, CX + 60.5, PY + 1, CZ + 0.5)
  await drained(page)
  expect(await flames(page)).toBe(0)
})

/**
 * How many pixels of a crop are FLAME-coloured.
 *
 * NOT the mean colour of the crop, which is what this measured first and which
 * passed for the wrong reason: the eight readings came back 33.59, 33.67,
 * 33.71 ... 33.93 -- a monotonic climb, because the sky was still brightening
 * out of midnight. A trend is not a flicker, and a probe that cannot tell them
 * apart would pass just as happily against a flame painted on the torch.
 *
 * A warm-pixel count cannot drift that way. Nothing else in a dark stone room
 * is orange, the count moves with how many flames are alive and how big they
 * are, and a global lighting change lifts every pixel together and so moves
 * the count by nothing.
 */
async function warmPixels(page, clip) {
  const buf = await page.screenshot({ clip })
  return page.evaluate((url) => new Promise((resolve) => {
    const img = new Image()
    img.onload = () => {
      const c = document.createElement('canvas')
      c.width = img.width; c.height = img.height
      const ctx = c.getContext('2d')
      ctx.drawImage(img, 0, 0)
      const d = ctx.getImageData(0, 0, c.width, c.height).data
      let n = 0
      for (let i = 0; i < d.length; i += 4) {
        if (d[i] > 140 && d[i] - d[i + 2] > 60) n++
      }
      resolve(n)
    }
    img.src = url
  }), `data:image/png;base64,${buf.toString('base64')}`)
}

test('the flame is different from one frame to the next', async ({ page, terrain }) => {
  await room(page, terrain)
  await night(page)
  await clearTorches(page)

  // Eye is 1.62 above feet, so a torch at 202 puts its flame level with the eye. A floor torch would sit in the hotbar.
  await page.evaluate(([cx, cy, cz, stone]) => {
    window.noa.setBlock(stone, cx, cy, cz)
  }, [CX, PY + 1, CZ, ID.stone])
  await setBlock(page, TORCH, CX, PY + 2, CZ)
  await teleport(page, CX + 0.5, PY + 1, CZ + 3.5)
  await look(page, { heading: HEADING.northMinusZ, pitch: 0 })
  await waitTicks(page, 20)

  const clip = { x: 1280 / 2 - 110, y: 720 / 2 - 110, width: 220, height: 220 }

  const frames = []
  for (let i = 0; i < 10; i++) {
    frames.push(await warmPixels(page, clip))
    // Ticks and a new frame: a loaded WebKit can tick without drawing, and two shots of one frame read the same.
    await waitTicks(page, 2)
    await waitFrames(page, 2)
  }

  expect(frames.length).toBe(10)
  expect(Math.max(...frames), 'no flame in the crop at all').toBeGreaterThan(0)

  const spread = Math.max(...frames) - Math.min(...frames)
  const distinct = new Set(frames).size
  console.log(`  warm pixels across 10 frames: ${frames.join(', ')} -> spread ${spread}, ${distinct} distinct`)
  // Painted texture gives identical readings; a flicker gives a spread.
  expect(distinct).toBeGreaterThan(2)
  expect(spread).toBeGreaterThan(3)

  await shotRegion(page, 'torch-flame-close', clip)
  await shot(page, 'torch-flame-dark-room')
})


// A lit stone block is the pixel ruler. 1.21.8: quadSize 0.1..0.2 is a half-extent; flame.png paints 4 of 8 columns, so visible flame is 0.1..0.2 blocks (0.8x..1.6x the 0.125 post).
const RULER_D = 2.0                    // camera to the torch's own plane
const D_POST = 22.5 - 20.5625          // camera to the post's front face
const PPB_AT = (px1_5, d) => px1_5 * 1.5 / d

// White-hot: flame.png's pale base (255,245,198) and its near-white neighbours, never the orange or red body.
const isHot = (p) => p[2] >= 120

async function pixels(page, buf) {
  return page.evaluate((url) => new Promise((resolve) => {
    const img = new Image()
    img.onload = () => {
      const c = document.createElement('canvas')
      c.width = img.width; c.height = img.height
      c.getContext('2d').drawImage(img, 0, 0)
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data
      resolve({ d: Array.from(d), W: c.width, H: c.height })
    }
    img.src = url
  }), `data:image/png;base64,${buf.toString('base64')}`)
}

function analyse(im, kind) {
  const P = (x, y) => { const o = (y * im.W + x) * 4; return [im.d[o], im.d[o+1], im.d[o+2]] }
  const centreRun = (y, test) => {
    const runs = []; let a = -1
    for (let x = 380; x < 900; x++) {
      const m = test(P(x, y))
      if (m && a < 0) a = x
      if ((!m || x === 899) && a >= 0) { runs.push([a, m ? x : x - 1]); a = -1 }
    }
    if (!runs.length) return { w: 0 }
    runs.sort((p, q) => Math.abs((p[0]+p[1])/2 - 640) - Math.abs((q[0]+q[1])/2 - 640))
    return { x0: runs[0][0], x1: runs[0][1], w: runs[0][1] - runs[0][0] + 1 }
  }
  // Includes the white-hot base (255,245,198); r >= 230 excludes the post (160,90,0).
  const flame = ([r, g, b]) => r >= 230 && r >= g && g >= b
  const post = ([r, g, b]) => r + g + b > 70 && r >= g && g >= b && r < 230
  const grey = ([r, g, b]) => r + g + b > 150 && Math.abs(r - g) < 18 && Math.abs(g - b) < 18

  if (kind === 'ruler') {
    let best = 0
    for (let y = 300; y < 361; y++) best = Math.max(best, centreRun(y, grey).w)
    return { rulerPx: best }
  }

  let widest = 0, top = -1, bot = -1
  for (let y = 200; y < 368; y++) {
    const r = centreRun(y, flame)
    if (r.w > 0) { if (top < 0) top = y; bot = y; widest = Math.max(widest, r.w) }
  }
  // Post measured well below the flame so an oversized flame cannot move the ruler.
  let postPx = 0
  for (let y = 430; y < 480; y++) {
    const r = centreRun(y, post)
    if (r.w > 4 && r.w < 90) postPx = Math.max(postPx, r.w)
  }
  let tB = 0, tN = 0, bB = 0, bN = 0, tHot = 0, bHot = 0
  if (top >= 0 && bot - top >= 12) {
    const third = (bot - top) / 3
    for (let y = top; y <= bot; y++) for (let x = 560; x < 720; x++) {
      const p = P(x, y)
      if (!flame(p)) continue
      const h = isHot(p) ? 1 : 0
      if (y < top + third) { tB += p[2]; tN++; tHot += h } else if (y > bot - third) { bB += p[2]; bN++; bHot += h }
    }
  }
  return { flamePx: widest, postPx, top, bot, topBlue: tN ? tB / tN : -1, botBlue: bN ? bB / bN : -1, topN: tN, botN: bN, topHot: tHot, botHot: bHot }
}

test('the flame is vanilla\'s size and burns the right way up', async ({ page, terrain }) => {
  test.slow()
  await terrain.keep([CX - 9, PY - 2, CZ - 9], [CX + 9, PY + 8, CZ + 9])
  await useGamemode(page, 'creative')
  if (!await isFlying(page)) await doubleTapFly(page)
  await teleport(page, CX + 0.5, PY + 2, CZ + 0.5)
  await page.waitForFunction(([x, y, z]) => {
    const w = window.noa.world, CS = w._chunkSize
    const c = w._storage.getChunkByIndexes(Math.floor(x/CS), Math.floor(y/CS), Math.floor(z/CS))
    return !!c && !c.isDisposed
  }, [CX, PY, CZ], { timeout: 20_000 })

  // Pad keeps the player from falling out of the shot.
  await page.evaluate(([cx, cz, y, d, air, stone]) => {
    for (let dx = -8; dx <= 8; dx++) for (let dz = -8; dz <= 8; dz++)
      for (let dy = -2; dy <= 6; dy++) window.noa.setBlock(air, cx + dx, y + dy, cz + dz)
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++)
      window.noa.setBlock(stone, cx + dx, y, cz + dz + d)
  }, [CX, CZ, PY, Math.round(RULER_D), ID.air, ID.stone])
  await waitTicks(page, 4)

  const shoot = async () => {
    await teleport(page, CX + 0.5, PY + 1, CZ + 0.5 + RULER_D)
    await look(page, { heading: HEADING.northMinusZ, pitch: 0 })
    await waitTicks(page, 8)
    return pixels(page, await page.screenshot())
  }

  // Daylight: an unlit block at midnight measures zero.
  await setBlock(page, ID.stone, CX, PY + 2, CZ)
  await page.evaluate(() => window.game.sky.setTime(6000))
  await waitTicks(page, 8)
  const { rulerPx } = analyse(await shoot(), 'ruler')
  expect(rulerPx, 'the ruler block was not visible').toBeGreaterThan(100)
  const ppbPost = PPB_AT(rulerPx, D_POST)
  const ppbFlame = PPB_AT(rulerPx, RULER_D)
  console.log(`  ruler: 1 block = ${rulerPx}px at d=1.5 (arithmetic says 342.8)`)

  await page.evaluate(() => window.game.sky.setTime(18000))
  await setBlock(page, ID.air, CX, PY + 2, CZ)
  await setBlock(page, ID.stone, CX, PY + 1, CZ)
  await waitTicks(page, 6)
  await setBlock(page, TORCH, CX, PY + 2, CZ)
  await waitTicks(page, 30)
  expect(await getBlock(page, CX, PY + 2, CZ)).toBe(TORCH)

  const shots = []
  for (let i = 0; i < 6; i++) shots.push(analyse(await shoot(), 'torch'))

  const seen = shots.filter(s => s.flamePx > 0)
  expect(seen.length, 'no flame in any of the six frames').toBeGreaterThan(3)

  const mean = (f) => seen.reduce((a, s) => a + f(s), 0) / seen.length
  const flamePx = mean(s => s.flamePx)
  const postPx = mean(s => s.postPx)
  console.log(`  post  ${postPx.toFixed(1)}px = ${(postPx / ppbPost).toFixed(3)} blocks (vanilla: 0.125)`)
  console.log(`  flame ${flamePx.toFixed(1)}px = ${(flamePx / ppbFlame).toFixed(3)} blocks painted (vanilla: 0.10-0.20)`)
  console.log(`  flame/post ratio ${(flamePx / postPx).toFixed(2)} (vanilla: 0.80-1.60)`)

  expect(postPx / ppbPost).toBeGreaterThan(0.10)
  expect(postPx / ppbPost).toBeLessThan(0.16)

  // Ceiling 0.21 allows overlapping flames and +/-0.05 jitter. quadSize as full edge measures 0.24.
  expect(flamePx / ppbFlame).toBeGreaterThan(0.06)
  expect(flamePx / ppbFlame).toBeLessThan(0.21)

  // flame.png is red at top, white-hot at bottom. Counted, not averaged: the mean blue of a third swings 10 to 95
  // with how big and how overlapped the live flames are, and sat on a +10 bar. Where the white pixels are does not.
  const topBlue = mean(s => Math.max(0, s.topBlue))
  const botBlue = mean(s => Math.max(0, s.botBlue))
  const topHot = seen.reduce((a, s) => a + s.topHot, 0)
  const botHot = seen.reduce((a, s) => a + s.botHot, 0)
  console.log(`  white-hot end: mean blue top third ${topBlue.toFixed(1)}, bottom third ${botBlue.toFixed(1)}; white-hot pixels top ${topHot}, bottom ${botHot}`)
  expect(mean(s => s.topN) + mean(s => s.botN), 'no flame pixels to orient').toBeGreaterThan(50)
  expect(botHot, 'no white-hot end at the bottom of the flame').toBeGreaterThan(20)
  expect(botHot, 'the flame is burning upside down').toBeGreaterThan(topHot * 4)

  // Vanilla spawns at y+0.7 with a 0.2..0.4 quad, overlapping the post top at 0.625.
  const overlap = mean(s => s.bot) - 330
  console.log(`  flame base overlaps the post top by ${overlap.toFixed(0)}px`)
  expect(overlap).toBeGreaterThan(0)
})

test('all five torch ids burn, and the wall torch burns off-centre', async ({ page, terrain }) => {
  // Five ids sampled over seconds each exceed 60s on software GL.
  test.slow()
  await room(page, terrain)
  await night(page)

  // Duplicated from blockMeshes.js on purpose: east is -X here, and an import could not catch a flip.
  const FACING = {
    north: [0, 0, -1], south: [0, 0, 1], west: [1, 0, 0], east: [-1, 0, 0],
  }

  // One id at a time. Wall torches need the support block behind them or BLOCK_SUPPORT drops them.
  const ids = { floor: TORCH, ...WALL_TORCH }
  const seen = {}
  const offsets = {}
  for (const [name, id] of Object.entries(ids)) {
    const d = FACING[name] ?? [0, 0, 0]
    await teleport(page, CX + 0.5, PY + 1, CZ + 0.5)
    await clearTorches(page)
    expect(await flames(page), `${name}: room not empty before placing`).toBe(0)
    await page.evaluate(([cx, cy, cz, dx, dz, air, stone]) => {
      for (const [ox, oz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        window.noa.setBlock(air, cx + ox, cy, cz + oz)
      }
      if (dx || dz) window.noa.setBlock(stone, cx - dx, cy, cz - dz)
    }, [CX, PY + 1, CZ, d[0], d[2], ID.air, ID.stone])
    await setBlock(page, id, CX, PY + 1, CZ)
    await waitTicks(page, 4)
    expect(await getBlock(page, CX, PY + 1, CZ), `${name} torch stayed placed`).toBe(id)

    await teleport(page, CX + 0.5, PY + 1, CZ + 0.5)
    await waitTicks(page, 10)
    seen[name] = (await peakFlames(page, 1200)).peak

    // Averaging removes vanilla +/-0.05 birth jitter.
    offsets[name] = await page.evaluate(([cx, cy, cz]) => new Promise((resolve) => {
      let n = 0, sx = 0, sy = 0, sz = 0
      const t0 = performance.now()
      const step = () => {
        for (const [x, y, z] of window.game.particles.flamePositions()) {
          sx += x - cx; sy += y - cy; sz += z - cz; n++
        }
        if (performance.now() - t0 < 2000) requestAnimationFrame(step)
        else resolve(n ? [+(sx / n).toFixed(3), +(sy / n).toFixed(3), +(sz / n).toFixed(3), n] : null)
      }
      requestAnimationFrame(step)
    }), [CX, PY + 1, CZ])
  }

  console.log(`  peak flames by id: ${JSON.stringify(seen)}`)
  console.log(`  mean flame offset within the cell: ${JSON.stringify(offsets)}`)

  for (const [name, peak] of Object.entries(seen)) {
    expect(peak, `${name} torch should burn`).toBeGreaterThan(0)
  }

  // Vanilla: torch flame at (0.5, 0.7, 0.5); wall torch +0.22 y and 0.27 opposite its facing. 0.06 tolerance is just over the jitter.
  for (const [name, o] of Object.entries(offsets)) {
    expect(o, `${name} torch produced no flames to measure`).not.toBeNull()
    expect(o[3], `${name} sample size`).toBeGreaterThan(20)
    const d = FACING[name] ?? [0, 0, 0]
    const want = name === 'floor'
      ? [0.5, 0.7, 0.5]
      : [0.5 - 0.27 * d[0], 0.92, 0.5 - 0.27 * d[2]]
    for (let a = 0; a < 3; a++) {
      expect(o[a], `${name} axis ${a}`).toBeGreaterThan(want[a] - 0.06)
      expect(o[a], `${name} axis ${a}`).toBeLessThan(want[a] + 0.06)
    }
  }

  // Profile view; from the support side the block hides the torch.
  await teleport(page, CX + 0.5, PY + 1, CZ + 3.5)
  await look(page, { heading: HEADING.northMinusZ, pitch: 0 })
  await waitTicks(page, 10)
  await shot(page, 'torch-flame-wall')
})

test('a hundred torches cost what ten do at the emitter', async ({ page, terrain }) => {
  await room(page, terrain, 8)
  await night(page)

  // The emitter samples 1334 blocks a tick like ClientLevel.animateTick, so finding torches costs the same at any count.
  const measure = async (n) => {
    await clearTorches(page)
    if (n) {
      await page.evaluate(([cx, cy, cz, count, torch, stone]) => {
        let placed = 0
        for (let dx = -7; dx <= 7 && placed < count; dx += 2) {
          for (let dz = -7; dz <= 7 && placed < count; dz += 2) {
            window.noa.setBlock(stone, cx + dx, cy - 1, cz + dz)
            window.noa.setBlock(torch, cx + dx, cy, cz + dz)
            placed++
          }
        }
        return placed
      }, [CX, PY + 1, CZ, n, TORCH, ID.stone])
    }
    await teleport(page, CX + 0.5, PY + 1, CZ + 0.5)
    await waitTicks(page, 30)
    const live = await page.evaluate(() => new Promise((resolve) => {
      let peak = 0, total = 0, samples = 0, frames = 0
      const t0 = performance.now()
      const step = () => {
        const f = window.game.particles.flames
        if (f > peak) peak = f
        total += f; samples++; frames++
        const dt = performance.now() - t0
        if (dt < 3000) requestAnimationFrame(step)
        else resolve({ peak, mean: +(total / samples).toFixed(1), fps: +(frames / (dt / 1000)).toFixed(1) })
      }
      requestAnimationFrame(step)
    }))
    return live
  }

  const zero = await measure(0)
  const ten = await measure(10)
  const hundred = await measure(100)
  console.log(`  0 torches:   ${JSON.stringify(zero)}`)
  console.log(`  10 torches:  ${JSON.stringify(ten)}`)
  console.log(`  100 torches: ${JSON.stringify(hundred)}`)

  expect(zero.fps).toBeGreaterThan(0)
  expect(hundred.peak).toBeGreaterThan(ten.peak)

  // The 400-quad pool is one draw call and bounds the worst case.
  const capacity = await page.evaluate(() => window.game.particles.capacity)
  expect(hundred.peak).toBeLessThanOrEqual(capacity)
})

test('the block-break burst is undisturbed', async ({ page, terrain }) => {
  await room(page, terrain)
  await teleport(page, CX + 0.5, PY + 3, CZ + 0.5)
  await waitTicks(page, 5)

  const before = await blockParticles(page)
  await page.evaluate(([x, y, z, id]) => {
    window.game.particles.burst(id, [x, y, z])
  }, [CX, PY, CZ, ID.stone])
  const after = await blockParticles(page)
  expect(after - before).toBe(24)
})
