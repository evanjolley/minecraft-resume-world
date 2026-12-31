import { test, expect } from './fixtures.js'
import { OP_PASSPHRASE, waitTicks, waitForChunksIdle } from './helpers/world.js'
import {
  installPlayWatch, readInvariants, typeCommand, arrivedAt, tripDone, clickSign,
  emulateHidden, restoreVisibility, pageNow,
} from './helpers/play.js'
import { POIS } from '../src/poi.js'

/*
 * NOTHING A SESSION DOES IS LEFT BEHIND.
 *
 * Order-dependent bugs are state one action leaves for the next: a listener
 * added on every trip, an interval never cleared, a fade left at 0.5, a body
 * left with no gravity. A representative session runs twice here, from the
 * hub, and the page's global state is read after each pass. The first pass
 * may build caches (each POI world is built once and kept, by design); the
 * second pass must add NOTHING, and both must end where they started on the
 * things that have no business changing at all.
 *
 * Listeners and intervals are counted by wrapping addEventListener and
 * setInterval for the length of the test: counts of what was added and not
 * removed, not of everything ever registered.
 */

function installCounters(page) {
  return page.evaluate(() => {
    if (window.__leak) return
    const c = window.__leak = { listeners: new Map(), intervals: new Set() }
    const key = (t, type) => `${t === window ? 'window' : t === document ? 'document' : t?.id ? `#${t.id}` : t?.constructor?.name}:${type}`
    const add = EventTarget.prototype.addEventListener
    const rem = EventTarget.prototype.removeEventListener
    c.restore = () => {
      EventTarget.prototype.addEventListener = add
      EventTarget.prototype.removeEventListener = rem
      window.setInterval = c.si; window.clearInterval = c.ci
    }
    /* Counted per (target, type, fn): adding the same function twice is one
     * listener, which is what the DOM does. Only window and document and
     * elements with an id: per-frame Babylon and audio objects come and go
     * with their owners and are not leaks. */
    const live = new Map()
    EventTarget.prototype.addEventListener = function (type, fn, opts) {
      if (this === window || this === document || this?.id) {
        const k = key(this, type)
        let set = live.get(k); if (!set) live.set(k, set = new Set())
        set.add(fn)
      }
      return add.call(this, type, fn, opts)
    }
    EventTarget.prototype.removeEventListener = function (type, fn, opts) {
      live.get(key(this, type))?.delete(fn)
      return rem.call(this, type, fn, opts)
    }
    c.live = live
    c.si = window.setInterval; c.ci = window.clearInterval
    window.setInterval = (...a) => { const id = c.si.call(window, ...a); c.intervals.add(id); return id }
    window.clearInterval = (id) => { c.intervals.delete(id); return c.ci.call(window, id) }
  })
}

/* Everything global that a session could leave behind, as plain data. */
const snapshot = (page) => page.evaluate(() => {
  const { noa, game } = window
  const scene = noa.rendering.getScene()
  const body = noa.ents.getPhysics(noa.playerEntity).body
  const fade = document.getElementById('travel-fade')
  /* noa's per-block-type base meshes for custom block shapes (slabs, walls,
   * trapdoors): built the first time a chunk holds that type, kept for
   * reuse, drawn only through thin instances (src/blocks.js LAZY_MESH). One
   * per type, so bounded by the palette; listed apart from the live meshes,
   * and an idle one is not counted as a live mesh. */
  const template = (m) => !!m.metadata?.noa_object_base_mesh
  const idleTemplate = (m) => template(m) && !m.thinInstanceCount
  const listeners = {}
  for (const [k, set] of window.__leak.live) if (set.size) listeners[k] = set.size
  return {
    world: game.dimensions.active,
    entities: noa.ents.getStatesList('position').length,
    noaTick: noa.listenerCount?.('tick') ?? noa._events?.tick?.length,
    noaBeforeRender: noa.listenerCount?.('beforeRender'),
    sceneBefore: scene.onBeforeRenderObservable.observers.length,
    sceneAfter: scene.onAfterRenderObservable.observers.length,
    /* Sign text included: it lives exactly as long as its chunk
     * (src/signText.js), so it is the same after every pass (test/179). */
    nonChunkMeshes: scene.meshes.filter(m => !/^chunk_/.test(m.name) && m.isEnabled() && !idleTemplate(m))
      .reduce((o, m) => { const k = m.name.replace(/[\d_.:-]+$/, ''); o[k] = (o[k] ?? 0) + 1; return o }, {}),
    templates: scene.meshes.filter(template).map(m => m.name).sort(),
    /* Far landmarks (src/vista.ts): only while in a POI that has them. */
    vista: scene.meshes.filter(m => m.name.startsWith('vista')).length
      + scene.materials.filter(m => m.name.startsWith('vista')).length,
    listeners,
    intervals: window.__leak.intervals.size,
    fade: fade ? getComputedStyle(fade).opacity : '0',
    busy: game.travel.busy,
    paused: !!noa._paused,
    locked: game.inputLock.locked,
    screens: game.inputLock.anyScreenOpen(),
    gravity: body.gravityMultiplier,
    flying: !!game.flight.flying,
    mode: game.authority.gamemode,
    firstPerson: game.perspective.isFirstPerson,
    fov: +noa.rendering.camera.fov.toFixed(4),
    zoom: +noa.camera.currentZoom.toFixed(2),
    hidden: document.hidden,
    mobs: game.mobs?.list?.length ?? null,
    drops: game.drops.list.length,
    talking: game.aiEvan.session?.talking ?? null,
  }
})

