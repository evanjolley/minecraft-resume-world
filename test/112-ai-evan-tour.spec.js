import { DatabaseSync } from 'node:sqlite'
import { test, expect } from './fixtures.js'
import { teleport, settleOnGround, SURFACE_Y, chatSay, chatLineCount } from './helpers/world.js'

import { findPath, waypoints, standable, createPlaceGuide } from '../src/tour.js'
import { TOUR_PLACES, PLACE_IDS } from '../src/evanToolDefs.js'
import { POIS } from '../src/poi.js'
import { handleEvan } from '../worker/agent/route.js'
import { MemoryStore, nodeSql } from '../worker/agent/memory.js'
import { mockUpstream } from '../worker/agent/mock.js'
import { HUB, POI_GROUND_Y, POI_MARGIN } from '../src/poi.js'
import { createPoiDirectory, registerPoiProvider } from '../src/evanMind/poi.js'
import { hubPoiProvider } from '../src/evanMind/hubPois.js'
import { TOUR_RULES } from '../worker/agent/tools.js'

// The tour: A* over voxels, the place table, and AI Evan leading a visitor to a place and feature, with the stub brain and then through the memory Worker route.

function grid(solids = [], { fluids = [] } = {}) {
  const S = new Set(solids)
  const F = new Set(fluids)
  return {
    solidAt: (x, y, z) => y <= 0 || S.has(`${x},${y},${z}`),
    fluidAt: (x, y, z) => F.has(`${x},${y},${z}`),
  }
}

const wall = (x, z0, z1, h = 2) => {
  const out = []
  for (let z = z0; z <= z1; z++) for (let y = 1; y <= h; y++) out.push(`${x},${y},${z}`)
  return out
}

test('a straight walk on open ground is a straight line', () => {
  const g = grid()
  const p = findPath({ from: [0.5, 1, 0.5], to: [10.5, 0.5], ...g, radius: 0.5 })
  expect(p.at(-1)).toEqual([10, 1, 0])
  expect(p).toHaveLength(10)
})

test('a wall is walked around, not through', () => {
  const g = grid(wall(5, -3, 3))
  const p = findPath({ from: [0.5, 1, 0.5], to: [10.5, 0.5], ...g, radius: 0.5 })
  expect(p).not.toBeNull()
  for (const [x, , z] of p) expect(x === 5 && Math.abs(z) <= 3).toBe(false)
})

test('one block is a step, two blocks is a wall', () => {
  const step = []
  for (let x = 5; x <= 12; x++) for (let z = -40; z <= 40; z++) step.push(`${x},1,${z}`)
  const p = findPath({ from: [0.5, 1, 0.5], to: [10.5, 0.5], ...grid(step), radius: 0.5 })
  expect(p.at(-1)).toEqual([10, 2, 0])

  const g = grid(wall(5, -40, 40, 2))
  const round = findPath({ from: [0.5, 1, 0.5], to: [10.5, 0.5], ...g, radius: 0.5 })
  expect(round.some(([, , z]) => Math.abs(z) > 40)).toBe(true)
  expect(round.every(([, y]) => y === 1)).toBe(true)
  /* And with no way round inside the search budget, there is no route at all. */
  expect(findPath({ from: [0.5, 1, 0.5], to: [10.5, 0.5], ...g, radius: 0.5, maxNodes: 500 })).toBeNull()
})

test('water is not a floor, and corners are not cut', () => {
  const fluids = []
  for (let x = 3; x <= 6; x++) for (let z = -1; z <= 1; z++) fluids.push(`${x},0,${z}`)
  const g = grid([], { fluids })
  expect(standable(4, 1, 0, g.solidAt, g.fluidAt)).toBe(false)
  const p = findPath({ from: [0.5, 1, 0.5], to: [9.5, 0.5], ...g, radius: 0.5 })
  for (const [x, , z] of p) expect(x >= 3 && x <= 6 && Math.abs(z) <= 1).toBe(false)

  const c = grid([...wall(1, 0, 0), ...wall(0, 1, 1)])
  const q = findPath({ from: [0.5, 1, 0.5], to: [1.5, 1.5], ...c, radius: 0.2 })
  expect(q === null || q.length > 1).toBe(true)
})

