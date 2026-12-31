// Audio capture. Headless Chromium has no audio device, so this patches AudioBufferSourceNode start/connect to watch the graph, and fingerprints decoded PCM to name each sample. sounds.lastPlayed alone misses fetch and decode failures.

// KeyZ is bound to nothing; the autoplay gate needs a trusted gesture.
const GESTURE_KEY = 'KeyZ'

/**
 * Patch the page's audio graph and build the fingerprint table.
 * @returns a handle: `drain()`, `clear()`, `dispose()`. Dispose before the page goes to another spec.
 */
export async function armAudio(page) {
  await page.evaluate(() => {
    if (window.__audio) return
    const proto = AudioBufferSourceNode.prototype
    const original = { start: proto.start, connect: proto.connect }

    // connect() remembers the pooled gain node, whose value is the mix.
    proto.connect = function (dest, ...rest) {
      this.__dest = dest
      return original.connect.call(this, dest, ...rest)
    }
    proto.start = function (...args) {
      window.__audio.records.push({
        print: this.buffer ? window.__audio.print(this.buffer) : null,
        rate: this.playbackRate.value,
        gain: this.__dest && this.__dest.gain ? this.__dest.gain.value : null,
      })
      return original.start.apply(this, args)
    }

    window.__audio = {
      records: [],
      restore() { proto.start = original.start; proto.connect = original.connect },
      // Length alone collides, so fold in strided PCM (every 97th frame separates all samples).
      print(b) {
        const d = b.getChannelData(0)
        let h = b.length * 31 + b.numberOfChannels
        for (let i = 0; i < d.length; i += 97) h = (h * 33 + Math.round(d[i] * 1e6)) | 0
        return `${b.length}:${h}`
      },
      names: new Map(),
      all: [],
    }
  })

  // No context without a gesture; a suspended one makes play() a silent no-op.
  await page.keyboard.press(GESTURE_KEY)
  await page.waitForFunction(() => window.game.sounds.state === 'running',
    null, { timeout: 15_000, polling: 50 })
  await page.waitForFunction(() => window.game.sounds.decoded > 0,
    null, { timeout: 15_000, polling: 50 })

  await page.evaluate(async () => {
    if (window.__audio.names.size) return
    const sounds = window.game.sounds
    window.__audio.all = manifestNames(sounds.manifest)
    for (const name of window.__audio.all) {
      const res = await fetch(`/sounds/${name}.ogg`)
      const buf = await sounds.context.decodeAudioData(await res.arrayBuffer())
      const key = window.__audio.print(buf)
      const seen = window.__audio.names.get(key)
      // Collisions recorded as a|b, not resolved.
      window.__audio.names.set(key, seen ? `${seen}|${name}` : name)
    }

    function manifestNames(m) {
      const out = []
      for (const [group, sets] of Object.entries(m.groups)) {
        for (const [set, count] of Object.entries(sets)) {
          for (let i = 1; i <= count; i++) out.push(`${set}/${group}${i}`)
        }
      }
      for (const paths of Object.values(m.sets ?? {})) out.push(...paths)
      return out
    }
  })

  return {
    names: () => page.evaluate(() => [...window.__audio.all]),

    collisions: () => page.evaluate(() =>
      [...window.__audio.names.values()].filter(v => v.includes('|'))),

    drain: () => page.evaluate(() => window.__audio.records.splice(0).map(r => ({
      ...r,
      name: window.__audio.names.get(r.print) ?? `unknown:${r.print}`,
    }))),

    clear: () => page.evaluate(() => { window.__audio.records.length = 0 }),

    dispose: () => page.evaluate(() => {
      if (!window.__audio) return
      window.__audio.restore()
      delete window.__audio
    }),
  }
}
