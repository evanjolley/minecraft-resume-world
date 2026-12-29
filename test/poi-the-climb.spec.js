/*
 * POI: THE CLIMB (src/builds/poi/the-climb.js), proved.
 *
 * Node side: the route obeys the measured jump table (checkJumps), every pad
 * stands on something with four blocks of air over it, every water block is
 * held in, and every pad from the second of a stage on has water under it
 * or is a crossing pad over the moat.
 *
 * Browser side: every jump played from a standstill in the test-only preview
 * world (test/helpers/previewWorld.js, id 'climb'), with the same player as
 * test/99-climb.spec.js: walking first, sprint only where the stage allows.
 * CLIMB_ONLY=<stage> narrows it to one stage.
 */
import { test, expect } from './fixtures.js'
import { test as nodeTest } from '@playwright/test'
import { waitTicks, leaveWorld } from './helpers/world.js'
import { enterPreview, previewWorldXYZ } from './helpers/previewWorld.js'
import { fakeStamper } from './helpers/fakeStamper.js'
import * as climb from '../src/builds/poi/the-climb.js'

const gaps = climb.gaps

nodeTest.describe('the climb POI, measured', () => {
  nodeTest('no jump breaks the measured table', () => {
    expect(climb.checkJumps()).toEqual([])
    expect(climb.JUMPS.length).toBeGreaterThan(80)
  })

  nodeTest('pads, headroom, held water, nets', () => {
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
    /* A net under every pad more than three above its island, except the
     * crossing pad at the end of a stage, whose miss goes down the corridor
     * into the moat. */
    for (const r of climb.ROUTE.slice(1)) {
      for (const pad of r.pads.slice(1, -1)) {
        /* A fall of three or less onto the island costs nothing anyway. */
        if (pad.y - r.start.y <= 3) continue
        /* A pad on the island's rim beside a corridor cannot sit over water
         * (the rim has air on its outer side); a miss there falls into the
         * corridor and the moat, or a few blocks onto the rim. */
        const nearCorridor = (pad.x1 >= 33 && pad.x0 <= 41) || (pad.z1 >= 36 && pad.z0 <= 42)
        if (nearCorridor) continue
        let found = false
        for (let y = pad.y - 1; y >= pad.y - 14 && !found; y--) {
          const k = at(pad.x0, y, pad.z0)
          if (k === 'water') found = true
          else if (k !== 'air' && y < pad.y - 1) break
        }
        if (!found) bad.push(`stage ${r.stage} pad ${JSON.stringify(pad)} has no net under it`)
      }
    }
    expect(bad.slice(0, 15).join('\n'), `${bad.length} problems`).toBe('')
  })
})

/** The cell of rect `a` nearest rect `b`, as the centre of that block. */
function nearestCell(a, b) {
  const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2
  const x = Math.min(a.x1, Math.max(a.x0, Math.round(cx)))
  const z = Math.min(a.z1, Math.max(a.z0, Math.round(cz)))
  return [x, z]
}

/** Where to stand for a jump and where to look. A one-block or two-block pad
 *  is stood on at its middle; a stretch of island at the cell nearest the
 *  landing, which is where anybody would walk to before jumping. */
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

/** One jump, played in the page. Resolves with where the player came down. */
function play(page, p, sprint) {
  return page.evaluate(async ([p, sprint]) => {
    const noa = window.noa
    const ent = noa.playerEntity
    const body = noa.ents.getPhysics(ent).body
    const S = noa.inputs.state
    const stop = () => { S.forward = false; S.sprint = false; S.jump = false }
    stop()
    /* Full health before every jump, and alive: one bad landing earlier in
     * the run must not leave the player dead on a death screen, which reads
     * as every later jump "not moving". */
    window.game.survival.reset()
    noa.ents.setPosition(ent, p.from)
    body.velocity[0] = body.velocity[1] = body.velocity[2] = 0
    window.game.survival.clearFallTracking()
    /* Wait for the take-off block to be meshed and the player to be resting
     * on it: a teleport fifty blocks up lands in a chunk that may not exist
     * yet, and a jump from inside an unloaded chunk is a fall. */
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
        /* Let go of forward once the feet are over the landing pad, as a
         * player does. Since the landing follows vanilla's momentum
         * (physics.js createLanding), a sprint jump that keeps W held until
         * touchdown slides about half a block on, off a one-deep pad. */
        const L = p.land
        if (airborne && !landedAt && pos[0] > L.x0 + 0.3 && pos[0] < L.x1 - 0.3
            && pos[2] > L.z0 + 0.3 && pos[2] < L.z1 - 0.3) released = true
        if (!landedAt && !released) { S.forward = true; S.sprint = sprint }
        else if (released) { S.forward = false; S.sprint = false }
        /* Jump when the front of the feet is over nothing solid. */
        const fxp = Math.floor(pos[0] + Math.sin(noa.camera.heading) * 0.35)
        const fzp = Math.floor(pos[2] + Math.cos(noa.camera.heading) * 0.35)
        const feet = Math.floor(pos[1] + 0.01)
        const under = noa.getBlock(fxp, feet - 1, fzp)
        const footing = under !== 0 && noa.registry.getBlockSolidity(under)
        /* ...or when there is a block in front of the feet: the first jump
         * of every stage is a hop up from the island onto a pad, and there
         * is no edge to run off, only a step to get on to. */
        const wall = noa.getBlock(fxp, feet, fzp)
        const blocked = wall !== 0 && noa.registry.getBlockSolidity(wall)
        S.jump = grounded && !jumped && (!footing || blocked)
        if (S.jump) jumped = true
        /* Airborne only once the body has actually left the ground: the
         * impulse lands on the tick AFTER the key, and counting the press as
         * the take-off made every jump "land" before it began. */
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
