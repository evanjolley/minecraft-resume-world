import { test, expect } from './fixtures.js'
import { teleport, settleOnGround, useGamemode, DROP_X, DROP_Z, SURFACE_Y } from './helpers/world.js'

/*
 * Movement rows of docs/fidelity/CHECKLIST.md that no older spec covered.
 */

/*
 * LivingEntity.travelInAir, per tick: y += v; v = (v - 0.08) * 0.98.
 * From rest that is 13.25 blocks after 20 ticks and 48.16 after 40, with
 * the speed approaching 3.92 b/tick (78.4 b/s). Free fall at g = 32 would be
 * 16 and 64.
 */
function vanillaFall(ticks) {
  let v = 0, y = 0
  for (let n = 0; n < ticks; n++) { y += v; v = (v - 0.08) * 0.98 }
  return { dist: -y, speed: -v * 20 }
}

test('a long fall follows vanilla gravity AND its 0.98 vertical drag', async ({ page }) => {
  await useGamemode(page, 'creative')   // no fall damage, no flight unless toggled
  await teleport(page, DROP_X, 260, DROP_Z)
  const samples = await page.evaluate(() => new Promise((resolve) => {
    const noa = window.noa
    const out = []
    // GAME time, summed from tick lengths: under software GL the wall clock
    // and the simulation clock drift apart.
    let t = 0
    const body = noa.ents.getPhysics(noa.playerEntity).body
    const y0 = noa.ents.getPosition(noa.playerEntity)[1]
    body.velocity[1] = 0
    const on = (dt) => {
      t += dt / 1000
      out.push([t, y0 - noa.ents.getPosition(noa.playerEntity)[1], -body.velocity[1]])
      if (t > 2.1) { noa.off('tick', on); resolve(out) }
    }
    noa.on('tick', on)
  }))
  const at = (secs) => samples.reduce((a, b) => (Math.abs(b[0] - secs) < Math.abs(a[0] - secs) ? b : a))
  const one = at(1), two = at(2)
  const v1 = vanillaFall(Math.round(one[0] * 20)), v2 = vanillaFall(Math.round(two[0] * 20))
  console.log('FALL', JSON.stringify({ one, v1, two, v2 }))
  /*
   * Speed is the tight check (6%). Distance gets 10% at one second because
   * vanilla moves BEFORE it accelerates -- the first tick of a fall covers 0
   * blocks -- so its distance lags a 30 Hz semi-implicit integrator by about
   * a tick of travel early on; by two seconds that lag is under 6%.
   */
  const rel = (a, b) => Math.abs(a - b) / b
  expect(rel(one[2], v1.speed), `1 s speed: ${one[2].toFixed(2)} vs ${v1.speed.toFixed(2)}`).toBeLessThan(0.06)
  expect(rel(two[2], v2.speed), `2 s speed: ${two[2].toFixed(2)} vs ${v2.speed.toFixed(2)}`).toBeLessThan(0.06)
  expect(rel(one[1], v1.dist), `1 s: ${one[1].toFixed(2)} vs ${v1.dist.toFixed(2)}`).toBeLessThan(0.10)
  expect(rel(two[1], v2.dist), `2 s: ${two[1].toFixed(2)} vs ${v2.dist.toFixed(2)}`).toBeLessThan(0.06)
  await teleport(page, DROP_X, SURFACE_Y, DROP_Z)
  await settleOnGround(page)
})

/*
 * Climbables and cobweb. Their movement (ladder 0.15 b/tick climb, cobweb
 * 0.25 x 0.05 x 0.25 stuck-in multiplier, scaffolding sneak descent) only
 * matters if the block can exist. None of them is in this world's block
 * table, so the fidelity row is "not reachable"; this test is what turns
 * that row back OPEN the day one is added without its movement.
 */
test('no climbable or cobweb block exists without its movement model', async ({ page }) => {
  const present = await page.evaluate(async () => {
    const { BLOCK_BY_ID } = await import('/src/blocks.js')
    const keys = [...BLOCK_BY_ID.values()].map((b) => b.key)
    return ['ladder', 'vine', 'cobweb', 'scaffolding', 'honey_block', 'twisting_vines', 'weeping_vines']
      .filter((k) => keys.includes(k))
  })
  expect(present, 'add the movement model in physics.js and a fidelity row before adding these').toEqual([])
})
