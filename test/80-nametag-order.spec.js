import { test, expect } from './fixtures.js'
import {
  waitTicks, waitFrames, teleport, settleOnGround, look, ID,
} from './helpers/world.js'
import { shot } from './helpers/shots.js'

// Nametag draw order: over the world (leaves, clouds), under the held item and the underwater tint.

const CROP_W = 120
const CROP_H = 30

const NOON = 6000

const isWhite = (r, g, b) => Math.min(r, g, b) >= 232 && Math.max(r, g, b) - Math.min(r, g, b) <= 10

// Screen coords as gl.readPixels counts them (origin bottom-left).
const tagAt = (page) => page.evaluate(() => {
  const noa = window.noa
  const scene = noa.rendering.getScene()
  const mesh = window.game.aiEvan.nametag.meshes[0]
  const engine = scene.getEngine()
  const w = engine.getRenderWidth(), h = engine.getRenderHeight()
  const p = window.BABYLON_PROJECT(mesh.getAbsolutePosition(), scene, w, h)
  return { x: p.x, yTop: p.y, y: h - p.y, w, h, onScreen: p.x > 0 && p.x < w && p.y > 0 && p.y < h }
})

// Use the page Babylon Vector3.Project rather than reimplementing the thing under test.
async function installProject(page) {
  await page.evaluate(() => {
    if (window.BABYLON_PROJECT) return
    const scene = window.noa.rendering.getScene()
    const cam = scene.activeCamera
    window.BABYLON_PROJECT = (pos, sc, w, h) => {
      const view = cam.getViewMatrix()
      const proj = cam.getProjectionMatrix()
      const m = view.multiply(proj)
      const v = pos
      const x = v.x * m.m[0] + v.y * m.m[4] + v.z * m.m[8] + m.m[12]
      const y = v.x * m.m[1] + v.y * m.m[5] + v.z * m.m[9] + m.m[13]
      const wgt = v.x * m.m[3] + v.y * m.m[7] + v.z * m.m[11] + m.m[15]
      return { x: (x / wgt * 0.5 + 0.5) * w, y: (-y / wgt * 0.5 + 0.5) * h }
    }
  })
}

// Returns n so callers can prove the sample is not empty.
async function readCrop(page, cx, cy, w = CROP_W, h = CROP_H) {
  const s = await page.evaluate(([x, y, cw, ch]) => new Promise((resolve) => {
    const scene = window.noa.rendering.getScene()
    const gl = scene.getEngine()._gl
    scene.onAfterRenderObservable.addOnce(() => {
      const W = gl.drawingBufferWidth, H = gl.drawingBufferHeight
      const x0 = Math.max(0, Math.min(W - cw, Math.round(x - cw / 2)))
      const y0 = Math.max(0, Math.min(H - ch, Math.round(y - ch / 2)))
      const buf = new Uint8Array(cw * ch * 4)
      gl.readPixels(x0, y0, cw, ch, gl.RGBA, gl.UNSIGNED_BYTE, buf)
      resolve({ px: Array.from(buf), n: cw * ch, x0, y0 })
    })
  }), [cx, cy, w, h])
  expect(s.n, 'read no pixels at all -- this measurement proved nothing')
    .toBe(w * h)
  return s
}

function diff(a, b) {
  expect(a.px.length, 'crops of different sizes cannot be compared').toBe(b.px.length)
  let sum = 0, n = 0
  for (let i = 0; i < a.px.length; i += 4) {
    for (let c = 0; c < 3; c++) { sum += Math.abs(a.px[i + c] - b.px[i + c]); n++ }
  }
  return sum / n
}

function maxDiff(a, b) {
  let m = 0
  for (let i = 0; i < a.px.length; i += 4) {
    for (let c = 0; c < 3; c++) m = Math.max(m, Math.abs(a.px[i + c] - b.px[i + c]))
  }
  return m
}

function whiteFraction(s) {
  let n = 0
  for (let i = 0; i < s.px.length; i += 4) if (isWhite(s.px[i], s.px[i + 1], s.px[i + 2])) n++
  return n / s.n
}

