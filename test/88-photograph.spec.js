/*
 * THE HOMETOWN PHOTOGRAPH, HUNG AT THE OMAHA POI.
 *
 * It began as a photo of the real school, for comparison with the build.
 * That photo had no licence, so the frame now holds a public-domain photo
 * of the Millard water tower (Dmartin969, Wikimedia Commons) captioned
 * "Millard, Omaha". It is a hometown picture, not the school: the side by
 * side comparison the owner first asked for is gone until a free photo of
 * the school turns up. Everything below about where it hangs still holds.
 *
 * It lived on the old chapter 1 plaza until the overworld became the hub;
 * now it stands on the lawn in front of src/builds/poi/omaha.js, facing the
 * street, so the arrival view holds the picture and the built entrance.
 *
 * ------------------------------------------------------------------------
 * The owner's first ask was a comparison: "a painting of millardnorth2.webp in
 * front of the build so that people can compare what AI built to the real
 * thing." So there are two claims here and they fail in different ways.
 *
 *   THE PICTURE IS ON THE WALL. Six frame blocks, one art registration, a
 *   solid support behind every cell, and the registration landing on the
 *   frame rather than 41 blocks west of it. All of that is coordinates, and
 *   coordinates are assertions.
 *
 *   IT IS IN THE RIGHT PLACE. That is a judgement, and the only honest test
 *   of it is a person looking at the frames at the bottom -- particularly
 *   `88-comparison`, which is the deliverable: the photograph and the built
 *   entrance in one view. The one part of the judgement a number CAN carry
 *   is the mistake that ruins it, so that one is asserted: nothing of this
 *   stands in the head-on view of the building it is asking you to compare.
 *
 * EVERY SAMPLE IS ASSERTED NON-EMPTY BEFORE IT IS READ, which is 85's rule
 * and the reason for it is worse here: `paintingAt` on empty air returns
 * null, a census of nothing finds no misplaced paintings, and both of those
 * pass vacuously. Mutations in this repo have failed to fail four times,
 * twice inside the paintings work itself.
 * ------------------------------------------------------------------------
 */
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { test as base, expect } from './fixtures.js'
import {
  waitFrames, waitTicks, look, teleport, HEADING,
  bootWorld, resetWorld,
} from './helpers/world.js'
import { POI_BY_ID, poiGeometry, POI_GROUND_Y } from '../src/poi.js'
import { CUSTOM_PAINTINGS } from '../src/paintings.js'
import PHOTO_CREDITS from '../paintings-src/credits.json' with { type: 'json' }

/* ------------------------------------------------------------------ *
 * THIS FILE BOOTS ITS OWN PAGE, and it is the only one in the suite that
 * does. It is worth the ten seconds.
 *
 * fixtures.js shares one booted world per worker and resets the player, the
 * inventory, the clock and any broken voxels between tests -- everything a
 * spec can mutate and put back. The painting registry is the thing it cannot
 * put back: `resetPaintings()` clears every hung painting in the page, and
 * test/87-paintings.spec.js calls it in a `beforeEach` because it needs an
 * empty world to hang its own demonstrations in. Perfectly reasonable for
 * paintings hung BY a spec, and it also wipes the one this build stamped at
 * world-generation time.
 *
 * The result was a spec that passed alone and failed after 87 in the same
 * worker, with "a painting is registered at -60,137,29 / Received: null" --
 * which reads as "the build did not hang it" and is nothing of the kind.
 * Regenerating is not an option: src/dimensions.js caches a loaded world and
 * `enter` on the world you are already in refuses, so there is no way back to
 * a freshly stamped registry inside one page.
 *
 * So this file gets a page nobody else has touched. Worker-scoped, so it is
 * one boot for the whole file rather than one per test, and `resetWorld`
 * still runs between tests exactly as the shared fixture does it.
 * ------------------------------------------------------------------ */
