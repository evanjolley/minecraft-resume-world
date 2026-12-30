import { readdirSync, readFileSync } from 'node:fs'
import { test, expect } from './fixtures.js'

/*
 * Specs must reach src modules through window.__src, never a bare
 * `import('/src/...')` in page.evaluate.
 *
 * Once a dev server has seen a file change, vite serves the game's copy as
 * `/src/blocks.js?t=<edit time>`, and a bare `/src/blocks.js` is a second
 * module instance with its own state. A spec that mutates that copy tests
 * nothing, and against a server that has run for a few hours of edits,
 * 133:68/102/174 and 137:345 failed exactly that way. window.__src
 * (src/main.js, dev only) loads through a glob rewritten in the same pass as
 * the game's own imports, so it is always the live instance.
 */

const DIR = new URL('.', import.meta.url)
const files = [
  ...readdirSync(DIR).filter(f => f.endsWith('.js')).map(f => new URL(f, DIR)),
  ...readdirSync(new URL('helpers/', DIR)).filter(f => f.endsWith('.js')).map(f => new URL(`helpers/${f}`, DIR)),
]

test('no spec imports /src/ by bare URL in the page', () => {
  const bare = /\bimport\(\s*['"`]\/src\//
  const hits = files.flatMap(url => readFileSync(url, 'utf8').split('\n')
    .map((line, i) => [url.pathname.split('/test/')[1], i + 1, line])
    .filter(([, , line]) => bare.test(line) && !/^\s*(\*|\/\/)/.test(line)))
    .map(([f, n, line]) => `${f}:${n}: ${line.trim()}`)
  expect(hits, 'use window.__src(path) instead').toEqual([])
})

test('window.__src returns the instances the game runs on', async ({ page }) => {
  const same = await page.evaluate(async () => ({
    renderOrder: (await window.__src('renderOrder.js')) === window.game.renderOrder,
    potions: (await window.__src('potions.js')) === window.game.potionData,
    frameStats: (await window.__src('frameStats.js')).frameStats === window.game.frameStats,
  }))
  expect(same).toEqual({ renderOrder: true, potions: true, frameStats: true })
  /* blocks.js has no namespace on window.game, so prove it through a mutation
   * the game can see: blockKey reads BLOCK_TYPES from the live module. */
  const seen = await page.evaluate(async () => {
    const live = await window.__src('blocks.js')
    window.game.ids.zzLiveProbe = 987654
    live.BLOCK_TYPES.push({ key: 'zzLiveProbe' })
    try { return window.game.blockKey(987654) } finally {
      live.BLOCK_TYPES.pop()
      delete window.game.ids.zzLiveProbe
    }
  })
  expect(seen).toBe('zzLiveProbe')
})

test('window.__src names a missing module plainly', async ({ page }) => {
  const msg = await page.evaluate(() => { try { window.__src('nope.js') } catch (e) { return e.message } })
  expect(msg).toContain('src/nope.js')
})