function mean(s) {
  const out = [0, 0, 0]
  for (let i = 0; i < s.px.length; i += 4) for (let c = 0; c < 3; c++) out[c] += s.px[i + c]
  return out.map((v) => v / s.n)
}

// both = what a player sees, dim = see-through pass alone (mesh 0), off = backdrop only.
const setTag = (page, mode) => page.evaluate((m) => {
  const meshes = window.game.aiEvan.nametag.meshes
  meshes[0].isVisible = m !== 'off'
  meshes[1].isVisible = m === 'both'
}, mode)

async function passes(page, { w = CROP_W, h = CROP_H } = {}) {
  const out = {}
  for (const mode of ['off', 'dim', 'both']) {
    await setTag(page, mode)
    await waitFrames(page, 2)
    // Re-project per read: the camera moves between reads in the underwater case.
    const at = await tagAt(page)
    expect(at.onScreen, `the tag projected off screen at ${JSON.stringify(at)}`).toBe(true)
    out.at = at
    out[mode] = await readCrop(page, at.x, at.y, w, h)
  }
  await setTag(page, 'both')
  await waitFrames(page, 2)
  return out
}

async function faceEvan(page, dist = 2.6, pitch = 0.22) {
  const at = await page.evaluate(() => [...window.game.EVAN_POS])
  await teleport(page, at[0] + dist, at[1] + 1, at[2])
  await settleOnGround(page)
  await look(page, { heading: -Math.PI / 2, pitch })
  await aimAtTag(page)
  await waitTicks(page, 2)
  return at
}

async function wallBehind(page, id, terrain) {
  const at = await page.evaluate(() => [...window.game.EVAN_POS])
  const x = Math.floor(at[0]) - 2
  const z0 = Math.floor(at[2]) - 3, z1 = Math.floor(at[2]) + 3
  const y0 = Math.floor(at[1]), y1 = y0 + 5
  await terrain.keep([x, y0, z0], [x, y1, z1])
  await page.evaluate(([bx, by0, by1, bz0, bz1, b]) => {
    for (let y = by0; y <= by1; y++) for (let z = bz0; z <= bz1; z++) window.noa.setBlock(b, bx, y, z)
  }, [x, y0, y1, z0, z1, id])
  await waitTicks(page, 4)
  await waitFrames(page, 2)
}

// heading 0 is +Z and positive pitch looks down in this engine.
async function aimAtTag(page) {
  const a = await page.evaluate(() => {
    const scene = window.noa.rendering.getScene()
    const cam = scene.activeCamera.globalPosition
    const m = window.game.aiEvan.nametag.meshes[0].getAbsolutePosition()
    const dx = m.x - cam.x, dy = m.y - cam.y, dz = m.z - cam.z
    return { heading: Math.atan2(dx, dz), pitch: -Math.atan2(dy, Math.hypot(dx, dz)) }
  })
  await look(page, a)
  return a
}

// Visible part of the held block; its box centre projects below the viewport.
const handAt = (page) => page.evaluate(() => {
  const scene = window.noa.rendering.getScene()
  const engine = scene.getEngine()
  const w = engine.getRenderWidth(), h = engine.getRenderHeight()
  const mesh = window.game.held.block
  mesh.computeWorldMatrix(true)
  const pts = mesh.getBoundingInfo().boundingBox.vectorsWorld.map((v) => window.BABYLON_PROJECT(v, scene, w, h))
  const clip = (v, hi) => Math.min(hi, Math.max(0, v))
  const x0 = clip(Math.min(...pts.map((q) => q.x)), w), x1 = clip(Math.max(...pts.map((q) => q.x)), w)
  const y0 = clip(Math.min(...pts.map((q) => q.y)), h), y1 = clip(Math.max(...pts.map((q) => q.y)), h)
  const x = (x0 + x1) / 2, yTop = (y0 + y1) / 2
  return { x, yTop, y: h - yTop }
})

async function hold(page, id) {
  await page.evaluate((k) => {
    const g = window.game
    g.inventory.slots.fill(null)
    g.inventory.add(k, 1)
    g.inventory.select(0)
    g.inventory.emitChange()
  }, id)
  await waitTicks(page, 3)
  await waitFrames(page, 3)
}

