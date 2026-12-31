// Draw the player lerped between the last two physics ticks. noa extrapolates backwards along the
// current velocity, which physics.js has already set for the next step, so the camera jumped on velocity
// changes. Jumps over MAX_STEP blocks (teleports, rebases) snap instead.
const MAX_STEP = 4
const NAME = 'renderLerp'

export function installRenderLerp(noa, entity) {
  noa.ents.createComponent({
    name: NAME,
    // After physics (40), before followsEntity (50) copies to the camera.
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
      // Clamped: positionInCurrentTick exceeds 1 when ticks fall behind.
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
