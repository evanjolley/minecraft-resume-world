// POI the climb (src/builds/poi/the-climb.js). Node side: route obeys the jump table, pads have headroom, water is held in, no fall catchers (src/climbRun.js resets a miss).
// Browser side: every jump played from a standstill in the 'climb' preview world. CLIMB_ONLY=<stage> narrows to one stage.
import { test, expect } from './fixtures.js'
import { test as nodeTest } from '@playwright/test'
import { waitTicks, leaveWorld } from './helpers/world.js'
import { enterPreview, previewWorldXYZ } from './helpers/previewWorld.js'
import { fakeStamper } from './helpers/fakeStamper.js'
import * as climb from '../src/builds/poi/the-climb.js'

const gaps = climb.gaps
const isMoat = (k) => {
  const [x, , z] = k.split(',').map(Number)
  return (x >= 35 && x <= 37) || (z >= 38 && z <= 40)
}

nodeTest.describe('the climb POI, measured', () => {
  nodeTest('no jump breaks the measured table', () => {
    expect(climb.checkJumps()).toEqual([])
    expect(climb.JUMPS.length).toBeGreaterThan(80)
  })

  nodeTest('pads, headroom, held water, no catchers', () => {
    const s = fakeStamper(climb.meta.size)
    climb.build(s)
    const at = s.get
    const bad = []
    for (const r of climb.ROUTE) {
      for (const pad of [...r.pads, r.end]) {
        for (let x = pad.x0; x <= pad.x1; x++) for (let z = pad.z0; z <= pad.z1; z++) {
          const k = at(x, pad.y, z)
          if (k === 'air' || k === 'water') bad.push(`stage ${r.stage}: nothing to stand on at (${x}, ${pad.y}, ${z})`)
          for (let y = pad.y + 1; y <= pad.y + 4; y++) if (at(x, y, z) !== 'air') bad.push(`stage ${r.stage}: ${at(x, y, z)} over the pad at (${x}, ${y}, ${z})`)
        }
      }
    }
    for (const [k, v] of s.map) {
      if (v !== 'water') continue
      const [x, y, z] = k.split(',').map(Number)
      for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, -1, 0]]) {
        if (at(x + dx, y + dy, z + dz) === 'air') bad.push(`water leaks at (${x}, ${y}, ${z})`)
      }
    }
    // No fall catchers above ground; the moat (y < 0) is landscape.
    const CATCH = new Set(['water', 'hay_block', 'slime_block', 'honey_block', 'cobweb', 'powder_snow'])
    for (const [k, v] of s.map) {
      const [, y] = k.split(',').map(Number)
      if (CATCH.has(v) && y >= -1 && !(v === 'water' && y < 0 && isMoat(k))) bad.push(`catcher ${v} at (${k})`)
    }
    expect(bad.slice(0, 15).join('\n'), `${bad.length} problems`).toBe('')
  })
})

function nearestCell(a, b) {
  const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2
  const x = Math.min(a.x1, Math.max(a.x0, Math.round(cx)))
  const z = Math.min(a.z1, Math.max(a.z0, Math.round(cz)))
  return [x, z]
}

function plan(j) {
  const small = (r) => r.x1 - r.x0 <= 1 && r.z1 - r.z0 <= 1
  const [fx, fz] = small(j.from)
    ? [(j.from.x0 + j.from.x1) / 2, (j.from.z0 + j.from.z1) / 2]
    : nearestCell(j.from, j.to)
  const [tx, tz] = small(j.to)
    ? [(j.to.x0 + j.to.x1) / 2, (j.to.z0 + j.to.z1) / 2]
    : nearestCell(j.to, j.from)
  const [wfx, wfy, wfz] = previewWorldXYZ('climb', fx + 0.5, j.from.y + 1, fz + 0.5)
  const [wtx, , wtz] = previewWorldXYZ('climb', tx + 0.5, 0, tz + 0.5)
  const box = previewWorldXYZ('climb', j.to.x0, j.to.y + 1, j.to.z0)
  const box1 = previewWorldXYZ('climb', j.to.x1 + 1, 0, j.to.z1 + 1)
  return {
    from: [wfx, wfy, wfz], aim: [wtx, wtz],
    land: { x0: box[0] - 0.3, x1: box1[0] + 0.3, z0: box[2] - 0.3, z1: box1[2] + 0.3, y: box[1] },
  }
}

