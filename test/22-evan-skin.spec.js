import { test, expect } from './fixtures.js'
import { look, reloadWorld, settleOnGround, teleport, waitFrames, waitTicks } from './helpers/world.js'
import { shot } from './helpers/shots.js'

// Evan's legacy skin conversion, cape, and capeless build. Pixel assertions where a screenshot would make you squint: the 64x32 sheet has one arm and the other is mirrored.

// Evan stands three north and two east of spawn (EVAN_XZ in src/main.js); this is four further north. He turns to face you (npc.js bodyYaw).
const IN_FRONT = [2.5, -6.5]
const LOOK_SOUTH = 0

const sheetProbe = async (page, url) => page.evaluate(async (src) => {
  const img = new Image()
  img.src = src
  await img.decode()
  const c = document.createElement('canvas')
  c.width = img.width
  c.height = img.height
  const g = c.getContext('2d')
  g.drawImage(img, 0, 0)
  const all = g.getImageData(0, 0, img.width, img.height).data
  const at = (x, y) => [...all.slice((y * img.width + x) * 4, (y * img.width + x) * 4 + 4)]
  const rect = (x, y, w, h) => {
    const out = []
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) out.push(at(x + i, y + j))
    return out
  }
  const mirrored = (x, y, w, h) => {
    const out = []
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) out.push(at(x + w - 1 - i, y + j))
    return out
  }
  const minAlpha = (x, y, w, h) => Math.min(...rect(x, y, w, h).map(p => p[3]))
  return {
    width: img.width,
    height: img.height,
    leftArmFront: rect(36, 52, 4, 12),
    rightArmFrontMirrored: mirrored(44, 20, 4, 12),
    leftArmOuter: rect(40, 52, 4, 12),
    rightArmOuterMirrored: mirrored(40, 20, 4, 12),
    leftLegFront: rect(20, 52, 4, 12),
    rightLegFrontMirrored: mirrored(4, 20, 4, 12),
    baseAlpha: Math.min(
      minAlpha(0, 8, 32, 8), minAlpha(0, 16, 56, 16),
      minAlpha(16, 48, 16, 16), minAlpha(32, 48, 16, 16)),
  }
}, url)

const modelState = (page) => page.evaluate(() => {
  const { model } = window.game.aiEvan
  const part = (p) => p && {
    pivot: p.pivot.position.asArray(),
    offset: p.box.position.asArray(),
    rotX: p.pivot.rotation.x,
    enabled: p.box.isEnabled(),
    texture: p.box.material?.diffuseTexture?.name ?? null,
    depth: p.box.getBoundingInfo().boundingBox.extendSize.z * 2,
  }
  return {
    parts: Object.fromEntries(Object.entries(model.parts).map(([k, v]) => [k, part(v)])),
    playerTexture: window.game.skinMaterial.diffuseTexture.name,
    sharesPlayerMaterial: model.parts.head.box.material === window.game.skinMaterial,
  }
})

async function standInFront(page) {
  await teleport(page, IN_FRONT[0], 140, IN_FRONT[1])
  await settleOnGround(page)
  await look(page, { heading: LOOK_SOUTH, pitch: 0.18 })
  await waitFrames(page, 2)
}

test('the NPC wears Evan, the player does not, and the material is per-entity',
  async ({ page }) => {
    const state = await modelState(page)
    expect(state.parts.head.texture).toContain('/skins/evan.png')
    expect(state.playerTexture).toContain('/skins/default.png')
    // A different material object, so dressing Evan does not dress everyone.
    expect(state.sharesPlayerMaterial).toBe(false)
  })

test('the legacy 64x32 sheet was converted, not just loaded', async ({ page }) => {
  const s = await sheetProbe(page, '/skins/evan.png')
  expect([s.width, s.height]).toEqual([64, 64])

  // A naive copy is present but wrong, which a screenshot almost hides.
  expect(s.leftArmFront).toEqual(s.rightArmFrontMirrored)
  expect(s.leftLegFront).toEqual(s.rightLegFrontMirrored)
  // The left arm outer face comes from the right arm's outer face at (40,20).
  expect(s.leftArmOuter).toEqual(s.rightArmOuterMirrored)

  expect(s.baseAlpha).toBe(255)
})

test('the cape hangs behind him at vanilla\'s resting angle', async ({ page }) => {
  const { parts } = await modelState(page)
  expect(parts.cape).toBeTruthy()
  expect(parts.cape.texture).toContain('/skins/evan-cape.png')

  // CapeLayer's 6 degrees (playerModel.js).
  expect(parts.cape.rotX).toBeCloseTo((6 * Math.PI) / 180, 6)
  // Model faces +Z, so -Z is behind.
  expect(parts.cape.pivot).toEqual([0, 24, -2])
  expect(parts.cape.depth).toBeCloseTo(1, 6)

  const capeFront = parts.cape.pivot[2] + parts.cape.offset[2] + 0.5
  const bodyBack = parts.body.pivot[2] + parts.body.offset[2] - 2
  expect(capeFront).toBeLessThanOrEqual(bodyBack)
})

test('he looks like Evan from the front, and like a cape from behind',
  async ({ page }) => {
    await standInFront(page)
    await shot(page, 'evan-front')

    // He always faces you, so override yaw after the tick sets it. Yaw 0 faces +Z (atan2(dx, dz)), back to the camera here.
    await page.evaluate((yaw) => {
      window.__faceAway = () => { window.game.aiEvan.model.root.rotation.y = yaw }
      window.noa.on('beforeRender', window.__faceAway)
    }, LOOK_SOUTH)
    await waitFrames(page, 3)
    await shot(page, 'evan-back')
    await page.evaluate(() => {
      window.noa.removeListener('beforeRender', window.__faceAway)
      delete window.__faceAway
    })
    await waitTicks(page, 2)
  })

// build-textures.mjs --no-cape ships no cape image (docs/DEPLOYMENT.md); blocking the request mimics that 404. Last in the file: reloads twice.
test('a build with no cape image produces a correct capeless Evan',
  async ({ page, errors }) => {
    const mark = errors.mark()
    await page.route('**/skins/evan-cape.png', (route) => route.abort())
    try {
      await reloadWorld(page)
      await waitTicks(page, 3)

      const { parts } = await modelState(page)
      expect(parts.cape).toBeUndefined()
      expect(Object.keys(parts).sort()).toEqual(
        ['armLeft', 'armRight', 'body', 'head', 'legLeft', 'legRight'])
      for (const p of Object.values(parts)) {
        expect(p.enabled).toBe(true)
        expect(p.texture).toContain('/skins/evan.png')
      }

      await standInFront(page)
      await shot(page, 'evan-capeless')

      expect(errors.since(mark).filter(e => e.startsWith('[pageerror]'))).toEqual([])
    } finally {
      await page.unroute('**/skins/evan-cape.png')
      await reloadWorld(page)
    }
  })
