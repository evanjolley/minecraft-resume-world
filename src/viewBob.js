// View bobbing, GameRenderer.bobView, shared by the camera and the hand (own module to avoid an import cycle).
// walkDist += distance * 0.6; bob += (min(0.1, blocks a tick) - bob) * 0.4 a tick on the ground.
import { settings } from './settings.js'

const BOB = {
  WALK_DIST_GAIN: 0.6,
  BOB_LERP: 0.4,
  BOB_CAP: 0.1,
  ROLL_DEG: 3,
  PITCH_DEG: 5,
}

const state = { walkDist: 0, walkDistO: 0, bob: 0, oBob: 0 }

/** moved: horizontal blocks this tick. grounded: on the ground, alive and not swimming. */
export function tickViewBob(moved, secs, grounded) {
  // A NaN would stick in walkDist and the camera forever.
  if (!Number.isFinite(moved)) moved = 0
  if (!Number.isFinite(secs) || secs < 0) secs = 0
  const ticks = secs * 20
  state.walkDistO = state.walkDist
  state.oBob = state.bob
  state.walkDist += moved * BOB.WALK_DIST_GAIN
  const perTick = ticks > 0 ? moved / ticks : 0
  const target = grounded ? Math.min(BOB.BOB_CAP, perTick) : 0
  state.bob += (target - state.bob) * (1 - (1 - BOB.BOB_LERP) ** ticks)
}

/** The bobView transform in Minecraft's view space; zeros when the option is off. */
export function bobViewAt(partial) {
  if (!settings.get('viewBobbing')) return { x: 0, y: 0, roll: 0, pitch: 0, g: 0, f1: 0 }
  const f1 = -(state.walkDist + (state.walkDist - state.walkDistO) * partial) * Math.PI
  const g = state.oBob + (state.bob - state.oBob) * partial
  const deg = Math.PI / 180
  return {
    x: Math.sin(f1) * g * 0.5,
    y: -Math.abs(Math.cos(f1) * g),
    roll: Math.sin(f1) * g * BOB.ROLL_DEG * deg,
    pitch: Math.abs(Math.cos(f1 - 0.2) * g) * BOB.PITCH_DEG * deg,
    g, f1,
  }
}


export const viewBobState = () => state
export function resetViewBob() { state.walkDist = state.walkDistO = state.bob = state.oBob = 0 }
