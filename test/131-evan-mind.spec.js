import { test, expect } from './fixtures.js'
import { ID, settleOnGround } from './helpers/world.js'

import { findRoute } from '../src/evanMind/nav.js'
import { localPlan, shouldThink, signature, remotePlanner, THINK_EVERY_MS } from '../src/evanMind/planner.js'
import { validateGoal, GOAL_NAMES } from '../src/evanMind/goalMenu.js'
import { handleGoal, goalRequest, checkSchema, GOAL_MODEL, MAX_SUMMARY_BYTES } from '../worker/agent/goals.js'

/*
 * AI EVAN'S MIND (src/evanMind): navigation on hand-drawn grids, the goal
 * layer's rules and cost gate, the /api/evan/goal handler with a mocked
 * upstream, and then the real body in the real engine on an arena built in
 * mid-air: around a wall, up stairs, across a gap, out of the visitor's way,
 * to a POI, out of a trap, and onto a new goal when something happens.
 */

// Pure: navigation

function grid(solids = [], { fluids = [], holes = [] } = {}) {
  const S = new Set(solids)
  const F = new Set(fluids)
  const H = new Set(holes)
  return {
    solidAt: (x, y, z) => (y === 0 && !H.has(`${x},${z}`)) || y < -20 || S.has(`${x},${y},${z}`),
    fluidAt: (x, y, z) => F.has(`${x},${y},${z}`),
  }
}

test('nav: a 2-block gap with nothing below is crossed with a sprint-jump', () => {
  const holes = []
  for (let z = -60; z <= 60; z++) for (const x of [5, 6]) holes.push(`${x},${z}`)
  const g = grid([], { holes })
  const p = findRoute({ from: [0.5, 1, 0.5], to: [10.5, 0.5], ...g, radius: 0.5 })
  expect(p).not.toBeNull()
  expect(p.some((n) => n.move === 'jump')).toBe(true)
  for (const n of p) expect(n.x === 5 || n.x === 6).toBe(false)
  /* With jumps off there is no way across inside a sane search budget. */
  expect(findRoute({ from: [0.5, 1, 0.5], to: [10.5, 0.5], ...g, radius: 0.5, gaps: false, maxNodes: 4000 })).toBeNull()
})

test('nav: a water channel is swum, and dry land is preferred when it is close', () => {
  const fluids = []
  const holes = []
  for (let z = -30; z <= 30; z++) for (const x of [5, 6, 7]) { holes.push(`${x},${z}`); fluids.push(`${x},0,${z}`) }
  const g = grid([`5,-1,0`], { holes, fluids }) // channel bed
  const solid = (x, y, z) => g.solidAt(x, y, z) || (y === -1)
  const p = findRoute({ from: [0.5, 1, 0.5], to: [10.5, 0.5], solidAt: solid, fluidAt: g.fluidAt, radius: 0.5 })
  expect(p).not.toBeNull()
  expect(p.some((n) => n.water)).toBe(true)
})

test('nav: stairs of one block are climbed, a two-block wall is not', () => {
  const s = []
  for (let z = -30; z <= 30; z++) {
    for (let x = 4; x <= 20; x++) for (let y = 1; y <= Math.min(3, x - 3); y++) s.push(`${x},${y},${z}`)
  }
  const p = findRoute({ from: [0.5, 1, 0.5], to: [12.5, 0.5], ...grid(s), radius: 0.5 })
  expect(p.at(-1).y).toBe(4)
  expect(p.filter((n) => n.move === 'up')).toHaveLength(3)
})

test('nav: extraCost steers him around the visitor rather than through them', () => {
  const g = grid()
  const extraCost = (x, y, z) => (x === 5 && Math.abs(z) <= 1 ? 50 : 0)
  const p = findRoute({ from: [0.5, 1, 0.5], to: [10.5, 0.5], ...g, radius: 0.5, extraCost })
  for (const n of p) expect(n.x === 5 && Math.abs(n.z) <= 1).toBe(false)
})

