import { readdirSync, readFileSync } from 'node:fs'
import { test, expect } from './fixtures.js'

// Specs reach src through window.__src: once vite has seen an edit, a bare /src/x.js import is a second module instance.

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
    frameStats: (await window.__src('frameStats.js')).frameStats === window.game.frameStats,
  }))
  expect(same).toEqual({ renderOrder: true, frameStats: true })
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
