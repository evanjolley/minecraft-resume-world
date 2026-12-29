/*
 * View bobbing, GameRenderer.bobView, shared by the camera (perspective.js)
 * and the first-person hand (heldItem.js).
 *
 * Vanilla applies the same transform to the world's pose stack and, again,
 * to the hand's, both in view space:
 *
 *   f1 = -(walkDist + (walkDist - walkDistO) * partial) * PI
 *   g  = lerp(partial, oBob, bob)
 *   translate(sin(f1) * g * 0.5, -abs(cos(f1) * g), 0)
 *   rotateZ(sin(f1) * g * 3 deg)
 *   rotateX(abs(cos(f1 - 0.2) * g) * 5 deg)
 *
 * with Entity.move's walkDist += horizontal distance * 0.6 and Player.aiStep's
 * bob += (target - bob) * 0.4 a tick, target = min(0.1, horizontal blocks a
 * tick) on the ground and not swimming, else 0. Walking settles bob at 0.1,
 * so the view drops at most a tenth of a block and rolls 0.3 degrees.
 *
 * Kept in its own module because both consumers need the same numbers on
 * the same frame, and perspective.js imports heldItem.js, so a getter on
 * either would be a cycle.
 */
import { settings } from './settings.js'

const BOB = {
  WALK_DIST_GAIN: 0.6,
  BOB_LERP: 0.4,
  BOB_CAP: 0.1,
  ROLL_DEG: 3,
  PITCH_DEG: 5,
}

const state = { walkDist: 0, walkDistO: 0, bob: 0, oBob: 0 }

/**
 * One vanilla tick's worth of bookkeeping, resampled to the caller's tick.
 * @param moved horizontal blocks moved this tick
 * @param secs  tick length
 * @param grounded on the ground, alive and not swimming
 */
export function tickViewBob(moved, secs, grounded) {
  /* A NaN here would stay in walkDist forever and with it the camera
   * (renderWatchdog.js): a non-finite step is no step. */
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


/** For renderWatchdog.js: the raw state, and a reset to standing still. */
export const viewBobState = () => state
export function resetViewBob() { state.walkDist = state.walkDistO = state.bob = state.oBob = 0 }