// Pure: the goal layer

const POIS = [{ id: 'spawn', label: 'spawn' }, { id: 'ch1', label: 'Millard North' }, { id: 'ch2', label: 'Patronus' }]
const summary = (over = {}) => ({
  t: 0,
  player: { pos: [0, 0, 0], poi: null, dist: 6, idleS: 0, moving: true, ...(over.player ?? {}) },
  evan: { pos: [0, 0, 0], poi: null },
  goal: null, visited: [], recentChat: [], events: [], pois: POIS, history: [],
  ...over,
  ...(over.player ? { player: { pos: [0, 0, 0], poi: null, dist: 6, idleS: 0, moving: true, ...over.player } } : {}),
})

test('local planner: chat naming a place leads there; plain chat makes him stop and face you', () => {
  expect(localPlan(summary({ events: ['player_spoke'], recentChat: ['can you show me millard north?'] })))
    .toMatchObject({ goal: 'guide_to', args: { poi: 'ch1' } })
  expect(localPlan(summary({ events: ['player_spoke'], recentChat: ['hi there'] })).goal).toBe('wait')
})

test('local planner: a far teleport is followed, idling never starts a trip, crowding gets space', () => {
  expect(localPlan(summary({ events: ['player_teleported'], player: { dist: 80 } })).goal).toBe('teleport_with_player')
  /* An idle visitor is not taken anywhere: trips are theirs to start. */
  expect(['inspect', 'wander_near']).toContain(localPlan(summary({ player: { idleS: 30 } })).goal)
  expect(localPlan(summary({ events: ['player_too_close'], player: { dist: 0.5 } })).goal).toBe('give_space')
})

test('local planner: never a follow bot -- no third follow_loosely in a row while in range', () => {
  const s = summary({ player: { dist: 15 }, history: ['follow_loosely', 'follow_loosely'] })
  for (let i = 0; i < 20; i++) expect(localPlan(s, () => i / 20).goal).not.toBe('follow_loosely')
})

test('cost gate: no planning call when nothing changed; events and finished goals always think', () => {
  const s = summary()
  const sig = signature(s)
  const base = { lastAt: 0, lastSig: sig, sig, events: [], goalStatus: 'running', goal: 'wander_near' }
  expect(shouldThink({ ...base, now: THINK_EVERY_MS - 1 })).toBe(false)
  expect(shouldThink({ ...base, now: THINK_EVERY_MS + 1 })).toBe(false) // same signature, not quiet long enough
  expect(shouldThink({ ...base, now: 1, events: ['player_spoke'] })).toBe(true)
  expect(shouldThink({ ...base, now: 1, goalStatus: 'done' })).toBe(true)
  /* A committed guide_to is only interrupted by speech or a teleport. */
  expect(shouldThink({ ...base, goal: 'guide_to', now: 99_999, events: ['player_idle'] })).toBe(false)
  expect(shouldThink({ ...base, goal: 'guide_to', now: 1, events: ['player_spoke'] })).toBe(true)
})

test('goal validation: unknown goals and invented POIs are refused', () => {
  expect(validateGoal({ goal: 'mine_diamonds' })).toBeNull()
  expect(validateGoal({ goal: 'guide_to', args: { poi: 'mars' } }, { poiIds: ['ch1'] })).toBeNull()
  expect(validateGoal({ goal: 'emote', args: { emote: 'dab' } }).args.emote).toBe('wave')
  expect(GOAL_NAMES).toHaveLength(10)
})

test('remote planner backs off after a 429 and makes no call while backed off', async () => {
  let calls = 0
  let now = 0
  const r = remotePlanner({
    clock: () => now,
    fetch: async () => { calls++; return { ok: false, status: 429, headers: { get: () => '30' } } },
  })
  expect(await r.plan(summary())).toBeNull()
  expect(await r.plan(summary())).toBeNull()
  expect(calls).toBe(1)
  now = 31_000
  await r.plan(summary())
  expect(calls).toBe(2)
})

