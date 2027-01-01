import { readFileSync } from 'node:fs'
import { test, expect } from './fixtures.js'
import { shot } from './helpers/shots.js'
import {
  aim, teleport, waitTicks, look, useGamemode, HEADING, getBlock, ID,
  SURFACE_Y, settleOnGround,
} from './helpers/world.js'

// F3 debug screen. Assertions read game.debug.sample() (values before formatting) so frozen placeholder text cannot pass.

const press = async (page, code) => {
  await page.keyboard.down(code)
  await page.keyboard.up(code)
  await waitTicks(page, 2)
}

const sample = (page) => page.evaluate(() => window.game.debug.sample())
const lines = (page) => page.evaluate(() => window.game.debug.lines())
const isOpen = (page) => page.evaluate(() => window.game.debug.isOpen)

// The fixture reset does not close F3, so close it here.
test.afterEach(async ({ page }) => {
  if (await isOpen(page)) await press(page, 'F3')
})

test.describe('F3 debug screen', () => {
  test('F3 toggles the overlay, and it starts closed', async ({ page }) => {
    expect(await isOpen(page)).toBe(false)
    await expect(page.locator('#debug')).toBeHidden()

    await press(page, 'F3')
    expect(await isOpen(page)).toBe(true)
    await expect(page.locator('#debug')).toBeVisible()

    await press(page, 'F3')
    expect(await isOpen(page)).toBe(false)
  })

  // F3 is an overlay: it must not take the input lock.
  test('F3 does not lock input or stop the world', async ({ page }) => {
    await press(page, 'F3')
    expect(await page.evaluate(() => window.game.inputLock.locked)).toBe(false)

    const t0 = await page.evaluate(() => window.game.sky.getTime())
    await waitTicks(page, 20)
    const t1 = await page.evaluate(() => window.game.sky.getTime())
    expect(t1).not.toBe(t0)
  })

  test('the overlay stays visible behind the inventory', async ({ page }) => {
    await press(page, 'F3')
    await press(page, 'KeyE')
    await expect(page.locator('#debug')).toBeVisible()
    await press(page, 'KeyE')
  })

  test('XYZ tracks the player', async ({ page }) => {
    await press(page, 'F3')

    await teleport(page, 12.5, 150, -7.5)
    await waitTicks(page, 2)
    const a = await sample(page)
    expect(a.position[0]).toBeCloseTo(12.5, 3)
    expect(a.position[2]).toBeCloseTo(-7.5, 3)
    expect(a.block).toEqual([12, Math.floor(a.position[1]), -8])

    await teleport(page, -3.5, 150, 40.5)
    await waitTicks(page, 2)
    const b = await sample(page)
    expect(b.position[0]).toBeCloseTo(-3.5, 3)
    // Floor, not truncate: the block at -3.5 is -4.
    expect(b.block[0]).toBe(-4)
    expect(b.block[2]).toBe(40)
  })

  // Chunk -1 is blocks -16..-1 and is chunk 31 of region -1.
  test('chunk and region coordinates are right for negative blocks', async ({ page }) => {
    await press(page, 'F3')
    await teleport(page, -3.5, 150, -20.5)
    await waitTicks(page, 2)

    const s = await sample(page)
    expect(s.chunk[0]).toBe(-1)
    expect(s.chunk[2]).toBe(-2)
    expect(s.region).toEqual([-1, -1])
    expect(s.regionChunk).toEqual([31, 30])
    expect(s.sectionRelative[0]).toBe(12)
    expect(s.sectionRelative[2]).toBe(11)

    const { left } = await lines(page)
    expect(left.some(l => l.startsWith('Chunk: -1 ')
      && l.endsWith(' -2 [31 30 in r.-1.-1.mca]'))).toBe(true)
  })

  // Babylon is left-handed: facing +Z puts +X on your right, which is west here.
  test('the four cardinals, in this world\'s frame', async ({ page }) => {
    await press(page, 'F3')

    for (const [heading, name, towards, yaw] of [
      [HEADING.southPlusZ, 'south', 'positive Z', 0],
      [HEADING.westPlusX, 'west', 'positive X', 90],
      [HEADING.northMinusZ, 'north', 'negative Z', 180],
      [HEADING.eastMinusX, 'east', 'negative X', -90],
    ]) {
      await look(page, { heading, pitch: 0 })
      await waitTicks(page, 2)
      const s = await sample(page)
      expect(s.facing).toBe(name)
      expect(s.towards).toBe(towards)
      expect(Math.abs(s.yaw)).toBeCloseTo(Math.abs(yaw), 1)
      if (yaw !== 0 && Math.abs(yaw) !== 180) expect(Math.sign(s.yaw)).toBe(Math.sign(yaw))
    }
  })

  // Turning right is heading increasing (noa does heading += dx) and must run clockwise.
  test('turning right walks the compass clockwise', async ({ page }) => {
    await press(page, 'F3')

    const clockwise = ['north', 'east', 'south', 'west']
    let heading = HEADING.northMinusZ
    const seen = []
    for (let i = 0; i < 4; i++) {
      await look(page, { heading, pitch: 0 })
      await waitTicks(page, 2)
      seen.push((await sample(page)).facing)
      heading += Math.PI / 2
    }
    expect(seen).toEqual(clockwise)
  })

  test('the named cardinal matches the direction the camera points', async ({ page }) => {
    await press(page, 'F3')

    const axis = { north: [0, 0, -1], south: [0, 0, 1], west: [1, 0, 0], east: [-1, 0, 0] }
    for (const heading of [0, Math.PI / 2, Math.PI, -Math.PI / 2, 2.4]) {
      await look(page, { heading, pitch: 0 })
      await waitTicks(page, 2)
      const s = await sample(page)
      const dir = await page.evaluate(() => [...window.noa.camera.getDirection()])
      const want = axis[s.facing]
      const dot = dir[0] * want[0] + dir[2] * want[2]
      expect(dot).toBeGreaterThan(0.7)
    }
  })

  test('pitch is positive looking down, like Minecraft', async ({ page }) => {
    await press(page, 'F3')
    await look(page, { heading: 0, pitch: Math.PI / 4 })
    await waitTicks(page, 2)
    expect((await sample(page)).pitch).toBeGreaterThan(40)

    await look(page, { heading: 0, pitch: -Math.PI / 4 })
    await waitTicks(page, 2)
    expect((await sample(page)).pitch).toBeLessThan(-40)
  })

  test('Targeted Block is the block the crosshair is on', async ({ page }) => {
    await press(page, 'F3')
    await teleport(page, 4.5, 138, 0.5)
    await waitTicks(page, 4)
    await aim(page, { heading: 0, pitch: Math.PI / 2 })
    await waitTicks(page, 4)

    const s = await sample(page)
    expect(s.target).not.toBeNull()
    const [x, y, z] = s.target.position
    expect(await getBlock(page, x, y, z)).toBe(s.target.id)
    expect(s.target.id).not.toBe(ID.air)
    expect(typeof s.target.name).toBe('string')

    const { right } = await lines(page)
    expect(right).toContain(`Targeted Block: ${x}, ${y}, ${z}`)
    expect(right).toContain(s.target.name)
  })

  test('Targeted Block disappears when nothing is targeted', async ({ page }) => {
    await press(page, 'F3')
    await teleport(page, 4.5, 175, 0.5)
    await aim(page, { heading: 0, pitch: -Math.PI / 2 })
    await waitTicks(page, 4)

    expect((await sample(page)).target).toBeNull()
    const { right } = await lines(page)
    expect(right.some(l => l.startsWith('Targeted Block'))).toBe(false)
  })

  // Vanilla prints 3 decimals on X and Z, 5 on Y.
  test('the XYZ line carries 3 / 5 / 3 decimals', async ({ page }) => {
    await press(page, 'F3')
    await teleport(page, 1.5, 150, -2.5)
    await waitTicks(page, 2)

    const { left } = await lines(page)
    const xyz = left.find(l => l.startsWith('XYZ: '))
    expect(xyz).toMatch(/^XYZ: -?\d+\.\d{3} \/ -?\d+\.\d{5} \/ -?\d+\.\d{3}$/)
  })

  test('the Facing line matches vanilla word for word', async ({ page }) => {
    await press(page, 'F3')
    await look(page, { heading: HEADING.southPlusZ, pitch: 0 })
    await waitTicks(page, 2)

    const { left } = await lines(page)
    const facing = left.find(l => l.startsWith('Facing: '))
    expect(facing).toMatch(/^Facing: south \(Towards positive Z\) \(-?\d+\.\d \/ -?\d+\.\d\)$/)
  })

  test('Section-relative is zero padded to two digits', async ({ page }) => {
    await press(page, 'F3')
    await teleport(page, 1.5, 150, 2.5)
    await waitTicks(page, 2)
    const { left } = await lines(page)
    const rel = left.find(l => l.startsWith('Section-relative: '))
    expect(rel).toMatch(/^Section-relative: 01 \d\d 02$/)
  })

  // Pinned trims: no Biome line (terrain has no biome data), no Server Light (there is no server).
  test('no line is fabricated for data this world does not have', async ({ page }) => {
    await press(page, 'F3')
    const { left, right } = await lines(page)
    const all = [...left, ...right].join('\n')
    for (const absent of ['Biome:', 'Server Light', 'Local Difficulty', 'Java:', 'Day #']) {
      expect(all).not.toContain(absent)
    }
    expect(all).not.toMatch(/n\/a|undefined|NaN|null/)
  })

  test('the lines that ARE there are filled in', async ({ page }) => {
    await press(page, 'F3')
    await waitTicks(page, 40)
    const s = await sample(page)

    expect(s.tickRate).toBeGreaterThan(0)
    expect(s.tickMs).toBeGreaterThan(0)
    expect(s.chunks).toBeGreaterThan(0)
    expect(s.entities).toBeGreaterThan(0)
    expect(s.display[0]).toBeGreaterThan(0)
    expect(s.gl.renderer.length).toBeGreaterThan(0)
    expect(s.runtime).toMatch(/\d/)
    // The texture set is whatever the build installed (vanilla on a machine with Minecraft,
    // ce on a runner), so the expected value is read from the same file the page fetches.
    const built = readFileSync(new URL('../public/textures/.source', import.meta.url), 'utf8').trim()
    expect(built).toMatch(/^(vanilla|ce|refi)$/)
    expect(s.source).toBe(built)

    const { right } = await lines(page)
    expect(right[0]).toBe(`Minecraft 1.21.8 (1.21.8/${built})`)
  })

  test('F3+G toggles chunk borders without toggling the overlay', async ({ page }) => {
    await press(page, 'F3')
    expect(await isOpen(page)).toBe(true)

    await page.keyboard.down('F3')
    await page.keyboard.press('KeyG')
    await page.keyboard.up('F3')
    await waitTicks(page, 3)

    expect(await page.evaluate(() => window.game.debug.chunkBorders)).toBe(true)
    expect(await isOpen(page)).toBe(true)
    expect(await page.evaluate(() =>
      !!window.noa.rendering.getScene().getMeshByName('debug-chunk-border'))).toBe(true)

    await page.keyboard.down('F3')
    await page.keyboard.press('KeyG')
    await page.keyboard.up('F3')
    await waitTicks(page, 3)
    expect(await page.evaluate(() => window.game.debug.chunkBorders)).toBe(false)
    expect(await isOpen(page)).toBe(true)
  })

  test('F3+B toggles hitboxes, drawn from the physics bodies', async ({ page }) => {
    await press(page, 'F3')
    await page.keyboard.down('F3')
    await page.keyboard.press('KeyB')
    await page.keyboard.up('F3')
    await waitTicks(page, 3)

    expect(await page.evaluate(() => window.game.debug.hitboxes)).toBe(true)
    expect(await isOpen(page)).toBe(true)

    const fits = await page.evaluate(() => {
      const mesh = window.noa.rendering.getScene().getMeshByName('debug-hitboxes')
      if (!mesh) return null
      // Raw vertices, not getBoundingInfo(), which is a frame stale on a mesh built this tick.
      const verts = mesh.getVerticesData('position')
      const origin = mesh.position.asArray()
      const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]
      for (let i = 0; i < verts.length; i += 3) {
        for (let a = 0; a < 3; a++) {
          const v = verts[i + a] + origin[a]
          if (v < lo[a]) lo[a] = v
          if (v > hi[a]) hi[a] = v
        }
      }
      const body = window.noa.ents.getPhysics(window.noa.playerEntity).body
      const off = window.noa.worldOriginOffset
      const eps = 0.02
      return body.aabb.base.every((v, i) => lo[i] <= v - off[i] + eps)
        && body.aabb.max.every((v, i) => hi[i] >= v - off[i] - eps)
    })
    expect(fits).toBe(true)

    await page.keyboard.down('F3')
    await page.keyboard.press('KeyB')
    await page.keyboard.up('F3')
    await waitTicks(page, 3)
    expect(await page.evaluate(() => window.game.debug.hitboxes)).toBe(false)
  })

  test('screenshot: the debug screen', async ({ page }) => {
    await teleport(page, 4.5, 138, 0.5)
    await waitTicks(page, 4)
    await aim(page, { heading: HEADING.southPlusZ, pitch: 0.35 })
    await press(page, 'F3')
    await waitTicks(page, 30)
    await shot(page, 'debug-screen')

    // F5 once is third-person-back, which shows your own hitbox.
    await useGamemode(page, 'creative')
    await teleport(page, 8.5, 172, 8.5)
    await press(page, 'F5')
    await waitTicks(page, 3)
    await aim(page, { heading: 0.6, pitch: 0.25 })

    await page.keyboard.down('F3')
    await page.keyboard.press('KeyG')
    await page.keyboard.up('F3')
    await page.keyboard.down('F3')
    await page.keyboard.press('KeyB')
    await page.keyboard.up('F3')
    await waitTicks(page, 10)
    await shot(page, 'debug-screen-borders')
  })
})

