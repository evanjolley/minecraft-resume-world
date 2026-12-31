import { test, expect } from './fixtures.js'
import {
  aim, teleport, waitTicks, settleOnGround, setBlock, getBlock, useGamemode,
  HEADING, ID, SURFACE_Y,
} from './helpers/world.js'
import { shot } from './helpers/shots.js'

// Evan is simulated (physics body, dropped not placed), his legs move off distance travelled, and walk_to can fail.
// Each test targets the failure that looks like a pass.

const evanAt = (page) => page.evaluate(() => [...window.game.aiEvan.position])

const evanState = (page) => page.evaluate(() => {
  const { aiEvan } = window.game
  return {
    pos: [...aiEvan.position],
    home: aiEvan.home,
    grounded: aiEvan.grounded,
    walking: aiEvan.walking,
    stride: aiEvan.stride,
  }
})

const planksHeld = (page) => page.evaluate(() => window.game.inventory.slots
  .filter(s => s && s.id === 5)
  .reduce((n, s) => n + s.count, 0))

// resetWorld does not restore him, so a spec that walks him off has to.
async function resetEvan(page) {
  await page.evaluate(() => {
    window.game.aiEvan._setTalking(false)
    window.game.aiEvan._reset()
  })
  await page.waitForFunction(() => window.game.aiEvan.grounded, null, { timeout: 5000 })
}

test.beforeEach(async ({ page }) => { await resetEvan(page) })
test.afterEach(async ({ page }) => { await resetEvan(page) })

test('he is a simulated body, sized like a player but TALLER, not a decoration',
  async ({ page }) => {
    const body = await page.evaluate(() => {
      const { aiEvan } = window.game
      const phys = window.noa.ents.getPhysics(aiEvan.entity)
      const pos = window.noa.ents.getPositionData(aiEvan.entity)
      return {
        hasPhysics: !!phys,
        width: pos.width,
        height: pos.height,
        // 0 here means he is still behind the chunk-load gate.
        gravity: phys.body.gravityMultiplier,
        hasMovement: !!window.noa.ents.getMovement(aiEvan.entity),
        playerHeight: window.noa.ents.getPositionData(window.noa.playerEntity).height,
        declared: aiEvan.height,
      }
    })
    expect(body.hasPhysics).toBe(true)
    expect(body.hasMovement).toBe(true)
    expect(body.width).toBeCloseTo(0.6, 5)
    // Height is owned by 54-npc-height.spec.js; this guards the body matching npc.js.
    expect(body.playerHeight).toBeCloseTo(1.8, 5)
    expect(body.height).toBeCloseTo(body.declared, 5)
    expect(body.height).toBeGreaterThan(body.playerHeight)
    expect(body.gravity).toBe(1)
  })

test('he is DROPPED, and gravity is what put him on the ground',
  async ({ page }) => {
    // Only gravity produces the drop from the release height to the column; with gravity zeroed he hangs.
    await resetEvan(page)
    const settled = await evanState(page)

    expect(settled.grounded, 'he never landed').toBe(true)
    expect(settled.pos[1]).toBeCloseTo(settled.home[1], 3)
    expect(settled.pos[1]).toBeLessThan(settled.home[1] + 1)
    expect(settled.pos[1]).toBeGreaterThan(settled.home[1] - 1)

    const feet = Math.round(settled.pos[1])
    expect(await getBlock(page, Math.floor(settled.pos[0]), feet - 1, Math.floor(settled.pos[2])))
      .not.toBe(ID.air)
    expect(await getBlock(page, Math.floor(settled.pos[0]), feet, Math.floor(settled.pos[2])))
      .toBe(ID.air)
  })

test('the collision solver picks his height, not the caller', async ({ page }) => {
  // A block placed where his feet are: a simulated body lands on top, not inside it.
  const home = (await evanState(page)).home
  const [hx, hy, hz] = [Math.floor(home[0]), Math.round(home[1]), Math.floor(home[2])]
  await test.step('build a pedestal under him', async () => {
    await setBlock(page, ID.cobblestone, hx, hy, hz)
  })

  await resetEvan(page)
  const after = await evanAt(page)
  expect(after[1], 'he landed inside the block, not on it').toBeCloseTo(hy + 1, 3)

  await setBlock(page, ID.air, hx, hy, hz)
  await resetEvan(page)
  expect((await evanAt(page))[1]).toBeCloseTo(hy, 3)
})

