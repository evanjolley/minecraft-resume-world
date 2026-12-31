import { test, expect } from './fixtures.js'
import { aim, teleport, waitTicks, settleOnGround, reloadWorld, SURFACE_Y } from './helpers/world.js'
import { HUB } from '../src/poi.js'
import { shot } from './helpers/shots.js'

// AI Evan: identity, NPC, nametags and the tool loop. The key assertion is that a rename arrives as a set_player_name tool_use block and the world moved because the tool ran.

// Evan stands at spawn + (2, -3) (main.js EVAN_XZ); this is a block west of him.
const NEAR_EVAN = [HUB.spawnX + 0.5 + 1, SURFACE_Y, HUB.spawnZ + 0.5 - 3]

/** Chat through the real UI path (T, type, Enter). */
async function chatSay(page, text) {
  const before = await lineCount(page)
  await page.keyboard.press('KeyT')
  await page.waitForFunction(() => window.game.chat.isOpen, null, { timeout: 5000 })
  await page.keyboard.type(text)
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => !window.game.chat.isOpen, null, { timeout: 5000 })
  // Wait for the reply, not ticks: he pauses before answering (LATENCY_MS in aiEvan.js).
  await page.waitForFunction(
    (n) => document.querySelectorAll('#chat-lines .chat-line').length > n + 1,
    before, { timeout: 15000 })
}

const lineCount = (page) => page.evaluate(
  () => document.querySelectorAll('#chat-lines .chat-line').length)

const chatLines = (page) => page.evaluate(() =>
  [...document.querySelectorAll('#chat-lines .chat-line')].map((el) => el.textContent))

const transcript = (page) => page.evaluate(() => window.game.aiEvan.session.transcript)

/** Reset identity: resetWorld leaves you inside his LEAVE_RADIUS, and the name persists in localStorage. */
async function resetIdentity(page) {
  await page.evaluate(() => {
    const { roster, aiEvan, LOCAL_ID } = window.game
    aiEvan._setTalking(false)
    roster.setName(LOCAL_ID, 'Guest')
    roster.forget()
  })
}

test.beforeEach(async ({ page }) => { await resetIdentity(page) })
test.afterEach(async ({ page }) => { await resetIdentity(page) })

test('a visitor arrives as Guest, and the name is a roster entry not a string',
  async ({ page }) => {
    const who = await page.evaluate(() => {
      const { roster, LOCAL_ID } = window.game
      const entry = roster.get(LOCAL_ID)
      return { name: entry.name, local: entry.local, display: roster.displayNameOf(LOCAL_ID) }
    })
    expect(who).toEqual({ name: 'Guest', local: true, display: 'Guest' })
  })

test('Evan stands under a plain nameplate and talks with an [Admin] tag',
  async ({ page }) => {
    // An earlier spec may have just released him 2.5 blocks up; wait until he lands.
    await page.waitForFunction(() => window.game.aiEvan.grounded, null, { timeout: 10_000 })
      .catch(() => {})
    const evan = await page.evaluate(async () => {
      const { BLOCK_BY_ID } = await window.__src('blocks.js')
      const { roster, aiEvan, EVAN_ID, EVAN_POS } = window.game
      return {
        display: roster.displayNameOf(EVAN_ID),
        rank: roster.get(EVAN_ID).prefix.text,
        kind: roster.get(EVAN_ID).kind,
        tag: aiEvan.nametag.text,
        pos: EVAN_POS,
        // Vanilla draws the tag twice (nametag.js).
        meshes: aiEvan.nametag.meshes.length,
        // Read from the generator so it does not need his chunk resident.
        solidBelow: window.game.voxelAt(
          Math.floor(EVAN_POS[0]), EVAN_POS[1] - 1, Math.floor(EVAN_POS[2])) !== 0,
        airAtFeet: window.game.voxelAt(
          Math.floor(EVAN_POS[0]), EVAN_POS[1], Math.floor(EVAN_POS[2])) === 0,
        standingOn: BLOCK_BY_ID.get(window.game.voxelAt(
          Math.floor(EVAN_POS[0]), EVAN_POS[1] - 1, Math.floor(EVAN_POS[2])))?.key ?? 'air',
        atFeet: BLOCK_BY_ID.get(window.game.voxelAt(
          Math.floor(EVAN_POS[0]), EVAN_POS[1], Math.floor(EVAN_POS[2])))?.key ?? 'air',
        worldName: window.noa.worldName,
        dimension: (await window.__src('island.js')).currentDimension(),
        at: [...EVAN_POS].map((v) => +v.toFixed(3)),
        grounded: aiEvan.grounded,
      }
    })
    expect(evan.kind).toBe('npc')
    expect(evan.meshes).toBe(2)

    // He stands on the ground: solid below, air at his feet, and not on foliage.
    expect(evan.solidBelow, 'nothing under Evan -- he is hovering').toBe(true)
    expect(evan.airAtFeet, `Evan is standing inside a block: ${evan.atFeet} at ${evan.at
      } (world ${evan.worldName}, dimension ${evan.dimension}, grounded ${evan.grounded})`).toBe(true)
    expect(evan.standingOn, `Evan is standing on ${evan.standingOn}`)
      .not.toMatch(/_leaves$/)

    // The rank is chat formatting only; roster and nameplate answer `Evan`.
    expect(evan.tag).toBe('Evan')
    expect(evan.display).toBe('Evan')
    expect(evan.rank).toBe('[Admin] ')
  })

