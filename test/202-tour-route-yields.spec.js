import { test, expect } from '@playwright/test'
import { findPath, findPathAsync } from '../src/tour.js'

// The tour's route search must not hold the main thread. In a local probe a take_to_place to Omaha searched in
// one synchronous block right after the trip (about 0.9 s for a far or hopeless target, 4.9M solid probes).

const inRing = (x, z) => Math.max(Math.abs(x - 300), Math.abs(z)) === 4
const sink = new Int32Array(1)
// Flat ground with a closed ring of wall round the target, so every search spends its whole node budget.
// Each probe is slowed a little, as noa's chunk lookups are, so the search is long enough to measure.
const walled = (x, y, z) => {
  for (let i = 0; i < 20; i++) sink[0] = sink[0] * 31 + x + y + z + i
  return y <= 0 || (y <= 3 && inRing(x, z))
}
const wallAt5 = (x, y, z) => y <= 0 || (x === 5 && Math.abs(z) <= 3 && y <= 2)

// Longest gap between zero-delay timers while `work` runs.
async function worstGap(work) {
  let worst = 0
  let last = performance.now()
  let beating = true
  const beat = () => {
    const now = performance.now()
    worst = Math.max(worst, now - last)
    last = now
    if (beating) setTimeout(beat, 0)
  }
  setTimeout(beat, 0)
  const value = await work()
  beating = false
  return { worst, value }
}

test('a hopeless tour route yields the main thread while it searches', async () => {
  const args = { from: [0.5, 1, 0.5], to: [300.5, 0.5], solidAt: walled, radius: 0.5, maxNodes: 60_000 }

  const t = performance.now()
  expect(findPath(args)).toBeNull()
  const blocking = performance.now() - t

  const t2 = performance.now()
  const { worst, value } = await worstGap(() => findPathAsync(args))
  const sliced = performance.now() - t2

  expect(value).toBeNull()
  // Only meaningful if the blocking search is long enough to freeze a frame.
  expect(blocking).toBeGreaterThan(100)
  expect(worst).toBeLessThan(50)
  // Slicing costs little.
  expect(sliced).toBeLessThan(blocking * 3 + 200)
})

test('the sliced search finds the same route, and stops when the tour is aborted', async () => {
  const args = { from: [0.5, 1, 0.5], to: [10.5, 0.5], solidAt: wallAt5, radius: 0.5 }
  expect(await findPathAsync(args)).toEqual(findPath(args))

  const ac = new AbortController()
  const p = findPathAsync({ from: [0.5, 1, 0.5], to: [300.5, 0.5], solidAt: walled, radius: 0.5, signal: ac.signal })
  setTimeout(() => { ac.abort() }, 5)
  const t = performance.now()
  expect(await p).toBeNull()
  expect(performance.now() - t).toBeLessThan(200)
})