/* The session: every kind of trip, a flight, every screen, a death. */
async function session(page) {
  /* Each POI's chunks finish loading before the next trip. Arriving is not
   * loaded: under webkit's timing pass one could leave a POI before the
   * chunks holding some block types were set, and pass two, finding them,
   * built those types' base meshes. Waiting makes both passes see the same
   * blocks, so pass two building any new template is a real leak. */
  for (const p of POIS) {
    await typeCommand(page, `/tp ${p.id}`)
    await arrivedAt(page, p.id)
    await waitForChunksIdle(page, 30_000).catch(() => {})
  }
  await typeCommand(page, '/hub'); await arrivedAt(page, 'hub')
  await clickSign(page, 'bilibili'); await arrivedAt(page, 'bilibili')
  await typeCommand(page, '/hub'); await arrivedAt(page, 'hub')

  const mode = await page.evaluate(() => window.game.authority.gamemode)
  await page.evaluate(() => window.game.authority.requestGamemode('creative'))
  for (const k of ['Space', 'Space']) { await page.keyboard.down(k); await page.waitForTimeout(60); await page.keyboard.up(k); await page.waitForTimeout(40) }
  await page.keyboard.down('Space'); await page.waitForTimeout(600); await page.keyboard.up('Space')
  for (const k of ['Space', 'Space']) { await page.keyboard.down(k); await page.waitForTimeout(60); await page.keyboard.up(k); await page.waitForTimeout(40) }
  await page.waitForFunction(() => !window.game.flight.flying
    && window.noa.ents.getPhysics(window.noa.playerEntity).body.atRestY() < 0, null, { timeout: 15_000 })
  await page.evaluate((m) => window.game.authority.requestGamemode(m), mode)

  await page.keyboard.press('KeyE'); await waitTicks(page, 3); await page.keyboard.press('KeyE')
  await page.evaluate(() => window.game.menu.open()); await waitTicks(page, 3); await page.keyboard.press('Escape')
  await typeCommand(page, '/tp')
  await typeCommand(page, '/gamemo', { submit: false }); await page.keyboard.press('Tab'); await page.keyboard.press('Escape')
  for (let i = 0; i < 3; i++) { await page.keyboard.press('F5'); await waitTicks(page, 2) }

  await typeCommand(page, '/tp harvard')
  await emulateHidden(page, true); await page.waitForTimeout(500); await restoreVisibility(page)
  await arrivedAt(page, 'harvard')
  await page.setViewportSize({ width: 900, height: 600 }); await page.waitForTimeout(100)
  await page.setViewportSize({ width: 1280, height: 720 })

  await page.evaluate(() => {
    window.game.survival.clearFallTracking()
    window.noa.ents.setPosition(window.noa.playerEntity, [0.5, -90, 0.5])
  })
  await page.waitForFunction(() => window.game.survival.dead, null, { timeout: 10_000 })
  await page.locator('#respawn-btn').click()
  await page.waitForFunction(() => !window.game.survival.dead, null, { timeout: 5000 })
  if (await page.evaluate(() => window.game.travel.currentPlace()) !== 'hub') {
    await typeCommand(page, '/hub'); await arrivedAt(page, 'hub')
  }
  await tripDone(page)
  await waitForChunksIdle(page, 30_000).catch(() => {})
  /* Particles, the fade's transition and the whoosh all end within a second.
   * menu.js's pointer lock retry (requestLockPersistently, started when chat
   * closes on the last command) is the longest: 15 tries 150 ms apart, then
   * it clears itself, since headless never takes the lock. With a short
   * trip it was still alive at 1.5 s, so whether the snapshot counted it
   * came down to how fast the hub settled. */
  await page.waitForTimeout(2500)
  /* A landing's puff or a block's burst can still be in the air at 2.5 s
   * under load (chromium once read an extra `particles-stone_bricks`). Those
   * are transient, not state: src/particles.js keeps one pooled mesh per
   * texture and disables it the frame its last particle dies, and disabled
   * meshes are not counted. So wait for the last particle, and a system
   * that never empties still fails below as an extra mesh. */
  await page.waitForFunction(() => window.game.particles.live === 0, null, { timeout: 10_000 }).catch(() => {})
}