test('the rank is on the chat line, in the server format, and nowhere else',
  async ({ page }) => {
    await teleport(page, ...NEAR_EVAN)
    await settleOnGround(page)
    await waitTicks(page, 3)
    await chatSay(page, 'my name is Robin')

    const lines = await chatLines(page)

    // Three line forms: ranked `[Admin] <Evan> ...`, unranked `<Guest> ...`, and system lines with the bare name.
    expect(lines.some((l) => l.startsWith('[Admin] <Evan> '))).toBe(true)
    // Echoed before the rename, so still Guest's line.
    expect(lines.some((l) => l.startsWith('<Guest> my name is Robin'))).toBe(true)
    expect(lines.some((l) => l.startsWith('[Admin] <Guest>'))).toBe(false)

    const rankColor = await page.evaluate(() => {
      const line = [...document.querySelectorAll('#chat-lines .chat-line')]
        .find((el) => el.textContent.startsWith('[Admin] <Evan> '))
      return getComputedStyle(line.querySelector('span')).color
    })
    expect(rankColor).toBe('rgb(170, 0, 0)')

    await page.evaluate(() => window.game.chat
      .announceJoin(window.game.roster.displayNameOf(window.game.EVAN_ID)))
    const joined = (await chatLines(page)).at(-1)
    expect(joined).toBe('Evan joined the game')

    // The nameplate and roster carry the name alone.
    const names = await page.evaluate(() => {
      const { roster, aiEvan, EVAN_ID, LOCAL_ID } = window.game
      return {
        tag: aiEvan.nametag.text,
        evan: roster.displayNameOf(EVAN_ID),
        you: roster.displayNameOf(LOCAL_ID),
        rank: roster.get(EVAN_ID).prefix.text,
      }
    })
    expect(names.tag).toBe('Evan')
    expect(names.evan).toBe('Evan')
    expect(names.you).toBe('Robin')
    expect(names.rank).toBe('[Admin] ')

    // The rename path redraws the nameplate from a roster event; check it too.
    await page.evaluate(() => window.game.roster.setName(window.game.EVAN_ID, 'Ev'))
    expect(await page.evaluate(() => window.game.aiEvan.nametag.text)).toBe('Ev')
    expect(await page.evaluate(() => window.game.roster.displayNameOf(window.game.EVAN_ID)))
      .toBe('Ev')
    await page.evaluate(() => window.game.roster.setName(window.game.EVAN_ID, 'Evan'))
  })

test('the nameplate sits half a block over his head and faces the camera', async ({ page }) => {
  await teleport(page, ...NEAR_EVAN)
  await settleOnGround(page)
  await aim(page, { heading: Math.PI / 2, pitch: 0 })
  await waitTicks(page, 2)

  const tag = await page.evaluate(() => {
    const { aiEvan } = window.game
    const mesh = aiEvan.nametag.meshes[0]
    const cam = window.noa.rendering.getScene().activeCamera
    return {
      // Measured against the model's feet, not EVAN_POS, because noa rebases the scene origin. Tag sits at his bbHeight + 0.5 plus 0.1 to the plane centre.
      above: mesh.position.y - aiEvan.model.root.position.y,
      bbHeight: aiEvan.height,
      quat: mesh.rotationQuaternion.asArray(),
      camQuat: cam.absoluteRotation.asArray(),
      height: mesh.scaling.y,
    }
  })
  expect(tag.above).toBeCloseTo(tag.bbHeight + 0.5 + 0.1, 5)
  expect(tag.above).toBeGreaterThan(1.8 + 0.5 + 0.1)
  expect(tag.height).toBeCloseTo(0.25, 5)
  for (let i = 0; i < 4; i++) expect(tag.quat[i]).toBeCloseTo(tag.camQuat[i], 6)
})

test('your own nameplate is hidden in first person and shown in third',
  async ({ page }) => {
    const shown = () => page.evaluate(() =>
      window.game.perspective.nametag.meshes.map((m) => m.isEnabled()))

    expect(await page.evaluate(() => window.game.perspective.isFirstPerson)).toBe(true)
    expect(await shown()).toEqual([false, false])

    await page.keyboard.press('F5')
    await waitTicks(page, 2)
    expect(await page.evaluate(() => window.game.perspective.mode)).toBe('third-back')
    expect(await shown()).toEqual([true, true])
    expect(await page.evaluate(() => window.game.perspective.nametag.text)).toBe('Guest')

    await page.keyboard.press('F5')
    await page.keyboard.press('F5')
    await waitTicks(page, 2)
  })

