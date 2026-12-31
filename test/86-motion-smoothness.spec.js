import { test, expect } from './fixtures.js'

// Landing motion must be continuous and match vanilla. noa draws by backtracking along current velocity (renderLerp.js).
// Vanilla has a landing surge: the landing tick keeps 0.91 friction, so sprint 5.66 -> 7.70 b/s, walk 3.7 -> 5.3.

const AIR = { walk: 0.0196, sprint: 0.02548 }
const GROUND = { walk: 0.098, sprint: 0.1274 }
const BOOST = 0.2

function vanillaFrom(v0, gear, jumpOnLanding) {
  const moved = [v0 / 20]
  let stored = moved[0] * 0.91
  let air = false
  for (let n = 1; n < 20; n++) {
    let m
    if (n === 1 && jumpOnLanding) { m = stored + GROUND[gear] + BOOST; stored = m * 0.546; air = true }
    else if (air) { m = stored + AIR[gear]; stored = m * 0.91 }
    else { m = stored + GROUND[gear]; stored = m * 0.546 }
    moved.push(m)
  }
  return (t) => {
    let s = 0, n = 0
    while (t > 1e-12) { const sp = Math.min(t, 0.05); s += moved[n++] * sp * 20; t -= sp }
    return s
  }
}

test('landings move continuously and follow vanilla, at 30, 60 and 144 fps', async ({ page, terrain }) => {
  test.setTimeout(180_000)
  const Y = 170
  await terrain.keep([-5, Y - 1, 18], [60, Y + 4, 30])
  const runs = await page.evaluate(async (Y) => {
    const noa = window.noa, ent = noa.playerEntity
    const body = noa.ents.getPhysics(ent).body, S = noa.inputs.state
    for (let x = -5; x <= 60; x++) for (let z = 18; z <= 30; z++) {
      for (let y = Y - 1; y <= Y + 4; y++) noa.setBlock(0, x, y, z)
      noa.setBlock(5, x, Y - 1, z)
    }
    for (let x = 8; x <= 60; x++) noa.setBlock(5, x, Y, 22)
    for (let x = -5; x <= 4; x++) for (let y = Y; y <= Y + 2; y++) noa.setBlock(5, x, y, 26)
    const wait = (ms) => new Promise((r) => setTimeout(r, ms))
    const run = (opt) => new Promise(async (res) => {
      S.forward = S.sprint = S.jump = false
      for (let i = 0; i < 30; i++) {
        noa.ents.setPosition(ent, opt.start); body.velocity.fill(0); await wait(30)
      }
      await wait(200)
      noa.camera.heading = Math.PI / 2
      const t0 = performance.now()
      const ticks = [], frames = []
      let jumps = 0, wasG = true, done = false, n = -1
      const onTick = () => {
        n++
        const p = noa.ents.getPositionData(ent).position
        const g = body.atRestY() < 0
        const t = performance.now() - t0
        ticks.push({ x: p[0], g, jump: S.jump })
        S.forward = true; S.sprint = !!opt.sprint
        const want = ((opt.jumpAt != null && t >= opt.jumpAt) || (opt.jumpAtX != null && p[0] >= opt.jumpAtX))
          && jumps < (opt.jumps || 1)
        S.jump = want && (g || !!opt.hold)
        if (!g && wasG && want) jumps++
        wasG = g
        if (t > opt.dur) done = true
      }
      const onFrame = () => {
        const r = noa.ents.getPositionData(ent)._renderPosition
        frames.push({ x: r[0] + noa.worldOriginOffset[0], tp: noa.positionInCurrentTick, n })
        if (done) {
          noa.off('tick', onTick); noa.off('afterRender', onFrame)
          S.forward = S.sprint = S.jump = false
          res({ ticks, frames, gear: opt.sprint ? 'sprint' : 'walk' })
        }
      }
      noa.on('tick', onTick); noa.on('afterRender', onFrame)
    })
    return {
      'walk jump': await run({ start: [-4.5, Y, 19.5], jumpAt: 1000, dur: 2200 }),
      'sprint jump': await run({ start: [-4.5, Y, 20.5], sprint: true, jumpAt: 1000, dur: 2200 }),
      'chained sprint jumps': await run({ start: [-4.5, Y, 19.5], sprint: true, jumpAt: 600, jumps: 5, hold: true, dur: 3600 }),
      'walk jump up one block': await run({ start: [-4.5, Y, 22.5], jumpAtX: 6.3, dur: 3600 }),
      'walk off a 3-block drop': await run({ start: [-4.5, Y + 3, 26.5], dur: 3000 }),
    }
  }, Y)

  const TT = 1 / 30
  const report = {}
  for (const [name, { ticks, frames, gear }] of Object.entries(runs)) {
    const lands = []
    for (let i = 2; i < ticks.length; i++) if (ticks[i].g && !ticks[i - 1].g) lands.push(i)
    expect(lands.length, `${name}: landed`).toBeGreaterThan(0)

    let lerpErr = 0
    for (const f of frames) {
      const a = ticks[f.n - 1], b = ticks[f.n]
      if (!a || !b) continue
      lerpErr = Math.max(lerpErr, Math.abs(f.x - (a.x + (b.x - a.x) * f.tp)))
    }

    const spikes = {}
    for (const fps of [30, 60, 144]) {
      let worst = 0
      // Jump held on landing is a launch: vanilla's sprint boost doubles speed (5.7 -> 11.7 b/s) that tick.
      for (const L of lands.filter((i) => !ticks[i].jump)) {
        const t0 = (L - 1) * TT
        const at = (t) => {
          const k = Math.floor(t / TT + 1e-9), s = t / TT - k
          return ticks[k - 1].x + (ticks[k].x - ticks[k - 1].x) * s
        }
        const near = [], far = []
        for (let t = t0 - 0.35; t + 1 / fps <= Math.min(t0 + 0.35, (ticks.length - 1) * TT); t += 1 / fps) {
          if (t < TT) continue
          const v = (at(t + 1 / fps) - at(t)) * fps
          const d = Math.abs(t + 0.5 / fps - t0)
          ;(d <= 0.1 ? near : far).push(v)
        }
        worst = Math.max(worst, Math.max(...near) / Math.max(...far))
      }
      spikes[fps] = worst
    }

    let traj = 0, chainTraj = 0
    for (const L of lands) {
      const v0 = (ticks[L].x - ticks[L - 1].x) * 30
      const jumped = !!ticks[L].jump
      const D = vanillaFrom(v0, gear, jumped)
      let k = 1, worst = 0
      for (; k <= 15 && L - 1 + k < ticks.length; k++) {
        if (!jumped && !ticks[L - 1 + k].g) break
        const got = ticks[L - 1 + k].x - ticks[L - 1].x
        worst = Math.max(worst, Math.abs(got - D(k * TT)))
      }
      const e = worst / D((k - 1) * TT)
      if (jumped) chainTraj = Math.max(chainTraj, e)
      else traj = Math.max(traj, e)
    }
    report[name] = { lerpErr, spikes, traj, chainTraj }
  }
  console.log(JSON.stringify(report))

  for (const [name, r] of Object.entries(report)) {
    expect(r.lerpErr, `${name}: drawn position is the tick lerp`).toBeLessThan(1e-3)
    for (const [fps, s] of Object.entries(r.spikes)) {
      expect(s, `${name} @${fps}fps: touchdown frame speed vs surrounding`).toBeLessThan(1.3)
    }
    expect(r.traj, `${name}: trajectory through landing vs vanilla`).toBeLessThan(0.02)
    // 3.5% for a launch off a landing: vanilla jumps on its second 50 ms tick, noa's nearest step is 33 ms.
    expect(r.chainTraj, `${name}: trajectory through a landing launch vs vanilla`).toBeLessThan(0.035)
  }
})