const test = base.extend({
  ownWorld: [async ({ browser }, use) => {
    const page = await browser.newPage()
    await bootWorld(page)
    await use(page)
    await page.close()
  }, { scope: 'worker' }],

  page: async ({ ownWorld }, use) => {
    await resetWorld(ownWorld)
    /* resetWorld sends you home to the hub; the photograph is at Omaha. */
    const r = await ownWorld.evaluate(() => window.game.travel.teleportToPoi('omaha'))
    if (!r.ok) throw new Error(`could not travel to omaha: ${r.error}`)
    await use(ownWorld)
  },
})

const SHOTS = path.join(path.dirname(fileURLToPath(import.meta.url)), 'screenshots')

/** The POI's place in its world, out of the same table the game reads. */
const G = poiGeometry(POI_BY_ID.omaha)
const SURFACE_Y = POI_GROUND_Y

/* ------------------------------------------------------------------ *
 * The numbers, in the plot-local coordinates the build file is written in,
 * and typed here rather than imported. `photograph()` is not exported and a
 * spec that imported its constants would be asking the build whether it
 * agrees with itself.
 * ------------------------------------------------------------------ */
/* The wall runs along z at x 37; the picture faces EAST (toward the street,
 * -x), so the viewer looks west (+x) and their right hand is north (-z): the
 * rectangle grows from the anchor toward -z. */
const WALL = { x: 37, z0: 99, z1: 105, yTop: 3 }   // the display wall
const PIC = { x: 36, y: 1, z: 103, w: 3, h: 2 }    // bottom-left cell, viewer's left
const SIGN = { x: 36, y: 0, z: 102 }
const MID_Z = 102

/** The head-on view of the entrance: the pavilion and its piers span z
 *  109..132 along the front. Nothing hung for comparison may sit inside it. */
const ENTRY_VIEW = { z0: 109, z1: 132 }
/** The front face of the building; the picture stands on the lawn before it. */
const FRONT_X = 44

/** Plot-local -> the coordinates noa answers in. `voxelAt`, `getBlock` and
 *  the painting registry all speak this one. */
/* Millard North sits at this x offset inside the Omaha district plot
 * (src/builds/poi/omaha-district.js MILLARD); the numbers above are the
 * school's own plot-local ones. */
const MX = 700
const W = (lx, ly, lz) => [
  G.plot.x0 + MX + lx - G.originX,
  SURFACE_Y + ly,
  G.plot.z0 + lz - G.originZ,
]

/** Plot-local -> world x/z for a teleport, which takes no y. */
const L = (lx, lz) => [G.plot.x0 + MX + lx - G.originX, G.plot.z0 + lz - G.originZ]
/** Cell u along the picture (viewer's right, -z) and h up from the anchor. */
const CELL = (u, h) => W(PIC.x, PIC.y + h, PIC.z - u)

/** `voxelAt` already speaks noa's coordinates -- patch index minus the
 *  world's origin -- which is exactly what W() hands back, so nothing is
 *  subtracted here. Subtracting the origin a second time reads a column 128
 *  blocks away and answers `barrier`, which is what the first run of this
 *  file did on every assertion that used it. */
const keyAt = (page, [x, y, z]) => page.evaluate(
  ([a, b, c]) => window.game.blockKey(window.game.voxelAt(a, b, c)), [x, y, z])

const paintingAt = (page, [x, y, z]) => page.evaluate(
  ([a, b, c]) => window.game.paintings.paintingAt(a, b, c), [x, y, z])