test('walking up to Evan starts a conversation, and he asks for your name',
  async ({ page }) => {
    expect(await page.evaluate(() => window.game.aiEvan.talking)).toBe(false)

    await teleport(page, ...NEAR_EVAN)
    await settleOnGround(page)
    await waitTicks(page, 3)

    expect(await page.evaluate(() => window.game.aiEvan.talking)).toBe(true)
    const lines = await chatLines(page)
    const greeting = lines[lines.length - 1]
    expect(greeting.startsWith('[Admin] <Evan> ')).toBe(true)
    expect(greeting).toContain('What should I call you?')

    expect(await page.evaluate(() => window.game.inputLock.locked)).toBe(false)
  })

test('telling Evan your name renames you THROUGH A TOOL CALL', async ({ page }) => {
  await teleport(page, ...NEAR_EVAN)
  await settleOnGround(page)
  await waitTicks(page, 3)

  await chatSay(page, 'my name is Casey')

  // The model emitted a tool_use block and the tool layer ran it, read off the message array.
  const msgs = await transcript(page)
  const calls = msgs
    .filter((m) => m.role === 'assistant' && Array.isArray(m.content))
    .flatMap((m) => m.content)
    .filter((b) => b.type === 'tool_use')
  expect(calls.map((c) => c.name)).toEqual(['set_player_name'])
  expect(calls[0].input).toEqual({ name: 'Casey' })

  const results = msgs
    .filter((m) => m.role === 'user' && Array.isArray(m.content))
    .flatMap((m) => m.content)
    .filter((b) => b.type === 'tool_result')
  expect(results).toHaveLength(1)
  expect(results[0].is_error).toBe(false)
  expect(results[0].tool_use_id).toBe(calls[0].id)
  expect(JSON.parse(results[0].content)).toMatchObject({ ok: true, name: 'Casey' })

  const after = await page.evaluate(() => ({
    name: window.game.roster.get(window.game.LOCAL_ID).name,
    tag: window.game.perspective.nametag.text,
    stored: window.game.roster.stored(),
  }))
  expect(after).toEqual({ name: 'Casey', tag: 'Casey', stored: 'Casey' })

  await chatSay(page, 'what do you do')
  const lines = await chatLines(page)
  expect(lines.some((l) => l.startsWith('<Casey> what do you do'))).toBe(true)
  expect(lines.some((l) => l.includes('Casey! Good to meet you'))).toBe(true)
})

test('the name can come first, last, or on its own', async ({ page }) => {
  await teleport(page, ...NEAR_EVAN)
  await settleOnGround(page)
  await waitTicks(page, 3)

  // Name-first phrasing, driven through chat.
  await chatSay(page, 'Casey is my name')

  const msgs = await transcript(page)
  const calls = msgs.filter((m) => m.role === 'assistant' && Array.isArray(m.content))
    .flatMap((m) => m.content).filter((b) => b.type === 'tool_use')
  expect(calls.map((c) => c.name)).toEqual(['set_player_name'])
  expect(calls[0].input).toEqual({ name: 'Casey' })
  expect(await page.evaluate(() => window.game.roster.get(window.game.LOCAL_ID).name))
    .toBe('Casey')
})

test('a greeting is not a name -- he asks again and you stay Guest',
  async ({ page }) => {
    await teleport(page, ...NEAR_EVAN)
    await settleOnGround(page)
    await waitTicks(page, 3)

    await chatSay(page, 'hello')

    const msgs = await transcript(page)
    const calls = msgs.filter((m) => m.role === 'assistant' && Array.isArray(m.content))
      .flatMap((m) => m.content).filter((b) => b.type === 'tool_use')
    expect(calls).toHaveLength(0)
    expect(await page.evaluate(() => window.game.roster.get(window.game.LOCAL_ID).name))
      .toBe('Guest')
    const lines = await chatLines(page)
    expect(lines[lines.length - 1]).toContain('Didn\'t catch a name')
  })

