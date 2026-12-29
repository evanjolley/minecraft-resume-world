/*
 * Player options, the ones the Options screen can actually change, saved to
 * localStorage the way vanilla saves options.txt.
 *
 * One small store rather than each module keeping its own: the FOV is read by
 * physics.js, sensitivity by inputLock.js, volumes by sounds.js, GUI scale by
 * the stylesheet. Each reader asks here or subscribes; menu.js only writes.
 *
 * Defaults are vanilla 1.21's options.txt defaults except render distance,
 * which keeps this world's own 8 (vanilla 12) because the chunk budget in
 * main.js was sized for it.
 */
import { TOUCH_UI } from './touchUi.js'

const KEY = 'mc-options-v1'

export const DEFAULTS = {
  fov: 70,               // degrees, slider 30..110
  renderDistance: 8,     // vanilla chunks (16 blocks), slider 2..32
  // 0 = Auto, else 1..4. Vanilla's default is Auto; this stays at 2, the
  // scale every HUD layout spec was written against (recorded deviation).
  guiScale: 2,
  sensitivity: 0.5,      // vanilla mouseSensitivity, 0..1, shown as 0..200%
  invertMouse: false,
  viewBobbing: true,
  // Render scale, src/renderScale.js: 0 = Auto (100% unless the GPU falls
  // behind), else a fixed 50 / 75 / 100 percent. Not a vanilla option.
  renderScale: 0,
  fullscreen: false,
  volume: {
    master: 1, music: 1, records: 1, weather: 1, blocks: 1,
    hostile: 1, neutral: 1, players: 1, ambient: 1, voice: 1,
  },
  keys: {},              // action -> KeyboardEvent.code, only the rebound ones
}

function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}')
    return {
      ...DEFAULTS, ...raw,
      volume: { ...DEFAULTS.volume, ...(raw.volume || {}) },
      keys: { ...(raw.keys || {}) },
    }
  } catch {
    return structuredClone(DEFAULTS)
  }
}

const state = load()
const listeners = new Set()

export const settings = {
  get: (k) => state[k],
  all: () => structuredClone(state),
  set(k, v) {
    state[k] = v
    save()
    for (const fn of listeners) fn(k, v, state)
  },
  setVolume(cat, v) {
    state.volume[cat] = v
    save()
    for (const fn of listeners) fn('volume', state.volume, state)
  },
  setKey(action, code) {
    if (code == null) delete state.keys[action]
    else state.keys[action] = code
    save()
    for (const fn of listeners) fn('keys', state.keys, state)
  },
  /** fn(key, value, state). Returns an unsubscribe. */
  onChange(fn) { listeners.add(fn); return () => listeners.delete(fn) },
  reset() {
    Object.assign(state, structuredClone(DEFAULTS))
    save()
    for (const k of Object.keys(DEFAULTS)) for (const fn of listeners) fn(k, state[k], state)
  },
}

function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)) } catch { /* private mode */ }
}

/*
 * Vanilla MouseHandler.turnPlayer: f = s * 0.6 + 0.2, turn = f^3 * 8 per
 * pixel. Returned as a multiplier on noa's own default, with vanilla's 100%
 * (s = 0.5, f = 0.5) as 1.0, so the default feel is unchanged.
 */
export const sensitivityMult = (s) => ((s * 0.6 + 0.2) / 0.5) ** 3

/*
 * Vanilla Window.calculateScale: the largest whole scale (up to the chosen
 * one, any when Auto) at which the screen is still 320 x 240 GUI pixels.
 */
export function effectiveGuiScale(choice, w = window.innerWidth, h = window.innerHeight) {
  /* A phone measures in CSS pixels at 3x, so vanilla's 320 x 240 floor would
   * leave a landscape phone (about 390 tall) on scale 1: a hotbar a thumb can
   * barely hit. Touch screens use Pocket Edition's smaller floor instead, which
   * puts every phone on 2. Desktop is untouched. */
  const [minW, minH] = TOUCH_UI ? [280, 160] : [320, 240]
  let i = 1
  while (i !== choice && i < w && i < h && w / (i + 1) >= minW && h / (i + 1) >= minH) i++
  return i
}

/* Slider labels, vanilla's wording. */
export const label = {
  fov: (v) => `FOV: ${v === 70 ? 'Normal' : v === 110 ? 'Quake Pro' : v}`,
  renderDistance: (v) => `Render Distance: ${v} chunks`,
  renderScale: (v) => `Render Scale: ${v ? `${v}%` : 'Auto'}`,
  guiScale: (v) => `GUI Scale: ${v === 0 ? 'Auto' : v}`,
  sensitivity: (v) => `Sensitivity: ${v === 0 ? '*yawn*' : v === 1 ? 'HYPERSPEED!!!' : `${Math.round(v * 200)}%`}`,
  volume: (name, v) => `${name}: ${v === 0 ? 'OFF' : `${Math.round(v * 100)}%`}`,
  onOff: (name, v) => `${name}: ${v ? 'ON' : 'OFF'}`,
}
