// Black screen diagnosis. Each full-screen layer that can fill the view gets its own color (LAYER_COLORS), so one
// screenshot names it. Twice a second the detector reads five pixels right after a render (so it works with
// preserveDrawingBuffer off) and checks the overlays; a cause held for HOLD_MS while playing shows a corner panel
// with renderState and files one auto-black /bug per cause. docs/STATUS.md has the same table.

// clearColor is not recolored: it is the sky under water and behind the dome, so it is named by matching instead.
export const LAYER_COLORS = {
  body: '#00c000',        // page background: the canvas is gone, hidden or zero-sized
  canvas: '#ff8000',      // canvas CSS background: the WebGL buffer is transparent (never drawn, context lost)
  travelFade: '#000080',  // #travel-fade, held about 300 ms on every trip
}
const NAMES = {
  body: 'green = page background (no canvas on screen)',
  canvas: 'orange = canvas background (WebGL buffer empty)',
  contextLost: 'WebGL context lost',
  renderDrift: 'render position far from feet (camera drawn elsewhere, e.g. world origin)',
  travelFade: 'navy = travel fade stuck opaque',
  travelStuck: 'navy = trip under way for too long (travel never finished)',
  noFrames: 'no frame drawn (last frame frozen)',
  clearColor: 'clearColor only (no mesh drawn)',
  black: 'black frame (meshes drawn, all black)',
}
const CHECK_MS = 500
const HOLD_MS = 2000
const SPOTS = [[0.5, 0.5], [0.15, 0.15], [0.85, 0.15], [0.15, 0.85], [0.85, 0.85]]
const TOL = 10
const DRIFT_MAX = 8
// A trip may hold the fade while a POI world is built, so during one the fade counts only past this.
export const TRAVEL_STUCK_MS = 8000

// renderFeet is local to noa's rebased origin (worldOriginOffset), so near [0, 0, 0] is normal; it is compared
// with feet after adding the offset back.
function drift(st, off) {
  const [a, b] = [st.feet, st.renderFeet].map((v) => v?.map(Number))
  return a && b ? Math.hypot(a[0] - b[0] - off[0], a[1] - b[1] - off[1], a[2] - b[2] - off[2]) : 0
}

const near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) <= TOL)

function readSpots(scene, gl) {
  const w = gl.drawingBufferWidth
  const h = gl.drawingBufferHeight
  const px = new Uint8Array(4)
  const pts = SPOTS.map(([fx, fy]) => {
    gl.readPixels(Math.floor(fx * (w - 1)), Math.floor(fy * (h - 1)), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px)
    return [...px]
  })
  return { pts, meshes: scene.getActiveMeshes().length }
}

function onScreen(canvas) {
  if (!canvas?.isConnected) return false
  const box = canvas.getBoundingClientRect()
  return box.width > 0 && box.height > 0 && getComputedStyle(canvas).display !== 'none'
}

// Causes that need no pixels: an opaque fade, no canvas on screen, a lost context, or no frames at all.
function layerCause(canvas, st, off, fadeSince) {
  const fade = document.querySelector('#travel-fade')
  if (fade && fade.style.visibility !== 'hidden' && Number(getComputedStyle(fade).opacity) > 0.95) {
    if (!st.travelling) return 'travelFade'
    if (fadeSince()) return 'travelStuck'
  }
  if (!onScreen(canvas)) return 'body'
  if (st.contextLost) return 'contextLost'
  if (drift(st, off) > DRIFT_MAX) return 'renderDrift'
  return st.msSinceRender > HOLD_MS ? 'noFrames' : null
}

function pixelCause(sample, clearColor) {
  const p0 = sample?.pts[0]
  if (!p0 || sample.pts.some((p) => !near(p, p0))) return null
  if (p0[3] < 16) return 'canvas'
  const clear = [clearColor.r, clearColor.g, clearColor.b].map((v) => Math.round(v * 255))
  if (sample.meshes === 0 && near(p0.slice(0, 3), clear)) return 'clearColor'
  return Math.max(p0[0], p0[1], p0[2]) < 6 ? 'black' : null
}

// tickProfile.js: the slowest tick parts in the last 10 s, first so the 1000 character report keeps them.
const slowTicks = (st) => st.slowTicks?.slice(0, 3) ?? null

function tripInfo(st) {
  const t = window.game?.travel
  return { travelling: st.travelling, tripMs: t?.tripMs?.() ?? null, tripStep: t?.tripStep?.() ?? null }
}

