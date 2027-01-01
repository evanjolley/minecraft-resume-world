import { test, expect } from './fixtures.js'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { BLINK_TICKS, heartFlashOn } from '../src/hud.js'

// Heart damage animation. Gui.renderPlayerStats flashes while (healthUpdateCounter - updateCounter) / 3 % 2 == 1 over a 20-tick counter: three 3-tick pulses, 150 to 900 ms.
// The flash shows the lagging health (catches up after 1000 ms quiet), so it lights the hearts you had before the hit.

// Same directory as helpers/shots.js without exporting its private shotPath.
const shotPath = (name) => path.join(
  path.dirname(fileURLToPath(import.meta.url)), 'screenshots', `${name}.png`)

const CONTAINER = '.sprite:not(.blink):not(.fill)'

// Sampled in the page: a round trip per sample would alias the 150 ms beat.
function sample(page, ms, damage = 0) {
  return page.evaluate(([ms, damage, CONTAINER]) => new Promise((resolve) => {
    const slots = [...document.querySelectorAll('#hearts .icon-slot')]
    const frames = []
    const t0 = performance.now()
    if (damage) window.game.survival.damage(damage)
    const step = () => {
      const t = performance.now() - t0
      frames.push({
        t,
        flash: slots[0].querySelector(CONTAINER).style.backgroundImage.includes('_blink'),
        pale: slots.filter(s => s.querySelector('.blink').style.opacity !== '0').length,
        live: slots.filter(s => s.querySelector('.fill').style.opacity !== '0').length,
        tops: slots.map(s => s.style.top).join(','),
      })
      if (t < ms) requestAnimationFrame(step)
      else resolve(frames)
    }
    requestAnimationFrame(step)
  }), [ms, damage, CONTAINER])
}

/**
 * Per render frame, read right after the HUD paints it (a beforeRender listener added after hud.js's),
 * with e = ms since the first frame after the hit, the frame on which the HUD starts its 20-tick counter.
 */
function sampleRendered(page, ms, damage) {
  return page.evaluate(([ms, damage, CONTAINER]) => new Promise((resolve) => {
    const slots = [...document.querySelectorAll('#hearts .icon-slot')]
    const frames = []
    let t0 = null
    const onFrame = () => {
      const now = performance.now()
      t0 ??= now
      frames.push({
        e: now - t0,
        flash: slots[0].querySelector(CONTAINER).style.backgroundImage.includes('_blink'),
        pale: slots.filter(s => s.querySelector('.blink').style.opacity !== '0').length,
      })
      if (now - t0 < ms) return
      window.noa.off('beforeRender', onFrame)
      resolve(frames)
    }
    window.game.survival.damage(damage)
    window.noa.on('beforeRender', onFrame)
  }), [ms, damage, CONTAINER])
}

// The HUD's tick is wall clock / 50 ms from boot, so k ticks after the hit frame is floor(e / 50) or one
// more. Windows where every such k agrees with heartFlashOn: lit at k 3..5, 9..11, 15..17; dark elsewhere.
const LIT_CORES = [[150, 250], [450, 550], [750, 850]]
const DARK_CORES = [[0, 100], [300, 400], [600, 700], [900, 1000], [1050, Infinity]]
const inAny = (e, cores) => cores.some(([a, b]) => e >= a && e < b)

