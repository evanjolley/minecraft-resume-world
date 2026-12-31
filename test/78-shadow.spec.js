import { test, expect } from './fixtures.js'
import {
  aim, teleport, waitFrames, waitTicks, settleOnGround, setBlock, getBlock, ID, SURFACE_Y,
} from './helpers/world.js'
import { shot } from './helpers/shots.js'

// No shadow disc under the player in first person: vanilla skips the camera entity, shadow included.
// Third person first, where the probe must find exactly one disc, so a zero in first person means something.

// Counts shadow_instance meshes near the player; the source disc named 'shadow' is never drawn.
const shadowProbe = (page) => page.evaluate(() => {
  const { noa } = window
  const scene = noa.rendering.getScene()
  const rpos = noa.ents.getPositionData(noa.playerEntity)._renderPosition
  const instances = scene.meshes.filter((m) => m.name.startsWith('shadow_instance'))
  const enabled = instances.filter((m) => m.isEnabled())
  return {
    instances: instances.length,
    enabled: enabled.length,
    nearPlayer: enabled.filter((m) =>
      Math.hypot(m.position.x - rpos[0], m.position.z - rpos[2]) < 1).length,
    hasComponent: noa.ents.hasComponent(noa.playerEntity, noa.ents.names.shadow),
  }
})

async function cycle(page, n) {
  for (let i = 0; i < n; i++) await page.keyboard.press('F5')
  await waitTicks(page, 2)
  await waitFrames(page, 2)
}

test.describe('the player shadow', () => {
  test('is drawn in third person and gone in first', async ({ page }) => {
    await settleOnGround(page)
    await waitTicks(page, 2)

    await cycle(page, 1)
    expect(await page.evaluate(() => window.game.perspective.mode)).toBe('third-back')
    const third = await shadowProbe(page)
    expect(third.nearPlayer).toBe(1)
    expect(third.hasComponent).toBe(true)

    await cycle(page, 2)
    expect(await page.evaluate(() => window.game.perspective.isFirstPerson)).toBe(true)
    const first = await shadowProbe(page)
    expect(first.nearPlayer).toBe(0)
    expect(first.hasComponent).toBe(false)

    // A fix that removed the component for good would pass step 2.
    await cycle(page, 1)
    expect((await shadowProbe(page)).nearPlayer).toBe(1)
    await cycle(page, 2)
  })

  // Screenshot evidence. On a step noa's flat disc would hang over the lower block.
  test('screenshots: looking down, flat and uneven', async ({ page, terrain }) => {
    await settleOnGround(page)
    await aim(page, { pitch: Math.PI / 2 })
    await waitFrames(page, 3)
    await shot(page, '78-first-person-flat')

    const [x, , z] = await page.evaluate(() => {
      const p = window.noa.ents.getPosition(window.noa.playerEntity)
      return [Math.floor(p[0]), p[1], Math.floor(p[2])]
    })
    await terrain.keep([x - 2, SURFACE_Y - 1, z - 2], [x + 2, SURFACE_Y + 2, z + 2])
    await setBlock(page, ID.stone, x, SURFACE_Y, z)
    await setBlock(page, ID.stone, x, SURFACE_Y + 1, z)
    await teleport(page, x + 1.0, SURFACE_Y + 3, z + 0.5)
    await settleOnGround(page)
    await aim(page, { pitch: Math.PI / 2 })
    await waitFrames(page, 3)
    await shot(page, '78-first-person-uneven')

    await cycle(page, 1)
    await aim(page, { pitch: (Math.PI / 180) * 35 })
    await waitFrames(page, 3)
    await shot(page, '78-third-person')
    await cycle(page, 2)
  })

  // Pins a known divergence: vanilla fades shadows with block light and skips them at <= 3 (EntityRenderDispatcher.renderShadow, 1.21.8). noa's disc material is never tracked by entity light.
  // If the disc learns about light, this should go red.
  test('the disc ignores block light, where vanilla fades with it', async ({ page, terrain }) => {
    const material = () => page.evaluate(() => {
      const m = window.noa.rendering.getScene().materials
        .find((x) => x.name === 'shadow_component_mat')
      return m ? { alpha: m.alpha, diffuse: m.diffuseColor.asArray() } : null
    })

    await settleOnGround(page)
    await cycle(page, 1)
    await aim(page, { pitch: (Math.PI / 180) * 40 })
    await waitFrames(page, 3)

    // If the material is not found, null equals null passes.
    const lit = await material()
    expect(lit).not.toBeNull()
    expect(lit.alpha).toBeGreaterThan(0)
    await shot(page, '78-third-person-daylight')

    const [cx, cz] = [12, 12]
    const floor = SURFACE_Y - 1
    const ceil = floor + 4
    await terrain.keep([cx - 3, floor, cz - 3], [cx + 3, ceil, cz + 3])
    await page.evaluate(([x, z, y0, y1, stone, air]) => {
      for (let dx = -2; dx <= 2; dx++) {
        for (let dz = -2; dz <= 2; dz++) {
          for (let y = y0; y <= y1; y++) {
            const shell = Math.abs(dx) === 2 || Math.abs(dz) === 2 || y === y0 || y === y1
            window.noa.setBlock(shell ? stone : air, x + dx, y, z + dz)
          }
        }
      }
    }, [cx, cz, floor, ceil, ID.stone, ID.air])
    await waitTicks(page, 4)
    expect(await getBlock(page, cx, ceil, cz)).toBe(ID.stone)

    await teleport(page, cx + 0.5, floor + 1.5, cz + 0.5)
    await settleOnGround(page)
    await aim(page, { pitch: (Math.PI / 180) * 40 })
    await waitFrames(page, 3)
    const dark = await material()
    await shot(page, '78-third-person-dark')
    await cycle(page, 2)

    expect(dark).toEqual(lit)
  })

  // Evan gets a shadow, as vanilla draws one under every non-camera entity.
  test('Evan casts one, because he is never the camera', async ({ page }) => {
    const pos = await page.evaluate(() => [...window.game.aiEvan.position])

    // Local coordinates: noa rebases around the player.
    const under = await page.evaluate(() => {
      const { noa } = window
      const rpos = noa.ents.getPositionData(window.game.aiEvan.entity)._renderPosition
      return noa.rendering.getScene().meshes
        .filter((m) => m.name.startsWith('shadow_instance') && m.isEnabled())
        .filter((m) => Math.hypot(m.position.x - rpos[0], m.position.z - rpos[2]) < 1)
        .length
    })
    expect(under).toBe(1)

    await teleport(page, pos[0] + 3.5, pos[1] + 1, pos[2] + 3.5)
    await settleOnGround(page)
    // heading 0 looks along +Z, PI/2 along +X, so atan2(dx, dz).
    await page.evaluate((p) => {
      const { noa } = window
      const me = noa.ents.getPosition(noa.playerEntity)
      noa.camera.heading = Math.atan2(p[0] - me[0], p[2] - me[2])
      noa.camera.pitch = 0.3
    }, pos)
    await waitFrames(page, 3)
    await shot(page, '78-evan')
  })
})
