import { test, expect } from './fixtures.js'
import {
  teleport, settleOnGround, aim, waitTicks, waitFrames, HEADING, SURFACE_Y,
} from './helpers/world.js'
import { shot } from './helpers/shots.js'

// Evan is 6 ft 2 against a 6 ft player: NPC scale 74/72 of the 1.8 block player box.

// Restated from npc.js so an unintended change fails.
const EXPECTED_SCALE = 74 / 72

// One evaluate so both bodies are read in the same frame.
const bodies = (page) => page.evaluate(() => {
  const { aiEvan, perspective } = window.game
  const ents = window.noa.ents
  const evanPos = ents.getPositionData(aiEvan.entity)
  const playerPos = ents.getPositionData(window.noa.playerEntity)
  return {
    evan: {
      declared: aiEvan.height,
      eye: aiEvan.eyeHeight,
      boxHeight: evanPos.height,
      boxWidth: evanPos.width,
      // position is the bottom centre.
      feet: evanPos.position[1],
      scaling: [...aiEvan.model.root.scaling.asArray()],
    },
    player: {
      boxHeight: playerPos.height,
      boxWidth: playerPos.width,
      scaling: [...perspective.model.root.scaling.asArray()],
    },
  }
})

test('his body is the player ratio taller, and the player is untouched',
  async ({ page }) => {
    const { evan, player } = await bodies(page)

    // Player stays 1.8: physics jump apex, sneak eye drop and step are calibrated on it.
    expect(player.boxHeight, 'the PLAYER got taller, which is the one thing '
      + 'that must not happen').toBeCloseTo(1.8, 5)

    expect(evan.boxHeight / player.boxHeight).toBeCloseTo(EXPECTED_SCALE, 6)
    expect(evan.boxHeight).toBeCloseTo(evan.declared, 6)
    expect(evan.boxHeight - player.boxHeight).toBeCloseTo(1.8 * (2 / 72), 6)

    // Slightly: guards against an order-of-magnitude multiplier.
    expect(evan.boxHeight - player.boxHeight).toBeLessThan(0.2)

    // Width not scaled: STEP_PROBE, ARRIVE_RADIUS and gaps are sized on 0.6.
    expect(evan.boxWidth).toBeCloseTo(player.boxWidth, 6)
  })

test('the MODEL is taller too, uniformly, so the skin is not stretched',
  async ({ page }) => {
    // Guards a taller hitbox with a 1.8-sized model.
    const { evan, player } = await bodies(page)

    expect(evan.scaling[1] / player.scaling[1]).toBeCloseTo(EXPECTED_SCALE, 6)

    // Uniform: the 64x64 skin over Minecraft proportions smears if only Y scales.
    expect(evan.scaling[0]).toBeCloseTo(evan.scaling[1], 6)
    expect(evan.scaling[2]).toBeCloseTo(evan.scaling[1], 6)

    // Vanilla 0.9375/16.
    expect(player.scaling[1]).toBeCloseTo(0.9375 / 16, 6)
  })

test('his eyes are his own height up, so he looks slightly DOWN at you',
  async ({ page }) => {
    // Head tracking aims eye to eye, so eye height must scale with him.
    const { evan, player } = await bodies(page)
    expect(evan.eye).toBeGreaterThan(1.62)
    expect(evan.eye / 1.62).toBeCloseTo(EXPECTED_SCALE, 6)
    expect(evan.eye / evan.declared).toBeCloseTo(1.62 / player.boxHeight, 6)
  })

