/*
 * The player is DRAWN between where the last two physics ticks put it.
 *
 * noa's physics renderSystem does not interpolate. It extrapolates backwards
 * from the newest position along the body's CURRENT velocity:
 *
 *   render = pos - velocity * (1 - tickPos) * tickTime
 *
 * which equals a lerp from the previous tick only while the velocity on the
 * body is the velocity the last step actually moved at. Here it often is not:
 * physics.js writes the velocity for the NEXT step inside the tick handler
 * (the sprint-jump launch, the launch-tick blend, the air recurrence), so on
 * those frames the camera was drawn a tick's worth of the velocity CHANGE out
 * of place and then caught up. Measured on a sprint-jump chain at 60 fps: a
 * frame drawn at 14.3 b/s on a step that moved at 9.7.
 *
 * This keeps the previous and newest tick positions and lerps between them,
 * the textbook fixed-timestep interpolation. Same one-tick latency as noa's
 * formula, so nothing that reads _renderPosition sees a shift.
 *
 * Teleports, origin rebases and noa's own auto-step smoothing are left to
 * noa: a jump of more than MAX_STEP blocks between ticks (falling at terminal
 * velocity is 2.6 a tick) or a position changed since the tick snaps instead.
 *
 * Rejected: patching physics.js to leave body.velocity alone after the step.
 * The velocity it writes IS the next step's motion; the renderer is the one
 * reading it for something it does not mean.
 */
const MAX_STEP = 4
const NAME = 'renderLerp'

export function installRenderLerp(noa, entity) {
  noa.ents.createComponent({
    name: NAME,
    // After physics (40) has set position from the body and computed noa's
    // render position, before followsEntity (50) copies it to the camera.
    order: 45,
    state: { prev: null, cur: null },
    system(dt, states) {
      for (const s of states) {
        const p = noa.ents.getPositionData(s.__id)._localPosition
        if (!s.cur) { s.prev = [...p]; s.cur = [...p]; continue }
        s.prev[0] = s.cur[0]; s.prev[1] = s.cur[1]; s.prev[2] = s.cur[2]
        s.cur[0] = p[0]; s.cur[1] = p[1]; s.cur[2] = p[2]
      }
    },
    renderSystem(dt, states) {
      /* A lerp, never an extrapolation: the shell's frame part runs past 1
       * whenever ticks fall behind, and t = 10 put the camera ten steps
       * past the last tick (under the floor on a landing). */
      const t = Math.min(1, Math.max(0, noa.positionInCurrentTick || 0))
      for (const s of states) {
        if (!s.cur || noa.ents.cameraSmoothed(s.__id)) continue
        const pd = noa.ents.getPositionData(s.__id)
        const p = pd._localPosition, r = pd._renderPosition
        if (p[0] !== s.cur[0] || p[1] !== s.cur[1] || p[2] !== s.cur[2]) continue
        const dx = s.cur[0] - s.prev[0], dy = s.cur[1] - s.prev[1], dz = s.cur[2] - s.prev[2]
        if (Math.abs(dx) > MAX_STEP || Math.abs(dy) > MAX_STEP || Math.abs(dz) > MAX_STEP) continue
        r[0] = s.prev[0] + dx * t
        r[1] = s.prev[1] + dy * t
        r[2] = s.prev[2] + dz * t
      }
    },
  })
  noa.ents.addComponent(entity, NAME)
}