function play(page, p, sprint) {
  return page.evaluate(async ([p, sprint]) => {
    const noa = window.noa
    const ent = noa.playerEntity
    const body = noa.ents.getPhysics(ent).body
    const S = noa.inputs.state
    const stop = () => { S.forward = false; S.sprint = false; S.jump = false }
    stop()
    // Reset health each jump so an earlier death does not fail every later one.
    window.game.survival.reset()
    noa.ents.setPosition(ent, p.from)
    body.velocity[0] = body.velocity[1] = body.velocity[2] = 0
    window.game.survival.clearFallTracking()
    // Wait for the take-off block to mesh; a jump from an unloaded chunk is a fall.
    const fx = Math.floor(p.from[0]), fy = Math.floor(p.from[1]) - 1, fz = Math.floor(p.from[2])
    for (let i = 0; i < 300; i++) {
      await new Promise(r => setTimeout(r, 20))
      if (noa.getBlock(fx, fy, fz) !== 0 && body.atRestY() < 0) break
      noa.ents.setPosition(ent, p.from)
      body.velocity[0] = body.velocity[1] = body.velocity[2] = 0
    }
    await new Promise(r => setTimeout(r, 120))
    return new Promise((resolve) => {
      let ticks = 0, jumped = false, airborne = false, landedAt = 0, released = false
      const fn = () => {
        ticks++
        const pos = noa.ents.getPositionData(ent).position
        const grounded = body.atRestY() < 0
        const h = Math.atan2(p.aim[0] - pos[0], p.aim[1] - pos[2])
        if (!airborne) noa.camera.heading = h
        // Release W over the landing pad: landing keeps vanilla momentum (physics.js createLanding).
        const L = p.land
        if (airborne && !landedAt && pos[0] > L.x0 + 0.3 && pos[0] < L.x1 - 0.3
            && pos[2] > L.z0 + 0.3 && pos[2] < L.z1 - 0.3) released = true
        if (!landedAt && !released) { S.forward = true; S.sprint = sprint }
        else if (released) { S.forward = false; S.sprint = false }
        const fxp = Math.floor(pos[0] + Math.sin(noa.camera.heading) * 0.35)
        const fzp = Math.floor(pos[2] + Math.cos(noa.camera.heading) * 0.35)
        const feet = Math.floor(pos[1] + 0.01)
        const under = noa.getBlock(fxp, feet - 1, fzp)
        const footing = under !== 0 && noa.registry.getBlockSolidity(under)
        // Or jump at a step: each stage's first jump is a hop up from the island.
        const wall = noa.getBlock(fxp, feet, fzp)
        const blocked = wall !== 0 && noa.registry.getBlockSolidity(wall)
        S.jump = grounded && !jumped && (!footing || blocked)
        if (S.jump) jumped = true
        // The impulse lands the tick after the key.
        if (jumped && !grounded) airborne = true
        if (airborne && grounded && !landedAt) { landedAt = ticks; stop() }
        if (landedAt && ticks - landedAt > 6) {
          noa.off('tick', fn)
          stop()
          resolve({ pos: [...pos].map(v => Number(v.toFixed(2))), ticks })
        }
        if (ticks > 150) {
          noa.off('tick', fn); stop()
          resolve({ pos: [...pos].map(v => Number(v.toFixed(2))), ticks, timeout: true })
        }
      }
      noa.on('tick', fn)
    })
  }, [p, sprint])
}

const onLanding = (r, land) =>
  !r.timeout && Math.abs(r.pos[1] - land.y) < 0.05
  && r.pos[0] >= land.x0 && r.pos[0] <= land.x1 && r.pos[2] >= land.z0 && r.pos[2] <= land.z1


test.describe('the climb POI, jumped', () => {
  test.beforeEach(async ({ page }) => {
    await enterPreview(page, ['climb', 8, 12])
    await waitTicks(page, 10)
  })
  test.afterEach(async ({ page }) => { await leaveWorld(page) })

  test('every jump, from a standstill', async ({ page }) => {
    test.setTimeout(20 * 60_000)
    const only = process.env.CLIMB_ONLY ? Number(process.env.CLIMB_ONLY) : null
    const failed = [], log = []
    for (const j of climb.JUMPS.filter(j => only === null || j.stage === only)) {
      const p = plan(j)
      let r = await play(page, p, false)
      let ok = onLanding(r, p.land)
      let mode = 'walking'
      if (!ok && j.sprint) { r = await play(page, p, true); ok = onLanding(r, p.land); mode = 'sprint' }
      const g = gaps(j.from, j.to)
      log.push(`${ok ? 'ok  ' : 'MISS'} stage ${j.stage} jump ${j.n} (gap ${Math.max(g.x, 0)}x${Math.max(g.z, 0)}, `
        + `${j.to.y - j.from.y >= 0 ? '+' : ''}${j.to.y - j.from.y}, ${mode}) -> ${JSON.stringify(r.pos)} t${r.ticks}${r.timeout ? " TIMEOUT" : ""} land ${JSON.stringify(p.land)}`)
      if (!ok) failed.push(log[log.length - 1])
    }
    console.log(log.join('\n'))
    expect(failed, failed.join('\n')).toEqual([])
  })
})
