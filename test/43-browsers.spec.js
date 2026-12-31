// Cross-engine checks, deliberately without browserName branches or skips. See docs/browsers.md.
import { test, expect } from './fixtures.js'

test.describe('the renderer, on whatever engine this is', () => {
  // Babylon injects getUniforms().fragment only on the non-UBO path; Safari uses UBOs and the terrain shader failed with 'uAnimRemap' undeclared.
  test('no terrain shader fails to compile', async ({ bootErrors }) => {
    const shader = bootErrors.filter(e => /SHADER ERROR|Unable to compile effect/i.test(e))
    expect(shader, shader.slice(0, 3).join('\n')).toHaveLength(0)
  })

  // 192 is MAX_PAGE_LAYERS in terrainAnimation.js; the spec floor is 256.
  test('WebGL2 is real and its array textures are deep enough', async ({ page }) => {
    const caps = await page.evaluate(() => {
      const gl = document.createElement('canvas').getContext('webgl2')
      if (!gl) return null
      return {
        layers: gl.getParameter(gl.MAX_ARRAY_TEXTURE_LAYERS),
        size: gl.getParameter(gl.MAX_TEXTURE_SIZE),
        babylon: window.noa.rendering.getScene().getEngine().webGLVersion,
      }
    })
    expect(caps).not.toBeNull()
    expect(caps.babylon).toBe(2)
    expect(caps.layers).toBeGreaterThanOrEqual(256)
    expect(caps.size).toBeGreaterThanOrEqual(4096)
  })

  test('the animated atlas layers actually loaded', async ({ page }) => {
    const layer = await page.evaluate(() => ({
      loaded: window.game.terrainAnim.framesLoaded('water_still'),
      water: window.game.terrainAnim.layerOf('water_still'),
    }))
    expect(layer.loaded).toBe(true)
    expect(layer.water).toBeGreaterThan(0)
  })
})

test.describe('the things only one browser has', () => {
  // performance.memory is Chrome-only; debugScreen.js omits Mem: where it is absent.
  test('F3 prints a Mem: line exactly where the browser has the API', async ({ page }) => {
    const seen = await page.evaluate(() => {
      const { left, right } = window.game.debug.lines()
      const text = [...left, ...right].join('\n')
      return { api: !!performance.memory, mem: /Mem:/.test(text), any: text.length > 0 }
    })
    expect(seen.any).toBe(true)
    expect(seen.mem).toBe(seen.api)
  })

  test('the es2022 build target is really available here', async ({ page }) => {
    const ok = await page.evaluate(() => ({
      hasOwn: typeof Object.hasOwn === 'function',
      at: typeof [].at === 'function',
      cause: new Error('x', { cause: 1 }).cause === 1,
      privateFields: (() => {
        class A { #x = 1; static s = 2; get v() { return this.#x } }
        return new A().v === 1 && A.s === 2
      })(),
    }))
    expect(ok).toEqual({ hasOwn: true, at: true, cause: true, privateFields: true })
  })

  // Computed values, not CSS.supports, since an unapplied vendor prefix still reports support.
  test('the pixel-art CSS survives on this engine', async ({ page }) => {
    const counts = await page.evaluate(() => {
      const all = [...document.querySelectorAll('*')]
      return {
        pixelated: all.filter(e => getComputedStyle(e).imageRendering === 'pixelated').length,
        appearance: all.filter(e => getComputedStyle(e).appearance === 'none').length,
      }
    })
    expect(counts.pixelated).toBeGreaterThan(100)
    expect(counts.appearance).toBeGreaterThan(100)
  })
})
