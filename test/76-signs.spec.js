import { test, expect } from './fixtures.js'
import {
  waitTicks, waitFrames, teleport, look, useGamemode, doubleTapFly, setBlock,
  getBlock, measureFps, ID, HEADING,
} from './helpers/world.js'
import { shot } from './helpers/shots.js'

// Block geometry is asserted off the vertex buffer (SignRenderer 24x12x2 times RENDER_SCALE 2/3). Text legibility is judged from the screenshots, except reading direction, asserted per facing because Babylon is left-handed (docs/builds/README.md).
// Ids duplicated so a renumber fails loudly. Standing segment s faces s*22.5 deg: 0 +z (south), 4 +x (west here), 8 -z (north), 12 -x (east).
const SIGN_BASE = 660
const SEGMENT = { south: 0, west: 4, north: 8, east: 12 }
const SIGN = Object.fromEntries(
  Object.entries(SEGMENT).map(([name, s]) => [name, SIGN_BASE + s]))
const WALL_SIGN = Object.fromEntries(
  ['north', 'south', 'east', 'west'].map((f, i) => [f, SIGN_BASE + 16 + i]))

const PY = 200
const CX = 40
const CZ = 20

/** Vanilla, in block pixels. Board 24x12x2 model px times 2/3. */
const BOARD_W = 16, BOARD_H = 8, BOARD_T = 4 / 3
const BOARD_BOTTOM = 28 / 3, BOARD_TOP = 52 / 3
const POST_H = 28 / 3

const ROOM = 8

async function signRoom(page, r = 6) {
  await useGamemode(page, 'creative')
  await doubleTapFly(page)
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

// Via registry._blockMeshLookup so a mesh registered against the wrong id fails.
const meshBox = (page, id) => page.evaluate((blockId) => {
  const mesh = window.noa.registry._blockMeshLookup[blockId]
  if (!mesh) return null
  const p = mesh.getVerticesData('position')
  if (!p || p.length === 0) return null
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < p.length; i += 3) {
    for (let a = 0; a < 3; a++) {
      // Object meshes have their origin at the cell horizontal centre and bottom, hence +8 on x and z.
      const v = p[i + a] * 16 + (a === 1 ? 0 : 8)
      lo[a] = Math.min(lo[a], v)
      hi[a] = Math.max(hi[a], v)
    }
  }
  return { lo, hi, vertices: p.length / 3 }
}, id)

const setText = (page, x, y, z, lines, opts) =>
  page.evaluate(([a, b, c, l, o]) =>
    window.game.signs.setSignText(a, b, c, l, o), [x, y, z, lines, opts ?? {}])

const stats = (page) => page.evaluate(() => window.game.signs.signTextStats())

// Found by name: the sign text mesh name is the contract.
const textMesh = (page, x, y, z) => page.evaluate(([a, b, c]) => {
  const mesh = window.noa.rendering.getScene()
    .getMeshByName(`sign-text-${a},${b},${c}`)
  if (!mesh) return null
  const p = mesh.getVerticesData('position')
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < p.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], p[i + k]); hi[k] = Math.max(hi[k], p[i + k])
    }
  }
  return { lo, hi, vertices: p.length / 3, enabled: mesh.isEnabled() }
}, [x, y, z])

