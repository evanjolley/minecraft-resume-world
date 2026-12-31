import { test, expect } from './fixtures.js'

/*
 * Flat jump reach against vanilla tick recurrence (travelInAir, 0.42 jump, 0.546 launch friction, 0.91 air, 0.0196 / 0.02548 accel, +0.2 sprint).
 * Reach is the position at the start of the landing tick (Entity.collide resolves Y first), measured from lift-off.
 * Vanilla reach0 / reach1: walk 1.294 / 0.846, walk run-up 1.849 / 1.309, sprint 2.623 / 1.886, sprint run-up 3.344 / 2.488.
 */
const VANILLA = {
  walk0: { reach0: 1.294, reach1: 0.846 },
  walkRun: { reach0: 1.849, reach1: 1.309 },
  sprint0: { reach0: 2.623, reach1: 1.886 },
  sprintRun: { reach0: 3.344, reach1: 2.488 },
}

test('flat jumps reach vanilla distances from a standstill and from a run-up', async ({ page, terrain }) => {
  const Y = 170
  await terrain.keep([-5, Y - 1, 18], [40, Y - 1, 20])
  const out = await page.evaluate(async (Y) => {
    const noa = window.noa, ent = noa.playerEntity
    const body = noa.ents.getPhysics(ent).body, S = noa.inputs.state
    for (let x = -5; x <= 40; x++) for (let z = 18; z <= 20; z++) noa.setBlock(5, x, Y - 1, z)
    const wait = (ms) => new Promise((r) => setTimeout(r, ms))
    const run = (sprint, runupMs) => new Promise(async (res) => {
      S.forward = S.sprint = S.jump = false
      for (let i = 0; i < 30; i++) {
        noa.ents.setPosition(ent, [-4.5, Y, 19.5]); body.velocity.fill(0); await wait(30)
      }
      await wait(200)
      noa.camera.heading = Math.PI / 2 // +x
      const t0 = performance.now()
      const rows = []
      let pressed = false, air = false
      const fn = () => {
        const p = noa.ents.getPositionData(ent).position
        const g = body.atRestY() < 0
        S.forward = true; S.sprint = sprint
        S.jump = !pressed && g && performance.now() - t0 >= runupMs
        if (S.jump) pressed = true
        if (pressed) rows.push([p[0], p[1] - Y, g])
        if (pressed && !g) air = true
        if (air && g) { noa.off('tick', fn); S.forward = S.sprint = S.jump = false; res(rows) }
      }
      noa.on('tick', fn)
    })
    const reach = (rows) => {
      const lift = rows.findIndex((r) => !r[2]) - 1
      const x0 = rows[lift][0]
      const at = (h) => {
        // descending crossing of height h, interpolated between noa steps
        for (let i = lift + 2; i < rows.length; i++) {
          const [xa, ya] = rows[i - 1]
          let [xb, yb, gb] = rows[i]
          // The landing step is clamped to the floor; continue the free arc
          // (last step's drop plus one step of gravity) to find the crossing.
          if (gb) yb = ya + (ya - rows[i - 2][1]) - 32 / (noa.tickRate ** 2)
          if (ya >= h && yb < h + 1e-9 && yb < ya) {
            const f = (ya - h) / (ya - yb)
            return xa + (xb - xa) * f - x0
          }
        }
        return NaN
      }
      return { reach0: at(0), reach1: at(1), apex: Math.max(...rows.map((r) => r[1])) }
    }
    return {
      walk0: reach(await run(false, 0)),
      sprint0: reach(await run(true, 0)),
      walkRun: reach(await run(false, 1500)),
      sprintRun: reach(await run(true, 1500)),
    }
  }, Y)
  console.log(JSON.stringify(out))
  for (const [k, v] of Object.entries(VANILLA)) {
    for (const m of ['reach0', 'reach1']) {
      const got = out[k][m]
      expect(Math.abs(got - v[m]) / v[m], `${k} ${m} ${got.toFixed(3)} vs vanilla ${v[m]}`)
        .toBeLessThan(0.02)
    }
    expect(out[k].apex).toBeGreaterThan(1.24)
  }
})