test.describe('a session leaves no state behind', () => {
  test.beforeEach(async ({ page }) => {
    await page.route('**/api/**', (r) => r.fulfill({ status: 503, body: '{}' }))
    await installPlayWatch(page)
    await page.evaluate((pass) => window.game.authority.requestOp(pass), OP_PASSPHRASE)
  })
  test.afterEach(async ({ page }) => {
    await restoreVisibility(page).catch(() => {})
    await page.setViewportSize({ width: 1280, height: 720 })
    await page.evaluate(() => { window.__leak?.restore(); window.__leak = null })
    await page.unroute('**/api/**')
  })

  test('the same session twice: the second pass adds nothing', async ({ page, errors }) => {
    test.setTimeout(240_000)
    const mark = errors.mark()
    const since = await pageNow(page)
    await installCounters(page)
    /* The camera eases between perspectives; a spec before this one may
     * have just pressed F5 back to first person. Start from rest. */
    await page.waitForFunction(() => Math.abs(window.noa.camera.currentZoom - window.noa.camera.zoomDistance) < 0.001,
      null, { timeout: 5000 })
    /* The FOV eases too (sprint, flight). A spec before this one can leave it
     * mid ease, which webkit showed as a start FOV of 1.2984 against 1.2217. */
    await expect.poll(async () => {
      const a = await page.evaluate(() => window.noa.rendering.camera.fov)
      await page.waitForTimeout(250)
      return Math.abs(a - await page.evaluate(() => window.noa.rendering.camera.fov))
    }, { timeout: 10_000 }).toBeLessThan(1e-4)
    const start = await snapshot(page)

    await session(page)
    const first = await snapshot(page)
    await session(page)
    const second = await snapshot(page)

    /* Pass two leaks nothing pass one did not already create, templates
     * included: with every POI loaded in both passes, a second pass that
     * builds one more is a cache that grows, not a warm one. */
    expect(second, `second pass grew state\nfirst  ${JSON.stringify(first)}\nsecond ${JSON.stringify(second)}`).toEqual(first)

    /* And these were never allowed to change at all. */
    expect(first.vista, 'vista meshes left at the hub').toBe(0)
    const fixed = ({ world, fade, busy, paused, locked, screens, gravity, flying, mode, firstPerson, fov, zoom, hidden, entities, drops }) =>
      ({ world, fade, busy, paused, locked, screens, gravity, flying, mode, firstPerson, fov, zoom, hidden, entities, drops })
    expect(fixed(first), `state changed from the start\nstart ${JSON.stringify(start)}\nend   ${JSON.stringify(first)}`).toEqual(fixed(start))

    const inv = await readInvariants(page, { since })
    expect(inv.bad, JSON.stringify(inv)).toEqual([])
    expect(inv.repairs, 'the render watchdog had to repair something').toEqual([])
    expect(errors.since(mark)).toEqual([])
  })
})