test('the second tool reads world state rather than writing it', async ({ page }) => {
  await teleport(page, ...NEAR_EVAN)
  await settleOnGround(page)
  await waitTicks(page, 3)
  await chatSay(page, 'my name is Robin')
  await chatSay(page, 'where am I')

  const msgs = await transcript(page)
  const calls = msgs.filter((m) => m.role === 'assistant' && Array.isArray(m.content))
    .flatMap((m) => m.content).filter((b) => b.type === 'tool_use')
  expect(calls.map((c) => c.name)).toEqual(['set_player_name', 'get_player_state'])
  expect(calls[1].input).toEqual({})

  const state = JSON.parse(msgs.flatMap((m) => Array.isArray(m.content) ? m.content : [])
    .filter((b) => b.type === 'tool_result').at(-1).content)
  expect(state.yourName).toBe('Robin')
  expect(state.distanceToEvan).toBeCloseTo(1, 1)
  expect(state.position[0]).toBeCloseTo(NEAR_EVAN[0], 1)

  const lines = await chatLines(page)
  expect(lines[lines.length - 1]).toContain('blocks from me')
})

test('the tools are published in Anthropic\'s format', async ({ page }) => {
  const schemas = await page.evaluate(() => window.game.aiEvan.toolSchemas)
  // Exhaustive on purpose. New tools are appended; tests below index this list.
  expect(schemas.map((s) => s.name))
    .toEqual(['set_player_name', 'get_player_state', 'walk_to', 'take_to_place'])
  for (const schema of schemas) {
    expect(Object.keys(schema).sort()).toEqual(['description', 'input_schema', 'name'])
    expect(schema.input_schema.type).toBe('object')
    expect(typeof schema.description).toBe('string')
  }
  expect(schemas[0].input_schema.required).toEqual(['name'])
})

test('the name you gave him survives a reload', async ({ page }) => {
  await teleport(page, ...NEAR_EVAN)
  await settleOnGround(page)
  await waitTicks(page, 3)
  await chatSay(page, "I'm Jordan")
  expect(await page.evaluate(() => window.game.roster.stored())).toBe('Jordan')

  await reloadWorld(page)

  expect(await page.evaluate(() => window.game.roster.get(window.game.LOCAL_ID).name))
    .toBe('Jordan')
  expect(await page.evaluate(() => window.game.perspective.nametag.text)).toBe('Jordan')
})

test('he waits a beat before answering, the way a real backend will',
  async ({ page }) => {
    await teleport(page, ...NEAR_EVAN)
    await settleOnGround(page)
    await waitTicks(page, 3)

    const before = await lineCount(page)
    await page.keyboard.press('KeyT')
    await page.waitForFunction(() => window.game.chat.isOpen, null, { timeout: 5000 })
    await page.keyboard.type('my name is Sam')
    await page.keyboard.press('Enter')

    // Your own echo lands at once; it is the control.
    await page.waitForFunction(
      (n) => document.querySelectorAll('#chat-lines .chat-line').length > n,
      before, { timeout: 5000 })
    const sent = Date.now()

    await page.waitForTimeout(300)
    expect(await lineCount(page)).toBe(before + 1)

    await page.waitForFunction(
      (n) => document.querySelectorAll('#chat-lines .chat-line').length > n + 1,
      before, { timeout: 15000 })
    const waited = Date.now() - sent

    // Bounded both ways, loose against LATENCY_MS (900-2100) under software GL.
    expect(waited).toBeGreaterThan(500)
    expect(waited).toBeLessThan(8000)
  })

test('he admits there is no model rather than answering with coordinates',
  async ({ page }) => {
    await teleport(page, ...NEAR_EVAN)
    await settleOnGround(page)
    await waitTicks(page, 3)
    await chatSay(page, 'my name is Sam')

    // "where" in a career question must not trigger the position tool.
    await chatSay(page, 'where does Evan work')
    let lines = await chatLines(page)
    expect(lines[lines.length - 1]).not.toContain('blocks from me')
    expect(lines[lines.length - 1]).toContain('for a living')

    await chatSay(page, 'what is your favourite colour')
    lines = await chatLines(page)
    expect(lines.slice(-3).join(' ')).toContain('no model behind this Evan yet')

    const msgs = await transcript(page)
    const calls = msgs.filter((m) => m.role === 'assistant' && Array.isArray(m.content))
      .flatMap((m) => m.content).filter((b) => b.type === 'tool_use')
    expect(calls.map((c) => c.name)).toEqual(['set_player_name'])

    await chatSay(page, 'where am I')
    lines = await chatLines(page)
    expect(lines[lines.length - 1]).toContain('blocks from me')
  })

test('screenshots: Evan\'s nameplate, and your own in third person',
  async ({ page }) => {
    await teleport(page, 0.5, SURFACE_Y, 0.5)
    await settleOnGround(page)
    await aim(page, { heading: Math.PI / 2, pitch: 0 })
    await waitTicks(page, 4)
    await shot(page, 'npc-evan-nametag')

    await page.evaluate(() => window.game.roster.setName(window.game.LOCAL_ID, 'Casey'))
    await page.keyboard.press('F5')
    await waitTicks(page, 4)
    await shot(page, 'own-nametag-third-person')

    await page.keyboard.press('F5')
    await page.keyboard.press('F5')
    await waitTicks(page, 2)
  })
