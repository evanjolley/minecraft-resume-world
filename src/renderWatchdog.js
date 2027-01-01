// Render watchdog: the screen must never stay black. Repairs NaN camera, target, player and bob state, a
// runtaway tick clock, and an orphaned travel fade, each as a console.warn kept for /bug. Self-heals stalls
// (no frame for over 1 s while visible) by kicking the canvas, restarting rAF, rendering from the timer, and
// at 2.5 s rebuilding the compositor layer. state() carries the counters sent with /bug.
import { settings } from './settings.js'
import { resetViewBob, viewBobState } from './viewBob.js'

const finite = (...v) => v.every(Number.isFinite)
const finite3 = (a) => !!a && finite(a[0], a[1], a[2])
// The elevator link holds the fade about 300 ms; nothing else holds it without a trip.
const FADE_ORPHAN_MS = 2000
// positionInCurrentTick is 0..1 when ticks keep up.
const FRAME_PART_MAX = 3
export const STALL_MS = 1000
const TIMER_RENDER_MS = 1500
const LAYER_RESET_MS = 2500
const CHECK_MS = 250
const HISTORY_S = 15

export function installRenderWatchdog(noa, { travel = null, tickProfile = null } = {}) {
  const scene = noa.rendering.getScene()
  const camera = noa.rendering.camera
  const engine = scene.getEngine()
  const shell = noa.container?._shell
  // Off under automation by default: timer-drawn frames mesh chunks at unexpected moments. Spec 184 turns it on.
  const api = { healStalls: !navigator.webdriver || new URLSearchParams(location.search).get('heal') === '1' }
  const repairs = []
  let lastRenderAt = 0          // a scene render driven by rAF (not by the timer below)
  let lastGoodFeet = null
  let fadeOpaqueSince = 0
  let onRepair = null
  let timerRendering = false

  const report = (what, kind = 'repair') => {
    repairs.push({ t: Math.round(performance.now()), what })
    if (repairs.length > 40) repairs.shift()
    console.warn(`[watchdog] ${what}`)
    try { onRepair?.(kind, what) } catch { /* reporting never breaks a repair */ }
  }

  // One throwing beforeRender listener must not skip the draw, so each runs on its own and a throw is reported
  // once per listener.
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

  const now0 = performance.now()
  const raw = { raf: 0, onRender: 0, scene: 0, timerRenders: 0, ticks: 0, tickMs: 0, longTasks: 0, longMs: 0 }
  const last = { raf: now0, onRender: now0 }
  const history = []
  let bucket = { ...raw }
  let rafAlive = true
  let rafTs = -1
  const rafLoop = (ts) => {
    if (ts === rafTs) return
    rafTs = ts
    bucket.raf++; raw.raf++; last.raf = performance.now(); requestAnimationFrame(rafLoop)
  }
  requestAnimationFrame(rafLoop)

  // The shell reschedules frameCB from inside itself, so wrapping it once wraps every frame. A duplicate chain
  // fires with the same timestamp and is dropped, folding back into one.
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
  // Timers silent this long while frames run is reported once (live Chrome, 2027-01-01 Omaha report).
  const TIMERS_SILENT_MS = 3000
  let lastHistoryAt = performance.now()
  let timersSilentSince = 0
  function pushHistory() {
    lastHistoryAt = performance.now()
    history.push({ t: Math.round(performance.now()), raf: bucket.raf, onRender: bucket.onRender, scene: bucket.scene,
      timer: bucket.timerRenders, ticks: bucket.ticks, tickMs: Math.round(bucket.tickMs), long: bucket.longTasks,
      longMs: Math.round(bucket.longMs) })
    if (history.length > HISTORY_S) history.shift()
    bucket = { raf: 0, onRender: 0, scene: 0, timerRenders: 0, ticks: 0, tickMs: 0, longTasks: 0, longMs: 0 }
  }
  setInterval(() => { timerBeat = performance.now(); framesSinceBeatFrom = 0; pushHistory() }, 1000)
  let timerBeat = performance.now()
  // When the first frame after the latest timer beat ran. Timers are only "silent while frames run" if frames
  // kept coming through the silence; one long task blocks timers and frames alike, and the first thing to run
  // after it can be a frame, which used to read as 3 s of silent timers (CI WebKit, a trip to a new place).
  let framesSinceBeatFrom = 0

  // 1 px drawing buffer toggle plus resize, like noa's doCanvasBugfix. Clears the buffer, so call just before a render.
  function kickCanvas() {
    const canvas = engine.getRenderingCanvas?.()
    if (!canvas) return
    const w = canvas.width
    canvas.width = w + 1
    canvas.width = w
    engine.resize()
  }

  // Taking the canvas out of layout and back gives it a new compositor layer, like the tab switch that ended
  // real stalls.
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

  let kickNextFrame = false
  noa.on('beforeRender', () => { if (kickNextFrame) { kickNextFrame = false; try { kickCanvas() } catch { /* best effort */ } } })
  travel?.onTravel?.(() => { kickNextFrame = true })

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

  // After perspective.js's bob, so it sees the camera as drawn.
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
    // Only when rAF is silent; otherwise the draw is throwing and a timer draw would too.
    if (gap > TIMER_RENDER_MS && now - last.raf > STALL_MS) {
      if (stall.timerRenders === 1) report(`still no rAF frame after ${Math.round(gap)} ms; drawing from the timer`, 'stall')
      renderFromTimer()
      stall.timerRenders++
    }
  }

  // The canvas must fill the viewport after any resize (DevTools open and close, window drags). Checked on
  // resize events and once a second; a canvas taken out of layout (display none, zero size) is left alone.
  let misfit = false
  function fitCanvas(force = false) {
    const canvas = engine.getRenderingCanvas?.()
    if (!canvas?.isConnected) return
    const box = canvas.getBoundingClientRect()
    if (box.width === 0 || box.height === 0) return
    const off = Math.abs(box.width - innerWidth) > 2 || Math.abs(box.height - innerHeight) > 2
    if (off && !misfit) {
      report(`canvas ${Math.round(box.width)}x${Math.round(box.height)} in a ${innerWidth}x${innerHeight} viewport; refit`, 'resize')
      Object.assign(canvas.style, { width: '100%', height: '100%' })
    }
    misfit = off
    if (off || force) engine.resize()
  }
  let fitQueued = false
  const queueFit = () => { fitQueued = true }
  addEventListener('resize', queueFit)
  document.addEventListener('visibilitychange', queueFit)
  document.addEventListener('resume', queueFit)
  addEventListener('pageshow', queueFit)
  noa.on('beforeRender', () => {
    if (!fitQueued) return
    fitQueued = false
    try { fitCanvas(true) } catch (error) { console.warn('[watchdog] fit failed', error) }
  })

  let lastSlowCheck = 0
  function slowCheck() {
    const now = performance.now()
    dedupeFrames()
    try { checkStall(now) } catch (e) { console.warn('[watchdog] stall check failed', e) }
    if (now - lastSlowCheck < 1000) return
    lastSlowCheck = now
    try { fitCanvas() } catch (error) { console.warn('[watchdog] fit failed', error) }
    const el = document.getElementById('travel-fade')
    // A fade whose transition out never finished (Chrome) is still black.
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
  }
  let slowBeat = performance.now()
  setInterval(() => { slowBeat = performance.now(); framesSinceBeatFrom = 0; slowCheck() }, CHECK_MS)
  // A hidden tab's timers are throttled; the clock for "silent" starts again when it shows.
  document.addEventListener('visibilitychange', () => { slowBeat = timerBeat = performance.now(); framesSinceBeatFrom = 0 })
  // Frames stand in for the timers when they stop: history, fade and fit checks keep running.
  scene.onAfterRenderObservable.add(() => {
    if (timerRendering || document.hidden) return
    const now = performance.now()
    const silent = Math.min(now - slowBeat, now - timerBeat)
    if (!framesSinceBeatFrom) framesSinceBeatFrom = now
    if (silent > TIMERS_SILENT_MS && now - framesSinceBeatFrom > TIMERS_SILENT_MS / 2) {
      if (!timersSilentSince) {
        timersSilentSince = now
        report(`timers silent for ${Math.round(silent)} ms while frames run; checks moved to frames`, 'timers')
      }
    } else timersSilentSince = 0
    if (now - slowBeat > CHECK_MS * 3 && now - lastSlowCheck >= 1000) slowCheck()
    if (now - lastHistoryAt > 1500) pushHistory()
  })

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
      slowTicks: tickProfile?.slowest() ?? null,
      timersSilentMs: timersSilentSince ? Math.round(performance.now() - timersSilentSince) : 0,
      viewport: [innerWidth, innerHeight],
      stall: stall ? { ms: Math.round(performance.now() - stall.since), timerRenders: stall.timerRenders,
        rafRestarted: stall.rafRestarted, layerReset: stall.layerReset } : null,
    }
  }

  Object.assign(api, {
    state, repairs: () => repairs.slice(),
    onRepair(fn) { onRepair = fn },
    stalled: () => !!stall,
    kickCanvas,
  })
  return api
}