function summary(cause, st, { sample, scene, off }) {
  const f = st.fade
  return {
    cause, slowTicks: slowTicks(st), layer: NAMES[cause], feet: st.feet, renderFeet: st.renderFeet, originOffset: off,
    drift: +drift(st, off).toFixed(2),
    camera: st.camera?.pos, zoom: st.camera?.zoom, paused: st.paused, framePart: st.framePart,
    msSinceRender: st.msSinceRender, fade: f ? `${f.opacity}/${f.computed}/${f.visibility}` : null,
    ...tripInfo(st),
    contextLost: st.contextLost, chunkBacklog: window.game?.chunkBudget?.backlog?.() ?? null,
    pixel: sample?.pts[0] ?? null, meshes: sample?.meshes ?? null,
    clearColor: scene.clearColor.asArray().map((v) => +v.toFixed(3)),
  }
}

function makePanel() {
  const panel = document.createElement('div')
  panel.id = 'black-diag'
  panel.style.cssText = 'position:fixed;right:8px;bottom:8px;z-index:2147483646;max-width:360px;padding:8px;'
    + 'background:#fff;color:#000;font:11px/1.35 ui-monospace,monospace;white-space:pre-wrap;user-select:text;'
  const pre = document.createElement('pre')
  pre.style.margin = '0 0 6px'
  const btn = document.createElement('button')
  btn.textContent = 'Copy'
  const copy = async () => {
    try { await navigator.clipboard.writeText(panel.dataset.text ?? '') } catch { /* select the text by hand */ }
  }
  btn.addEventListener('click', () => { void copy() })
  panel.append(pre, btn)
  document.body.append(panel)
  return panel
}

export function installBlackScreen(noa, { watchdog, bug, enabled = !navigator.webdriver } = {}) {
  const scene = noa.rendering.getScene()
  const engine = scene.getEngine()
  const api = { enabled, cause: null, since: 0, reported: new Set() }
  let sample = null
  let wantSample = true
  let panel = null
  document.documentElement.style.background = LAYER_COLORS.body
  document.body.style.background = LAYER_COLORS.body
  const canvas0 = engine.getRenderingCanvas()
  if (canvas0) canvas0.style.background = LAYER_COLORS.canvas

  // Checked from the timer and from frames: live Chrome once stopped firing timers while frames ran on.
  let lastCheck = 0
  scene.onAfterRenderObservable.add(() => {
    if (api.enabled && performance.now() - lastCheck > CHECK_MS * 2) safeCheck()
    if (!wantSample || !api.enabled) return
    wantSample = false
    try { sample = readSpots(scene, engine._gl) } catch { sample = null }
  })
  const hide = () => { if (panel) panel.style.display = 'none' }

  // Fade opaque while a trip runs: since when, so travelStuck needs TRAVEL_STUCK_MS of it.
  let tripFadeSince = 0
  const tripFadeLong = () => {
    const now = performance.now()
    if (!tripFadeSince) tripFadeSince = now
    return now - tripFadeSince > TRAVEL_STUCK_MS - HOLD_MS
  }

  const noteTripFade = (asked) => { if (!asked) tripFadeSince = 0 }

  function check() {
    lastCheck = performance.now()
    wantSample = true
    if (!api.enabled || document.hidden || noa._paused) { api.cause = null; tripFadeSince = 0; hide(); return }
    const st = watchdog.state()
    const off = [...noa.worldOriginOffset]
    const asked = { fade: false }
    const cause = layerCause(engine.getRenderingCanvas(), st, off, () => { asked.fade = true; return tripFadeLong() })
      ?? pixelCause(sample, scene.clearColor)
    noteTripFade(asked.fade)
    const now = performance.now()
    if (cause !== api.cause) { api.cause = cause; api.since = now }
    if (!cause) { hide(); return }
    if (now - api.since < HOLD_MS) return
    const info = summary(cause, st, { sample, scene, off })
    if (!panel?.isConnected) panel = makePanel()
    panel.dataset.text = JSON.stringify(info, null, 1)
    panel.dataset.cause = cause
    panel.firstChild.textContent = `${info.layer}\n${panel.dataset.text}`
    panel.style.display = ''
    if (api.reported.has(cause)) return
    api.reported.add(cause)
    console.warn(`[black] ${info.layer}`)
    void bug?.send(`[auto-black] ${cause}: ${JSON.stringify(info)}`.slice(0, 1000))
  }
  function safeCheck() {
    try { check() } catch (error) { lastCheck = performance.now(); console.warn('[black] check failed', error) }
  }
  setInterval(safeCheck, CHECK_MS)
  return api
}