test.describe('the sign block', () => {
  test('the standing board is one block wide and half a block tall', async ({ page }) => {
    const box = await meshBox(page, SIGN.north)
    expect(box, 'the north standing sign has a mesh at all').not.toBeNull()
    expect(box.vertices).toBeGreaterThan(0)

    expect(box.hi[0] - box.lo[0]).toBeCloseTo(BOARD_W, 5)
    expect(box.hi[2] - box.lo[2]).toBeCloseTo(BOARD_T, 5)
    // The board overshoots the cell top by 4/3 px, as vanilla does.
    expect(box.lo[1]).toBeCloseTo(0, 5)
    expect(box.hi[1]).toBeCloseTo(BOARD_TOP, 5)
    expect(box.hi[1]).toBeGreaterThan(16)
  })

  test('the board turns with the facing and the post does not', async ({ page }) => {
    const ns = await meshBox(page, SIGN.north)
    const ew = await meshBox(page, SIGN.east)
    expect(ns.hi[0] - ns.lo[0]).toBeCloseTo(BOARD_W, 5)
    expect(ew.hi[2] - ew.lo[2]).toBeCloseTo(BOARD_W, 5)
    expect(ew.hi[0] - ew.lo[0]).toBeCloseTo(BOARD_T, 5)
    expect(ew.hi[1]).toBeCloseTo(ns.hi[1], 5)
  })

  test('a wall sign is a board against its wall, with no post', async ({ page }) => {
    const box = await meshBox(page, WALL_SIGN.north)
    // North wall sign hangs on the +z wall, 14 1/3 .. 15 2/3.
    expect(box.lo[2]).toBeCloseTo(16 - 5 / 3, 5)
    expect(box.hi[2]).toBeCloseTo(16 - 1 / 3, 5)
    expect(box.hi[0] - box.lo[0]).toBeCloseTo(BOARD_W, 5)
    // Board only, 4 1/3 to 12 1/3 (the -0.3125 block drop).
    expect(box.lo[1]).toBeCloseTo(13 / 3, 5)
    expect(box.hi[1]).toBeCloseTo(37 / 3, 5)
    expect(box.hi[1] - box.lo[1]).toBeCloseTo(BOARD_H, 5)
  })

  test('you walk through a sign, and you can still mine one', async ({ page }) => {
    await signRoom(page)
    await setBlock(page, SIGN.north, CX, PY + 1, CZ)
    expect(await getBlock(page, CX, PY + 1, CZ)).toBe(SIGN.north)

    // Assert the table: the walk-through test still passes with signs removed from PASS_THROUGH_SHAPES.
    const views = await page.evaluate((id) => ({
      collide: window.game.shapes.shapeBoxesFor(id) ?? null,
      target: window.game.shapes.targetShapeBoxesFor(id) ?? null,
    }), SIGN.north)
    expect(views.collide, 'a sign has no collision boxes at all').toBeNull()
    expect(views.target, 'and is still a thing you can aim at').not.toBeNull()
    expect(views.target.length).toBeGreaterThan(0)

    await useGamemode(page, 'survival')
    await teleport(page, CX + 0.5, PY + 4, CZ + 0.5)
    await waitTicks(page, 40)
    const y = await page.evaluate(() => window.noa.playerEntity
      && window.noa.ents.getPositionData(window.noa.playerEntity).position[1])
    expect(y).toBeLessThan(PY + 1.5)

    expect(await getBlock(page, CX, PY + 1, CZ)).toBe(SIGN.north)
    await useGamemode(page, 'creative')
  })

  test('a sign placed on a wall is a wall sign, and falls when the wall goes',
    async ({ page }) => {
      await signRoom(page)
      const wx = CX - 6
      await setBlock(page, WALL_SIGN.west, wx + 1, PY + 2, CZ)
      expect(await getBlock(page, wx + 1, PY + 2, CZ)).toBe(WALL_SIGN.west)
      await setBlock(page, ID.air, wx, PY + 2, CZ)
      await waitTicks(page, 2)
      expect(await getBlock(page, wx + 1, PY + 2, CZ)).toBe(0)
    })

  test('a standing sign faces back at whoever planted it', async ({ page }) => {
    await signRoom(page)
    // A sign takes the opposite of the heading (unlike stairs), so it faces you.
    await look(page, { heading: HEADING.southPlusZ, pitch: 0.4 })
    await page.evaluate(([id, x, y, z]) => window.noa.setBlock(id, x, y, z),
      [SIGN.north, CX + 2, PY + 1, CZ + 2])
    // Placement goes through the canonical id, segment 0 (vanilla ROTATION=0).
    await page.evaluate(([id, x, y, z]) => {
      window.noa.targetedBlock = { normal: [0, 1, 0], position: [x, y - 1, z] }
      window.noa._pickResult.position[1] = y
      window.noa.setBlock(id, x, y, z)
    }, [SIGN.north, CX + 3, PY + 1, CZ + 3])
    expect(await getBlock(page, CX + 3, PY + 1, CZ + 3)).toBe(SIGN.north)
  })
})