test('the nametag rides up with him rather than sitting at your head height',
  async ({ page }) => {
    // nametag.js: mesh y = feet + height + 0.5 + 4 * 0.025.
    const { evan, player } = await bodies(page)

    const tagY = await page.evaluate(() => {
      const { aiEvan } = window.game
      const rpos = window.noa.ents.getPositionData(aiEvan.entity)._renderPosition
      return { mesh: aiEvan.nametag.meshes[0].position.y, feet: rpos[1] }
    })

    const above = tagY.mesh - tagY.feet
    const PX = 0.025, LINE_H = 9
    const expected = (h) => h + 0.5 + ((LINE_H - 1) / 2) * PX

    expect(above).toBeGreaterThan(expected(player.boxHeight))
    expect(above).toBeCloseTo(expected(evan.declared), 4)
    expect(above - expected(player.boxHeight))
      .toBeCloseTo(evan.declared - player.boxHeight, 6)
  })

test('the AABB follows the height, so placement sees the taller body',
  async ({ page }) => {
    // Guards a hardcoded 1.8 in the box builder.
    const box = await page.evaluate(() => {
      const { aiEvan } = window.game
      const p = window.noa.ents.getPositionData(aiEvan.entity)
      const hw = p.width / 2
      const [x, y, z] = p.position
      return {
        min: [x - hw, y, z - hw],
        max: [x + hw, y + p.height, z + hw],
        declared: aiEvan.height,
      }
    })
    expect(box.max[1] - box.min[1]).toBeCloseTo(box.declared, 6)
    // 38-npc-body placement refusal relies on this.
    expect(box.max[1]).toBeGreaterThan(Math.floor(box.min[1]) + 1)
  })

test('landing is unchanged: a taller box grows upward from the same feet',
  async ({ page }) => {
    // Position is the bottom centre, so SPAWN_DROP need not scale with height.
    await page.evaluate(() => {
      window.game.aiEvan._setTalking(false)
      window.game.aiEvan._reset()
    })
    await page.waitForFunction(() => window.game.aiEvan.grounded, null, { timeout: 5000 })

    const settled = await page.evaluate(() => ({
      pos: [...window.game.aiEvan.position],
      home: window.game.aiEvan.home,
      grounded: window.game.aiEvan.grounded,
    }))
    expect(settled.grounded).toBe(true)
    expect(settled.pos[1]).toBeCloseTo(settled.home[1], 3)
  })

test('screenshot: the two of them standing together, side on', async ({ page }) => {
  /*
   * THE ONLY THING THAT CAN ANSWER "IS SLIGHTLY RIGHT".
   *
   * Both models in one frame, from the side, on the same ground, at the same
   * distance from the camera. Any of those three missing and the picture
   * argues for whatever you already believed: perspective alone can make a
   * 1.8 model look taller than a 1.85 one if it is a block nearer.
   *
   * THE VANTAGE IS +X, which is the one direction from his column that
   * 38-npc-body.spec.js has already established is not inside a tree -- he
   * stands in dense forest and every spot that looks like a camera position
   * here is a trunk.
   *
   * Third-person BACK rather than spectator: noclip is global (physics.js),
   * so a spectating camera would freeze the man it came to photograph.
   */
  const evan = await page.evaluate(() => [...window.game.aiEvan.position])

  // Separate along Z and shoot along X, or one hides the other.
  await teleport(page, evan[0], SURFACE_Y + 2, evan[2] + 1.4)
  await settleOnGround(page)

  // Level pitch: looking down flattens the height difference.
  await aim(page, { heading: HEADING.eastMinusX, pitch: 0 })

  for (let i = 0; i < 3 && await page.evaluate(() => window.game.perspective.mode) !== 'third-back'; i++) {
    await page.keyboard.press('F5')
    await waitFrames(page, 2)
  }
  expect(await page.evaluate(() => window.game.perspective.mode)).toBe('third-back')

  await waitTicks(page, 5)
  await waitFrames(page, 3)
  await shot(page, 'npc-evan-height-beside-player')

  // resetWorld does not reset perspective.
  for (let i = 0; i < 3 && await page.evaluate(() => window.game.perspective.mode) !== 'first'; i++) {
    await page.keyboard.press('F5')
    await waitFrames(page, 2)
  }
})

