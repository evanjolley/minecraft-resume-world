import { test, expect } from './fixtures.js'
import {
  waitTicks, waitFrames, teleport, useGamemode, doubleTapFly, eyeHeight,
  targetedBlock, ID,
} from './helpers/world.js'
import { shot } from './helpers/shots.js'

// Painting z-fight check. The picture quad is coplanar with the frame block's front face and only paintingArt.js's depth bias separates them.
// Measured on screen in micro-motion: steps small enough that the image barely moves, large enough to cross depth quantisation steps.

const PY = 200
const CX = 40
const CZ = 20

const DEMO = 'millard_north'
const DEMO_W = 3
const DEMO_H = 2

// Block ids duplicated rather than imported, per the suite's rule.
const PAINTING_SOUTH = 681

// Painting faces south (+z), wall at -z; the viewer's right is -x.
const NORMAL = [0, 0, 1]
const RIGHT = [-1, 0, 0]
const ANCHOR = [CX + 1, PY + 2, CZ + 1]

const CENTRE = [
  ANCHOR[0] + 1 - DEMO_W / 2,
  ANCHOR[1] + DEMO_H / 2,
  ANCHOR[2] + 1 / 16,
]

async function wallAndPainting(page) {
  await useGamemode(page, 'creative')
  await doubleTapFly(page)
  await teleport(page, CX + 0.5, PY + 1, CZ + 8.5)
  await page.waitForFunction(([x, y, z]) => {
    const w = window.noa.world
    const CS = w._chunkSize
    const c = w._storage.getChunkByIndexes(
      Math.floor(x / CS), Math.floor(y / CS), Math.floor(z / CS))
    return !!c && !c.isDisposed
  }, [CX, PY, CZ], { timeout: 20_000 })

  await page.evaluate(([cx, cz, y, stone, air]) => {
    for (let dx = -8; dx <= 8; dx++) {
      for (let dy = 0; dy <= 8; dy++) {
        // Clear air out to z+14 so the camera can stand at any distance.
        window.noa.setBlock(stone, cx + dx, y + dy, cz)
        for (let dz = 1; dz <= 14; dz++) window.noa.setBlock(air, cx + dx, y + dy, cz + dz)
      }
    }
  }, [CX, CZ, PY, ID.stone, ID.air])
  await waitTicks(page, 4)

  await page.evaluate(([a, b, c, id, w, h, name]) => {
    for (let u = 0; u < w; u++) {
      for (let v = 0; v < h; v++) window.noa.setBlock(id, a - u, b + v, c)
    }
    return window.game.paintings.registerPainting(a, b, c, 'south', name)
  }, [...ANCHOR, PAINTING_SOUTH, DEMO_W, DEMO_H, DEMO])
  await waitTicks(page, 2)
  await waitFrames(page, 2)
}

// Vector3.Project by hand, as in 80-nametag-order.spec.js; the page's Babylon is whatever the bundle pulled in.
async function installProject(page) {
  await page.evaluate(() => {
    if (window.PROJECT_POINT) return
    const scene = window.noa.rendering.getScene()
    window.PROJECT_POINT = (world) => {
      const cam = scene.activeCamera
      const m = cam.getViewMatrix().multiply(cam.getProjectionMatrix())
      const off = window.noa.worldOriginOffset
      const v = [world[0] - off[0], world[1] - off[1], world[2] - off[2]]
      const engine = scene.getEngine()
      const W = engine.getRenderWidth(), H = engine.getRenderHeight()
      const x = v[0] * m.m[0] + v[1] * m.m[4] + v[2] * m.m[8] + m.m[12]
      const y = v[0] * m.m[1] + v[1] * m.m[5] + v[2] * m.m[9] + m.m[13]
      const wgt = v[0] * m.m[3] + v[1] * m.m[7] + v[2] * m.m[11] + m.m[15]
      // readPixels counts from the bottom left, Babylon projection from the top.
      const px = (x / wgt * 0.5 + 0.5) * W
      const top = (-y / wgt * 0.5 + 0.5) * H
      return { x: px, yTop: top, y: H - top, W, H, w: wgt }
    }
  })
}

