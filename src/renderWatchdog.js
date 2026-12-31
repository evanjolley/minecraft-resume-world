/*
 * RENDER WATCHDOG: the screen must never stay black.
 *
 * Evan saw the screen go black and stay black twice on the live site (once
 * after a hub sign, once landing from a flight) with the game still ticking
 * and no console error. Neither reproduced under automation, so this module
 * does two jobs:
 *
 *   1. Repair what a black frame with no exception is made of: a NaN or
 *      Infinity in the camera (position, rotation, fov), the camera target
 *      or the player, the view bob state, a tick clock that has fallen so far
 *      behind that every frame is extrapolated off into the void, and the
 *      travel fade left opaque with no trip under way.
 *   2. Say so. Every repair is a console.warn, which consoleTap.js keeps for
 *      /bug, and `state()` is a snapshot of all of the above plus the last
 *      render time, sent with every /bug report (main.js).
 *
 * Checks run once a frame (cheap: a dozen isFinite calls) and once a second
 * from a timer, because a stalled render loop cannot check itself.
 */
import { settings } from './settings.js'
import { resetViewBob, viewBobState } from './viewBob.js'

const finite = (...v) => v.every(Number.isFinite)
const finite3 = (a) => !!a && finite(a[0], a[1], a[2])
/* The fade may be up this long with no trip under way before it is lifted.
 * The elevator link holds it ~300 ms; nothing else holds it without a trip. */
const FADE_ORPHAN_MS = 2000
/* positionInCurrentTick is 0..1 when ticks keep up. Past this the shell's
 * clock is behind and every interpolated position is extrapolated. */
const FRAME_PART_MAX = 3

export function installRenderWatchdog(noa, { travel = null } = {}) {
  const scene = noa.rendering.getScene()
  const camera = noa.rendering.camera
  const repairs = []
  let lastRenderAt = 0
  let lastGoodFeet = null
  let fadeOpaqueSince = 0
  let stallWarned = false

  const report = (what) => {
    repairs.push({ t: Math.round(performance.now()), what })
    if (repairs.length > 20) repairs.shift()
    console.warn(`[watchdog] ${what}`)
  }

  /* The player's last finite feet, per tick, to put a NaN body back. */
  noa.on('tick', () => {
    const p = noa.ents.getPositionData(noa.playerEntity)?.position
    if (finite3(p)) lastGoodFeet = [p[0], p[1], p[2]]
  })

  function repairEntity(id, label) {
    const pd = noa.ents.getPositionData(id)
    if (!pd) return
    if (finite3(pd.position) && finite3(pd._renderPosition)) return
    report(`${label} position not finite (${JSON.stringify([...pd.position])}); reset`)
    const to = id === noa.playerEntity ? lastGoodFeet : null
    const body = noa.ents.getPhysics?.(id)?.body
    if (body) body.velocity[0] = body.velocity[1] = body.velocity[2] = 0
    if (to) noa.ents.setPosition(id, to[0], to[1], to[2])
  }

  /* After every other before-render observer (perspective.js's bob), so it
   * sees the camera exactly as it is about to be drawn. */
  scene.onBeforeRenderObservable.add(() => {
    try {
      const fp = noa.positionInCurrentTick
      if (Number.isFinite(fp) && fp > FRAME_PART_MAX) {
        const dat = noa.container?._shell?._data
        report(`tick clock ${fp.toFixed(1)} ticks behind; resynced`)
        if (dat) dat.lastTickStarted = performance.now()
        noa.positionInCurrentTick = 0
      }
      const b = viewBobState()
      if (!finite(b.walkDist, b.walkDistO, b.bob, b.oBob)) { report('view bob not finite; reset'); resetViewBob() }
      repairEntity(noa.playerEntity, 'player')
      repairEntity(noa.camera.cameraTarget, 'camera target')
      const q = camera.rotationQuaternion
      if (!finite(camera.position.x, camera.position.y, camera.position.z)
        || (q && !finite(q.x, q.y, q.z, q.w))) {
        report('camera transform not finite; reset')
        camera.position.set(0, 0, -(noa.camera.currentZoom || 0))
        q?.set(0, 0, 0, 1)
      }
      if (!(camera.fov > 0.1 && camera.fov < 3)) {
        report(`camera fov ${camera.fov}; reset`)
        camera.fov = ((settings.get('fov') ?? 70) * Math.PI) / 180
      }
      if (!finite(noa.camera.heading, noa.camera.pitch)) {
        report('camera heading or pitch not finite; reset')
        noa.camera.heading = 0; noa.camera.pitch = 0
      }
    } catch (e) { console.warn('[watchdog] check failed', e) }
  })
  scene.onAfterRenderObservable.add(() => { lastRenderAt = performance.now(); stallWarned = false })

  /* Once a second, from a timer: what a frame cannot see about itself. */
  setInterval(() => {
    const now = performance.now()
    const el = document.getElementById('travel-fade')
    /* What is ON SCREEN, not only what was asked for: a fade whose style is
     * back at '0' but whose transition out never finished (Chrome, live) is
     * still a black screen. */
    const shown = !!el && el.style.visibility !== 'hidden'
    const opaque = !!el && (parseFloat(el.style.opacity || '0') > 0
      || (shown && parseFloat(getComputedStyle(el).opacity || '0') > 0.05))
    if (!opaque || travel?.busy) fadeOpaqueSince = 0
    else if (!fadeOpaqueSince) fadeOpaqueSince = now
    else if (now - fadeOpaqueSince > FADE_ORPHAN_MS) {
      report(`travel fade opaque with no trip under way (style ${el.style.opacity}, drawn ${getComputedStyle(el).opacity}); lifted`)
      el.style.transition = 'none'
      el.style.opacity = '0'
      el.style.visibility = 'hidden'
      fadeOpaqueSince = 0
    }
    if (!document.hidden && !noa._paused && lastRenderAt && now - lastRenderAt > 2000 && !stallWarned) {
      stallWarned = true
      report(`no frame drawn for ${Math.round(now - lastRenderAt)} ms while visible`)
    }
  }, 1000)

  function state() {
    const pd = noa.ents.getPositionData(noa.playerEntity)
    const q = camera.rotationQuaternion
    const el = document.getElementById('travel-fade')
    const engine = scene.getEngine()
    const r = (v) => (Number.isFinite(v) ? +v.toFixed(3) : String(v))
    return {
      feet: [...pd.position].map(r),
      renderFeet: [...pd._renderPosition].map(r),
      camera: { pos: [camera.position.x, camera.position.y, camera.position.z].map(r),
        quat: q ? [q.x, q.y, q.z, q.w].map(r) : null, fov: r(camera.fov),
        heading: r(noa.camera.heading), pitch: r(noa.camera.pitch), zoom: r(noa.camera.currentZoom) },
      framePart: r(noa.positionInCurrentTick),
      paused: !!noa._paused,
      fade: el ? { opacity: el.style.opacity, computed: getComputedStyle(el).opacity, visibility: el.style.visibility } : null,
      travelling: !!travel?.busy,
      msSinceRender: lastRenderAt ? Math.round(performance.now() - lastRenderAt) : null,
      hidden: document.hidden,
      contextLost: engine.isContextLost?.() ?? engine._contextWasLost ?? null,
      canvas: [engine.getRenderWidth(), engine.getRenderHeight()],
      repairs: repairs.slice(),
    }
  }

  return { state, repairs: () => repairs.slice() }
}
