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
 * Checks run once a frame (cheap: a dozen isFinite calls) and four times a
 * second from a timer, because a stalled render loop cannot check itself.
 *
 * 3. Self-heal a STALL: no frame drawn for over a second while the tab is
 *    visible and the game is not paused (Evan, live, 2026-12-30: about 7 s of
 *    black after the-climb sign, with ticks, sound and chat input all alive,
 *    so the main thread was running and frames were not). The cause is
 *    unproven, so every cure that is cheap is tried, in order, once a stall:
 *      a. kick the canvas: a 1 px drawing buffer width toggle plus
 *         engine.resize(), what noa's doCanvasBugfix did at boot
 *      b. restart the shell's rAF chain if our own raw rAF counter says no
 *         animation frame has fired either (a duplicate chain is folded
 *         back into one, see dedupeFrames)
 *      c. render from this timer, every check while the stall lasts, so the
 *         picture is never older than ~1.5 s even if rAF never comes back
 *      d. at 2.5 s, rebuild the canvas's compositor layer (display none and
 *         back), the page's nearest equivalent of the tab switch that ended
 *         every one of Evan's stalls (see resetLayer)
 *    Each one is a report(), and `onRepair` (main.js: an automatic /bug,
 *    rate limited there) hears of it. state() carries the raw counters: raw
 *    rAF callbacks, shell renders and scene renders per second, tick time and
 *    long tasks, for the last 15 s, so the next report says WHICH of them
 *    stopped.
 * 4. One canvas kick after every completed trip, in the next beforeRender,
 *    the way doCanvasBugfix did on boot (main.js trims that to one toggle).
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
/* A stall: no frame drawn for this long while visible and not paused. */
export const STALL_MS = 1000
/* Past this, the timer draws the frames itself. */
const TIMER_RENDER_MS = 1500
/* Past this, the canvas's compositor layer is rebuilt (display toggle). */
const LAYER_RESET_MS = 2500
const CHECK_MS = 250
const HISTORY_S = 15