test('waypoints keep the turns and the height changes, and are never far apart', () => {
  const path = []
  for (let x = 1; x <= 20; x++) path.push([x, 1, 0])
  for (let z = 1; z <= 5; z++) path.push([20, 1, z])
  const w = waypoints(path, 8)
  expect(w.at(-1)).toEqual([20, 1, 5])
  expect(w).toContainEqual([20, 1, 0])
  for (let i = 1; i < w.length; i++) {
    expect(Math.hypot(w[i][0] - w[i - 1][0], w[i][2] - w[i - 1][2])).toBeLessThanOrEqual(8)
  }
})

test('the tour\'s places are the hub\'s POIs, in order, and the Worker prompt names them', () => {
  expect(TOUR_PLACES.map(({ id, name, label }) => ({ id, name, label })))
    .toEqual(POIS.map(({ id, name, label }) => ({ id, name, label })))
  expect(PLACE_IDS).toEqual(['hub', ...POIS.map((p) => p.id)])
  expect(new Set(TOUR_PLACES.map((p) => p.chapter)).size).toBe(TOUR_PLACES.length)
  for (const p of TOUR_PLACES) expect(TOUR_RULES).toContain(`${p.id} (${p.chapter})`)
  expect(TOUR_RULES).toContain('take_to_place')
  expect(TOUR_RULES).not.toMatch(/walk_to_plot|plot/)
})

function fakeWorld({ follows = true } = {}) {
  const g = grid()
  const state = { at: 'hub', visitor: [0.5, 1, 0.5], trips: [], joins: 0 }
  const places = {
    hub: { id: 'hub', label: 'the hub', x: 0.5, z: 0.5, features: [] },
    omaha: {
      id: 'omaha', label: 'Millard North', x: 1000.5, z: 0.5,
      features: [
        { id: 'front_door', label: 'the front door', x: 1012.5, z: 0.5 },
        { id: 'gym', label: 'the gym', x: 1000.5, z: 20.5 },
      ],
    },
  }
  const npc = { position: [0.5, 1, 2.5], walkTo: async ([x, z]) => { npc.position = [x, 1, z] } }
  let t = 0
  const pois = {
    list: () => Object.values(places),
    get: (id) => places[id] ?? null,
    poiAt: () => places[state.at],
    canTeleport: true,
    async teleportPlayer(id) { state.trips.push(id); state.at = id; state.visitor = [places[id].x, 1, places[id].z] },
  }
  const guide = createPlaceGuide({
    npc, pois, ...g,
    visitor: () => state.visitor,
    joinVisitor: () => { state.joins++; npc.position = [state.visitor[0] + 2, 1, state.visitor[2]] },
    /* A follower keeps up when he is near; nobody follows across a trip. */
    sleep: async (ms) => {
      t += ms
      const near = Math.hypot(npc.position[0] - state.visitor[0], npc.position[2] - state.visitor[2]) < 40
      if (follows && near) state.visitor = [...npc.position]
    },
    clock: () => t,
  })
  return { state, npc, guide }
}

test('a stop is a trip with the visitor, then a walk to the nearest feature', async () => {
  const { state, npc, guide } = fakeWorld()
  const r = await guide.leadTo('omaha')
  expect(state.trips).toEqual(['omaha'])
  expect(state.joins).toBe(1) // he came along
  expect(r).toMatchObject({
    arrived: true, place: 'omaha', label: 'Millard North', chapter: 'ch1', travelled: true,
    feature: 'front_door', walked: true, visitorWithYou: true, features: ['front_door', 'gym'],
  })
  /* Within the route's arrival radius (findPath's default 1.5). */
  expect(Math.hypot(npc.position[0] - 1012.5, npc.position[2] - 0.5)).toBeLessThanOrEqual(1.5)

  /* A second spot at the same place is a walk, not another trip. */
  const again = await guide.leadTo('omaha', 'gym')
  expect(state.trips).toEqual(['omaha'])
  expect(again).toMatchObject({ arrived: true, travelled: false, feature: 'gym' })

  await expect(guide.leadTo('omaha', 'roof')).rejects.toThrow(/no feature called roof; known: front_door, gym/)
  await expect(guide.leadTo('atlantis')).rejects.toThrow(/no place called atlantis/)
})

test('the guide waits for a visitor who falls behind, and gives up on one who leaves', async () => {
  const { guide } = fakeWorld({ follows: false })
  /* They travel with him, then stand still at the arrival point. */
  const r = await guide.leadTo('omaha', 'gym')
  expect(r).toMatchObject({ arrived: false, place: 'omaha', reason: 'the visitor stopped following', visitorWithYou: false })
})