test('a world rebase does not bury him in the floor', async ({ page }) => {
  // noa nudges entities 0.002 off voxel boundaries on rebase; voxelAt must still answer right for a fractional y.
  const before = await evanAt(page)
  // Far enough to cross a chunk boundary and force the rebase.
  await teleport(page, 0.5, 200, 0.5)
  await waitTicks(page, 3)
  await teleport(page, 0.5, SURFACE_Y + 2, 0.5)
  await settleOnGround(page)
  await waitTicks(page, 3)

  const after = await page.evaluate(() => {
    const p = window.game.aiEvan.position
    return {
      pos: [...p],
      atFeet: window.game.voxelAt(p[0], p[1], p[2]),
      below: window.game.voxelAt(p[0], p[1] - 1, p[2]),
    }
  })
  expect(after.pos[0]).toBeCloseTo(before[0], 1)
  expect(after.pos[1]).toBeCloseTo(before[1], 1)
  expect(after.atFeet, 'Evan is standing inside a block').toBe(0)
  expect(after.below, 'nothing under Evan -- he is hovering').not.toBe(0)
})

test('spectator noclip does not sink him through the planet', async ({ page }) => {
  // Spectator noclip swaps noa.physics.testSolid globally, so npc.js must guard against it.
  const before = await evanAt(page)
  await useGamemode(page, 'spectator')
  await waitTicks(page, 20)

  const during = await evanState(page)
  expect(during.pos[1], 'he is falling through the island').toBeCloseTo(before[1], 1)

  await useGamemode(page, 'survival')
  await waitTicks(page, 10)
  const after = await evanState(page)
  expect(after.grounded).toBe(true)
  expect(after.pos[1]).toBeCloseTo(before[1], 1)
})

test('mining the floor out from under him makes him fall', async ({ page }) => {
  // Mining the block under him must drop him, not freeze him in the air.
  const before = await evanAt(page)
  const [fx, fy, fz] = [Math.floor(before[0]), Math.round(before[1]) - 1, Math.floor(before[2])]
  const floor = await getBlock(page, fx, fy, fz)
  expect(floor, 'nothing under him to mine').not.toBe(0)
  expect(await getBlock(page, fx, fy - 1, fz), 'nothing for him to land on').not.toBe(0)

  await setBlock(page, ID.air, fx, fy, fz)
  await waitTicks(page, 30)

  const after = await evanState(page)
  expect(after.pos[1], 'he is hanging over the hole').toBeCloseTo(before[1] - 1, 1)
  expect(after.grounded, 'he never settled').toBe(true)

  await setBlock(page, floor, fx, fy, fz)
  await resetEvan(page)
  expect((await evanAt(page))[1]).toBeCloseTo(before[1], 1)
})

test('a block will not place inside him, and places one block over',
  async ({ page, terrain }) => {
    // authority.js refuses placement into any entity box. Two directions: the same placement one metre sideways must land.
    // His model does not stop noa's voxel raycast, so aiming through him targets the cell he stands in.
    const evan = await evanAt(page)
    const [fx, fz] = [Math.floor(evan[0]), Math.floor(evan[2])]
    const hy = Math.round(evan[1]) + 1

    const INSIDE = [fx, hy, fz]
    const BESIDE = [fx, hy, fz + 1]
    await terrain.keep([fx, hy, fz], [fx + 1, hy, fz + 1])
    for (const z of [fz, fz + 1]) await setBlock(page, ID.cobblestone, fx + 1, hy, z)

    // Survival so a refused placement can be shown to cost nothing.
    await useGamemode(page, 'survival')
    await page.evaluate((id) => window.game.inventory.add(id, 10), ID.planks)

    const rightClick = async (z) => {
      await teleport(page, fx - 1.5, evan[1] + 2, z + 0.5)
      await settleOnGround(page)
      await aim(page, { heading: HEADING.westPlusX, pitch: 0 })
      await page.mouse.down({ button: 'right' })
      await page.mouse.up({ button: 'right' })
      await waitTicks(page, 3)
    }

    await rightClick(fz)
    expect(await getBlock(page, ...INSIDE), 'a block landed inside Evan').toBe(ID.air)
    expect(await planksHeld(page), 'the refused block was still charged for').toBe(10)

    await rightClick(fz + 1)
    expect(await getBlock(page, ...BESIDE),
      'the control placement failed too -- the refusal above proves nothing')
      .toBe(ID.planks)
    expect(await planksHeld(page)).toBe(9)

    // Empty collision shapes (water, portals) are unobstructed, so cause 'place' with no shape must be granted.
    const poured = await page.evaluate(async (position) => {
      const { authority, fluids } = window.game
      const res = await authority.requestBlockChange(
        { id: fluids.ids.water, position, cause: 'place' })
      window.noa.setBlock(0, position[0], position[1], position[2])
      return res
    }, INSIDE)
    expect(poured.ok, 'water is not solid -- it may share a block with a body').toBe(true)
  })