// Eye dist blocks from the picture centre, deg off its normal, level. teleport places feet, so subtract eye height.
async function stand(page, dist, deg) {
  const eye = await eyeHeight(page)
  const t = (deg * Math.PI) / 180
  const ex = CENTRE[0] + RIGHT[0] * dist * Math.sin(t)
  const ez = CENTRE[2] + NORMAL[2] * dist * Math.cos(t)
  await teleport(page, ex, CENTRE[1] - eye, ez)
  await page.evaluate(([fx, fz]) => {
    // noa's forward at heading h is (sin h, 0, cos h).
    window.noa.camera.heading = Math.atan2(fx, fz)
    window.noa.camera.pitch = 0
  }, [CENTRE[0] - ex, CENTRE[2] - ez])
  await waitFrames(page, 3)
  return { ex, ez }
}

async function dolly(page, from, delta) {
  const dx = CENTRE[0] - from.ex, dz = CENTRE[2] - from.ez
  const len = Math.hypot(dx, dz)
  const eye = await eyeHeight(page)
  const ex = from.ex + (dx / len) * delta
  const ez = from.ez + (dz / len) * delta
  await teleport(page, ex, CENTRE[1] - eye, ez)
  await waitFrames(page, 2)
  return { ex, ez }
}

// Largest screen rectangle inside the projected picture, inset 25% so the frame rim is never counted.
async function pictureCrop(page, inset = 0.25) {
  const corners = [
    [ANCHOR[0] + 1, ANCHOR[1], ANCHOR[2] + 1 / 16],
    [ANCHOR[0] + 1 - DEMO_W, ANCHOR[1], ANCHOR[2] + 1 / 16],
    [ANCHOR[0] + 1 - DEMO_W, ANCHOR[1] + DEMO_H, ANCHOR[2] + 1 / 16],
    [ANCHOR[0] + 1, ANCHOR[1] + DEMO_H, ANCHOR[2] + 1 / 16],
  ]
  const p = await page.evaluate((cs) => cs.map(window.PROJECT_POINT), corners)
  expect(p.every((q) => q.w > 0), 'the painting projected behind the camera').toBe(true)
  const xs = p.map((q) => q.x), ys = p.map((q) => q.y)
  const x0 = Math.min(...xs), x1 = Math.max(...xs)
  const y0 = Math.min(...ys), y1 = Math.max(...ys)
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2
  const w = Math.floor((x1 - x0) * (1 - 2 * inset))
  const h = Math.floor((y1 - y0) * (1 - 2 * inset))
  expect(w, 'the picture is too small on screen to crop').toBeGreaterThan(16)
  expect(h, 'the picture is too small on screen to crop').toBeGreaterThan(16)
  return {
    x: Math.round(cx - w / 2), y: Math.round(cy - h / 2), w, h,
    screen: { x0, x1, y0, y1, W: p[0].W, H: p[0].H },
  }
}

// n is asserted non-empty so an empty read cannot pass vacuously.
async function readCrop(page, c) {
  const s = await page.evaluate(([x, y, cw, ch]) => new Promise((resolve) => {
    const scene = window.noa.rendering.getScene()
    const gl = scene.getEngine()._gl
    scene.onAfterRenderObservable.addOnce(() => {
      const W = gl.drawingBufferWidth, H = gl.drawingBufferHeight
      const x0 = Math.max(0, Math.min(W - cw, Math.round(x)))
      const y0 = Math.max(0, Math.min(H - ch, Math.round(y)))
      const buf = new Uint8Array(cw * ch * 4)
      gl.readPixels(x0, y0, cw, ch, gl.RGBA, gl.UNSIGNED_BYTE, buf)
      resolve({ px: Array.from(buf), n: cw * ch, x0, y0 })
    })
  }), [c.x, c.y, c.w, c.h])
  expect(s.n, 'read no pixels at all -- this measurement proved nothing')
    .toBe(c.w * c.h)
  return s
}

function unstable(a, b, tol = 24) {
  expect(a.px.length, 'crops of different sizes cannot be compared').toBe(b.px.length)
  let n = 0
  for (let i = 0; i < a.px.length; i += 4) {
    for (let c = 0; c < 3; c++) {
      if (Math.abs(a.px[i + c] - b.px[i + c]) > tol) { n++; break }
    }
  }
  return n / a.n
}

// Count pixels of the picture showing the frame instead, not pixels that changed: trilinear sampling moves pixels on any camera move.
// Only pixels where picture and bare frame differ by more than 40 count, and that set must be a real fraction of the crop.

