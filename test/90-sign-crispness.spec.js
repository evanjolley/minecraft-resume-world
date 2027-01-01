import { test, expect } from './fixtures.js'
import {
  waitTicks, waitFrames, teleport, look, useGamemode, doubleTapFly, setBlock,
  isFlying, ID, HEADING,
} from './helpers/world.js'
import { shot } from './helpers/shots.js'

// Sign text crispness measured as row agreement: a clean NEAREST scaling repeats each font row s times, so scanline disagreement is the artefact.

const PY = 200
const CX = 40
const CZ = 20
const ROOM = 6

// Ids duplicated on purpose so a renumber fails loudly.
const SIGN_SOUTH = 660

// Head on at zero pitch so perspective does not swamp the sampler. Feet at SIGN_Y + 1/3 - 1.62 (text offset, eye height).
const SIGN_Y = PY + 3
const EYE_FEET = SIGN_Y + 0.33333334 - 1.62

const INK = 30

const lines = ['Millard North', 'The real thing']

async function signRoom(page, r = ROOM) {
  await useGamemode(page, 'creative')
  // doubleTapFly TOGGLES, and every spec here shares one booted world.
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
  }, [CX, CZ, PY, r, ID.stone, ID.air])
  await waitTicks(page, 4)
}

// blockTestDistance 0 so highlight.js draws no wire cube the ink census would count.
async function stand(page, z, { pitch = 0, y = EYE_FEET, heading = HEADING.northMinusZ } = {}) {
  await page.evaluate(() => { window.noa.blockTestDistance = 0 })
  await teleport(page, CX + 0.5, y, z)
  await look(page, { heading, pitch })
  await waitFrames(page, 4)
}

/*
 * The crop the ink census reads: the sign text mesh projected to the screen, padded. It used to be a fixed
 * 600x540 box, which also took in the distant hub behind the sign; with the CE texture set a few texels out
 * there are darker than INK, and the "text" grew to 188 scanlines. Only the text quad can hold sign ink.
 */
async function board(page, pad = 6) {
  const r = await page.evaluate(([x, y, z]) => {
    const scene = window.noa.rendering.getScene()
    const mesh = scene.getMeshByName(`sign-text-${x},${y},${z}`)
    mesh.computeWorldMatrix(true)
    const m = scene.getTransformMatrix().m
    const rect = scene.getEngine().getRenderingCanvas().getBoundingClientRect()
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    for (const v of mesh.getBoundingInfo().boundingBox.vectorsWorld) {
      const w = v.x * m[3] + v.y * m[7] + v.z * m[11] + m[15]
      const nx = (v.x * m[0] + v.y * m[4] + v.z * m[8] + m[12]) / w
      const ny = (v.x * m[1] + v.y * m[5] + v.z * m[9] + m[13]) / w
      const sx = rect.left + (nx + 1) / 2 * rect.width
      const sy = rect.top + (1 - ny) / 2 * rect.height
      x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy)
    }
    return { x0, y0, x1, y1 }
  }, [CX, SIGN_Y, CZ])
  const { width, height } = page.viewportSize()
  const x = Math.max(0, Math.floor(r.x0) - pad), y = Math.max(0, Math.floor(r.y0) - pad)
  return {
    x, y,
    w: Math.min(width, Math.ceil(r.x1) + pad) - x,
    h: Math.min(height, Math.ceil(r.y1) + pad) - y,
  }
}

async function textZ(page) {
  return page.evaluate(([x, y, z]) => {
    const n = window.noa
    const mesh = n.rendering.getScene().getMeshByName(`sign-text-${x},${y},${z}`)
    return mesh.getAbsolutePosition().z + n.worldOriginOffset[2]
  }, [CX, SIGN_Y, CZ])
}

// Closes the framing error by centring the text, since the camera follow lerps and arithmetic is off by half a block.
async function levelWith(page, z) {
  const tz = await textZ(page)
  let y = EYE_FEET
  for (let i = 0; i < 4; i++) {
    await stand(page, z, { y })
    const b = await board(page)
    const m = await measureText(page, b)
    if (!m.ink) return y
    const off = b.y + m.box.y + m.box.h / 2 - 360
    if (Math.abs(off) < 1) return y
    const fov = await page.evaluate(
      () => window.noa.rendering.getScene().activeCamera.fov)
    y -= (off / (360 / Math.tan(fov / 2))) * (z - tz)
  }
  await stand(page, z, { y })
  return y
}