test.describe('heart damage animation', () => {
  // Pulse shape is checked against the pure predicate; software GL at about 7 fps aliases a 150 ms square wave.
  test('the flash is three pulses over twenty ticks, then nothing', async () => {
    const lit = []
    for (let left = BLINK_TICKS; left >= 0; left--) lit.push(heartFlashOn(left) ? 1 : 0)

    expect(lit.join('')).toBe('000111000111000111000')

    expect(lit.reduce((a, b) => a + b, 0)).toBe(9)
    expect(lit.join('').split('0').filter(Boolean).length).toBe(3)

    for (let left = 0; left > -200; left--) expect(heartFlashOn(left)).toBe(false)
  })

  test('the flash reaches the hearts and clears itself', async ({ page }) => {
    // Judged in game time, not by when the first lit frame came: at software GL frame rates a frame
    // can skip the first pulses, and a flash is only wrong if a frame shows it off its tick.
    const rendered = await sampleRendered(page, 1700, 6)
    const inLit = rendered.filter(f => inAny(f.e, LIT_CORES))
    expect(inLit.length, 'a frame inside a pulse, or the check proves nothing').toBeGreaterThan(0)
    expect(inLit.filter(f => !f.flash).map(f => Math.round(f.e)), 'dark frames inside a pulse').toEqual([])
    const inDark = rendered.filter(f => inAny(f.e, DARK_CORES))
    expect(inDark.filter(f => f.flash).map(f => Math.round(f.e)), 'lit frames between pulses').toEqual([])

    // The counter runs out at 1000 ms.
    const late = rendered.filter(f => f.e > 1200)
    expect(late.length).toBeGreaterThan(0)
    expect(late.some(f => f.flash)).toBe(false)
    expect(late.some(f => f.pale > 0)).toBe(false)
  })

  test('the flash shows what you lost, not what you have left', async ({ page }) => {
    // Let the previous test's lag settle; the page is shared across the file.
    await page.waitForTimeout(1300)

    // Ten hearts become seven; the pale layer uses lagging health, so all ten light.
    const frames = await sample(page, 900, 6)
    const lit = frames.filter(f => f.flash)
    expect(lit.length).toBeGreaterThan(0)
    expect(Math.max(...lit.map(f => f.pale))).toBe(10)
    expect(Math.min(...lit.map(f => f.live))).toBe(7)

    const dark = frames.filter(f => !f.flash && f.t > 300)
    expect(dark.length).toBeGreaterThan(0)
    expect(Math.max(...dark.map(f => f.pale))).toBe(0)
  })

  test('the row trembles below two hearts, and stops when you heal', async ({ page }) => {
    const calm = await sample(page, 300)
    expect(new Set(calm.map(f => f.tops)).size).toBe(1)
    expect(calm[0].tops.split(',').every(t => t === '0px')).toBe(true)

    // Health 4 half-hearts triggers the tremble, vanilla's if (i <= 4).
    const frames = await sample(page, 1600, 16)
    const late = frames.filter(f => f.t > 300)
    const patterns = [...new Set(late.map(f => f.tops))]

    expect(patterns.length).toBeGreaterThan(2)
    // One GUI pixel down or nothing, at SCALE 2.
    expect(patterns.every(p => p.split(',').every(t => t === '0px' || t === '2px'))).toBe(true)
    expect(late.some(f => new Set(f.tops.split(',')).size > 1)).toBe(true)

    // The tremble lasts while nearly dead; healing ends it.
    await page.evaluate(() => window.game.survival.heal(20))
    const healed = await sample(page, 400)
    expect(new Set(healed.map(f => f.tops))).toEqual(new Set(['0px,0px,0px,0px,0px,0px,0px,0px,0px,0px']))
  })

  test('the animation leaves the HUD grid exactly where it found it', async ({ page }) => {
    // Measured, not a constant: hud.js's GUI-pixel table owns the resting geometry.
    const rest = () => page.evaluate(() => {
      const row = document.getElementById('hearts').getBoundingClientRect()
      return {
        row: [row.x, row.y, row.width, row.height],
        slots: [...document.querySelectorAll('#hearts .icon-slot')]
          .map(s => [s.style.top, s.getBoundingClientRect().y]),
      }
    })

    const before = await rest()
    await sample(page, 1400, 6)
    await page.evaluate(() => window.game.survival.heal(20))
    await sample(page, 300)
    expect(await rest()).toEqual(before)
  })

  test('frames across a hit, for eyes', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'screencast is a CDP call, Chromium only')
    // CDP screencast, not page.screenshot: a screenshot round trip (about 1.4 s) outlasts the flash.
    const cdp = await page.context().newCDPSession(page)
    const shots = []
    cdp.on('Page.screencastFrame', (f) => {
      shots.push(f.data)
      cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {})
    })

    await page.evaluate(() => window.game.survival.heal(20))
    await page.waitForTimeout(1300)
    await cdp.send('Page.startScreencast', { format: 'png', everyNthFrame: 1 })
    // Counted in delivered frames, not wall time: a software GL runner paints a few frames a second,
    // so the old 400 ms and 1800 ms windows could hold four frames between them.
    await expect.poll(() => shots.length).toBeGreaterThanOrEqual(2)
    const atHit = shots.length
    await page.evaluate(() => window.game.survival.damage(16))
    await page.waitForTimeout(1800)
    await expect.poll(() => shots.length - atHit).toBeGreaterThanOrEqual(6)
    await cdp.send('Page.stopScreencast')
    await cdp.detach()

    const { width, height } = page.viewportSize()
    await Promise.all(shots.slice(0, 24).map((data, i) => sharp(Buffer.from(data, 'base64'))
      .extract({ left: Math.round(width / 2 - 182), top: height - 82, width: 200, height: 26 })
      .resize({ width: 600, kernel: 'nearest' })
      .toFile(shotPath(`heart-anim-${String(i).padStart(2, '0')}`))))

    expect(shots.length).toBeGreaterThan(4)
  })
})
