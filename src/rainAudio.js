// Synthesised rain bed (Mojang samples are not shipped). Uses sounds.js's AudioContext, never its own.

// Vanilla rain volume 0.2, 0.1 sheltered, scaled for a continuous bed.
const RAIN_GAIN = 0.17
const SHELTERED_GAIN = 0.07

const OPEN_CUTOFF = 5200
const SHELTERED_CUTOFF = 700

const SMOOTH_SECONDS = 1.5

function noiseBuffer(ctx, seconds = 2) {
  const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate)
  const d = buf.getChannelData(0)
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  return buf
}

/**
 * @param {object|null} sounds  the module from sounds.js, for its AudioContext.
 *   Null, or a context that never appears, leaves every method a no-op.
 */
export function createRainAmbience(sounds) {
  let ctx = null
  let source = null
  let filter = null
  let gain = null
  let level = 0
  let sheltered = false

  // Built lazily: the context exists only after a user gesture.
  function ensure() {
    if (gain) return true
    const c = sounds?.context
    if (!c || c.state !== 'running') return false
    ctx = c
    source = ctx.createBufferSource()
    source.buffer = noiseBuffer(ctx)
    source.loop = true
    filter = ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = OPEN_CUTOFF
    // Flat resonance: a peak would make noise whistle.
    filter.Q.value = 0.4
    gain = ctx.createGain()
    gain.gain.value = 0
    source.connect(filter).connect(gain).connect(ctx.destination)
    // A source cannot be restarted, so the gain is the switch.
    source.start()
    return true
  }

  const apply = () => {
    if (!gain) return
    // Applies category volume itself; this graph skips the master node.
    const target = level * (sheltered ? SHELTERED_GAIN : RAIN_GAIN) * (sounds?.categoryVolume?.('weather') ?? 1)
    const cutoff = sheltered ? SHELTERED_CUTOFF : OPEN_CUTOFF
    const t = ctx.currentTime
    // setTargetAtTime: per-tick ramps would fight each other.
    gain.gain.setTargetAtTime(target, t, SMOOTH_SECONDS / 3)
    filter.frequency.setTargetAtTime(cutoff, t, SMOOTH_SECONDS / 3)
  }

  return {
    /**
     * @param {number} v 0..1, the rain level.
     * @param {boolean} under true when the player has a roof over them, which
     *   is vanilla's weather.rain.above case: quieter and much duller.
     */
    setLevel(v, under = false) {
      level = v < 0 ? 0 : v > 1 ? 1 : v
      sheltered = under
      if (level <= 0 && !gain) return
      if (!ensure()) return
      apply()
    },

    /**
     * One thunderclap: a noise burst under a sweeping lowpass, which is what
     * distance does to a real one -- the high end arrives first and the low
     * end is all that is left by the time it has travelled.
     *
     * @param {number} distance 0 (overhead) .. 1 (far off).
     */
    thunder(distance = 0.3) {
      if (!ensure()) return
      const t = ctx.currentTime
      const length = 2.5 + distance * 2.5
      const src = ctx.createBufferSource()
      src.buffer = noiseBuffer(ctx, length)
      const lp = ctx.createBiquadFilter()
      lp.type = 'lowpass'
      lp.Q.value = 0.7
      lp.frequency.setValueAtTime(2600 - distance * 2000, t)
      lp.frequency.exponentialRampToValueAtTime(90, t + length)
      const g = ctx.createGain()
      const peak = 0.55 * (1 - distance * 0.6)
      g.gain.setValueAtTime(0, t)
      g.gain.linearRampToValueAtTime(peak, t + 0.04 + distance * 0.3)
      g.gain.exponentialRampToValueAtTime(0.0001, t + length)
      src.connect(lp).connect(g).connect(ctx.destination)
      src.start(t)
      src.stop(t + length)
      src.onended = () => { try { g.disconnect() } catch { /* already gone */ } }
    },

    get running() { return !!gain },

    dispose() {
      if (!gain) return
      try { source.stop() } catch { /* never started */ }
      gain.disconnect()
      gain = null
    },
  }
}