// Measured Jacobian plus two Newton steps, so the test does not reimplement the projection.
async function aimTagOntoHand(page) {
  const start = await page.evaluate(() => ({
    h: window.noa.camera.heading, p: window.noa.camera.pitch,
  }))
  let { h, p } = start
  const D = 0.05
  let tag = await tagAt(page)
  const hand = await handAt(page)
  for (let i = 0; i < 4; i++) {
    await look(page, { heading: h, pitch: p })
    tag = await tagAt(page)
    const ex = hand.x - tag.x, ey = hand.yTop - tag.yTop
    if (Math.hypot(ex, ey) < 8) break
    await look(page, { heading: h + D, pitch: p })
    const th = await tagAt(page)
    await look(page, { heading: h, pitch: p + D })
    const tp = await tagAt(page)
    const a = (th.x - tag.x) / D, b = (tp.x - tag.x) / D
    const c = (th.yTop - tag.yTop) / D, d = (tp.yTop - tag.yTop) / D
    const det = a * d - b * c
    if (!det) break
    h += (d * ex - b * ey) / det
    p += (-c * ex + a * ey) / det
  }
  await look(page, { heading: h, pitch: p })
  tag = await tagAt(page)
  return { tag, hand, err: Math.hypot(hand.x - tag.x, hand.yTop - tag.yTop) }
}

// Toggle clouds and subtract: fog makes distant clouds sky-coloured.
const setClouds = (page, on) => page.evaluate((v) => {
  window.noa.rendering.getScene().getMeshByName('clouds').isVisible = v
}, on)

// The cloud layer at y=192 is only behind the tag from close up, so sweep heading at short distance.
async function findCloudBackdrop(page, dist = 1.35) {
  const at = await page.evaluate(() => [...window.game.EVAN_POS])
  for (let k = 0; k < 12; k++) {
    const a = (k * Math.PI) / 6
    const ox = Math.cos(a) * dist, oz = Math.sin(a) * dist
    await teleport(page, at[0] + ox, at[1] + 1, at[2] + oz)
    await settleOnGround(page)
    await aimAtTag(page)
    await setTag(page, 'off')
    await waitFrames(page, 2)
    const t = await tagAt(page)
    if (!t.onScreen) continue
    const withClouds = await readCrop(page, t.x, t.y)
    await setClouds(page, false)
    await waitFrames(page, 2)
    const without = await readCrop(page, t.x, t.y)
    await setClouds(page, true)
    await setTag(page, 'both')
    await waitFrames(page, 2)
    // Cloud vs sky is about 56; 35 means most of the crop is cloud, not an edge.
    if (diff(withClouds, without) > 35) {
      return { heading: a, cloudiness: diff(withClouds, without) }
    }
  }
  await setClouds(page, true)
  await setTag(page, 'both')
  return null
}

// Stone rim then fill (spec 28): open water drains during the test.
async function flood(page, terrain) {
  const at = await page.evaluate(() => [...window.game.EVAN_POS])
  const x0 = Math.floor(at[0]) - 4, x1 = Math.floor(at[0]) + 4
  const z0 = Math.floor(at[2]) - 4, z1 = Math.floor(at[2]) + 4
  const y0 = Math.floor(at[1]), y1 = y0 + 5
  await terrain.keep([x0, y0, z0], [x1, y1, z1])
  await page.evaluate(([ax, bx, az, bz, ay, by, stone, water]) => {
    for (let x = ax; x <= bx; x++) {
      for (let z = az; z <= bz; z++) {
        const rim = x === ax || x === bx || z === az || z === bz
        for (let y = ay; y <= by; y++) {
          window.noa.setBlock(rim ? stone : (y === by ? 0 : water), x, y, z)
        }
      }
    }
  }, [x0, x1, z0, z1, y0, y1, ID.stone, WATER])
  await waitTicks(page, 6)
  await teleport(page, at[0] + 2.6, y1 - 2, at[2])
  await waitTicks(page, 4)
  await aimAtTag(page)
}

// Duplicated from blocks.js so a renumber fails here.
const WATER = 636