export function installRenderWatchdog(noa, { travel = null } = {}) {
  const scene = noa.rendering.getScene()
  const camera = noa.rendering.camera
  const engine = scene.getEngine()
  const shell = noa.container?._shell
  /*
   * NOT UNDER AUTOMATION by default (navigator.webdriver), like Auto render
   * scale (renderScale.js): the suite's software rasteriser goes over a
   * second a frame during trips, and a timer drawing frames in those gaps
   * meshes chunks at other moments than the specs expect (176 saw a
   * different set of block meshes on its second pass). Spec 184 turns it on.
   */
  const api = { healStalls: !navigator.webdriver || new URLSearchParams(location.search).get('heal') === '1' }
  const repairs = []
  let lastRenderAt = 0          // a scene render driven by rAF (not by the timer below)
  let lastGoodFeet = null
  let fadeOpaqueSince = 0
  let onRepair = null
  let timerRendering = false

  /* `kind` groups repairs for the automatic report's rate limit. */
  const report = (what, kind = 'repair') => {
    repairs.push({ t: Math.round(performance.now()), what })
    if (repairs.length > 40) repairs.shift()
    console.warn(`[watchdog] ${what}`)
    try { onRepair?.(kind, what) } catch { /* reporting never breaks a repair */ }
  }

  /*
   * ONE THROWING LISTENER MUST NOT COST THE FRAME. noa.render emits
   * 'beforeRender' before it draws, through a plain EventEmitter, so an
   * exception in any of the ~30 listeners skips the draw: rAF keeps
   * firing, ticks and sound keep going, and the picture freezes or stays
   * black. Found by spec 172: a NaN camera made sounds.js's listener throw
   * on a non-finite AudioParam every frame, before the scene could render
   * and recompute the camera, so it never healed (and the NaN repairs
   * below, which run inside scene.render, never got to run). Now each
   * listener runs on its own; a throw is reported once per listener.
   */
  {
    const guarded = new Set(['beforeRender', 'afterRender'])
    const emit = noa.emit
    const threw = new WeakSet()
    noa.emit = function (type, ...args) {
      if (!guarded.has(type) || typeof this.rawListeners !== 'function') return emit.call(this, type, ...args)
      const fns = this.rawListeners(type)
      for (const fn of fns) {
        try { fn.apply(this, args) } catch (e) {
          const key = fn.listener ?? fn
          if (threw.has(key)) continue
          threw.add(key)
          report(`a ${type} listener threw (${String(e?.message ?? e).slice(0, 160)}); frame drawn anyway`, 'listener')
        }
      }
      return fns.length > 0
    }
  }

  /* ---- raw counters: rAF, shell renders, scene renders, ticks ---- */
  const now0 = performance.now()
  const raw = { raf: 0, onRender: 0, scene: 0, timerRenders: 0, ticks: 0, tickMs: 0, longTasks: 0, longMs: 0 }
  const last = { raf: now0, onRender: now0 }
  const history = []
  let bucket = { ...raw }
  let rafAlive = true
  /* Same timestamp twice is a second chain (restarted below): dropped. */
  let rafTs = -1
  const rafLoop = (ts) => {
    if (ts === rafTs) return
    rafTs = ts
    bucket.raf++; raw.raf++; last.raf = performance.now(); requestAnimationFrame(rafLoop)
  }
  requestAnimationFrame(rafLoop)

  /*
   * dedupeFrames: the shell reschedules dat.frameCB from inside itself, so
   * wrapping frameCB once wraps every future frame. Two chains (ours restarted
   * beside one that was only slow) both fire in the same frame with the same
   * timestamp; the second is dropped and not rescheduled, so they fold back
   * into one chain.
   */
  const dat = shell?._data
  function dedupeFrames() {
    if (!dat?.frameCB || dat.frameCB.watchdog) return
    const inner = dat.frameCB
    let lastTs = -1
    dat.frameCB = (ts) => {
      if (ts === lastTs) return
      lastTs = ts
      inner(ts)
    }
    dat.frameCB.watchdog = true
  }
  dedupeFrames()
  if (shell?.onRender) {
    const innerRender = shell.onRender
    shell.onRender = function (...a) {
      if (!timerRendering) { bucket.onRender++; raw.onRender++; last.onRender = performance.now() }
      return innerRender.apply(this, a)
    }
  }
  if (shell?.onTick) {
    const innerTick = shell.onTick
    shell.onTick = function (...a) {
      const t = performance.now()
      try { return innerTick.apply(this, a) } finally {
        const d = performance.now() - t
        bucket.ticks++; bucket.tickMs += d; raw.ticks++; raw.tickMs += d
      }
    }
  }
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) { bucket.longTasks++; bucket.longMs += e.duration; raw.longTasks++; raw.longMs += e.duration }
    }).observe({ entryTypes: ['longtask'] })
  } catch { /* Safari has no longtask entries */ }
  setInterval(() => {
    history.push({ t: Math.round(performance.now()), raf: bucket.raf, onRender: bucket.onRender, scene: bucket.scene,
      timer: bucket.timerRenders, ticks: bucket.ticks, tickMs: Math.round(bucket.tickMs), long: bucket.longTasks,
      longMs: Math.round(bucket.longMs) })
    if (history.length > HISTORY_S) history.shift()
    bucket = { raf: 0, onRender: 0, scene: 0, timerRenders: 0, ticks: 0, tickMs: 0, longTasks: 0, longMs: 0 }
  }, 1000)

  /* A 1 px drawing buffer toggle and a resize: what DevTools docking did
   * (the canvas resized and the picture came back) and what noa's
   * doCanvasBugfix did on boot. Clears the drawing buffer, so callers do it
   * just before a render. */
  function kickCanvas() {
    const canvas = engine.getRenderingCanvas?.()
    if (!canvas) return
    const w = canvas.width
    canvas.width = w + 1
    canvas.width = w
    engine.resize()
  }

  /*
   * The nearest thing to a tab switch that a page can do. Evan's stalls
   * ended when he left the tab and came back, and nothing in this repo,
   * noa or Babylon listens for visibilitychange on desktop, so what cured
   * them is the browser: hiding a page drops its compositor frames and
   * showing it again builds them anew. A canvas taken out of layout and put
   * back gets a new compositor layer the same way, for that canvas only.
   */
  function resetLayer() {
    const canvas = engine.getRenderingCanvas?.()
    if (!canvas) return
    const was = canvas.style.display
    canvas.style.display = 'none'
    void canvas.offsetWidth
    setTimeout(() => {
      canvas.style.display = was
      try { engine.resize() } catch { /* best effort */ }
      renderFromTimer()
    }, 30)
  }

  /* One frame drawn by the timer: the shell's own render (noa.render, so the
   * camera, entities and every before/afterRender hook run as usual). */
  function renderFromTimer() {
    const d = shell?._data
    const t = performance.now()
    const tickDur = 1000 / (shell?.tickRate || 30)
    const framePart = d ? Math.max(0, Math.min(1, (t - d.lastTickStarted) / tickDur)) : 0
    timerRendering = true
    try {
      if (shell?.onRender) shell.onRender(t - (d?.lastRenderStarted ?? t), framePart, tickDur)
      else scene.render()
      if (d) d.lastRenderStarted = t
      bucket.timerRenders++; raw.timerRenders++
    } catch (e) { console.warn('[watchdog] timer render failed', e) } finally { timerRendering = false }
  }

  /* After a trip, once: the toggle in the next beforeRender, so the cleared
   * buffer is drawn over in the same frame. */
  let kickNextFrame = false
  noa.on('beforeRender', () => { if (kickNextFrame) { kickNextFrame = false; try { kickCanvas() } catch { /* best effort */ } } })
  travel?.onTravel?.(() => { kickNextFrame = true })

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
  scene.onAfterRenderObservable.add(() => {
    bucket.scene++; raw.scene++
    if (timerRendering) return
    lastRenderAt = performance.now()
    if (stall) endStall()
  })

  /* ---- the stall ---- */
  let stall = null              // { since, kicked, rafRestarted, layerReset, timerRenders }
  function endStall() {
    const s = stall
    stall = null
    if (s.kicked) report(`frames back after ${Math.round(performance.now() - s.since)} ms (${s.timerRenders} drawn by the timer)`, 'stall')
  }
  function checkStall(now) {
    if (!api.healStalls || document.hidden || noa._paused || !lastRenderAt) { if (stall) stall = null; return }
    const gap = now - lastRenderAt
    if (gap <= STALL_MS) return
    if (!stall) stall = { since: lastRenderAt, kicked: false, rafRestarted: false, layerReset: false, timerRenders: 0 }
    if (!stall.kicked) {
      stall.kicked = true
      const rafGap = now - last.raf
      report(`no frame for ${Math.round(gap)} ms while visible (raw rAF ${Math.round(rafGap)} ms ago, shell render ${Math.round(now - last.onRender)} ms ago); canvas kicked`, 'stall')
      try { kickCanvas() } catch (e) { console.warn('[watchdog] canvas kick failed', e) }
      renderFromTimer()
      stall.timerRenders++
      return
    }
    if (!stall.rafRestarted && now - last.raf > STALL_MS) {
      stall.rafRestarted = true
      report(`raw rAF silent for ${Math.round(now - last.raf)} ms; rAF chain restarted`, 'stall')
      if (dat?.frameCB) requestAnimationFrame(dat.frameCB)
      requestAnimationFrame(rafLoop)
    }
    if (!stall.layerReset && gap > LAYER_RESET_MS) {
      stall.layerReset = true
      report(`still no rAF frame after ${Math.round(gap)} ms; canvas layer rebuilt (display toggle)`, 'stall')
      resetLayer()
      return
    }
    /* Only when rAF itself is silent: with rAF firing and no scene drawn,
     * the draw is throwing, and a timer draw would throw the same way. */
    if (gap > TIMER_RENDER_MS && now - last.raf > STALL_MS) {
      if (stall.timerRenders === 1) report(`still no rAF frame after ${Math.round(gap)} ms; drawing from the timer`, 'stall')
      renderFromTimer()
      stall.timerRenders++
    }
  }

  /* Four times a second, from a timer: what a frame cannot see about itself. */
  let lastSlowCheck = 0
  setInterval(() => {
    const now = performance.now()
    dedupeFrames()
    try { checkStall(now) } catch (e) { console.warn('[watchdog] stall check failed', e) }
    if (now - lastSlowCheck < 1000) return
    lastSlowCheck = now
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
      report(`travel fade opaque with no trip under way (style ${el.style.opacity}, drawn ${getComputedStyle(el).opacity}); lifted`, 'fade')
      el.style.transition = 'none'
      el.style.opacity = '0'
      el.style.visibility = 'hidden'
      fadeOpaqueSince = 0
    }
  }, CHECK_MS)

  function state() {
    const pd = noa.ents.getPositionData(noa.playerEntity)
    const q = camera.rotationQuaternion
    const el = document.getElementById('travel-fade')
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
      raw: {
        rafAgoMs: Math.round(performance.now() - last.raf),
        onRenderAgoMs: Math.round(performance.now() - last.onRender),
        totals: { ...raw, tickMs: Math.round(raw.tickMs), longMs: Math.round(raw.longMs) },
        perSecond: history.slice(),
      },
      stall: stall ? { ms: Math.round(performance.now() - stall.since), timerRenders: stall.timerRenders,
        rafRestarted: stall.rafRestarted, layerReset: stall.layerReset } : null,
    }
  }

  Object.assign(api, {
    state, repairs: () => repairs.slice(),
    /** fn(kind, what) on every repair (main.js: the automatic /bug). */
    onRepair(fn) { onRepair = fn },
    /** True while frames are stalled (the automatic report waits it out). */
    stalled: () => !!stall,
    /** For specs: the canvas kick on its own. */
    kickCanvas,
  })
  return api
}