test.describe('the hometown photograph', () => {
  test('hangs on a wall of its own, on the lawn', async ({ page }) => {
    await waitTicks(page, 5)

    /*
     * THE CENSUS FIRST, and it is the sample every claim below reads from.
     * Every painting block in the front 60 blocks of the POI, the street to
     * past the front wall, along its whole length -- out of the generator
     * rather than the meshed chunks, because an unmeshed chunk answers 0.
     */
    const [x0, , z0] = W(0, 0, 0)
    const [x1, , z1] = W(60, 0, POI_BY_ID.omaha.size.d - 1)
    const cells = await page.evaluate(([y0, x0, x1, z0, z1]) => {
      const v = window.game.voxelAt
      const out = []
      for (let z = z0; z <= z1; z++) {
        for (let x = x0; x <= x1; x++) {
          for (let y = y0 - 4; y <= y0 + 22; y++) {
            const id = v(x, y, z)
            if (id === 0) continue
            const k = window.game.blockKey(id)
            if (k === 'painting' || k.startsWith('painting_wall_')) out.push({ x, y, z, key: k })
          }
        }
      }
      return out
    }, [SURFACE_Y, x0, x1, z0, z1])

    // The sample, before the claim. Six cells for a 3x2 and not one more.
    expect(cells.length, 'six painting cells in front of the school building').toBe(PIC.w * PIC.h)

    /* All six face EAST, toward the street the visitor arrives on. */
    expect([...new Set(cells.map(c => c.key))], 'all six face east')
      .toEqual(['painting_wall_east'])

    /* And they are the six cells the build claims, derived from the anchor
     * and the viewer's right, never listed, so a mirror flip fails. */
    const want = []
    for (let u = 0; u < PIC.w; u++) {
      for (let h = 0; h < PIC.h; h++) want.push(CELL(u, h).join(','))
    }
    expect(cells.map(c => `${c.x},${c.y},${c.z}`).sort()).toEqual(want.sort())

    /*
     * IT IS NOT IN FRONT OF THE ENTRANCE, which is the one way to get this
     * exactly wrong: everything north of the pavilion's span.
     */
    const maxZ = Math.max(...cells.map(c => c.z))
    expect(maxZ, 'the picture is clear of the head-on view of the entrance')
      .toBeLessThan(W(0, 0, ENTRY_VIEW.z0)[2])
    /* ...and on the lawn in front of the building, not behind its wall. */
    expect(Math.max(...cells.map(c => c.x)), 'in front of the school')
      .toBeLessThan(W(FRONT_X, 0, 0)[0])
  })

  test('the art is registered on the frame, and the frame has a wall behind it',
    async ({ page }) => {
      await waitTicks(page, 5)

      /*
       * THE REGISTRATION, at the anchor. This is the assertion that catches
       * the coordinate system the picture is registered in being the wrong
       * one of the two this repo has: `hangPainting` writes its blocks in
       * plot-local through `s.set` and its ART at `s.toWorld(...)`.
       * Six empty frames and a picture nobody can find is what that looks
       * like, and nothing above would notice.
       */
      const anchor = CELL(0, 0)
      const hung = await paintingAt(page, anchor)
      expect(hung, `a painting is registered at ${anchor}`).not.toBeNull()
      expect(hung.name).toBe('millard_north')
      /* What hangs there is the Millard water tower, a hometown photo, not the
       * school: the row says so and so does its credit. */
      const row = CUSTOM_PAINTINGS.find(p => p.name === hung.name)
      expect(row?.title, 'captioned as the hometown').toBe('Millard, Omaha')
      expect(PHOTO_CREDITS.find(c => c.painting === hung.name)?.licence,
        'and the photo is credited, public domain').toBe('public domain')
      expect(hung.facing, 'the picture looks east, at the street').toBe('east')
      expect(hung.anchor, 'and the anchor is the bottom-left cell')
        .toBe(anchor.join(','))
      expect([hung.w, hung.h], 'three wide, two high').toEqual([PIC.w, PIC.h])

      /* Every cell of the rectangle belongs to that one anchor -- six blocks,
       * one object. The far corner rather than only the anchor, which is the
       * easy case. */
      const far = await paintingAt(page, CELL(PIC.w - 1, PIC.h - 1))
      expect(far, 'the far corner is covered too').not.toBeNull()
      expect(far.anchor).toBe(anchor.join(','))

      /*
       * THE SUPPORT. Vanilla's rule, checked per cell here: every block
       * BEHIND the rectangle must be solid or installAttachment pops the
       * picture off on the next tick. Behind an east-facing painting is +x.
       */
      for (let u = 0; u < PIC.w; u++) {
        for (let h = 0; h < PIC.h; h++) {
          const [cx, cy, cz] = CELL(u, h)
          const key = await keyAt(page, [cx + 1, cy, cz])
          expect(key, `the wall behind cell ${u},${h}`).toBe('bricks')
        }
      }

      /* ...and it is still there twenty ticks later, which is the difference
       * between "the stamper wrote six blocks" and "the picture survived the
       * attachment sweep". */
      await waitTicks(page, 20)
      expect(await paintingAt(page, anchor), 'still hanging').not.toBeNull()
    })

  test('the wall it hangs on is built, capped and lit', async ({ page }) => {
    await waitTicks(page, 5)

    /* The sample: the seven columns of the wall, read bottom to top. Asserted
     * to be solid before anything is said about which blocks they are. */
    const column = {}
    for (let lz = WALL.z0; lz <= WALL.z1; lz++) {
      column[lz] = []
      for (let ly = -1; ly <= WALL.yTop; ly++) column[lz].push(await keyAt(page, W(WALL.x, ly, lz)))
    }

    const all = Object.values(column).flat()
    expect(all.length, 'seven columns of five').toBe(7 * 5)
    expect(all.filter(k => k === 'air').length, 'the wall is solid').toBe(0)

    /* Charcoal footing, brick body, andesite cap -- the plaza's seat blocks,
     * the colonnade's piers and the parapet coping, in that order up. */
    expect(column[MID_Z], 'the middle column, ground to cap').toEqual(
      ['polished_deepslate', 'polished_deepslate', 'bricks', 'bricks', 'polished_andesite'])

    /* And a lantern in each end of the cap. The picture does not need one --
     * object meshes take no block light, so it is legible in the dark -- but
     * the wall does, or at night the photograph floats in front of nothing. */
    expect(column[WALL.z0].at(-1), 'a lantern in the north end of the cap')
      .toBe('sea_lantern')
    expect(column[WALL.z1].at(-1), 'and one in the south end').toBe('sea_lantern')
  })

  test('the label is a real sign and its words reached the renderer',
    async ({ page }) => {
      /* The sign block, in the base course under the middle of the picture. */
      expect(await keyAt(page, W(SIGN.x, SIGN.y, SIGN.z)))
        .toBe('oak_wall_sign_east')

      /*
       * And the TEXT, which is a separate registry keyed by world coordinate
       * -- the same two-coordinate agreement `hangPainting` exists to avoid,
       * and a sign gets away with it only because a sign is one block. The
       * mesh existing at that key is what says the two numbers agree.
       *
       * WHETHER IT READS FORWARDS IS A SCREENSHOT, per docs/builds/README.md:
       * four builds have shipped mirrored text and none of them were caught
       * by a census. See `88-label` below.
       */
      const [sx, sy, sz] = W(SIGN.x, SIGN.y, SIGN.z)
      await teleport(page, sx - 2.5, SURFACE_Y + 1, sz + 0.5)
      await waitTicks(page, 14)
      const text = await page.evaluate(([a, b, c]) => {
        const mesh = window.noa.rendering.getScene().getMeshByName(`sign-text-${a},${b},${c}`)
        if (!mesh) return null
        const p = mesh.getVerticesData('position')
        return { vertices: p ? p.length / 3 : 0 }
      }, [sx, sy, sz])
      expect(text, `the sign at ${sx},${sy},${sz} has words on it`).not.toBeNull()
      // Four vertices a glyph, two lines of a dozen. Asserted as "not empty"
      // rather than as an exact count, because what the sign SAYS is the
      // screenshot's job and a count would only restate the string.
      expect(text.vertices, 'and they are drawn').toBeGreaterThan(20)
    })
})