test.describe('a nametag is drawn over the world and under your hand', () => {
  test.beforeEach(async ({ page }) => {
    await installProject(page)
    await page.evaluate((t) => window.game.sky.setTime(t), NOON)
    await waitTicks(page, 2)
  })

  test('against open sky, both passes land', async ({ page }) => {
    await faceEvan(page)
    const p = await passes(page)
    await shot(page, 'nametag-order-sky')

    expect(diff(p.off, p.dim), 'the see-through pass changed nothing').toBeGreaterThan(4)
    expect(mean(p.dim)[2], 'the plate should DARKEN the sky, not lighten it')
      .toBeLessThan(mean(p.off)[2])
    expect(whiteFraction(p.both), 'no crisp white text anywhere in the crop')
      .toBeGreaterThan(0.02)
    expect(whiteFraction(p.both)).toBeGreaterThan(whiteFraction(p.dim) + 0.01)
  })

  test('against solid stone, both passes land', async ({ page, terrain }) => {
    await faceEvan(page)
    await wallBehind(page, ID.stone, terrain)
    const p = await passes(page)
    await shot(page, 'nametag-order-stone')
    expect(diff(p.off, p.dim)).toBeGreaterThan(4)
    expect(whiteFraction(p.both), 'the name is not readable against stone')
      .toBeGreaterThan(0.02)
  })

  // Leaves are a transparent mesh on the default alphaIndex and used to draw over the tag.
  test('against leaves, the name is not painted over', async ({ page, terrain }) => {
    await faceEvan(page)
    await wallBehind(page, 158, terrain)   // oak leaves; game.itemId('oak_leaves')
    const p = await passes(page)
    await shot(page, 'nametag-order-leaves')
    expect(diff(p.off, p.dim), 'the leaves swallowed the see-through pass')
      .toBeGreaterThan(4)
    expect(whiteFraction(p.both), 'the leaves swallowed the crisp text')
      .toBeGreaterThan(0.02)
  })

  // Stone must occlude the crisp pass but not the see-through one; proves the world depth buffer reaches the tag group.
  test('behind stone, the crisp pass is occluded and the dim one is not',
    async ({ page, terrain }) => {
      await faceEvan(page)
      const clear = await passes(page)
      const at = await page.evaluate(() => [...window.game.EVAN_POS])
      const x = Math.floor(at[0]) + 1
      const y0 = Math.floor(at[1]), y1 = y0 + 5
      const z0 = Math.floor(at[2]) - 3, z1 = Math.floor(at[2]) + 3
      await terrain.keep([x, y0, z0], [x, y1, z1])
      await page.evaluate(([bx, by0, by1, bz0, bz1, b]) => {
        for (let y = by0; y <= by1; y++) {
          for (let z = bz0; z <= bz1; z++) window.noa.setBlock(b, bx, y, z)
        }
      }, [x, y0, y1, z0, z1, ID.stone])
      await waitTicks(page, 4)
      await waitFrames(page, 2)

      const p = await passes(page)
      await shot(page, 'nametag-order-occluded')
      expect(whiteFraction(clear.both), 'the unoccluded control saw no text either'
        + ' -- this comparison would prove nothing').toBeGreaterThan(0.02)
      expect(diff(p.off, p.dim), 'the see-through pass stopped showing through')
        .toBeGreaterThan(4)
      expect(whiteFraction(p.both), 'crisp white text drew THROUGH the stone,'
        + ' which means the depth buffer was cleared under it')
        .toBeLessThan(whiteFraction(clear.both) / 3)
    })

  // Clouds are 0.8-alpha geometry on the default alphaIndex and used to paint over the tag.
  test('against a cloud, the name is not painted over', async ({ page }) => {
    const found = await findCloudBackdrop(page)
    expect(found, 'no direction around Evan put a cloud behind his name, so'
      + ' this test never looked at a cloud at all').not.toBe(null)
    const p = await passes(page)
    await shot(page, 'nametag-order-cloud')
    // Cloud white matches the text white, so check the dark plate instead.
    expect(diff(p.off, p.dim), 'the cloud swallowed the see-through pass')
      .toBeGreaterThan(4)
    expect(mean(p.dim)[0], 'the plate did not darken the cloud')
      .toBeLessThan(mean(p.off)[0])
    expect(diff(p.off, p.both), 'the cloud swallowed the whole tag')
      .toBeGreaterThan(4)
    // Text under a cloud survives as a grey ghost; only pure white proves it is on top.
    expect(whiteFraction(p.both), 'the name is a grey ghost behind the cloud'
      + ' rather than white text in front of it')
      .toBeGreaterThan(whiteFraction(p.dim) + 0.01)
  })

  // The see-through pass uses depthFunction ALWAYS; the hand pixels must be byte-identical.
  test('the held block draws over the name, not under it', async ({ page }) => {
    await faceEvan(page, 2.2, 0)
    await hold(page, ID.stone)
    const aim = await aimTagOntoHand(page)
    expect(aim.err, 'could not steer the tag onto the hand, so nothing below'
      + ' is a test of the hand at all').toBeLessThan(24)

    const hand = await handAt(page)
    await setTag(page, 'off')
    await waitFrames(page, 2)
    const withoutTag = await readCrop(page, hand.x, hand.y, 64, 64)
    await setTag(page, 'both')
    await waitFrames(page, 2)
    const withTag = await readCrop(page, hand.x, hand.y, 64, 64)
    await shot(page, 'nametag-order-hand')

    // Non-vacuity: the crop holds the hand and the tag is inside it.
    const noHand = await page.evaluate(() => {
      window.game.held.block.isVisible = false
      return true
    })
    await waitFrames(page, 2)
    const handHidden = await readCrop(page, hand.x, hand.y, 64, 64)
    await page.evaluate(() => { window.game.held.block.isVisible = true })
    await waitFrames(page, 2)
    expect(noHand && diff(withTag, handHidden), 'the crop does not contain the'
      + ' held block, so it proves nothing about the hand').toBeGreaterThan(4)
    expect(Math.abs(aim.tag.x - hand.x), 'the tag is not inside the hand crop')
      .toBeLessThan(32)

    expect(maxDiff(withoutTag, withTag), 'the nametag changed pixels where the'
      + ' held block is -- a name is drawing through your own hand')
      .toBe(0)
  })

  // The underwater tint is above the names too.
  test('under water the name is tinted, not drawn over the tint',
    async ({ page, terrain }) => {
      await faceEvan(page, 2.6, 0)
      const dry = await passes(page)
      await flood(page, terrain)
      await page.waitForFunction(() => window.game.underwater.submerged,
        null, { timeout: 10_000, polling: 20 })
      await waitFrames(page, 3)
      const wet = await passes(page)
      await shot(page, 'nametag-order-underwater')

      expect(whiteFraction(dry.both), 'the dry control saw no text').toBeGreaterThan(0.02)
      expect(diff(wet.off, wet.both), 'the tag vanished under water')
        .toBeGreaterThan(4)
      expect(whiteFraction(wet.both), 'the crisp text came back pure white under'
        + ' water, which means it drew OVER the tint instead of through it')
        .toBeLessThan(whiteFraction(dry.both) / 2)
    })
})


