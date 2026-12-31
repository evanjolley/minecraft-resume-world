#!/usr/bin/env node
/*
 * The hub gates' portal previews: one screenshot per POI from its arrival
 * view, written to paintings-src/hub_<id>.png. `npm run paintings` then
 * builds them into public/paintings/ like any other custom painting, and
 * src/builds/hub.js hangs each in its gate.
 *
 *   npm run build:deploy
 *   NO_GL_FLAGS=1 node scripts/hub-previews.mjs [id ...]
 *   npm run paintings -- --custom
 *
 * Rendered from dist/, the deploy build, on purpose: dist/ carries the free
 * texture set, so the committed pictures hold no Mojang art (a dev server
 * may be serving a local vanilla set). Noon, the HUD, the hand and the name
 * tags hidden, 1280 x 768 (5:3, the frame's 5 x 3 blocks).
 *
 * Re-run it whenever a place changes how it looks on arrival.
 */
import { chromium } from '@playwright/test'
import { existsSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { startDeployServer } from '../test/helpers/deployServer.js'
import { GL_FLAGS } from '../test/helpers/launch.js'
import { POIS } from '../src/poi.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const DIST = join(ROOT, 'dist')
const OUT = join(ROOT, 'paintings-src')
const PORT = Number(process.env.PREVIEW_PORT) || 5461
const SIZE = { width: 1280, height: 768 }

if (!process.env.NO_GL_FLAGS) throw new Error('run with NO_GL_FLAGS=1: previews are real-GPU renders')
if (!existsSync(join(DIST, 'index.html'))) throw new Error('no dist/: run `npm run build:deploy` first')
const only = process.argv.slice(2)
const rows = only.length ? POIS.filter(p => only.includes(p.id)) : POIS

const server = await startDeployServer(DIST, PORT)
const browser = await chromium.launch({ args: GL_FLAGS })
try {
  const ctx = await browser.newContext({ viewport: SIZE, deviceScaleFactor: 1, ignoreHTTPSErrors: true })
  const page = await ctx.newPage()
  await page.routeWebSocket(/^wss?:\/\//, () => {})
  await page.goto(`https://127.0.0.1:${PORT}/?brain=stub&typing=off&play`, { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => !!(window.noa && window.game?.travel), null, { timeout: 60_000 })
  /* Only the world: every DOM layer hidden, and the hand (rendering group 2)
   * and name tags (group 1) switched off after whatever enables them. */
  await page.addStyleTag({ content: '* { visibility: hidden !important } canvas { visibility: visible !important }' })
  await page.evaluate(() => {
    const scene = window.noa.rendering.getScene()
    window.noa.on('beforeRender', () => {
      for (const m of scene.meshes) if (m.renderingGroupId === 1 || m.renderingGroupId === 2) m.isVisible = false
    })
  })
  mkdirSync(OUT, { recursive: true })
  for (const poi of rows) {
    const res = await page.evaluate((id) => window.game.travel.teleportToPoi(id), poi.id)
    if (!res.ok) throw new Error(`${poi.id}: ${res.error}`)
    /* Noon, and tilted 12 degrees further up than the arrival: at the
     * size of a gate window the place matters and the road under you does not. */
    await page.evaluate(() => {
      window.game.sky.setTime(6000)
      window.noa.camera.pitch -= 12 * Math.PI / 180
    })
    /* Let the far chunks mesh and light settle. */
    await page.waitForTimeout(4000)
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))
    const file = join(OUT, `hub_${poi.id.replace(/-/g, '_')}.png`)
    await page.screenshot({ path: file })
    console.log(`  ${poi.id} -> ${file}`)
  }
} finally {
  await browser.close()
  server.close()
}