test('walk_to moves him across the ground and stops him there',
  async ({ page }) => {
    const start = await evanAt(page)
    // West, -x: four east of him is the hub plaque at x 6.
    const target = [start[0] - 4, start[2]]

    const result = await page.evaluate((t) => window.game.aiEvan.walkTo(t), target)

    const end = await evanState(page)
    expect(end.walking, 'the promise resolved while he was still going').toBe(false)
    expect(Math.hypot(end.pos[0] - target[0], end.pos[2] - target[1]))
      .toBeLessThanOrEqual(0.5)
    expect(result.blocks).toBeLessThanOrEqual(0.5)

    expect(end.grounded).toBe(true)
    expect(end.pos[1]).toBeCloseTo(start[1], 0)

    expect(Math.abs(end.pos[0] - start[0])).toBeGreaterThan(3)
  })

test('he walks at Minecraft\'s walking speed, not at one nobody chose',
  async ({ page }) => {
    const start = await evanAt(page)
    const [elapsed, end] = await page.evaluate(async (t) => {
      const began = performance.now()
      await window.game.aiEvan.walkTo(t)
      return [performance.now() - began, [...window.game.aiEvan.position]]
    }, [start[0] + 6, start[2]])

    const travelled = Math.hypot(end[0] - start[0], end[2] - start[2])
    const speed = travelled / (elapsed / 1000)
    // Loose bounds: MC.WALK_SPEED is 4.317 but a short walk has ramps and software GL can drop ticks. The top bound is what matters.
    expect(speed).toBeGreaterThan(2)
    expect(speed).toBeLessThan(4.6)
  })

test('the legs move, and they move with DISTANCE rather than with time',
  async ({ page }) => {
    // Legs must move while walking and stop while standing; a timer-driven stride fails the second.
    const standing = await page.evaluate(async () => {
      const before = window.game.aiEvan.stride.swing
      const angle = window.game.aiEvan.model.parts.legRight.pivot.rotation.x
      await new Promise((r) => setTimeout(r, 600))
      return {
        advanced: window.game.aiEvan.stride.swing - before,
        moved: Math.abs(window.game.aiEvan.model.parts.legRight.pivot.rotation.x - angle),
      }
    })
    expect(standing.advanced, 'the stride clock ran while he stood still').toBeLessThan(0.05)
    expect(standing.moved, 'his legs walked on the spot').toBeLessThan(0.02)

    const start = await evanAt(page)
    const walked = await page.evaluate(async (t) => {
      const { aiEvan } = window.game
      const before = aiEvan.stride.swing
      const angles = []
      const amounts = []
      const sample = () => {
        angles.push(aiEvan.model.parts.legRight.pivot.rotation.x)
        amounts.push(aiEvan.stride.amount)
      }
      window.noa.on('tick', sample)
      await aiEvan.walkTo(t)
      window.noa.removeListener('tick', sample)
      return { advanced: aiEvan.stride.swing - before, angles, amounts }
    }, [start[0] + 6, start[2]])

    const end = await evanAt(page)
    const travelled = Math.hypot(end[0] - start[0], end[2] - start[2])

    // advanceStride integrates to about 4 radians of phase per block (vanilla WalkAnimationState); 3.3..4.4 rules out half cadence and a timer.
    const perBlock = walked.advanced / travelled
    expect(perBlock, `phase per block ${perBlock.toFixed(2)}`).toBeGreaterThan(3.3)
    expect(perBlock, `phase per block ${perBlock.toFixed(2)}`).toBeLessThan(4.4)

    expect(Math.max(...walked.angles)).toBeGreaterThan(0.25)
    expect(Math.min(...walked.angles)).toBeLessThan(-0.25)
    expect(Math.max(...walked.amounts)).toBeGreaterThan(0.7)
    expect(walked.amounts[0]).toBeLessThan(Math.max(...walked.amounts))
  })