// A world change re-requests chunks; he must be re-dropped in the new world.
const enterWorld = (page, name) =>
  page.evaluate(n => window.game.dimensions.enter(n), name)

const standing = (page) => page.evaluate(() => {
  const { aiEvan } = window.game
  const [x, y, z] = aiEvan.position
  const fx = Math.floor(x), fz = Math.floor(z), fy = Math.round(y)
  return {
    pos: [x, y, z],
    grounded: aiEvan.grounded,
    under: window.noa.getBlock(fx, fy - 1, fz),
    feet: window.noa.getBlock(fx, fy, fz),
    head: window.noa.getBlock(fx, fy + 1, fz),
    world: window.game.dimensions.active,
  }
})

async function settleEvan(page) {
  await waitTicks(page, 25)
  await page.waitForFunction(() => window.game.aiEvan.grounded,
    null, { timeout: 15_000, polling: 50 })
  await waitTicks(page, 3)
}

test.describe('a world change moves him with it', () => {
  test.afterEach(async ({ page }) => {
    if (await page.evaluate(() => window.game.dimensions.active) !== 'overworld') {
      await enterWorld(page, 'overworld')
      await settleEvan(page)
    }
  })

  for (const world of ['poi:omaha', 'poi:the-climb']) {
    test(`he lands on real ground in the ${world}, not inside it`, async ({ page }) => {
      const before = await standing(page)
      expect(before.world).toBe('overworld')

      const res = await enterWorld(page, world)
      expect(res.ok, `could not reach the ${world}: ${res.error}`).toBe(true)
      await settleEvan(page)

      const after = await standing(page)
      expect(after.world).toBe(world)

      // POI worlds are at coordinates disjoint from the hub (src/poi.js).
      expect(Math.hypot(after.pos[0] - before.pos[0], after.pos[1] - before.pos[1], after.pos[2] - before.pos[2]),
        `he stayed where he was in the hub while the visitor went to ${world}`).toBeGreaterThan(5)

      expect(after.grounded, `he never landed in the ${world}`).toBe(true)
      expect(after.under, `nothing under his feet in the ${world}`).not.toBe(0)
      expect(after.feet, `he is buried in the ${world}`).toBe(0)
      expect(after.head, `his head is inside a block in the ${world}`).toBe(0)

      // terrainInfo gives origin and width; corners derived as island.js bounds does.
      const t = await page.evaluate(() => window.game.terrain)
      expect(Math.floor(after.pos[0])).toBeGreaterThanOrEqual(-t.originX)
      expect(Math.floor(after.pos[0])).toBeLessThanOrEqual(t.width - t.originX - 1)
      expect(Math.floor(after.pos[2])).toBeGreaterThanOrEqual(-t.originZ)
      expect(Math.floor(after.pos[2])).toBeLessThanOrEqual(t.depth - t.originZ - 1)
    })
  }

  test('and he comes home again', async ({ page }) => {
    const home = await standing(page)

    expect((await enterWorld(page, 'poi:omaha')).ok).toBe(true)
    await settleEvan(page)
    expect((await enterWorld(page, 'overworld')).ok).toBe(true)
    await settleEvan(page)

    const back = await standing(page)
    expect(back.world).toBe('overworld')
    expect(back.grounded).toBe(true)
    expect(back.pos[1]).toBeCloseTo(home.pos[1], 2)
    expect(back.under).not.toBe(0)
    expect(back.feet).toBe(0)
  })

  test('he is still the taller one wherever he is standing', async ({ page }) => {
    expect((await enterWorld(page, 'poi:omaha')).ok).toBe(true)
    await settleEvan(page)
    const { evan, player } = await bodies(page)
    expect(evan.boxHeight / player.boxHeight).toBeCloseTo(EXPECTED_SCALE, 6)
    expect(player.boxHeight).toBeCloseTo(1.8, 5)
  })
})