function discriminating(art, frame, tol = 40) {
  const idx = []
  for (let i = 0; i < art.px.length; i += 4) {
    const d = Math.max(
      Math.abs(art.px[i] - frame.px[i]),
      Math.abs(art.px[i + 1] - frame.px[i + 1]),
      Math.abs(art.px[i + 2] - frame.px[i + 2]))
    if (d > tol) idx.push(i)
  }
  return idx
}

function lostToFrame(shown, art, frame, idx) {
  let n = 0
  for (const i of idx) {
    const dArt = Math.max(
      Math.abs(shown.px[i] - art.px[i]),
      Math.abs(shown.px[i + 1] - art.px[i + 1]),
      Math.abs(shown.px[i + 2] - art.px[i + 2]))
    const dFrame = Math.max(
      Math.abs(shown.px[i] - frame.px[i]),
      Math.abs(shown.px[i + 1] - frame.px[i + 1]),
      Math.abs(shown.px[i + 2] - frame.px[i + 2]))
    if (dFrame < dArt) n++
  }
  return n / idx.length
}

// If hiding the picture changes nothing, the crop is not on the painting.
async function references(page, crop) {
  const art = await readCrop(page, crop)
  await setArt(page, false)
  await waitFrames(page, 2)
  const frame = await readCrop(page, crop)
  await setArt(page, true)
  await waitFrames(page, 2)
  const idx = discriminating(art, frame)
  expect(idx.length / art.n,
    'the picture and the frame behind it look the same here -- either the crop'
    + ' is not on the painting, or hiding the picture did nothing')
    .toBeGreaterThan(0.2)
  return { art, frame, idx }
}

const setArt = (page, visible) => page.evaluate(([a, b, c, v]) => {
  const mesh = window.noa.rendering.getScene().getMeshByName(`painting-${a},${b},${c}`)
  if (!mesh) throw new Error('no art mesh for the demo painting')
  mesh.isVisible = v
}, [...ANCHOR, visible])