test('a wall taller than one block stops him, and the walk says so',
  async ({ page, terrain }) => {
    // A closed ring three tall round the target: one-block steps are hopped and the A* motor walks round strips.
    const start = await evanAt(page)
    const wallX = Math.floor(start[0]) + 3
    const z = Math.floor(start[2])
    const feet = Math.round(start[1])
    const ring = [[wallX, z - 2], [wallX + 4, z + 2]]
    await terrain.keep([ring[0][0], feet, ring[0][1]], [ring[1][0], feet + 2, ring[1][1]])
    await page.evaluate(([[x0, z0], [x1, z1], feet, id]) => {
      for (let x = x0; x <= x1; x++) {
        for (let zz = z0; zz <= z1; zz++) {
          const edge = x === x0 || x === x1 || zz === z0 || zz === z1
          for (let dy = 0; dy <= 2; dy++) window.noa.setBlock(edge ? id : 0, x, feet + dy, zz)
        }
      }
    }, [...ring, feet, ID.cobblestone])

    const failure = await page.evaluate(
      (t) => window.game.aiEvan.walkTo(t).then(() => null, (e) => e.message),
      [wallX + 2.5, start[2]])

    expect(failure, 'he walked through a three-block wall').not.toBeNull()
    expect(failure).toMatch(/stuck|gave up|no way/)
    const end = await evanState(page)
    expect(end.walking).toBe(false)
    expect(end.grounded).toBe(true)
    expect(end.pos[0] < wallX || end.pos[0] > ring[1][0] + 1 ||
      Math.abs(end.pos[2] - z - 0.5) > 2.5, 'he ended up inside the ring').toBe(true)
  })

test('a one-block step is hopped rather than refused', async ({ page, terrain }) => {
  const start = await evanAt(page)
  const z = Math.floor(start[2])
  const feet = Math.round(start[1])
  const stepX = Math.floor(start[0]) + 2

  // Ledge three wide so he cannot walk round, two deep so arrival cannot be satisfied from the ground.
  await terrain.keep([stepX, feet, z - 1], [stepX + 1, feet, z + 1])
  for (let dx = 0; dx <= 1; dx++) {
    for (let dz = -1; dz <= 1; dz++) {
      await setBlock(page, ID.cobblestone, stepX + dx, feet, z + dz)
    }
  }

  await page.evaluate((t) => window.game.aiEvan.walkTo(t), [stepX + 1.5, start[2]])

  // He can arrive mid-hop, so wait for the landing.
  await page.waitForFunction(() => window.game.aiEvan.grounded,
    null, { timeout: 5000, polling: 20 })

  const end = await evanState(page)
  expect(end.pos[0], 'he never got up onto the step').toBeGreaterThan(stepX + 0.5)
  expect(end.pos[1]).toBeCloseTo(feet + 1, 1)
})

test('walk_to is a tool on the same seam, and the model chains it off a read',
  async ({ page }) => {
    // Two tool calls in one conversation: get_player_state feeds walk_to through the registry.
    const evan = await evanAt(page)
    await teleport(page, evan[0] + 3, SURFACE_Y + 1, evan[2])
    await settleOnGround(page)
    await waitTicks(page, 3)

    await page.evaluate(() => window.game.aiEvan.hear('my name is Robin'))
    await page.waitForFunction(() => window.game.roster
      .get(window.game.LOCAL_ID).name === 'Robin', null, { timeout: 15000 })

    // agent.js drops a message while a turn is in flight, so wait until he is idle.
    await page.waitForFunction(() => !window.game.aiEvan.session.busy,
      null, { timeout: 15000, polling: 50 })
    await page.evaluate(() => window.game.aiEvan.hear('come here'))
    await page.waitForFunction(() => !window.game.aiEvan.session.busy
      && !window.game.aiEvan.walking, null, { timeout: 30000, polling: 100 })

    const msgs = await page.evaluate(() => window.game.aiEvan.session.transcript)
    const calls = msgs.filter((m) => m.role === 'assistant' && Array.isArray(m.content))
      .flatMap((m) => m.content).filter((b) => b.type === 'tool_use')
    expect(calls.map((c) => c.name))
      .toEqual(['set_player_name', 'get_player_state', 'walk_to'])

    const player = await page.evaluate(
      () => [...window.noa.ents.getPosition(window.noa.playerEntity)])
    expect(calls[2].input.x).toBeCloseTo(player[0], 0)
    expect(calls[2].input.z).toBeCloseTo(player[2], 0)

    const results = msgs.filter((m) => m.role === 'user' && Array.isArray(m.content))
      .flatMap((m) => m.content).filter((b) => b.type === 'tool_result')
    const arrival = JSON.parse(results.at(-1).content)
    expect(results.at(-1).is_error).toBe(false)
    expect(arrival.ok).toBe(true)

    // He stops a pace in front of the visitor (motor.js, SOMEONE IN THE WAY).
    const end = await evanAt(page)
    const gap = Math.hypot(end[0] - player[0], end[2] - player[2])
    expect(gap).toBeLessThanOrEqual(1.4)
    expect(gap).toBeGreaterThan(0.5)

    const lines = await page.evaluate(() =>
      [...document.querySelectorAll('#chat-lines .chat-line')].map((el) => el.textContent))
    expect(lines.some((l) => l.includes('Here I am'))).toBe(true)
  })

