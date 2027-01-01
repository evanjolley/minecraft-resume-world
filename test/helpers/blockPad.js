import { waitTicks, teleport, useGamemode, doubleTapFly, ID } from './world.js'

/**
 * A flat stone pad high in the sky for the block-fidelity specs, with the player flying above it.
 * radius: half-width in blocks. clear: air layers above the stone. lift: spawn height above the stone.
 * untarget: put() also clears noa.targetedBlock, for specs that place where the player is looking.
 */
export function blockPad({ x, y, z, radius, clear, lift, untarget = false }) {
  async function pad(page) {
    await useGamemode(page, 'creative')
    await doubleTapFly(page)
    await teleport(page, x + 0.5, y + lift, z + 0.5)
    await page.waitForFunction(([px, py, pz]) => {
      const w = window.noa.world
      const CS = w._chunkSize
      const c = w._storage.getChunkByIndexes(Math.floor(px / CS), Math.floor(py / CS), Math.floor(pz / CS))
      return !!c && !c.isDisposed
    }, [x, y, z], { timeout: 20_000 })
    await page.evaluate(([cx, cz, py, r, h, stone, air]) => {
      for (let dx = -r; dx <= r; dx++) {
        for (let dz = -r; dz <= r; dz++) {
          window.noa.setBlock(stone, cx + dx, py, cz + dz)
          for (let dy = 1; dy <= h; dy++) window.noa.setBlock(air, cx + dx, py + dy, cz + dz)
        }
      }
    }, [x, z, y, radius, clear, ID.stone, ID.air])
    await waitTicks(page, 2)
  }
  /** put(page, id, x, y, z) */
  const put = (page, id, ...at) => page.evaluate(([i, [a, b, c], un]) => {
    if (un) window.noa.targetedBlock = null
    window.noa.setBlock(i, a, b, c)
  }, [id, at, untarget])
  return { pad, put }
}

/** The block key at a position, 'air' when empty. */
export const keyAt = (page, x, y, z) => page.evaluate(async ([a, b, c]) => {
  const { BLOCK_BY_ID } = await window.__src('blocks.js')
  return BLOCK_BY_ID.get(window.noa.getBlock(a, b, c))?.key ?? 'air'
}, [x, y, z])

/** Right-click a placed block (doors, levers, trapdoors and the rest of usePart3Block). */
export const useBlock = (page, x, y, z) => page.evaluate(async ([a, b, c]) => {
  const { usePart3Block } = await window.__src('blocks.js')
  return usePart3Block(window.noa, window.noa.getBlock(a, b, c), [a, b, c])
}, [x, y, z])

/** Collision boxes for a block id, or null. */
export const shapeBoxes = (page, id) => page.evaluate((i) => window.game.shapes.shapeBoxesFor(i) ?? null, id)