// GLOWSTONE duplicated from blocks.js so a renumber breaks the test.
const GLOWSTONE = 129

// Find a walkable column near spawn the engine reports as sky 15, block 0; spawn sits under lit builds.
async function findDarkSky(page) {
  return page.evaluate((top) => {
    const noa = window.noa, bl = window.blockLight
    const solid = (x, y, z) => noa.registry.getBlockSolidity(noa.getBlock(x, y, z))
    for (let r = 4; r <= 56; r += 4) {
      for (let x = -r; x <= r; x += 4) {
        for (const z of [-r, r]) {
          for (const [cx, cz] of [[x, z + 11], [z, x + 11]]) {
            let y = top
            while (y > top - 30 && !solid(cx, y, cz)) y--
            if (y <= top - 30) continue
            const feet = y + 1
            if (solid(cx, feet + 1, cz) || noa.getBlock(cx, feet, cz) !== 0) continue
            if (bl.getSkyLight(cx, feet, cz) === 15 && bl.getBlockLight(cx, feet, cz) === 0
              && bl.getBlockLight(cx, feet + 1, cz) === 0) return [cx + 0.5, feet, cz + 0.5]
          }
        }
      }
    }
    return null
  }, SURFACE_Y + 20)
}

async function standUnderOpenSky(page) {
  const spot = await findDarkSky(page)
  if (!spot) throw new Error('no column near spawn is under open sky with no block light')
  await teleport(page, spot[0], spot[1], spot[2])
  await settleOnGround(page)
  await waitTicks(page, 3)
}

