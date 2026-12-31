/*
 * The hub-and-spoke world (docs/GOAL.md section 4): you spawn in the hub,
 * travel signs and /tp <poi> take you to each POI's own world, /hub brings
 * you back, and chat suggests POI ids the way vanilla suggests arguments.
 */
import { test, expect } from './fixtures.js'
import { SPAWN, waitTicks, waitFrames, leaveWorld } from './helpers/world.js'
import { POIS, poiGeometry, dimensionOf } from '../src/poi.js'

const place = (page) => page.evaluate(() => window.game.travel.currentPlace())
const pos = (page) => page.evaluate(() => [...window.noa.ents.getPositionData(window.noa.playerEntity).position])

async function chatCommand(page, line) {
  await page.evaluate(() => window.game.chat?.close?.())
  await page.keyboard.press('Slash')
  await page.keyboard.type(line.replace(/^\//, ''))
  await page.keyboard.press('Enter')
}

async function waitForPlace(page, want, timeout = 8000) {
  await expect.poll(() => place(page), { timeout }).toBe(want)
  /* The place changes when the world is entered; the trip (visited mark,
   * camera, fade) finishes only once the ground has meshed. */
  await page.waitForFunction(() => !window.game.travel.busy, null, { timeout })
  await waitTicks(page, 5)
}

test.describe('hub and spoke', () => {
  test.afterEach(async ({ page }) => { await leaveWorld(page) })

  test('a visitor spawns in the hub, facing the sign ring', async ({ page }) => {
    expect(await place(page)).toBe('hub')
    const p = await pos(page)
    expect(Math.abs(p[0] - SPAWN[0])).toBeLessThan(2)
    expect(Math.abs(p[2] - SPAWN[2])).toBeLessThan(2)
    /* Every POI has a travel sign in the hub, with its name on it. */
    const signs = await page.evaluate(() => window.game.travel.signs())
    expect(signs.map(s => s.id).sort()).toEqual(POIS.map(p => p.id).sort())
    for (const s of signs) {
      const text = await page.evaluate((at) => window.game.signs.signTextAt(...at)?.lines, s.at)
      expect(text.join(' ')).toContain(POIS.find(p => p.id === s.id).name)
    }
  })

  test('each travel sign has a window onto its own place, framed in its colour', async ({ page }) => {
    const out = await page.evaluate(async () => {
      const { BLOCK_BY_ID } = await window.__src('blocks.js')
      const { HUB_MARKS } = await window.__src('builds/hub.js')
      const { paintingAt } = await window.__src('paintingArt.js')
      const res = []
      for (const s of window.game.travel.signs()) {
        const [x, y, z] = s.at
        const mark = HUB_MARKS[s.id]
        /* Straight over the sign, 4..6 up, hung on the panel's face: the
         * picture's middle cell is the sign's or the one in front of it. */
        let pic = null
        for (const [dx, dz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) pic ??= paintingAt(x + dx, y + 5, z + dz)
        let frame = 0
        for (let dy = 3; dy <= 7; dy++) {
          for (let dx = -3; dx <= 3; dx++) {
            for (let dz = -3; dz <= 3; dz++) {
              if (BLOCK_BY_ID.get(window.noa.getBlock(x + dx, y + dy, z + dz))?.key === `${mark.colour}_concrete`) frame++
            }
          }
        }
        res.push({ id: s.id, pic: pic?.name ?? null, facing: pic?.facing, sign: BLOCK_BY_ID.get(window.noa.getBlock(x, y, z))?.key, frame })
      }
      return res
    })
    expect(out.length).toBe(POIS.length)
    for (const r of out) {
      expect(r.pic, r.id).toBe(`hub_${r.id.replace(/-/g, '_')}`)
      // the picture faces the plaza the way its sign does
      expect(r.sign, r.id).toBe(`oak_wall_sign_${r.facing}`)
      // the frame: 7 + 7 across, 3 + 3 up the sides
      expect(r.frame, r.id).toBe(20)
    }
  })

  test('right-clicking a travel sign teleports to its POI', async ({ page }) => {
    const signs = await page.evaluate(() => window.game.travel.signs())
    const target = signs.find(s => s.id === 'harvard')
    const used = await page.evaluate((at) => window.game.travel.useTravelSign(at), target.at)
    expect(used).toBe(true)
    await waitForPlace(page, 'harvard')
    const g = poiGeometry(POIS.find(p => p.id === 'harvard'))
    const p = await pos(page)
    expect(Math.abs(p[0] - (g.spawnX + 0.5))).toBeLessThan(2)
    expect(await page.evaluate(() => window.game.travel.visitedPois())).toContain('harvard')
  })

  test('hub signs carry no visited mark', async ({ page }) => {
    await chatCommand(page, '/tp harvard')
    await waitForPlace(page, 'harvard')
    await chatCommand(page, '/hub')
    await waitForPlace(page, 'hub')
    const seen = await page.evaluate(() => window.game.travel.visitedPois())
    const signs = await page.evaluate(() => window.game.travel.signs())
    for (const sg of signs) {
      const lines = await page.evaluate((at) => window.game.signs.signTextAt(...at)?.lines, sg.at)
      expect(lines[3], sg.id).toBe('')
    }
    expect(seen).toContain('harvard')
  })

  test('/tp <poi> and /hub', async ({ page }) => {
    await chatCommand(page, '/tp omaha')
    await waitForPlace(page, 'omaha')
    await chatCommand(page, '/hub')
    await waitForPlace(page, 'hub')
    await chatCommand(page, '/tp the-climb')
    await waitForPlace(page, 'the-climb')
    await chatCommand(page, '/spawn')
    await waitForPlace(page, 'hub')
  })

  test('/tp autocompletes POI ids, and Tab cycles them', async ({ page }) => {
    await page.keyboard.press('Slash')
    await page.keyboard.type('tp ')
    let list = await page.evaluate(() => window.game.chat.suggestions)
    expect(list).toEqual(expect.arrayContaining(POIS.map(p => p.id)))
    await expect(page.locator('#chat-suggest')).toBeVisible()
    await page.keyboard.type('pa')
    list = await page.evaluate(() => window.game.chat.suggestions)
    expect(list).toEqual(['patronus-sf'])
    await page.keyboard.press('Tab')
    expect(await page.inputValue('#chat-input')).toBe('/tp patronus-sf')
    await page.keyboard.press('Escape')
    /* Command names complete too. */
    await page.keyboard.press('Slash')
    await page.keyboard.type('h')
    list = await page.evaluate(() => window.game.chat.suggestions)
    expect(list).toEqual(expect.arrayContaining(['help', 'hub']))
    await page.keyboard.press('Tab')
    await page.keyboard.press('Tab')
    expect(['/help', '/hub']).toContain(await page.inputValue('#chat-input'))
    await page.keyboard.press('Escape')
  })

  test('/help lists the travel commands', async ({ page }) => {
    const cmds = await page.evaluate(() => window.game.chat.visibleCommands)
    for (const c of ['help', 'hub', 'spawn', 'tp', 'pois']) expect(cmds).toContain(c)
  })

  for (const poi of POIS) {
    test(`${poi.id} loads within budget and stands on real terrain`, async ({ page }) => {
      const t0 = Date.now()
      const res = await page.evaluate((id) => window.game.travel.teleportToPoi(id), poi.id)
      expect(res.ok, res.error).toBe(true)
      await waitFrames(page, 5)
      const ms = Date.now() - t0
      expect(ms, `${poi.id} took ${ms}ms`).toBeLessThan(4000)
      expect(await page.evaluate(() => window.game.dimensions.active)).toBe(dimensionOf(poi.id))
      /* No block key the build or terrain asked for is unknown. */
      expect(await page.evaluate(() => window.game.terrain.missing)).toEqual([])
    })
  }
})