/* ------------------------------------------------------------------ *
 * THE DEPTH-CLEAR TABLE, AND WHO IS ALLOWED TO WRITE IT.
 *
 * Babylon's autoClearDepthStencil table is global state keyed by a bare
 * integer, and that is exactly how it went wrong: heldItem.js opened with
 * `setRenderingAutoClearDepthStencil(1, true, true, true)` under a comment
 * saying it was for the viewmodel. It had been, once. The viewmodel moved to
 * group 2 and the line stayed, so a file that has nothing to do with names was
 * arming the depth clear on the NAMETAG's group -- and the nametag's whole
 * two-pass design is that the world's depth buffer survives into its group, so
 * the crisp pass could lose to a mountain.
 *
 * The picture was right anyway, for one reason: main.js calls installHeldItem
 * two lines before installPerspective, and installPerspective builds the local
 * nametag, which switched the clear back off. The correct render was a
 * property of the ORDER OF TWO LINES IN AN UNRELATED FILE, and nothing in
 * either file said so. Swap them and names punch through mountains.
 *
 * Both tests below exist because either one alone is weak. The grep cannot see
 * a render; the render cannot see a second writer that today happens to agree.
 * ------------------------------------------------------------------ */

test('renderOrder.js is the only file that writes the depth-clear table',
  async () => {
    const { readdirSync, readFileSync } = await import('node:fs')
    const { join, dirname } = await import('node:path')
    const { fileURLToPath } = await import('node:url')
    const src = join(dirname(fileURLToPath(import.meta.url)), '..', 'src')

    const files = readdirSync(src, { recursive: true })
      .filter((f) => String(f).endsWith('.js'))
    // Non-vacuity: renderOrder.js must match.
    expect(files.length).toBeGreaterThan(20)
    // Require a receiver so prose mentions in comments do not match.
    const CALL = /\w+\s*\.\s*setRenderingAutoClearDepthStencil\s*\(/
    const offenders = files.filter((f) =>
      CALL.test(readFileSync(join(src, String(f)), 'utf8')))
    expect(offenders.sort(), 'the depth-clear table is written from a bare group'
      + ' number outside renderOrder.js -- that is the shape of the bug where'
      + ' heldItem.js armed the clear on the nametag\'s group')
      .toEqual(['renderOrder.js'])
  })

test.describe('the depth policy survives the installers running in any order', () => {
  test.beforeEach(async ({ page }) => {
    await installProject(page)
    await page.evaluate((t) => window.game.sky.setTime(t), NOON)
    await waitTicks(page, 2)
  })

  // main.js runs once, so reproduce the state each install order leaves: installHeldItem last means the clear armed on GROUP.nametag.
  test('arming the clear on the nametag group breaks it, and any installer fixes it',
    async ({ page, terrain }) => {
      await faceEvan(page)
      const clear = await passes(page)

      const at = await page.evaluate(() => [...window.game.EVAN_POS])
      const x = Math.floor(at[0]) + 1
      const y0 = Math.floor(at[1]), y1 = y0 + 5
      const z0 = Math.floor(at[2]) - 3, z1 = Math.floor(at[2]) + 3
      await terrain.keep([x, y0, z0], [x, y1, z1])
      await page.evaluate(([bx, by0, by1, bz0, bz1, b]) => {
        for (let y = by0; y <= by1; y++) {
          for (let z = bz0; z <= bz1; z++) window.noa.setBlock(b, bx, y, z)
        }
      }, [x, y0, y1, z0, z1, ID.stone])
      await waitTicks(page, 4)
      await waitFrames(page, 2)

      expect(whiteFraction(clear.both), 'the unoccluded control saw no text --'
        + ' every comparison below would prove nothing').toBeGreaterThan(0.02)

      const occluded = await passes(page)
      expect(whiteFraction(occluded.both), 'the wall is not occluding the tag,'
        + ' so this test cannot tell a depth clear from a hole in the wall')
        .toBeLessThan(whiteFraction(clear.both) / 3)

      try {
        await page.evaluate(() => {
          const scene = window.noa.rendering.getScene()
          scene.setRenderingAutoClearDepthStencil(
            window.game.renderOrder.GROUP.nametag, true, true, true)
        })
        await waitFrames(page, 2)
        const broken = await passes(page)
        await shot(page, 'nametag-order-depth-armed')
        expect(whiteFraction(broken.both), 'arming the depth clear on the'
          + ' nametag group did NOT punch the name through the wall -- this'
          + ' test can no longer see the bug it exists for')
          .toBeGreaterThan(whiteFraction(clear.both) / 2)
      } finally {
        // Both installers write the whole renderOrder.js table, so last writer no longer matters.
        await page.evaluate(() =>
          window.game.renderOrder.applyDepthPolicy(window.noa.rendering.getScene()))
        await waitFrames(page, 2)
      }

      const restored = await passes(page)
      expect(whiteFraction(restored.both), 'the policy call did not restore the'
        + ' nametag group -- install order still decides the picture')
        .toBeLessThan(whiteFraction(clear.both) / 3)
    })
})
