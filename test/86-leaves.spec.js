import { test, expect } from './fixtures.js'
import sharp from 'sharp'
import { teleport, look, waitFrames, HEADING, pinPlayer as pin, unpinPlayer as unpin } from './helpers/world.js'
import { shot } from './helpers/shots.js'

// How a leaf is drawn. Reported: cherry leaves see-through. Leaves shared an atlas page with water, and the water flag made the page blend, which in Babylon drops the alpha cutout and depth write. This guards the material; screenshots are evidence only.

const Y = 230, X0 = 70, Z0 = 70
const ID = { oak: 158, birch: 170, cherry: 200, cherry_log: 196 }

async function buildWalls(page) {
  await teleport(page, X0, Y + 1, Z0 + 10)
  await page.waitForFunction(([y, x0, z0, ids]) => {
    const noa = window.noa
    for (let x = x0 - 14; x <= x0 + 14; x++)
      for (let z = z0 - 12; z <= z0 + 18; z++)
        for (let dy = -4; dy <= 14; dy++) noa.setBlock(0, x, y + dy, z)
    const wall = (id, cx) => {
      for (let dx = -1; dx <= 1; dx++)
        for (let dy = 0; dy <= 2; dy++) noa.setBlock(id, cx + dx, y + dy, z0)
    }
    wall(ids.oak, x0 - 5); wall(ids.birch, x0); wall(ids.cherry, x0 + 5)
    return noa.getBlock(x0 + 5, y, z0) === ids.cherry
  }, [Y, X0, Z0, ID], { timeout: 30_000, polling: 100 })
}

async function buildTree(page) {
  await teleport(page, X0, Y + 1, Z0 + 14)
  await page.waitForFunction(([y, x0, z0, ids]) => {
    const noa = window.noa
    for (let x = x0 - 12; x <= x0 + 12; x++)
      for (let z = z0 - 12; z <= z0 + 18; z++)
        for (let dy = -3; dy <= 14; dy++) noa.setBlock(0, x, y + dy, z)
    for (let dy = 0; dy < 6; dy++) noa.setBlock(ids.cherry_log, x0, y + dy, z0)
    for (let dx = -4; dx <= 4; dx++)
      for (let dz = -4; dz <= 4; dz++)
        for (let dy = 4; dy <= 9; dy++) {
          if (Math.hypot(dx, dz, (dy - 6.5) * 1.6) <= 4.2) {
            noa.setBlock(ids.cherry, x0 + dx, y + dy, z0 + dz)
          }
        }
    return noa.getBlock(x0, y + 6, z0 + 3) === ids.cherry
  }, [Y, X0, Z0, ID], { timeout: 30_000, polling: 100 })
}

/** Terrain materials by atlas file. needAlphaBlending() can return undefined, so it is coerced. */
const terrainMaterials = (page) => page.evaluate(() => {
  const scene = window.noa.rendering.getScene()
  const out = {}
  for (const mat of scene.materials) {
    if (!mat.name.startsWith('terrain-textured-')) continue
    const url = window.noa.registry.getMaterialData(+mat.name.split('-')[2])?.texture || ''
    out[url.split('/').pop()] = {
      blend: !!mat.needAlphaBlending(),
      test: !!mat.needAlphaTesting(),
      cull: mat.backFaceCulling,
      cutOff: mat.alphaCutOff,
    }
  }
  return out
})

const faceMaterial = (page, id) => page.evaluate((b) => {
  const reg = window.noa.registry
  const d = reg.getMaterialData(reg.getBlockFaceMaterial(b, 2))
  return { file: d.texture.split('/').pop(), layer: d.atlasIndex, hasAlpha: d.texHasAlpha }
}, id)

/** Fraction of a served block texture's texels that the alpha cutout drops. */
const clearTexelFraction = (page, file) => page.evaluate(async (f) => {
  const img = new Image()
  img.src = `/textures/${f}`
  await img.decode()
  const c = document.createElement('canvas')
  c.width = img.width; c.height = img.height
  const g = c.getContext('2d')
  g.drawImage(img, 0, 0)
  const d = g.getImageData(0, 0, c.width, c.height).data
  let clear = 0
  for (let i = 3; i < d.length; i += 4) if (d[i] < 128) clear++
  return clear / (d.length / 4)
}, file)

