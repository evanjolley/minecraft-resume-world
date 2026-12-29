/*
 * What the frames actually cost, on whatever display the visitor has.
 *
 * Every earlier perf pass measured headless Chromium at 60 Hz. A MacBook
 * with ProMotion draws at 120 Hz, which halves the time a frame may take
 * (8.3 ms), and nothing in the game knew which display it was on. This file
 * is the one place that does:
 *
 *   interval()   the display's refresh interval in ms, estimated from the
 *                shortest rAF gaps seen lately and snapped to a common rate
 *                (60, 75, 90, 100, 120, 144, 165, 240 Hz)
 *   cpuMs        main thread time of the last frame's noa render (the scene
 *                draw plus everything hooked on beforeRender/afterRender)
 *   gpuMs        GPU time of a recent frame, when the browser exposes
 *                EXT_disjoint_timer_query_webgl2 (Chrome does, Safari does not)
 *   summary()    p50/p95 frame time, fps and the rest, for F3 and /bug
 *
 * Allocation free per frame: fixed size ring buffers, sorted copies only on
 * summary(). One timer query in flight at a time, so it never stalls.
 */

const N = 240                     // frames kept, 2 s at 120 Hz
const deltas = new Float32Array(N)
const cpus = new Float32Array(N)
let head = 0, count = 0
let lastT = 0
let renderStart = 0

/* Refresh estimate: the smallest gaps over a window, so a GPU bound run at
 * 40 fps on a 120 Hz screen still reads 120 once any frame was fast, and a
 * genuinely 60 Hz screen never reads 120. Reset slowly so moving the window
 * to another display is picked up. */
const RATES = [60, 75, 90, 100, 120, 144, 165, 240]
let minGap = Infinity
let minGapAge = 0
let intervalMs = 1000 / 60

function snap(ms) {
  const hz = 1000 / ms
  let best = 60
  for (const r of RATES) if (Math.abs(r - hz) < Math.abs(best - hz)) best = r
  return 1000 / best
}

export const frameStats = {
  cpuMs: 0,
  /** Draw calls in the last frame (Babylon's counter only accumulates). */
  drawCalls: 0,
  gpuMs: 0,
  gpuAvailable: false,
  interval: () => intervalMs,
  /** Last frame gap in ms (0 before the second frame). */
  last: () => (count ? deltas[(head + N - 1) % N] : 0),
  summary,
  /** p50/p95 of the last `n` frame gaps. Allocates; not for per-frame use. */
  percentiles,
}

function percentiles(n = N, src = deltas) {
  const k = Math.min(n, count)
  if (!k) return { p50: 0, p95: 0, p99: 0 }
  const a = new Float32Array(k)
  for (let i = 0; i < k; i++) a[i] = src[(head + N - 1 - i) % N]
  a.sort()
  const at = (p) => +a[Math.min(k - 1, Math.floor(k * p))].toFixed(2)
  return { p50: at(0.5), p95: at(0.95), p99: at(0.99) }
}

let gpuName = ''
let engineRef = null
let sceneRef = null

function summary() {
  const f = percentiles()
  const c = percentiles(N, cpus)
  const eng = engineRef
  return {
    fpsP50: f.p50 ? Math.round(1000 / f.p50) : 0,
    fpsP95: f.p95 ? Math.round(1000 / f.p95) : 0,
    frameMsP50: f.p50, frameMsP95: f.p95, frameMsP99: f.p99,
    cpuMsP50: c.p50, cpuMsP95: c.p95,
    gpuMs: frameStats.gpuAvailable ? +frameStats.gpuMs.toFixed(2) : null,
    refreshHz: Math.round(1000 / intervalMs),
    drawCalls: frameStats.drawCalls,
    activeMeshes: sceneRef?.getActiveMeshes?.().length ?? null,
    renderWidth: eng?.getRenderWidth?.() ?? null,
    renderHeight: eng?.getRenderHeight?.() ?? null,
    hardwareScaling: eng?.getHardwareScalingLevel?.() ?? null,
    devicePixelRatio: typeof devicePixelRatio === 'number' ? devicePixelRatio : 1,
    gpu: gpuName,
    frames: count,
  }
}

/**
 * Hook into noa's render. Call once after the Engine exists.
 */
export function installFrameStats(noa) {
  const scene = noa.rendering.getScene()
  const engine = scene.getEngine()
  engineRef = engine
  sceneRef = scene
  const gl = engine._gl
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info')
    gpuName = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER))
  } catch { gpuName = 'unknown' }

  /* GPU timer: one query at a time, begun around scene.render. */
  let timer = null
  try { timer = gl.getExtension('EXT_disjoint_timer_query_webgl2') } catch { timer = null }
  frameStats.gpuAvailable = !!timer
  let query = null
  let open = false

  noa.on('beforeRender', () => {
    const t = performance.now()
    if (lastT) {
      const d = t - lastT
      /* A hidden tab or a breakpoint is not a frame. */
      if (d < 250) {
        deltas[head] = d
        cpus[head] = frameStats.cpuMs
        head = (head + 1) % N
        if (count < N) count++
        if (d < minGap) minGap = d
        if (++minGapAge > 600) {      // about 5 s at 120 Hz
          if (minGap < Infinity) intervalMs = snap(minGap)
          minGap = Infinity
          minGapAge = 0
        } else if (count === 30 || count === 120) intervalMs = snap(minGap)
      }
    }
    lastT = t
    renderStart = t
    if (timer && !query) {
      query = gl.createQuery()
      gl.beginQuery(timer.TIME_ELAPSED_EXT, query)
      open = true
    }
  })
  let drawsBefore = 0
  noa.on('afterRender', () => {
    frameStats.cpuMs = performance.now() - renderStart
    const draws = engine._drawCalls?.current ?? 0
    frameStats.drawCalls = draws - drawsBefore
    drawsBefore = draws
    if (!timer || !query) return
    if (open) { gl.endQuery(timer.TIME_ELAPSED_EXT); open = false; return }
    if (gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) {
      if (!gl.getParameter(timer.GPU_DISJOINT_EXT)) {
        const ms = gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6
        frameStats.gpuMs = frameStats.gpuMs ? frameStats.gpuMs * 0.8 + ms * 0.2 : ms
      }
      gl.deleteQuery(query)
      query = null
    }
  })
  return frameStats
}