test.describe('sign text', () => {
  test('four lines become one mesh of one quad per character', async ({ page }) => {
    await signRoom(page)
    await setBlock(page, SIGN.north, CX, PY + 1, CZ)
    await setText(page, CX, PY + 1, CZ, ['ABCD', 'EF', '', 'GHIJK'])
    await waitTicks(page, 2)

    const mesh = await textMesh(page, CX, PY + 1, CZ)
    expect(mesh, 'a sign with words on it has a text mesh').not.toBeNull()
    expect(mesh.vertices).toBe(11 * 4)

    // At most 90 font px wide and 39 tall, at 1/96 block per font px.
    expect(mesh.hi[0] - mesh.lo[0]).toBeCloseTo(5 * 6 / 96, 4)
    expect(mesh.hi[1] - mesh.lo[1]).toBeCloseTo(39 / 96, 4)
  })

  test('a line longer than vanilla allows is cut at 90 pixels', async ({ page }) => {
    await signRoom(page)
    await setBlock(page, SIGN.north, CX + 1, PY + 1, CZ)
    await setText(page, CX + 1, PY + 1, CZ, ['ABCDEFGHIJKLMNOPQRSTUVWXYZ'])
    await waitTicks(page, 2)
    const mesh = await textMesh(page, CX + 1, PY + 1, CZ)
    // Vanilla pixel rule: 90 / 6 = 15 Monocraft characters.
    expect(mesh.vertices).toBe(15 * 4)
    expect(mesh.hi[0] - mesh.lo[0]).toBeLessThanOrEqual(90 / 96 + 1e-6)
  })

  test('THE MIRROR: text runs to the reader\'s right on all four facings',
    async ({ page }) => {
      await signRoom(page)
      // Babylon is left-handed; the first character must sit on the reader left.
      const facings = {
        north: [0, 0, -1], south: [0, 0, 1], west: [1, 0, 0], east: [-1, 0, 0],
      }
      // setBlock rewrites the canonical id by camera heading, so aim before writing.
      const headingFacing = {
        north: HEADING.southPlusZ, south: HEADING.northMinusZ,
        west: HEADING.eastMinusX, east: HEADING.westPlusX,
      }
      let checked = 0
      for (const [name, n] of Object.entries(facings)) {
        // Each sign needs its own floor block or installAttachment drops it.
        const x = CX + 2, y = PY + 1, z = CZ - 2 + checked
        await setBlock(page, ID.stone, x, y - 1, z)
        await look(page, { heading: headingFacing[name], pitch: 0.4 })
        await setBlock(page, SIGN[name], x, y, z)
        expect(await getBlock(page, x, y, z), `${name} is the id it was given`)
          .toBe(SIGN[name])
        await setText(page, x, y, z, ['AB'])
        await waitTicks(page, 2)
        const first = await page.evaluate(([a, b, c]) => {
          const mesh = window.noa.rendering.getScene()
            .getMeshByName(`sign-text-${a},${b},${c}`)
          if (!mesh) return null
          const p = mesh.getVerticesData('position')
          return [p[0], p[1], p[2]]
        }, [x, y, z])
        expect(first, `${name} has a text mesh`).not.toBeNull()
        const right = [-n[2], 0, n[0]]
        const along = first[0] * right[0] + first[2] * right[2]
        expect(along, `${name}: the first glyph is left of centre`).toBeLessThan(0)
        checked++
      }
      // Guards against a loop that ran zero times.
      expect(checked).toBe(4)
    })

  test('the text sits proud of the board, not inside it', async ({ page }) => {
    await signRoom(page)
    await setBlock(page, SIGN.north, CX + 2, PY + 1, CZ)
    await setText(page, CX + 2, PY + 1, CZ, ['HI'])
    await waitTicks(page, 2)
    const pos = await page.evaluate(([a, b, c]) => {
      const mesh = window.noa.rendering.getScene()
        .getMeshByName(`sign-text-${a},${b},${c}`)
      // noa rebases local positions.
      return window.noa.localToGlobal(mesh.position.asArray(), [])
    }, [CX + 2, PY + 1, CZ])
    // Vanilla TEXT_OFFSET puts glyphs 0.046666667 blocks from the block centre.
    expect(pos[2] - CZ).toBeCloseTo(0.5 - 0.046666667, 5)
    expect(pos[1] - (PY + 1)).toBeCloseTo(0.5 + 0.33333334, 5)
  })

  test('the text goes when the sign goes', async ({ page }) => {
    await signRoom(page)
    await setBlock(page, SIGN.north, CX + 3, PY + 1, CZ)
    await setText(page, CX + 3, PY + 1, CZ, ['GONE'])
    await waitTicks(page, 2)
    expect(await textMesh(page, CX + 3, PY + 1, CZ)).not.toBeNull()
    await setBlock(page, ID.air, CX + 3, PY + 1, CZ)
    await waitTicks(page, 2)
    expect(await textMesh(page, CX + 3, PY + 1, CZ)).toBeNull()
  })

  test('a hundred signs cost one texture', async ({ page }) => {
    await signRoom(page, 6)
    // A canvas per sign at 8x is 899 KB; the shared glyph atlas keeps it one texture.
    const lines = ['Stage 7', 'Patronus AI', 'RL environments', '2026']
    // Ratio against a baseline: swiftshader fps measures the CPU, not the signs.
    const before = await measureFps(page, 1500)
    /*
     * COUNT THE DELTA, NOT THE TOTAL. signTextStats is global and the island
     * itself carries signs, so a hundred more is a hundred and one -- which
     * is what this assertion started reporting the day a build put a label on
     * something. The claim was never "there are exactly a hundred signs in
     * the world", it was "the hundred this test placed all landed", and that
     * is a difference.
     */
    const already = (await stats(page)).signs
    await page.evaluate(([cx, cz, y, id, text]) => {
      for (let i = 0; i < 100; i++) {
        const x = cx - 5 + (i % 10), z = cz - 5 + Math.floor(i / 10)
        window.noa.setBlock(id, x, y, z)
        window.game.signs.setSignText(x, y, z, text)
      }
    }, [CX, CZ, PY + 1, SIGN.north, lines])
    await waitTicks(page, 4)

    const s = await stats(page)
    expect(s.signs - already, 'a hundred signs really are in the world').toBe(100)
    expect(s.textures).toBe(1)
    // 128 x 66 RGBA once for the world: 16 x 6 cells, one texel per font px, padded by one (see THE GRAIN in signText.js).
    expect(s.atlasBytes).toBe(128 * 66 * 4)
    expect(s.vertices).toBeGreaterThan(100 * 4)
    expect(s.vertices).toBeLessThan(100 * 60 * 4 + 1)

    const after = await measureFps(page, 1500)
    console.log(`  a hundred signs: ${JSON.stringify(s)}`)
    console.log(`  fps ${before.toFixed(2)} -> ${after.toFixed(2)} `
      + `(${(100 * (1 - after / before)).toFixed(1)}% slower)`)
    expect(before).toBeGreaterThan(0)
    expect(after).toBeGreaterThan(before * 0.5)
  })
})