test.describe('the picture and its frame', () => {
  test('reports the depth budget it is working against', async ({ page }) => {
    await wallAndPainting(page)
    const d = await page.evaluate(() => {
      const scene = window.noa.rendering.getScene()
      const gl = scene.getEngine()._gl
      const cam = scene.activeCamera
      return {
        bits: gl.getParameter(gl.DEPTH_BITS),
        minZ: cam.minZ,
        maxZ: cam.maxZ,
        group: scene.getMeshByName(`painting-${40 + 1},${200 + 2},${20 + 1}`)?.renderingGroupId,
      }
    })
    console.log('[89] depth buffer:', JSON.stringify(d))
    // Depth step at distance z: dz = z^2 * (f - n) / (f * n * 2^bits). Reported, not asserted.
    for (const z of [2, 4, 8, 16]) {
      const step = (z * z * (d.maxZ - d.minZ)) / (d.maxZ * d.minZ * 2 ** d.bits)
      console.log(`[89] one depth step at ${z} blocks = ${step.toExponential(3)} blocks`)
    }
    // Paintings stay in the world group so walls occlude them.
    expect(d.group ?? 0, 'the picture must render in the world group').toBe(0)
  })

  // Z-fights are worst at grazing angles and the depth step grows with distance squared, hence 72 degrees and 12 blocks.
  for (const [dist, deg] of [[3, 0], [6, 35], [6, 72], [12, 72]]) {
    test(`holds the picture while the camera moves: ${dist} blocks, ${deg} degrees`,
      async ({ page }) => {
        await wallAndPainting(page)
        await installProject(page)
        let eye = await stand(page, dist, deg)

        const crop = await pictureCrop(page)
        const ref = await references(page, crop)

        // Motionless control: two reads of one frame must agree.
        const still = await readCrop(page, crop)
        expect(lostToFrame(still, ref.art, ref.frame, ref.idx),
          'a motionless frame already disagreed with its own reference').toBe(0)

        // Step 3e-4 of the viewing distance: small enough that the image does not drift from the references, big enough to cross several depth steps per frame.
        let worst = 0
        const trace = []
        for (let i = 0; i < 12; i++) {
          eye = await dolly(page, eye, -dist * 3e-4)
          const now = await readCrop(page, crop)
          const lost = lostToFrame(now, ref.art, ref.frame, ref.idx)
          trace.push(+(lost * 100).toFixed(2))
          worst = Math.max(worst, lost)
        }
        console.log(`[89] ${dist}b/${deg}deg  tellable px ${ref.idx.length}/${ref.art.n}`
          + `  lost-to-frame %: ${trace.join(' ')}`)
        expect(worst, `the frame won pixels off the picture as the camera moved: ${
          trace.join(' ')} percent of the tellable pixels`).toBeLessThan(0.01)
      })
  }

  // The depth bias must not bury the selection outline (ART_PROUD at 1/512 once did). Asserted on screen.

  test('still draws a selection outline over the picture', async ({ page }) => {
    await wallAndPainting(page)
    await installProject(page)
    await stand(page, 3, 0)
    const id = await targetedBlock(page)
    expect(id?.blockID, 'the crosshair is not on the painting').toBe(PAINTING_SOUTH)
    // The outline is one box round all cells (695d653), so crop the picture border grown by two pixels.
    const full = await pictureCrop(page, 0)
    const crop = { ...full, x: full.x - 2, y: full.y - 2, w: full.w + 4, h: full.h + 4 }

    const withOutline = await readCrop(page, crop)
    const hidden = await page.evaluate(() => {
      const mesh = window.noa.rendering.getScene().getMeshByName('block-highlight')
      if (!mesh) return false
      mesh.isVisible = false
      return true
    })
    expect(hidden, 'no block-highlight mesh exists to hide').toBe(true)
    await waitFrames(page, 2)
    const withoutOutline = await readCrop(page, crop)
    await page.evaluate(() => {
      window.noa.rendering.getScene().getMeshByName('block-highlight').isVisible = true
    })
    await waitFrames(page, 2)

    const drawn = unstable(withOutline, withoutOutline, 40)
    console.log(`[89] outline pixels over the picture: ${(drawn * 100).toFixed(3)}%`)
    expect(drawn, 'hiding the selection outline changed nothing -- the picture'
      + ' is drawing over its own outline, which is the 1/512 bug again')
      .toBeGreaterThan(0)
    // A whole loop is at least one changed pixel per perimeter pixel; a buried outline measured 0.57.
    const perimeter = 2 * (full.w + full.h)
    const loop = drawn * withOutline.n / perimeter
    expect(loop, `outline covers ${loop.toFixed(2)} pixels per pixel of the picture's`
      + ' perimeter -- the picture is burying the inner half of its own outline')
      .toBeGreaterThan(1)
  })

  // Depth bias must not let the picture show through the wall it hangs on. Asserted from both sides.

  test('is still hidden by the wall it hangs on', async ({ page }) => {
    await wallAndPainting(page)
    await installProject(page)

    // From the front first, to prove the toggle does something.
    await stand(page, 4, 0)
    const front = await pictureCrop(page)
    const seen = await readCrop(page, front)
    await setArt(page, false)
    await waitFrames(page, 2)
    const hidden = await readCrop(page, front)
    await setArt(page, true)
    await waitFrames(page, 2)
    expect(unstable(seen, hidden), 'hiding the picture from the front changed'
      + ' nothing -- this probe cannot see the painting at all')
      .toBeGreaterThan(0.2)

    const eye = await eyeHeight(page)
    await teleport(page, CENTRE[0], CENTRE[1] - eye, CZ - 4)
    await page.evaluate(() => {
      window.noa.camera.heading = 0
      window.noa.camera.pitch = 0
    })
    await waitFrames(page, 3)
    const behind = await pictureCrop(page)
    const withArt = await readCrop(page, behind)
    await setArt(page, false)
    await waitFrames(page, 2)
    const withoutArt = await readCrop(page, behind)
    await setArt(page, true)
    await waitFrames(page, 2)
    expect(unstable(withArt, withoutArt, 2),
      'the picture drew through the wall it hangs on').toBe(0)
    await shot(page, '89-painting-behind-wall')
  })

  test('photographs from several angles and distances', async ({ page }) => {
    await wallAndPainting(page)
    await installProject(page)
    for (const [dist, deg, name] of [
      [3, 0, 'close-on'], [6, 35, 'oblique'], [6, 72, 'grazing'], [14, 80, 'far-grazing'],
    ]) {
      await stand(page, dist, deg)
      await shot(page, `89-painting-${name}`)
    }
  })
})