/*
 * A VANTAGE IS A TEXT SIZE, NOT A PLACE TO STAND.
 *
 * The table in the close-up test was measured with the text 58 scanlines
 * tall: the eye 2.2 blocks south of the sign's cell at a 70 degree FOV. Then
 * 1aacbc8 gave creative flight vanilla's x1.1 FOV, this file flies, and the
 * same spot put the text at 51 scanlines -- and at 51 lines for 19 font rows
 * the clean ceiling on identicalRows is about (51 - 19) / 50 = 0.64, which
 * is the blurry row of the table, so the threshold stopped separating them.
 *
 * So the vantage is DERIVED from the camera's FOV: the distance that puts
 * the text at the size a 70 degree camera sees from `calZ`, whatever the FOV
 * happens to be. A future FOV change moves the camera instead of quietly
 * rescaling the measurement, and the scanline assertion in the test says so
 * if it ever does not. The ten-block test goes through the same door: "ten
 * blocks" means what a visitor WALKING ten blocks away sees, and the x1.1 of
 * flight had taken it from 68 pixels of ink to 56, under its own floor.
 */
const CAL_FOV = (70 * Math.PI) / 180

async function vantage(page, calZ) {
  const tz = await textZ(page)
  const fov = await page.evaluate(
    () => window.noa.rendering.getScene().activeCamera.fov)
  return tz + (calZ - tz) * Math.tan(CAL_FOV / 2) / Math.tan(fov / 2)
}

// Place with the camera already facing the sign: placement orientation faces the placer.
async function plant(page, text = lines) {
  await setBlock(page, ID.stone, CX, PY + 1, CZ)
  await setBlock(page, ID.stone, CX, PY + 2, CZ)
  await setBlock(page, SIGN_SOUTH, CX, SIGN_Y, CZ)
  await page.evaluate(([x, y, z, t]) =>
    window.game.signs.setSignText(x, y, z, t), [CX, SIGN_Y, CZ, text])
  await waitTicks(page, 6)
  await waitFrames(page, 4)
  expect(await page.evaluate(([x, y, z]) => window.noa.getBlock(x, y, z),
    [CX, SIGN_Y, CZ]), 'the sign is not facing the camera').toBe(SIGN_SOUTH)
}

async function measureText(page, window_ = { x: 440, y: 240, w: 400, h: 240 }) {
  // Hide the crosshair: its difference blend carves or adds ink.
  const buf = await page.screenshot({
    clip: { x: window_.x, y: window_.y, width: window_.w, height: window_.h },
    style: '#crosshair { visibility: hidden !important; }',
  })
  return page.evaluate(([url, ink]) => new Promise((resolve) => {
    const img = new Image()
    img.onload = () => {
      const c = document.createElement('canvas')
      c.width = img.width; c.height = img.height
      const g = c.getContext('2d')
      g.drawImage(img, 0, 0)
      const d = g.getImageData(0, 0, c.width, c.height).data
      const at = (x, y) => {
        const i = (y * c.width + x) * 4
        return (d[i] * 3 + d[i + 1] * 6 + d[i + 2]) / 10 < ink ? 1 : 0
      }

      let x0 = c.width, x1 = -1, y0 = c.height, y1 = -1, total = 0
      for (let y = 0; y < c.height; y++) {
        for (let x = 0; x < c.width; x++) {
          if (!at(x, y)) continue
          total++
          if (x < x0) x0 = x; if (x > x1) x1 = x
          if (y < y0) y0 = y; if (y > y1) y1 = y
        }
      }
      if (total === 0) { resolve({ ink: 0 }); return }

      const rows = []
      for (let y = y0; y <= y1; y++) {
        const row = []
        for (let x = x0; x <= x1; x++) row.push(at(x, y))
        rows.push(row)
      }
      let changes = 0, identical = 0
      for (let i = 1; i < rows.length; i++) {
        let diff = 0
        for (let x = 0; x < rows[i].length; x++) diff += rows[i][x] ^ rows[i - 1][x]
        changes += diff
        if (diff === 0) identical++
      }
      const pairs = Math.max(1, rows.length - 1)

      // Two lines of Monocraft are 19 font rows, so a clean scaling has at most 19 distinct scanlines.
      const distinctRows = new Set(rows.map(r => r.join(''))).size

      const profile = rows.map(r => r.reduce((a, b) => a + b, 0))

      resolve({
        ink: total,
        box: { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 },
        jitter: +(changes / pairs / (total / rows.length)).toFixed(3),
        identicalRows: +(identical / pairs).toFixed(3),
        distinctRows,
        scanlines: rows.length,
        profile,
      })
    }
    img.src = url
  }), [`data:image/png;base64,${buf.toString('base64')}`, INK])
}