test.describe('F3 Client Light', () => {
  test('the line reads vanilla\'s shape, with both channels in it',
    async ({ page }) => {
      await standUnderOpenSky(page)
      const { left } = await lines(page)
      const light = left.find(l => l.startsWith('Client Light: '))
      // Vanilla format: `Client Light: 15 (15 sky, 0 block)`.
      expect(light, 'no Client Light line on the debug screen')
        .toMatch(/^Client Light: \d+ \(\d+ sky, \d+ block\)$/)
      const [, combined, sky, block] =
        light.match(/^Client Light: (\d+) \((\d+) sky, (\d+) block\)$/)
      expect(Number(combined)).toBe(Math.max(Number(sky), Number(block)))
      expect(Number(sky)).toBe(15)
    })

  test('the sky number is read, not printed -- a roof moves it',
    async ({ page, terrain }) => {
      await standUnderOpenSky(page)
      const before = await sample(page)
      const [bx, by, bz] = before.block
      await terrain.keep([bx - 3, by - 1, bz - 3], [bx + 3, by + 4, bz + 3])
      expect(before.light.sky, 'the player did not start under open sky').toBe(15)

      await page.evaluate(([x, y, z, stone]) => {
        for (let dx = -3; dx <= 3; dx++) {
          for (let dz = -3; dz <= 3; dz++) window.noa.setBlock(stone, x + dx, y + 3, z + dz)
        }
      }, [bx, by, bz, ID.stone])
      await waitTicks(page, 5)

      const after = await sample(page)
      const engine = await page.evaluate(([x, y, z]) =>
        window.blockLight.getSkyLight(x, y, z), [bx, by, bz])
      expect(after.light.sky,
        `F3 says ${after.light.sky}, the engine says ${engine}`).toBe(engine)
      expect(after.light.sky, 'the roof did not move the sky number')
        .toBeLessThan(before.light.sky)
    })

  test('Server Light is not drawn, because every character of it would be'
    + ' invented', async ({ page }) => {
    const { left, right } = await lines(page)
    expect([...left, ...right].join('\n')).not.toContain('Server Light')
  })

  test('it is the engine\'s own number, at the block the player is standing in',
    async ({ page, terrain }) => {
      await standUnderOpenSky(page)
      const before = await sample(page)
      expect(before.light, 'sample() has no light field at all').not.toBeNull()

      const [bx, by, bz] = before.block
      await terrain.keep([bx - 1, by - 1, bz - 1], [bx + 1, by + 1, bz + 1])
      expect(before.light.block, 'the player was already standing in light')
        .toBe(0)

      await page.evaluate(([i, x, y, z]) => window.noa.setBlock(i, x, y, z),
        [GLOWSTONE, bx + 1, by, bz])
      await waitTicks(page, 3)

      const after = await sample(page)
      const engine = await page.evaluate(([x, y, z]) =>
        window.blockLight.getBlockLight(x, y, z), [bx, by, bz])
      expect(after.light.block,
        `F3 says ${after.light.block}, the engine says ${engine}`).toBe(engine)
      expect(after.light.block, 'the glowstone did not move the number')
        .toBeGreaterThan(before.light.block)

      const skyEngine = await page.evaluate(([x, y, z]) =>
        window.blockLight.getSkyLight(x, y, z), [bx, by, bz])
      const { left } = await lines(page)
      expect(left.find(l => l.startsWith('Client Light: ')))
        .toBe(`Client Light: ${Math.max(skyEngine, engine)} `
          + `(${skyEngine} sky, ${engine} block)`)
    })
})
