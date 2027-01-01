import { test, expect } from './fixtures.js'
import { typeCommand, arrivedAt } from './helpers/play.js'

/*
 * A SIGN'S TEXT LIVES AS LONG AS ITS CHUNK (src/signText.js). Leaving a world
 * takes its sign text meshes out of the scene, and coming back draws each
 * one again as its chunk arrives. Before, a POI's text meshes stayed after
 * the visit and the hub's stayed through every trip.
 *
 * The trip only holds the fade for the ground near the player (travel.js
 * holdUntilBuilt), so far hub chunks may still be loading when it ends. The
 * check at arrival is that no loaded sign is blank; the full set is checked
 * as the rest of the hub streams in.
 */

/* The sign text meshes in the scene, with the world x each one is at. */
const signMeshes = (page) => page.evaluate(() => {
  const o = window.noa.worldOriginOffset
  return window.noa.rendering.getScene().meshes
    .filter(m => /^sign-text/.test(m.name))
    .map(m => ({ name: m.name, x: Math.round(m.position.x + o[0]), enabled: m.isEnabled() }))
})

test('sign text follows its chunk out of and back into the scene', async ({ page }) => {
  test.setTimeout(60_000)
  const hub = await signMeshes(page)
  expect(hub.length, 'the hub signs have text').toBeGreaterThan(0)

  await typeCommand(page, '/tp harvard')
  await arrivedAt(page, 'harvard')
  const away = await signMeshes(page)
  const hubNames = new Set(hub.map(m => m.name))
  expect(away.filter(m => hubNames.has(m.name)), 'hub sign text left behind in harvard').toEqual([])

  await typeCommand(page, '/hub')
  await arrivedAt(page, 'hub')
  /* As the trip ends, every hub sign whose block is already back has its text. */
  const blank = await page.evaluate((names) => {
    const drawn = new Set(window.noa.rendering.getScene().meshes.map(m => m.name))
    return names.filter(n => {
      const [x, y, z] = n.slice('sign-text-'.length).split(',').map(Number)
      return window.noa.getBlock(x, y, z) !== 0 && !drawn.has(n)
    })
  }, [...hubNames])
  expect(blank, 'hub signs back without their text').toEqual([])

  /* Once the hub has loaded, every hub sign is drawn again and nothing of harvard's stays. */
  const hubSorted = [...hubNames].sort()
  const names = async () => {
    const meshes = await signMeshes(page)
    return meshes.map(m => m.name).sort()
  }
  await expect.poll(names, { timeout: 10_000 }).toEqual(hubSorted)
  const back = await signMeshes(page)
  expect(back.every(m => m.enabled)).toBe(true)
})