const gaps = (profile) => {
  const runs = []
  let n = 0
  for (const v of profile) {
    if (v === 0) n++
    else if (n) { runs.push(n); n = 0 }
  }
  if (n) runs.push(n)
  return runs
}

test.describe('sign text is a clean scaling of a pixel font', () => {
  test('close up: the scanlines inside a font pixel row agree', async ({ page }) => {
    await signRoom(page)
    await stand(page, CZ + 2.2)
    await plant(page)
    await levelWith(page, await vantage(page, CZ + 2.2))

    await shot(page, 'sign-crisp-close')
    const m = await measureText(page, await board(page))
    console.log(`  close: ${JSON.stringify({ ...m, profile: undefined })}`)

    expect(m.ink, 'no sign text in the crop at all').toBeGreaterThan(400)
    expect(m.box.w, 'the ink box is not a line of text').toBeGreaterThan(100)
    expect(m.box.h).toBeGreaterThan(20)

    // Thresholds are calibrated at a 58 scanline crop.
    expect(m.scanlines, 'the text is not at the size this test is calibrated at')
      .toBeGreaterThanOrEqual(55)
    expect(m.scanlines).toBeLessThanOrEqual(61)

    // Measured: 8x atlas 20-24 distinct rows, identicalRows 0.60-0.67; snapped grid 17 and 0.719 on both engines.
    expect(m.distinctRows, 'more scanlines than the font has rows')
      .toBeLessThan(19)
    expect(m.identicalRows, 'scanlines inside one font-pixel row disagree')
      .toBeGreaterThan(0.69)

    // Evidence only, from the floor vantage of 76-signs.
    await stand(page, CZ + 2.6, { pitch: -0.28, y: PY + 1 })
    await shot(page, 'sign-crisp-standing')
    await stand(page, CZ + 3.2, { pitch: -0.34, y: PY + 1, heading: HEADING.northMinusZ - 0.42 })
    await shot(page, 'sign-crisp-glancing')
  })

  test('at ten blocks the two lines are still two lines', async ({ page }) => {
    await signRoom(page)
    await stand(page, CZ + 2.2)
    await plant(page)
    await levelWith(page, await vantage(page, CZ + 10))

    await shot(page, 'sign-crisp-far')
    const m = await measureText(page, await board(page))
    const band = gaps(m.profile ?? [])
    console.log(`  ten blocks: ink ${m.ink}, box ${JSON.stringify(m.box)}, `
      + `empty bands ${JSON.stringify(band)}, profile ${JSON.stringify(m.profile)}`)

    expect(m.ink, 'the text vanished at ten blocks').toBeGreaterThan(60)
    expect(band.length, 'the two lines merged into one block of ink')
      .toBeGreaterThan(0)
  })

  // Monocraft draws f, i, k, l, t half a font pixel off grid; stems must stay one texel wide. Screen stems may differ by 1 px from non-integer NEAREST scaling.
  test('every stem is the same width: no letter is bold', async ({ page }) => {
    const atlas = await page.evaluate(() => {
      const tex = window.noa.rendering.getScene().textures
        .find(t => t.name === 'sign-glyph-atlas')
      const c = tex.getContext().canvas
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data
      const out = {}
      for (const ch of 'filt|') {
        const i = ch.charCodeAt(0) - 32
        const x0 = (i % 16) * 8, y0 = Math.floor(i / 16) * 11
        out[ch] = []
        for (let y = 5; y <= 7; y++) {
          let n = 0
          for (let x = 0; x < 8; x++) if (d[((y0 + y) * c.width + x0 + x) * 4 + 3]) n++
          out[ch].push(n)
        }
      }
      return out
    })
    console.log(`  stem texels: ${JSON.stringify(atlas)}`)
    for (const [ch, rows] of Object.entries(atlas)) {
      expect(rows, `"${ch}" has a stem that is not one texel wide`).toEqual([1, 1, 1])
    }

    await signRoom(page)
    await stand(page, CZ + 2.2)
    await plant(page, ['lllliiii||||'])
    await levelWith(page, await vantage(page, CZ + 2.2))
    await shot(page, 'sign-stems-close')

    const b = await board(page)
    const buf = await page.screenshot({
      clip: { x: b.x, y: b.y, width: b.w, height: b.h },
      style: '#crosshair { visibility: hidden !important; }',
    })
    const rows = await page.evaluate(([url, ink]) => new Promise((resolve) => {
      const img = new Image()
      img.onload = () => {
        const c = document.createElement('canvas')
        c.width = img.width; c.height = img.height
        const g = c.getContext('2d')
        g.drawImage(img, 0, 0)
        const d = g.getImageData(0, 0, c.width, c.height).data
        const out = []
        for (let y = 0; y < c.height; y++) {
          const widths = []
          let n = 0
          for (let x = 0; x < c.width; x++) {
            const i = (y * c.width + x) * 4
            if ((d[i] * 3 + d[i + 1] * 6 + d[i + 2]) / 10 < ink) n++
            else if (n) { widths.push(n); n = 0 }
          }
          if (n) widths.push(n)
          out.push(widths)
        }
        resolve(out)
      }
      img.src = url
    }), [`data:image/png;base64,${buf.toString('base64')}`, INK])

    const inked = rows.map((r, y) => (r.length ? y : -1)).filter(y => y >= 0)
    const top = inked[0], bottom = inked[inked.length - 1]
    const scale = (bottom - top + 1) / 7
    const stems = rows.filter((r, y) => {
      const f = (y - top) / scale
      return f > 3 + 1 / scale && f < 6 - 1 / scale && r.length === 12
    })
    const all = stems.flat()
    const lo = Math.min(...all), hi = Math.max(...all)
    console.log(`  stem rows ${stems.length}, widths ${lo}..${hi}, `
      + `first ${JSON.stringify(stems[0])}`)

    expect(stems.length, 'no scanline crosses all twelve stems').toBeGreaterThan(6)
    expect(lo, 'a stem narrower than two pixels is not this vantage').toBeGreaterThan(2)
    expect(hi - lo, 'one stem is wider than another: a bold letter').toBeLessThanOrEqual(1)
  })

  test('the glyph atlas is a pixel grid, not a resampled photograph of one',
    async ({ page }) => {
      // A pixel font atlas must have exactly two alpha values; any fringe is the artefact.
      const a = await page.evaluate(() => {
        const scene = window.noa.rendering.getScene()
        const tex = scene.textures.find(t => t.name === 'sign-glyph-atlas')
        if (!tex) return { error: 'no atlas' }
        const canvas = tex.getContext().canvas
        const d = canvas.getContext('2d')
          .getImageData(0, 0, canvas.width, canvas.height).data
        const seen = new Set()
        let ink = 0
        for (let i = 3; i < d.length; i += 4) {
          seen.add(d[i])
          if (d[i] > 127) ink++
        }
        return { w: canvas.width, h: canvas.height, alphas: [...seen].sort((x, y) => x - y), ink }
      })
      console.log(`  atlas: ${JSON.stringify(a)}`)

      expect(a.error).toBeUndefined()
      expect(a.ink, 'the atlas is blank').toBeGreaterThan(900)
      expect(a.alphas, 'partial coverage in a pixel font atlas').toEqual([0, 255])

      // Same atlas on both engines to the texel; see gridPhase in signText.js.
      expect(a.ink, 'the two engines disagree about the font').toBe(1106)
    })
})
