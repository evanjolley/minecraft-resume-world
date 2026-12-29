/*
 * Render scale: how many pixels the GPU draws per CSS pixel of canvas.
 *
 * WHERE IT STARTS. noa builds Babylon's Engine without adaptToDeviceRatio,
 * so the canvas already renders at CSS size, 1 pixel per CSS pixel, on
 * Retina too (a 16" MacBook at 1728x1117 draws 1.9 MP, not 7.7 MP). That is
 * 100% here and it is the default: nothing about the picture changes unless
 * the visitor asks or the GPU cannot keep up.
 *
 * THE SETTING (Options > Video Settings > Render Scale), saved as
 * `renderScale`: 0 = Auto (the default), or 50 / 75 / 100 percent fixed.
 *
 * AUTO only ever goes DOWN from 100% and back up to it, never above. It
 * acts when the GPU is the bottleneck, not the main thread: a frame that is
 * slow because of chunk meshing gets no faster with fewer pixels, it only
 * gets blurrier. The signal, in order of trust:
 *   - GPU time from the timer query (Chrome), against the display's refresh
 *     interval: over 85% of a frame for about 1.5 s means lower one step
 *   - without a timer (Safari): frames running at under 70% of the refresh
 *     rate while the main thread's part of a frame is under half of one
 * Raising back needs the GPU (projected to the next step up) under 60% of
 * a frame for 4 s, and a step never repeats within 3 s, so it does not
 * flap. Steps: 100, 85, 70, 55 percent.
 *
 * NOT UNDER AUTOMATION by default (navigator.webdriver): the test suite runs
 * on a software rasteriser at a few fps, Auto would halve its resolution, and
 * every pixel assertion would be testing a different picture. `?autoscale=1`
 * turns it on for the perf spec that tests it.
 */
import { settings } from './settings.js'
import { frameStats } from './frameStats.js'

const STEPS = [1, 0.85, 0.7, 0.55]
const LOWER_AFTER_MS = 1500
const RAISE_AFTER_MS = 4000
const COOLDOWN_MS = 3000

export function installRenderScale(noa) {
  const engine = noa.rendering.getScene().getEngine()
  const params = new URLSearchParams(location.search)
  const autoAllowed = !navigator.webdriver || params.get('autoscale') === '1'

  let step = 0                 // index into STEPS while Auto
  let mode = 0                 // 0 = Auto, else fixed percent
  let pressureSince = 0
  let reliefSince = 0
  let lastChange = 0
  const changes = []           // recent auto changes, for /bug and the spec

  const current = () => (mode ? mode / 100 : STEPS[step])
  function apply() {
    const s = current()
    const level = 1 / s
    if (Math.abs(engine.getHardwareScalingLevel() - level) > 1e-6) engine.setHardwareScalingLevel(level)
  }
  function setMode(v) {
    mode = [50, 75, 100].includes(v) ? v : 0
    if (!mode) step = 0
    pressureSince = reliefSince = 0
    apply()
  }
  setMode(settings.get('renderScale') ?? 0)
  settings.onChange((k, v) => { if (k === 'renderScale') setMode(v) })

  noa.on('afterRender', () => {
    if (mode || !autoAllowed) return
    const now = performance.now()
    const interval = frameStats.interval()
    const gap = frameStats.last()
    if (!gap) return
    let pressure, relief
    if (frameStats.gpuAvailable && frameStats.gpuMs > 0) {
      const g = frameStats.gpuMs
      pressure = g > interval * 0.85
      const s = STEPS[step], up = STEPS[Math.max(0, step - 1)]
      relief = g * (up * up) / (s * s) < interval * 0.6
    } else {
      /* A gap of several frames is a main thread hitch (a chunk call, the
       * travel fade's boosted ticks), not fill rate, so it never counts. */
      pressure = gap > interval / 0.7 && gap < interval * 3 && frameStats.cpuMs < interval * 0.5
      relief = gap < interval * 1.15
    }
    pressureSince = pressure ? (pressureSince || now) : 0
    reliefSince = relief ? (reliefSince || now) : 0
    if (now - lastChange < COOLDOWN_MS) return
    if (pressureSince && now - pressureSince > LOWER_AFTER_MS && step < STEPS.length - 1) {
      step++
    } else if (reliefSince && now - reliefSince > RAISE_AFTER_MS && step > 0) {
      step--
    } else return
    lastChange = now
    pressureSince = reliefSince = 0
    changes.push({ t: Math.round(now), scale: STEPS[step] })
    if (changes.length > 20) changes.shift()
    apply()
  })

  return {
    /** The scale in use now, 0.5..1. */
    get: current,
    /** 'auto' or the fixed percent. */
    mode: () => (mode ? mode : 'auto'),
    autoAllowed: () => autoAllowed,
    /** Same as the Options slider: 0 = Auto, or 50 / 75 / 100. Saved. */
    set: (v) => settings.set('renderScale', v),
    changes: () => changes.slice(),
    /** For the perf spec: force the auto step (index into STEPS). */
    _forceStep(i) { step = Math.max(0, Math.min(STEPS.length - 1, i)); lastChange = performance.now(); apply() },
  }
}