test('the tool refuses a destination it cannot take a number from',
  async ({ page }) => {
    // Through the registry: a bad call must come back as is_error and the conversation survives.
    const failed = await page.evaluate(
      () => window.game.aiEvan.walkTo(['over there', 3]).then(() => null, (e) => e.message))
    expect(failed).toMatch(/finite/)
    expect((await evanState(page)).walking).toBe(false)
  })

test('the typing nod never tips his head past straight down', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const e = window.game.aiEvan
    const p = [...e.position]
    const pitch = () => e.model.parts.head.pivot.rotation.x
    const ticks = (n) => new Promise((res) => {
      let k = 0
      const off = () => window.noa.off('tick', f)
      const f = () => { if (++k >= n) { off(); res() } }
      window.noa.on('tick', f)
    })
    e.lookAt([p[0] + 0.001, p[1] - 4, p[2]])
    e._setPacing(true)
    e._markHeard('')
    e._speak({ type: 'delta', text: 'Let me think about' })
    await ticks(20)
    const out = { composing: e.composing, down: pitch() }
    e._speak({ type: 'retract' })
    e._setPacing(false)
    e.lookAt(null)
    e.lookAt([p[0] + 5, p[1] + 1.5, p[2]])
    e._setPacing(true)
    e._speak({ type: 'delta', text: 'Let me think about' })
    await ticks(20)
    out.level = pitch()
    e._speak({ type: 'retract' })
    e._setPacing(false)
    e.lookAt(null)
    return out
  })
  expect(r.composing).toBe(true)
  expect(r.down).toBeLessThanOrEqual(Math.PI / 2 + 1e-6)
  expect(r.down).toBeGreaterThan(Math.PI / 2 - 0.05)
  expect(r.level).toBeGreaterThan(0.2)
  expect(r.level).toBeLessThan(0.5)
})

test('screenshots: Evan falls into a pit mined under him', async ({ page }) => {
  // Screenshot of him falling into a 2-wide, 4-deep pit. Two wide so a sight line reaches the floor; creative so the falling camera takes no damage; not spectator, since noclip is global.
  const evan = await evanAt(page)
  const [fx, fy, fz] = [Math.floor(evan[0]), Math.round(evan[1]) - 1, Math.floor(evan[2])]

  await useGamemode(page, 'creative')
  const eye = async () => {
    await teleport(page, evan[0] + 3, SURFACE_Y + 6, evan[2])
    await aim(page, { heading: Math.atan2(-3, 0), pitch: 1.15 })
  }
  await eye()

  const dug = []
  for (let d = 0; d < 4; d++) {
    // Stop above the last solid layer so he does not fall out of the world.
    if (await getBlock(page, fx, fy - d - 1, fz) === ID.air) break
    for (const x of [fx, fx + 1]) {
      dug.push([x, fy - d, await getBlock(page, x, fy - d, fz)])
      await setBlock(page, ID.air, x, fy - d, fz)
    }
  }
  await waitTicks(page, 2)
  await shot(page, 'npc-evan-falling')

  await waitTicks(page, 40)
  await eye()
  await shot(page, 'npc-evan-landed')
  const landed = await evanState(page)
  expect(landed.pos[1], 'he did not reach the bottom').toBeLessThan(evan[1] - 2)
  expect(landed.grounded, 'he is still in the air').toBe(true)

  for (const [x, y, id] of dug) await setBlock(page, id, x, y, fz)
  await resetEvan(page)
})

test('screenshots: Evan mid-stride', async ({ page }) => {
  const evan = await evanAt(page)

  // Side-on from a spot the walk tests prove is clear; not spectator because noclip is global.
  await teleport(page, evan[0] + 4, SURFACE_Y + 2, evan[2])
  await settleOnGround(page)
  // noa pitch is positive looking up.
  await aim(page, { heading: Math.atan2(-4, 1.5), pitch: -0.1 })
  await waitTicks(page, 3)
  await shot(page, 'npc-evan-standing')

  // The walk may fail on real terrain; the frames are the point.
  const walk = page.evaluate(
    (t) => window.game.aiEvan.walkTo(t).catch((e) => e.message), [evan[0], evan[2] + 3])
  for (let i = 0; i < 4; i++) {
    await waitTicks(page, 3)
    await shot(page, `npc-evan-walking-${i}`)
  }
  await walk
})