test.describe('what a sign looks like', () => {
  test('photographs, close up and from ten blocks', async ({ page }) => {
    await signRoom(page, ROOM)
    const lines = ['Stage 7', 'Patronus AI', 'RL environments', '2026']

    await setBlock(page, SIGN.south, CX, PY + 1, CZ)
    await setText(page, CX, PY + 1, CZ, lines)
    // The sign must be next to the wall or installAttachment drops it.
    const WALL_X = CX - ROOM + 1
    await setBlock(page, WALL_SIGN.west, WALL_X, PY + 2, CZ)
    await setText(page, WALL_X, PY + 2, CZ, ['Omaha', 'Nebraska', '2001', 'LEFT'])
    await waitTicks(page, 6)
    await waitFrames(page, 3)

    // Camera at standing height, as a visitor sees it.
    await teleport(page, CX + 0.5, PY + 1, CZ + 2.2)
    await look(page, { heading: HEADING.northMinusZ, pitch: 0.34 })
    await waitFrames(page, 3)
    await shot(page, 'sign-standing-close')

    await teleport(page, CX + 0.5, PY + 1, CZ + 10)
    await look(page, { heading: HEADING.northMinusZ, pitch: 0.08 })
    await waitFrames(page, 3)
    await shot(page, 'sign-standing-far')

    await teleport(page, WALL_X + 1.5, PY + 1, CZ + 0.5)
    await look(page, { heading: HEADING.eastMinusX, pitch: 0.02 })
    await waitFrames(page, 3)
    await shot(page, 'sign-wall-close')

    await teleport(page, WALL_X + 10, PY + 1, CZ + 0.5)
    await look(page, { heading: HEADING.eastMinusX, pitch: 0.02 })
    await waitFrames(page, 3)
    await shot(page, 'sign-wall-far')
  })

  test('photographs in the dark, because black ink on dark wood is the risk',
    async ({ page }) => {
      // Block light stops at solid blocks: the board dims with the room, the text mesh is unlit. Black ink on an unlit sign is vanilla.
      await signRoom(page, 6)
      // Sealed on all six faces, or sky light gets in.
      await page.evaluate(([cx, cz, y, stone, air]) => {
        const R = 3, H = 4
        for (let dx = -R; dx <= R; dx++) {
          for (let dz = -R; dz <= R; dz++) {
            for (let dy = 1; dy <= H; dy++) {
              const edge = Math.abs(dx) === R || Math.abs(dz) === R || dy === H
              window.noa.setBlock(edge ? stone : air, cx + dx, y + dy, cz + dz)
            }
          }
        }
      }, [CX, CZ, PY, ID.stone, ID.air])
      await waitTicks(page, 8)
      await setBlock(page, SIGN.south, CX, PY + 1, CZ)
      await setText(page, CX, PY + 1, CZ, ['UNLIT', 'BLACK INK', 'ON DARK WOOD', 'READ THIS'])
      await waitTicks(page, 8)
      await teleport(page, CX + 0.5, PY + 1, CZ + 2.2)
      await look(page, { heading: HEADING.northMinusZ, pitch: 0.34 })
      await waitFrames(page, 3)
      await shot(page, 'sign-dark')

      await setBlock(page, 655, CX + 1, PY + 1, CZ)
      await waitTicks(page, 8)
      await waitFrames(page, 3)
      await shot(page, 'sign-lit')
    })
})
