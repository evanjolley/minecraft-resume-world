// Transient speed: ramp up and coast down (ice, creative flight). Counted in ticks, never wall clock (see measureSpeed).

import { PAD_X0, PAD_Y, PAD_Z } from './world.js'

/** Re-surface a usePad pad; it is already loaded, so writes stick. */
export async function pave(page, blockId, length) {
  await page.evaluate(([x0, y, z, len, block]) => {
    for (let i = -2; i < len; i++) {
      for (let dz = -1; dz <= 1; dz++) window.noa.setBlock(block, x0 + i, y - 1, z + dz)
    }
  }, [PAD_X0, PAD_Y, PAD_Z, length, blockId])
}

/** Hold `keys` from rest. `t90` is the tick index reaching 90% of the run's own final speed. */
export async function rampUp(page, keys, ms = 3000) {
  for (const k of keys) await page.keyboard.down(k)
  try {
    return await page.evaluate((windowMs) => new Promise((resolve) => {
      const noa = window.noa
      const b = noa.ents.getPhysics(noa.playerEntity).body
      const want = Math.round((windowMs / 1000) * noa.tickRate)
      const speeds = []
      const fn = () => {
        speeds.push(Math.hypot(b.velocity[0], b.velocity[2]))
        if (speeds.length < want) return
        noa.off('tick', fn)
        const top = speeds[speeds.length - 1]
        resolve({ top, t90: speeds.findIndex(v => v >= top * 0.9), tickRate: noa.tickRate })
      }
      noa.on('tick', fn)
    }), ms)
  } finally {
    for (const k of keys) await page.keyboard.up(k)
  }
}

/**
 * Release and watch the player stop: `t10` ticks to a tenth of the start speed, `dist` travelled, `ticks` to 2%.
 * @param axis 'h' for the horizontal plane, 'v' for the vertical.
 */
export function coast(page, axis = 'h', maxTicks = 300) {
  return page.evaluate(([ax, cap]) => new Promise((resolve) => {
    const noa = window.noa
    const b = noa.ents.getPhysics(noa.playerEntity).body
    const pos = () => noa.ents.getPositionData(noa.playerEntity).position
    const speed = () => (ax === 'h'
      ? Math.hypot(b.velocity[0], b.velocity[2])
      : Math.abs(b.velocity[1]))

    const v0 = speed()
    const [x0, y0, z0] = pos()
    let ticks = 0
    let t10 = null
    const fn = () => {
      ticks++
      const v = speed()
      if (t10 === null && v <= v0 * 0.1) t10 = ticks
      if (v > v0 * 0.02 && ticks < cap) return
      noa.off('tick', fn)
      const [x1, y1, z1] = pos()
      resolve({
        v0,
        ticks,
        // null means it never got there inside the cap.
        t10,
        stopped: ticks < cap,
        dist: ax === 'h' ? Math.hypot(x1 - x0, z1 - z0) : Math.abs(y1 - y0),
        secs: ticks / noa.tickRate,
      })
    }
    noa.on('tick', fn)
  }), [axis, maxTicks])
}