test('remote planner sends the chat visitor and ticket, falls back on a 401, and retries once a ticket arrives', async () => {
  const sent = []
  let ticket = {}
  let now = 0
  const r = remotePlanner({
    clock: () => now,
    visitorId: () => 'visitor-abc',
    headers: () => ticket,
    fetch: async (url, init) => {
      sent.push({ url, headers: init.headers, body: JSON.parse(init.body) })
      if (!init.headers['x-evan-ticket']) return { ok: false, status: 401, headers: { get: () => null }, json: async () => ({ fallback: 'local' }) }
      return { ok: true, status: 200, json: async () => ({ goal: 'wait', args: {} }) }
    },
  })
  expect(await r.plan(summary())).toBeNull()
  expect(sent[0]).toMatchObject({ url: '/api/evan/goal', body: { visitorId: 'visitor-abc' } })
  expect(await r.plan(summary())).toBeNull() // backed off: no call
  expect(sent).toHaveLength(1)
  ticket = { 'x-evan-ticket': 't1' } // chat minted one
  expect(r.available).toBe(true)
  expect(await r.plan(summary())).toMatchObject({ goal: 'wait' })
  expect(sent).toHaveLength(2)
})

// The Worker handler, upstream mocked

const post = (body) => new Request('https://x/api/evan/goal', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) })
const says = (text) => async () => ({ content: [{ type: 'text', text }], usage: { input_tokens: 900, output_tokens: 20 }, model: 'm' })

test('/api/evan/goal: model from config (Workers AI by default), strict JSON parsed and validated', async () => {
  let sent
  const chat = async (req) => { sent = req; return says('```json\n{"goal":"guide_to","poi":"ch1","reason":"asked"}\n```')() }
  const res = await handleGoal(post({ summary: summary() }), {}, { chat })
  expect(res.status).toBe(200)
  expect(await res.json()).toMatchObject({ goal: 'guide_to', args: { poi: 'ch1' } })
  expect(sent.model).toBe(GOAL_MODEL)
  expect(GOAL_MODEL.startsWith('cf:')).toBe(true)
  expect(sent.maxTokens).toBeLessThanOrEqual(200)
  expect(goalRequest(summary(), { GOAL_MODEL: 'or:google/gemini-2.5-flash-lite' }).model).toBe('or:google/gemini-2.5-flash-lite')
})

test('/api/evan/goal: invented POI, extra keys, prose, oversize body and upstream 429 all fall back', async () => {
  const env = {}
  expect((await handleGoal(post({ summary: summary() }), env, { chat: says('{"goal":"guide_to","poi":"the moon"}') })).status).toBe(502)
  expect((await handleGoal(post({ summary: summary() }), env, { chat: says('{"goal":"wait","say":"hi"}') })).status).toBe(502)
  expect((await handleGoal(post({ summary: summary() }), env, { chat: says('I think he should wait.') })).status).toBe(502)
  expect((await handleGoal(post('x'.repeat(MAX_SUMMARY_BYTES + 1)), env)).status).toBe(413)
  const r = await handleGoal(post({ summary: summary() }), env, { chat: async () => ({ error: 'slow down', status: 429 }) })
  expect(r.status).toBe(429)
  expect(r.headers.get('retry-after')).toBe('30')
  expect((await r.json()).fallback).toBe('local')
  expect(checkSchema({ goal: 'wait' })).toBe(true)
  expect(checkSchema({ goal: 'emote', emote: 'dab' })).toBe(false)
})

// In the engine: an arena in mid-air

const AY = 200 // feet height on the arena
const AX0 = 0
const AX1 = 26
const AZ0 = -8
const AZ1 = 8

