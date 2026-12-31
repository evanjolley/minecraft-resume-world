// GPU pixels per CSS pixel. noa renders at CSS size by default (100%). Setting renderScale: 0 = Auto, or 50 / 75 / 100 fixed.
// Auto steps 100, 85, 70, 55 down only when the GPU is the bottleneck (timer query over 85% of a frame ~1.5 s; without one, low fps with a light main thread),
// and back up under 60% for 4 s, at most one step per 3 s. Off under navigator.webdriver unless ?autoscale=1.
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
      // A gap of several frames is a main-thread hitch, not fill rate.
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
    get: current,
    mode: () => (mode ? mode : 'auto'),
    autoAllowed: () => autoAllowed,
    set: (v) => settings.set('renderScale', v),
    changes: () => changes.slice(),
    _forceStep(i) { step = Math.max(0, Math.min(STEPS.length - 1, i)); lastChange = performance.now(); apply() },
  }
}
