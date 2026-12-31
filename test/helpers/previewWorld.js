// Test-only world holding chapters 4 to 6 at plot rectangles from previewLayout.js, registered as a dimension at runtime (src/ knows nothing of it).
// Node imports this file; the page imports previewStamp.js through vite. Plots use the archive origin (87 / 56), as the WORLDS row does.
import {
  PREVIEW_WORLD, PREVIEW_SIZE, PREVIEW_ORIGIN_X, PREVIEW_ORIGIN_Z, previewWorldXYZ,
} from './previewLayout.js'

export { previewWorldXYZ }

/**
 * Register the preview world inside the page and go there.
 *
 * @param page   a booted Playwright page
 * @param spawn  plot-local [id, x, z] to arrive at
 */
export async function enterPreview(page, spawn = ['climb', 8, 12]) {
  const [sx, , sz] = previewWorldXYZ(spawn[0], spawn[1], 0, spawn[2])
  const res = await page.evaluate(async ([name, size, ox, oz, sx, sz]) => {
    // Through previewStamp.js so they are the game own module instances.
    const preview = await import('/test/helpers/previewStamp.js')
    const { island, dimensions: dims } = preview
    island.WORLDS[name] = {
      size, originX: ox, originZ: oz, surfaceY: 136, drop: 2, spawnX: sx, spawnZ: sz,
    }
    if (!dims.DIMENSIONS[name]) {
      dims.DIMENSIONS[name] = {
        name, id: 'minecraft:overworld',
        generate: () => preview.previewPatch(),
        sky: null, fog: { density: 0 },
      }
    }
    if (window.game.dimensions.active === name) {
      const n = window.noa
      n.ents.setPosition(n.playerEntity, [sx + 0.5, 138, sz + 0.5])
      return { ok: true }
    }
    return window.game.dimensions.enter(name)
  }, [PREVIEW_WORLD, PREVIEW_SIZE, PREVIEW_ORIGIN_X, PREVIEW_ORIGIN_Z, sx, sz])
  if (!res.ok) throw new Error(`enterPreview: ${res.error}`)
  return res
}

// Runs fn(mod) in the page with previewStamp.js; only the JSON answer crosses back.
function inPage(page, fn, arg) {
  return page.evaluate(async ([src, arg]) => {
    const mod = await import('/test/helpers/previewStamp.js')
    // eslint-disable-next-line no-new-func
    return new Function('mod', 'arg', `return (${src})(mod, arg)`)(mod, arg)
  }, [fn.toString(), arg])
}