async function arena(page, { px = 1.5, pz = -6.5, holes = [], solids = [], water = [] } = {}) {
  await page.evaluate(([x, y, z]) => {
    const noa = window.noa
    noa.ents.setPosition(noa.playerEntity, [x, y, z])
    const body = noa.ents.getPhysics(noa.playerEntity).body
    body.velocity[0] = body.velocity[1] = body.velocity[2] = 0
    window.__arenaGravity = body.gravityMultiplier
    body.gravityMultiplier = 0
  }, [px, AY, pz])
  await page.waitForFunction(([x0, x1, y, z0, z1, stone]) => {
    const n = window.noa
    let ok = true
    for (const x of [x0, x1]) for (const z of [z0, z1]) {
      n.setBlock(stone, x, y - 1, z)
      if (n.getBlock(x, y - 1, z) !== stone) ok = false
    }
    return ok
  }, [AX0, AX1, AY, AZ0, AZ1, ID.stone], { timeout: 20_000, polling: 100 })
  await page.evaluate(([x0, x1, y, z0, z1, stone, holes, solids, water, waterId]) => {
    const n = window.noa
    const H = new Set(holes.map((h) => h.join(',')))
    for (let x = x0 - 1; x <= x1 + 1; x++) {
      for (let z = z0 - 1; z <= z1 + 1; z++) {
        for (let dy = -4; dy <= 6; dy++) n.setBlock(0, x, y + dy, z)
        if (x >= x0 && x <= x1 && z >= z0 && z <= z1 && !H.has(`${x},${z}`)) n.setBlock(stone, x, y - 1, z)
      }
    }
    for (const [x, yy, z] of solids) n.setBlock(stone, x, yy, z)
    for (const [x, yy, z] of water) n.setBlock(waterId, x, yy, z)
    const body = n.ents.getPhysics(n.playerEntity).body
    body.gravityMultiplier = window.__arenaGravity ?? 1
  }, [AX0, AX1, AY, AZ0, AZ1, ID.stone, holes, solids, water, 0])
  await settleOnGround(page)
  await page.evaluate(() => window.game.survival.clearFallTracking())
}

async function clearArena(page) {
  await page.evaluate(([x0, x1, y, z0, z1]) => {
    const g = window.game
    g.evanMind.stop()
    g.registerPoiProvider(null)
    const n = window.noa
    for (let x = x0 - 1; x <= x1 + 1; x++) {
      for (let z = z0 - 1; z <= z1 + 1; z++) for (let dy = -4; dy <= 6; dy++) n.setBlock(0, x, y + dy, z)
    }
    g.aiEvan._reset()
  }, [AX0, AX1, AY, AZ0, AZ1])
  /* Hand the next spec an Evan standing at home, not one mid-drop. */
  await page.waitForFunction(() => {
    const e = window.game.aiEvan
    const y = e.position[1]
    const still = window.__evanLastY !== undefined && Math.abs(window.__evanLastY - y) < 1e-4
    window.__evanLastY = y
    return e.grounded && still
  }, null, { timeout: 10_000, polling: 250 })
}

async function placeEvan(page, x, z) {
  await page.evaluate(([a, y, b]) => window.game.aiEvan.relocate([a, y, b]), [x, AY, z])
  await page.waitForFunction((y) => {
    const e = window.game.aiEvan
    return e.onGround && Math.abs(e.position[1] - y) < 0.2
  }, AY, { timeout: 10_000 })
}

async function motorGo(page, x, z, opts = {}) {
  return page.evaluate(async ([tx, tz, o]) => {
    const g = window.game
    // Skip the greeting stop (npc.js TALK_BEAT_MS).
    g.aiEvan._setGreeted(true)
    g.aiEvan.setDrive((secs) => g.evanMind.motor.tick(secs))
    const samples = []
    // Sampled per game tick and stamped with game time (ms since go). A 50 ms setInterval on a slow
    // runner fires late and drifts from the tick loop, so its index is not a time.
    let gameMs = 0
    const onTick = (dt) => { gameMs += dt; samples.push([...g.aiEvan.position, gameMs]) }
    window.noa.on('tick', onTick)
    const r = await Promise.race([
      g.evanMind.motor.go([tx, tz], o),
      new Promise((res) => setTimeout(() => res({ arrived: false, reason: 'test timeout' }), 25_000)),
    ])
    window.noa.off('tick', onTick)
    const progress = g.evanMind.motor.progress
    g.evanMind.motor.stop()
    g.aiEvan.setDrive(null)
    return { r, samples, end: [...g.aiEvan.position], progress }
  }, [x, z, opts])
}

