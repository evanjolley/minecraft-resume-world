import { test, expect } from './fixtures.js'
import { POIS } from '../src/poi.js'

/*
 * Every src/poi.js row agrees with the build it loads: the spawn point and
 * facing in the row (what travel uses) match the build's own meta.spawn, and
 * the plot size covers the build. Read in the page, because the builds
 * import sign text, which needs Babylon.
 */
for (const poi of POIS) {
  test(`${poi.id}: row matches its build`, async ({ page }) => {
    const mod = await page.evaluate(async (id) => {
      const m = await window.__src(`builds/poi/${id}.js`)
      return { build: typeof m.build, meta: m.meta, SIZE: m.SIZE ?? null }
    }, poi.id)
    expect(mod.build, 'exports build(s)').toBe('function')
    const sp = mod.meta?.spawn
    expect(sp, 'meta.spawn').toBeTruthy()
    expect(Math.floor(sp.x)).toBe(poi.spawn.x)
    expect(Math.floor(sp.z)).toBe(poi.spawn.z)
    const deg = ((sp.heading * 180 / Math.PI) % 360 + 360) % 360
    expect(Math.abs(deg - ((poi.spawn.facing % 360) + 360) % 360), 'facing').toBeLessThan(1)
    const size = mod.SIZE ?? { w: mod.meta.size.x, d: mod.meta.size.z }
    expect(poi.size.w).toBeGreaterThanOrEqual(size.w)
    expect(poi.size.d).toBeGreaterThanOrEqual(size.d)
  })
}
