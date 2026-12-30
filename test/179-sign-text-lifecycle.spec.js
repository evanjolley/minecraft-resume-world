import { test, expect } from './fixtures.js'
import { typeCommand, arrivedAt } from './helpers/play.js'

/*
 * A SIGN'S TEXT LIVES AS LONG AS ITS CHUNK (src/signText.js). Leaving a world
 * takes its sign text meshes out of the scene, and coming back draws them
 * again by the time the trip ends. Before, a POI's text meshes stayed after
 * the visit and the hub's stayed through every trip.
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
  const back = await signMeshes(page)
  /* Every hub sign is drawn again as the trip ends, and nothing of harvard's stays. */
  expect(back.map(m => m.name).sort()).toEqual([...hubNames].sort())
  expect(back.every(m => m.enabled)).toBe(true)
})