test.describe('in the engine', () => {
  test.describe.configure({ timeout: 90_000 })
  test.afterEach(async ({ page }) => clearArena(page))

  test('he walks around a wall, never through it', async ({ page }) => {
    const solids = []
    for (let z = AZ0 + 2; z <= AZ1; z++) for (let y = AY; y < AY + 3; y++) solids.push([12, y, z])
    await arena(page, { solids })
    await placeEvan(page, 4.5, 4.5)
    const { r, samples, end } = await motorGo(page, 20.5, 4.5)
    expect(r.arrived, JSON.stringify(r)).toBe(true)
    expect(Math.hypot(end[0] - 20.5, end[2] - 4.5)).toBeLessThan(1.6)
    for (const [x, , z] of samples) expect(Math.floor(x) === 12 && z >= AZ0 + 2).toBe(false)
  })

  /* Non-cube walls: the registry calls these air (blockMeshes.js owns their
   * collision), so the nav reads them through src/evanMind/navSolid.js. */
  for (const [what, id, rows] of [['glass panes', 870, 2], ['a fence', 726, 1], ['a closed door', null, 2]]) {
    test(`he walks around ${what}, never through or over`, async ({ page }) => {
      await arena(page)
      const wallId = id ?? await page.evaluate(async () => {
        const { BLOCK_BY_ID } = await window.__src('blocks.js')
        for (const [i, b] of BLOCK_BY_ID) if (b.key === 'oak_door_east_left_lower') return i
        return null
      })
      expect(wallId).not.toBeNull()
      await page.evaluate(([wid, rows, y, z0, z1, door]) => {
        window.noa.targetedBlock = null
        for (let z = z0 + 2; z <= z1; z++) {
          for (let dy = 0; dy < rows; dy++) window.noa.setBlock(door && dy === 1 ? wid + 1 : wid, 12, y + dy, z)
        }
      }, [wallId, rows, AY, AZ0, AZ1, id === null])
      await placeEvan(page, 4.5, 4.5)
      const { r, samples, end } = await motorGo(page, 20.5, 4.5)
      expect(r.arrived, JSON.stringify(r)).toBe(true)
      expect(Math.hypot(end[0] - 20.5, end[2] - 4.5)).toBeLessThan(1.6)
      /* He went round by the gap at the low-z edge. */
      expect(Math.min(...samples.map((s) => s[2]))).toBeLessThan(AZ0 + 2)
    })
  }

  test('he climbs one-block steps onto a platform', async ({ page }) => {
    const solids = []
    for (let z = AZ0; z <= AZ1; z++) {
      for (let x = 10; x <= AX1; x++) for (let y = AY; y < AY + Math.min(3, x - 9); y++) solids.push([x, y, z])
    }
    await arena(page, { solids })
    await placeEvan(page, 4.5, 0.5)
    const { r, end } = await motorGo(page, 16.5, 0.5)
    expect(r.arrived, JSON.stringify(r)).toBe(true)
    expect(end[1]).toBeGreaterThan(AY + 2.5)
  })

  test('he sprint-jumps a two-block gap instead of falling in', async ({ page }) => {
    const holes = []
    for (let z = AZ0; z <= AZ1; z++) for (const x of [12, 13]) holes.push([x, z])
    await arena(page, { holes })
    await placeEvan(page, 6.5, 0.5)
    const { r, samples, end } = await motorGo(page, 18.5, 0.5)
    expect(r.arrived, JSON.stringify(r)).toBe(true)
    expect(end[1]).toBeGreaterThan(AY - 0.2)
    expect(Math.min(...samples.map((s) => s[1]))).toBeGreaterThan(AY - 1)
  })

  test('he recovers when a wall appears across his route mid-walk', async ({ page }) => {
    await arena(page)
    await placeEvan(page, 3.5, 0.5)
    const run = motorGo(page, 22.5, 0.5)
    await page.waitForFunction(() => window.game.aiEvan.position[0] > 8, null, { timeout: 15_000 })
    await page.evaluate(([y, z0, z1, stone]) => {
      const x = Math.floor(window.game.aiEvan.position[0]) + 2
      for (let z = z0; z < z1; z++) for (let dy = 0; dy < 3; dy++) window.noa.setBlock(stone, x, y + dy, z)
    }, [AY, AZ0, AZ1, ID.stone])
    const { r, end, samples } = await run
    expect(r.arrived, JSON.stringify(r)).toBe(true)
    expect(Math.hypot(end[0] - 22.5, end[2] - 0.5)).toBeLessThan(1.6)
    /* He went round by the gap at the high-z edge. */
    expect(Math.max(...samples.map((s) => s[2]))).toBeGreaterThan(AZ1 - 1.5)
  })

  const wallWithDoors = (doors) => {
    const solids = []
    for (let z = AZ0; z <= AZ1; z++) {
      if (doors.includes(z)) continue
      for (let y = AY; y < AY + 3; y++) solids.push([12, y, z])
    }
    return solids
  }

  /** Visitor's distance from Evan, sampled while the motor runs. */
  const watchGap = (page) => page.evaluate(() => {
    const g = window.game
    const n = window.noa
    window.__gaps = []
    window.__gapTick = () => {
      const p = n.ents.getPosition(n.playerEntity)
      const e = g.aiEvan.position
      window.__gaps.push(Math.hypot(p[0] - e[0], p[2] - e[2]))
    }
    n.on('tick', window.__gapTick)
  })
  const gaps = (page) => page.evaluate(() => { window.noa.off('tick', window.__gapTick); return window.__gaps })

  test('a visitor standing in the only doorway: he waits a pace short, then goes once they move', async ({ page }) => {
    await arena(page, { px: 12.5, pz: 0.5, solids: wallWithDoors([0]) })
    await placeEvan(page, 4.5, 0.5)
    await watchGap(page)
    /* The visitor steps out of the doorway after 3 s of game time (not wall time, which a slow
     * runner stretches). Record where he was, when, and how many gap samples came before. */
    await page.evaluate(([y]) => {
      const n = window.noa
      let gameMs = 0
      const onTick = (dt) => {
        gameMs += dt
        if (gameMs < 3000) return
        n.off('tick', onTick)
        window.__atMove = [...window.game.aiEvan.position, gameMs, window.__gaps.length]
        n.ents.setPosition(n.playerEntity, [8.5, y + 0.1, -5.5])
      }
      n.on('tick', onTick)
    }, [AY])
    const { r, end, samples } = await motorGo(page, 20.5, 0.5)
    const g = await gaps(page)
    const atMove = await page.evaluate(() => window.__atMove)
    const gapsAtMove = atMove[4]
    expect(r.arrived, JSON.stringify(r)).toBe(true)
    expect(Math.hypot(end[0] - 20.5, end[2] - 0.5)).toBeLessThan(1.6)
    /* Never through them: always at least most of a pace away while they
     * stood there, and still on his side of the wall when they moved. */
    expect(gapsAtMove).toBeGreaterThan(60)
    expect(Math.min(...g.slice(0, gapsAtMove))).toBeGreaterThan(0.8)
    expect(atMove[0]).toBeLessThan(11.6)
    /* Waiting is standing still, not jittering: over the last second before
     * the visitor moved he barely moved. Picked by game time, not sample index. */
    const tMove = atMove[3]
    const before = samples.filter((s) => s[3] > tMove - 1000 && s[3] < tMove - 100)
    expect(before.length).toBeGreaterThan(10)
    const spread = Math.max(...before.map((s) => Math.hypot(s[0] - before[0][0], s[2] - before[0][2])))
    expect(spread).toBeLessThan(0.35)
  })

  test('a visitor in one doorway with another free: he reroutes through the free one', async ({ page }) => {
    await arena(page, { px: 12.5, pz: 0.5, solids: wallWithDoors([0, 6]) })
    await placeEvan(page, 4.5, 0.5)
    await watchGap(page)
    const { r, end, samples } = await motorGo(page, 20.5, 0.5)
    const g = await gaps(page)
    expect(r.arrived, JSON.stringify(r)).toBe(true)
    expect(Math.hypot(end[0] - 20.5, end[2] - 0.5)).toBeLessThan(1.6)
    expect(Math.min(...g)).toBeGreaterThan(0.8)
    /* Through the z = 6 doorway. */
    expect(Math.max(...samples.map((s) => s[2]))).toBeGreaterThan(5)
  })

  test('with the mind on: a visitor walking into him at a dead end does not shove him about', async ({ page }) => {
    /* A one-wide corridor along x at z = 0, closed at x = 10, open at x = 0.
     * The only free ground "away" from the visitor is past the end wall,
     * reachable only the long way round. */
    const solids = []
    for (let x = AX0; x <= AX1; x++) for (const z of [-1, 1]) for (let y = AY; y < AY + 3; y++) solids.push([x, y, z])
    for (let y = AY; y < AY + 3; y++) solids.push([10, y, 0])
    await arena(page, { px: 2.5, pz: 4.5, solids })
    await placeEvan(page, 9.5, 0.5)
    const out = await page.evaluate(async ([y]) => {
      const g = window.game
      const n = window.noa
      g.evanMind.usePlanner('local')
      g.evanMind.start()
      g.evanMind.setGoal({ goal: 'wait' })
      const go = g.evanMind.motor.go
      let calls = 0
      g.evanMind.motor.go = (...a) => { calls++; return go(...a) }
      const samples = []
      const t0 = performance.now()
      /* The visitor keeps walking into him from the open end. */
      for (let i = 0; i < 40; i++) {
        const e = g.aiEvan.position
        n.ents.setPosition(n.playerEntity, [Math.min(e[0] - 0.3, 9.2), y + 0.1, 0.5])
        await new Promise((r) => setTimeout(r, 100))
        samples.push([...g.aiEvan.position])
      }
      g.evanMind.motor.go = go
      return { calls, samples, ms: performance.now() - t0 }
    }, [AY])
    /* He stays in the pocket: not marched past the visitor and round the
     * walls, never in a wall. */
    for (const s of out.samples) {
      expect(Math.floor(s[2])).toBe(0)
      expect(s[0]).toBeGreaterThan(8)
      expect(s[0]).toBeLessThan(10)
    }
    /* Tries are throttled (one per 0.8 s of the mind's clock, performance.now), not one A* per
     * frame. The budget is 10 per 4 s as before, scaled to how long the 40 steps really took:
     * a slow runner fires each 100 ms timer late, and a longer wait rightly allows more tries. */
    expect(out.calls, `${out.calls} tries in ${Math.round(out.ms)} ms`)
      .toBeLessThanOrEqual(Math.max(10, Math.floor(out.ms / 400)))
  })

  test('with the mind on: he never stands inside the visitor, and steps aside when crowded', async ({ page }) => {
    await arena(page, { px: 12.5, pz: 0.5 })
    await placeEvan(page, 4.5, 0.5)
    await page.evaluate(() => {
      const g = window.game
      g.evanMind.usePlanner('local')
      g.evanMind.start()
      g.evanMind.setGoal({ goal: 'follow_loosely' })
    })
    const dists = await page.evaluate(async () => {
      const g = window.game
      const out = []
      for (let i = 0; i < 60; i++) {
        await new Promise((r) => setTimeout(r, 100))
        const p = window.noa.ents.getPosition(window.noa.playerEntity)
        const e = g.aiEvan.position
        out.push(Math.hypot(p[0] - e[0], p[2] - e[2]))
      }
      return out
    })
    expect(Math.min(...dists)).toBeGreaterThan(1.2)
    /* Now the visitor walks right into him. */
    await page.evaluate(() => {
      const e = window.game.aiEvan.position
      window.noa.ents.setPosition(window.noa.playerEntity, [e[0] + 0.3, e[1], e[2]])
    })
    await page.waitForFunction(() => {
      const p = window.noa.ents.getPosition(window.noa.playerEntity)
      const e = window.game.aiEvan.position
      return Math.hypot(p[0] - e[0], p[2] - e[2]) > 1.8
    }, null, { timeout: 8000 })
  })

  test('with the mind on: guide_to a POI walks there and waits for a visitor who keeps up', async ({ page }) => {
    await arena(page, { px: 2.5, pz: 2.5 })
    await placeEvan(page, 3.5, 0.5)
    await page.evaluate(([y]) => {
      const g = window.game
      g.registerPoiProvider({ list: () => [{ id: 'test_poi', label: 'Test Plaza', x: 23.5, y, z: 0.5, features: [] }] })
      g.evanMind.usePlanner('local')
      g.evanMind.start()
      g.evanMind.setGoal({ goal: 'guide_to', args: { poi: 'test_poi' } })
    }, [AY])
    /* The visitor tags along two blocks behind. */
    const result = await page.evaluate(async () => {
      const g = window.game
      const n = window.noa
      for (let i = 0; i < 200; i++) {
        await new Promise((r) => setTimeout(r, 100))
        const e = g.aiEvan.position
        const p = n.ents.getPosition(n.playerEntity)
        if (Math.hypot(p[0] - e[0], p[2] - e[2]) > 3) n.ents.setPosition(n.playerEntity, [e[0] - 2, e[1] + 0.1, e[2] + 1.5])
        if (g.evanMind.goal?.status !== 'running' || g.evanMind.goal?.goal !== 'guide_to') break
      }
      return { goal: g.evanMind.state.decisions.find((d) => d.goal === 'guide_to'), pos: [...g.aiEvan.position], history: g.evanMind.state.history }
    })
    expect(result.goal).toBeTruthy()
    expect(Math.hypot(result.pos[0] - 23.5, result.pos[2] - 0.5), JSON.stringify(result)).toBeLessThan(2.5)
  })

  test('with the mind on: goals switch on events -- chat about a place, a far teleport', async ({ page }) => {
    await arena(page, { px: 8.5, pz: 0.5 })
    await placeEvan(page, 4.5, 4.5)
    await page.evaluate(([y]) => {
      const g = window.game
      g.registerPoiProvider({ list: () => [{ id: 'test_poi', label: 'Test Plaza', x: 23.5, y, z: 0.5, features: [] }] })
      g.evanMind.usePlanner('local')
      g.evanMind.start()
      g.evanMind.setGoal({ goal: 'wander_near' })
      g.evanMind.heard('can you show me the test plaza?')
    }, [AY])
    await page.waitForFunction(() => window.game.evanMind.goal?.goal === 'guide_to', null, { timeout: 3000 })

    /* The visitor jumps to the other end of the arena: he comes too. */
    await page.evaluate(([y]) => window.noa.ents.setPosition(window.noa.playerEntity, [24.5, y + 0.1, -6.5]), [AY])
    await page.waitForFunction(() => window.game.evanMind.state.decisions.some((d) => d.goal === 'teleport_with_player')
      || window.game.evanMind.state.eventLog.some((e) => e.type === 'player_teleported'), null, { timeout: 3000 })
    const ev = await page.evaluate(() => window.game.evanMind.state.eventLog.map((e) => e.type))
    expect(ev).toContain('player_teleported')
    expect(ev).toContain('player_spoke')
  })
})