/* ------------------------------------------------------------------ *
 * THE PHOTOGRAPHS. Read these; the assertions above cannot tell you whether
 * a visitor can compare one building to another.
 * ------------------------------------------------------------------ */

async function frameAt(page, name, [lx, lz], { heading = HEADING.southPlusZ, pitch = 0 }) {
  const [x, z] = L(lx, lz)
  await teleport(page, x + 0.5, SURFACE_Y + 1, z + 0.5)
  await waitTicks(page, 14)
  const under = await page.evaluate(() => {
    const noa = window.noa
    const [a, b, c] = noa.ents.getPositionData(noa.playerEntity).position.map(Math.floor)
    return window.game.blockKey(noa.getBlock(a, b - 1, c))
  })
  expect(under, `nothing meshed under omaha local (${lx}, ${lz})`).not.toBe('air')
  await look(page, { heading, pitch })
  await waitFrames(page, 12)
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) })
}

test.describe('what a visitor sees', () => {
  test('the approach, the picture, and both in one frame', async ({ page }) => {
    test.setTimeout(180_000)
    await waitTicks(page, 8)

    /* THE APPROACH: where /tp omaha puts you, on 144th St. looking west. */
    const sp = POI_BY_ID.omaha.spawn
    await frameAt(page, '88-approach', [sp.x - MX, sp.z], { heading: HEADING.westPlusX, pitch: -0.05 })

    /*
     * THE DELIVERABLE: the photograph and the built entrance in one frame,
     * from the lawn at the north end of the drop-off loop. The picture
     * (local 36, 102) is about 0.24 rad right of this heading and the
     * entrance (41, 120) about 0.25 left, and the loop's island tree is off
     * to the left rather than in front of the picture.
     */
    await frameAt(page, '88-comparison', [20, 96], { heading: 0.97, pitch: -0.08 })

    /* HEAD-ON, from where you would stand to actually look at it. */
    await frameAt(page, '88-head-on', [26, MID_Z], { heading: HEADING.westPlusX, pitch: -0.05 })
    await frameAt(page, '88-close', [32, MID_Z], { heading: HEADING.westPlusX, pitch: -0.05 })

    /* THE LABEL, close enough to read. */
    await frameAt(page, '88-label', [34, MID_Z], { heading: HEADING.westPlusX, pitch: 0.28 })

    /*
     * AND THE PICTURE'S OWN MESH, now that the chunk is meshed and it has
     * actually drawn. Three blocks across and two up, on the quad the GPU is
     * handed rather than on the table that built it.
     */
    const anchor = CELL(0, 0)
    const mesh = await page.evaluate(([a, b, c]) => {
      const m = window.noa.rendering.getScene().getMeshByName(`painting-${a},${b},${c}`)
      if (!m) return null
      const p = m.getVerticesData('position')
      const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]
      for (let i = 0; i < p.length; i += 3) {
        for (let k = 0; k < 3; k++) {
          lo[k] = Math.min(lo[k], p[i + k]); hi[k] = Math.max(hi[k], p[i + k])
        }
      }
      return { lo, hi, vertices: p.length / 3, texture: m.material?.diffuseTexture?.name }
    }, anchor)
    expect(mesh, `the picture draws at ${anchor}`).not.toBeNull()
    expect(mesh.vertices, 'one quad').toBe(4)
    expect(Math.max(mesh.hi[0] - mesh.lo[0], mesh.hi[2] - mesh.lo[2]),
      'three blocks across').toBeCloseTo(PIC.w, 5)
    expect(mesh.hi[1] - mesh.lo[1], 'two blocks up').toBeCloseTo(PIC.h, 5)
    expect(mesh.texture, "and it is the Millard photograph")
      .toContain('paintings/millard_north.png')
  })
})