/** Sky-coloured share of a crop in the middle of the canopy, as seen from the pinned vantage. */
async function skyInCanopy(page) {
  const png = await page.screenshot()
  const { data, info } = await sharp(png)
    .extract({ left: 560, top: 300, width: 180, height: 140 })
    .raw().toBuffer({ resolveWithObject: true })
  let sky = 0, px = 0
  for (let i = 0; i < data.length; i += info.channels) {
    px++
    const [r, g, b] = [data[i], data[i + 1], data[i + 2]]
    if (b > r + 25 && b > 140 && g > r) sky++
  }
  expect(px, 'the crop is empty -- the fraction below is 0/0').toBeGreaterThan(1000)
  return sky / px
}

test.afterEach(async ({ page }) => { await unpin(page) })

test.describe('leaves', () => {
  test('the leaf page is a cutout and the water page is not', async ({ page }) => {
    await buildWalls(page)
    const leaf = await faceMaterial(page, ID.cherry)
    const water = await faceMaterial(page, 636)
    expect(leaf.file, 'cherry leaves and water are back on one page, so one'
      + ' material decides how both are drawn').not.toBe(water.file)

    const mats = await terrainMaterials(page)
    expect(Object.keys(mats), 'no terrain material was built -- nothing below'
      + ' this line is measuring anything').toContain(leaf.file)
    expect(Object.keys(mats)).toContain(water.file)

    // Blending removes ALPHATEST and the depth write.
    expect(mats[leaf.file].blend, 'the leaf page is blending again').toBe(false)
    expect(mats[leaf.file].test, 'the leaf page lost its alpha cutout').toBe(true)
    expect(leaf.hasAlpha, 'the leaf page stopped declaring an alpha channel,'
      + ' which is what buys the cutout').toBe(true)

    // Water must still blend (46-water-look owns how it looks).
    expect(mats[water.file].blend, 'water stopped blending -- it is opaque again')
      .toBe(true)

    // Backface culling stays off: noa's greedy mesher skips faces between leaves, so a canopy is a hollow shell; culling let sky through (23.9% vs 16.2%).
    expect(mats[leaf.file].cull, 'the far side of a canopy is the only thing'
      + ' standing in for the layers noa will not mesh').toBe(false)

    await pin(page, X0, Y + 1.2, Z0 + 12)
    await look(page, { heading: HEADING.northMinusZ, pitch: 0 })
    await waitFrames(page, 20)
    await shot(page, 'leaves-row')
  })

  test('a cherry canopy, from outside and from inside', async ({ page }) => {
    await buildTree(page)
    await pin(page, X0, Y + 6, Z0 + 12)
    await look(page, { heading: HEADING.northMinusZ, pitch: 0 })
    await waitFrames(page, 20)
    await shot(page, 'cherry-outside')

    // The canopy is a hollow shell (noa skips faces between leaves), so the sky shows where a hole in the near
    // face lines up with a hole in the far face: about f * f for a texture whose fraction f of texels is clear.
    // With back faces culled only the near face is left and the sky fraction is about f. So the bound is f^1.5,
    // between the two, taken from the texture this build serves: vanilla f 0.156 (2.1% measured, 14.3% culled,
    // bound 6.2%), Pixel Perfection CE f 0.289 (7.8% measured, bound 15.5%). The culled control below proves
    // the bound still separates the two with whichever set is installed.
    const f = await clearTexelFraction(page, 'cherry_leaves.png')
    const bound = f ** 1.5
    const measured = await skyInCanopy(page)
    console.log(`  cherry: clear texels ${f.toFixed(3)}, sky ${measured.toFixed(3)}, bound ${bound.toFixed(3)}`)
    expect(measured, 'you can see the sky through a nine-block-deep cherry canopy').toBeLessThan(bound)

    const leaf = await faceMaterial(page, ID.cherry)
    const setCull = (on) => page.evaluate(([file, v]) => {
      for (const mat of window.noa.rendering.getScene().materials) {
        if (!mat.name.startsWith('terrain-textured-')) continue
        const url = window.noa.registry.getMaterialData(Number(mat.name.slice('terrain-textured-'.length)))?.texture ?? ''
        if (url === file || url.endsWith(`/${file}`)) mat.backFaceCulling = v
      }
    }, [leaf.file, on])
    await setCull(true)
    await waitFrames(page, 4)
    const culled = await skyInCanopy(page)
    await setCull(false)
    await waitFrames(page, 4)
    console.log(`  cherry with back faces culled: sky ${culled.toFixed(3)}`)
    expect(culled, 'the control: culling the far faces must put the sky over the bound,'
      + ' or the bound is not measuring anything').toBeGreaterThan(bound)

    await pin(page, X0 + 2.5, Y + 6.5, Z0 + 1.5)
    await look(page, { heading: HEADING.northMinusZ, pitch: -0.25 })
    await waitFrames(page, 20)
    await shot(page, 'cherry-inside')
  })
})