test('a slow build import: the guide waits for the named places, not a fixed beat', async () => {
  const omaha = POIS.find((p) => p.id === 'omaha')
  const realLoad = omaha.load
  /* Slower than the old fixed 600 ms settle, so a guide that only slept would read the plot-bound placeholders. */
  omaha.load = async () => {
    await new Promise((r) => setTimeout(r, 1500))
    return realLoad()
  }
  try {
    const state = { at: 'hub', visitor: [0.5, POI_GROUND_Y, 0.5] }
    const spawn = [POI_MARGIN + 5.5, POI_GROUND_Y, POI_MARGIN + 5.5]
    const travel = {
      currentPlace: () => state.at,
      signs: () => [],
      teleportToPoi(id) { state.at = id; state.visitor = [...spawn]; return Promise.resolve({ ok: true }) },
    }
    const pois = createPoiDirectory({})
    registerPoiProvider(hubPoiProvider({ travel, spawnFor: () => spawn }))
    const npc = { position: [2.5, POI_GROUND_Y, 0.5], walkTo: ([x, z]) => {
      npc.position = [x, POI_GROUND_Y, z]
      state.visitor = [x + 1, POI_GROUND_Y, z]
      return Promise.resolve()
    } }
    const guide = createPlaceGuide({
      npc, pois,
      solidAt: (x, y) => y < POI_GROUND_Y,
      visitor: () => state.visitor,
      joinVisitor: () => { npc.position = [state.visitor[0] + 2, POI_GROUND_Y, state.visitor[2]] },
    })
    const r = await guide.leadTo('omaha', 'millard_north')
    expect(r).toMatchObject({ travelled: true, feature: 'millard_north' })
    expect(r.features).not.toContain('middle')
  } finally {
    omaha.load = realLoad
    registerPoiProvider(null)
  }
})

// Evan stands at hub spawn + (2, -3) (main.js EVAN_XZ).
const NEAR_EVAN = [HUB.spawnX + 0.5 + 1, SURFACE_Y, HUB.spawnZ + 0.5 - 3]

const waitForLine = (page, re, from, timeout) => page.waitForFunction(([src, n]) =>
  [...document.querySelectorAll('#chat-lines .chat-line')].slice(n).some((el) => new RegExp(src).test(el.textContent)),
[re.source, from], { timeout })

const lastLines = (page, n = 3) => page.evaluate((k) =>
  [...document.querySelectorAll('#chat-lines .chat-line')].slice(-k).map((el) => el.textContent), n)

// Follow only while near: across a trip they are in different worlds' coordinates.
const follow = (page) => page.evaluate(() => {
  window.__follow = setInterval(() => {
    const { noa, game } = window
    const [x, y, z] = game.EVAN_POS
    const [px, , pz] = noa.ents.getPosition(noa.playerEntity)
    if (Math.hypot(px - x, pz - z) > 40) return
    noa.ents.setPosition(noa.playerEntity, [x + 1.5, y + 0.2, z + 1.5])
  }, 300)
})
const stopFollowing = (page) => page.evaluate(() => clearInterval(window.__follow))

async function sendEvanHome(page) {
  await stopFollowing(page)
  await page.evaluate(() => window.game.travel.teleportToHub())
  await page.waitForFunction(() => window.game.dimensions.active === 'overworld', null, { timeout: 15_000 })
  await page.evaluate(() => {
    const g = window.game
    g.aiEvan._setTalking(false)
    g.aiEvan.relocate(g.EVAN_DROP)
    g.useBrain('stub')
    g.roster.setName(g.LOCAL_ID, 'Guest')
    g.roster.forget()
  })
}

async function meetEvan(page, name) {
  // Evan's talking flag outlives resetWorld (spawn is inside LEAVE_RADIUS), so reset him as sendEvanHome does.
  await page.evaluate(() => {
    const g = window.game
    g.aiEvan._setTalking(false)
    g.aiEvan.relocate(g.EVAN_DROP)
    g.roster.setName(g.LOCAL_ID, 'Guest')
    g.roster.forget()
  })
  await teleport(page, ...NEAR_EVAN)
  await settleOnGround(page)
  await page.waitForFunction(() => window.game.aiEvan.session && document.querySelector('#chat-lines')
    && [...document.querySelectorAll('#chat-lines .chat-line')].at(-1)?.textContent.includes('What should I call you'), null, { timeout: 10_000 })
  await chatSay(page, `my name is ${name}`)
  await page.waitForFunction((n) => window.game.roster.displayNameOf(window.game.LOCAL_ID) === n, name, { timeout: 15_000 })
  await page.waitForFunction(() => !window.game.aiEvan.session.busy, null, { timeout: 15_000 })
  // The memory route refuses lines inside LIMITS.minTurnGapMs.
  await page.waitForTimeout(1000)
}

const lastTrip = (page) => page.evaluate(() => {
  const t = window.game.aiEvan.session.transcript
  const ids = new Set(t.flatMap((m) => (Array.isArray(m.content) ? m.content : []))
    .filter((b) => b.type === 'tool_use' && b.name === 'take_to_place').map((b) => b.id))
  const res = t.flatMap((m) => (Array.isArray(m.content) ? m.content : []))
    .filter((b) => b.type === 'tool_result' && ids.has(b.tool_use_id)).at(-1)
  return res ? JSON.parse(res.content) : null
})

const whereAreWe = (page, place, feature) => page.evaluate(([id, f]) => {
  const { game, noa } = window
  const at = game.evanPois.get(id)?.features.find((x) => x.id === f)
  return { world: game.dimensions.active, evan: game.EVAN_POS, visitor: noa.ents.getPosition(noa.playerEntity), feature: at }
}, [place, feature])

test('with the offline brain, "tour" takes the visitor to the first place and walks them to a feature', async ({ page }) => {
  test.setTimeout(120_000)
  try {
    await meetEvan(page, 'Tess')
    await follow(page)
    const from = await chatLineCount(page)
    await chatSay(page, 'give me a tour')
    await waitForLine(page, /Here we are/, from, 90_000)
    const trip = await lastTrip(page)
    expect(trip).toMatchObject({ arrived: true, place: 'omaha', chapter: 'ch1', travelled: true, walked: true, visitorWithYou: true })
    expect(trip.features.length).toBeGreaterThan(0)
    const w = await whereAreWe(page, 'omaha', trip.feature)
    expect(w.world).toBe('poi:omaha')
    expect(Math.hypot(w.evan[0] - w.visitor[0], w.evan[2] - w.visitor[2])).toBeLessThan(9)
    expect(Math.hypot(w.evan[0] - w.feature.x, w.evan[2] - w.feature.z)).toBeLessThan(2.5)
    expect((await lastLines(page, 1))[0]).toContain('Omaha')
    const calls = await page.evaluate(() => window.game.aiEvan.session.transcript
      .flatMap((m) => (Array.isArray(m.content) ? m.content : []))
      .filter((b) => b.type === 'tool_use').map((b) => b.name))
    expect(calls).toContain('take_to_place')
  } finally {
    await sendEvanHome(page)
  }
})

test('end to end with memory: the server holds the conversation and records the tour', async ({ page }) => {
  test.setTimeout(120_000)
  const memory = new MemoryStore(nodeSql(new DatabaseSync(':memory:')))
  const bodies = []
  await page.route('**/api/evan', async (route) => {
    const req = route.request()
    bodies.push(JSON.parse(req.postData()))
    const res = await handleEvan(new Request('http://localhost:5173/api/evan', {
      method: 'POST', body: req.postData(), headers: { 'content-type': 'application/json' },
    }), {}, { memory, upstream: mockUpstream, chunks: [] })
    await route.fulfill({ status: res.status, contentType: res.headers.get('content-type') ?? 'application/json', body: await res.text() })
  })
  try {
    await page.evaluate(() => window.game.useBrain('evan'))
    await meetEvan(page, 'Remy')
    await follow(page)
    const from = await chatLineCount(page)
    await chatSay(page, 'give me a tour')
    await waitForLine(page, /Here we are/, from, 90_000)
    expect(await page.evaluate(() => window.game.dimensions.active)).toBe('poi:omaha')

    /* The browser sent one message at a time, never a history or a prompt. */
    for (const b of bodies) {
      expect(Object.keys(b).sort()).toEqual(expect.arrayContaining(['tools', 'visitorId']))
      expect(b.messages).toBeUndefined()
      expect(b.system).toBeUndefined()
      expect(b.tools.every((t) => typeof t === 'string')).toBe(true)
    }
    expect(new Set(bodies.map((b) => b.visitorId)).size).toBe(1)

    expect(memory.get('name')).toBe('Remy')
    expect(memory.getJson('chapters_seen', [])).toEqual(['ch1'])
    expect(memory.render(Date.now())).toMatch(/seen="ch1"/)
  } finally {
    await page.unroute('**/api/evan')
    await sendEvanHome(page)
  }
})
