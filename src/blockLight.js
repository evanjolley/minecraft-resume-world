import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase.js'
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer.js'
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData.js'
import { addWork } from './chunkBudget.js'
import { installInstanceLight } from './instanceLight.js'

// Block and sky light, after vanilla. See docs/lighting.md.
// A voxel renders at max(sky * daylight, block), per channel, with vanilla LightTexture's warm block colour; sky light at 15 falls straight down with no decay.
// noa is not forked: the store is a Map here and meshChunk is wrapped, then light is written into the finished buffers.
// Vertex alpha is the block lane and noaSkyLight the sky lane, both stored inverted (1 - level/15) so an unreached mesh renders as before.
// The two channels cannot be packed into one attribute because the GPU interpolates the packed value.

// Vanilla ClientLevel.getShade (1.21) per-face multipliers. A table, not a light, because a directional light cannot give +X and -X the same value.
export const MC_FACE_SHADE = {
  up: 1.0, down: 0.5, north: 0.8, south: 0.8, east: 0.6, west: 0.6,
}

// Module variable bound in hardBindForSubMesh, because frozen StandardMaterials never rewrite their material uniforms.
let terrainLevel = 1

export function setTerrainLight(value) {
  terrainLevel = value
}

export const EMISSION = {
  glowstone: 15,
  sea_lantern: 15,
  lava: 15,
  torch: 14,
  redstone_torch: 7,
  magma_block: 3,
  shroomlight: 15,
  jack_o_lantern: 15,
  ochre_froglight: 15,
  verdant_froglight: 15,
  pearlescent_froglight: 15,
  // Blocks.BEACON is 15, but the hub's beacons cost 7k flood pops (99-perf-budget). The beam is the look.
  beacon: 0,
  light: 15,
}

export const MAX_LIGHT = 15

// Stops sky light but not block light. The invisible barrier is opaque:false, so without this sky light lit the underside of the map.
const SKY_OPAQUE = ['barrier']

const SKY_ATTRIB = 'noaSkyLight'

// Vanilla's lightmap bottoms out around here rather than at black.
export const LIGHT_FLOOR = 0.05

const EMISSION_PREFIXES = [['lava', 15]]

class BlockLightPlugin extends MaterialPluginBase {
  constructor(material) {
    // Priority 210 runs after terrainAnimation.js's 200.
    super(material, 'NoaBlockLight', 210, { NOA_BLOCK_LIGHT: false })
    // Must be set before _enable, which reads it once; otherwise hardBindForSubMesh is never called.
    this.registerForExtraEvents = true
    this._enable(true)
  }

  // VERTEXALPHA makes vColor.a carry the mesher's alpha. Not mesh.hasVertexAlpha, which would move terrain to the transparent list. The alpha*=vColor.a line is deleted below.
  prepareDefines(defines) {
    defines['NOA_BLOCK_LIGHT'] = true
    defines['VERTEXALPHA'] = true
  }
  getClassName() { return 'NoaBlockLightPlugin' }

  // Name only, declared by hand in CUSTOM_FRAGMENT_DEFINITIONS. Babylon's own declaration tokens are absent from these shaders and fail silently.
  getUniforms() {
    return { ubo: [{ name: 'uDaylight' }] }
  }

  // Hard bind runs even for frozen materials.
  hardBindForSubMesh(uniformBuffer, scene, engine, subMesh) {
    // setFloat on the effect: this is a plain uniform with no UBO slot, so updateFloat would do nothing.
    const effect = subMesh?.effect
    if (effect) effect.setFloat('uDaylight', terrainLevel)
  }

  // Without this the attribute binds to nothing and reads 0, which hides the mistake as full sky.
  getAttributes(attributes) {
    if (!attributes.includes(SKY_ATTRIB)) attributes.push(SKY_ATTRIB)
  }

  getCustomCode(shaderType) {
    if (shaderType === 'vertex') {
      return {
        'CUSTOM_VERTEX_DEFINITIONS': `
          attribute float ${SKY_ATTRIB};
          varying float vNoaSkyDark;
        `,
        'CUSTOM_VERTEX_MAIN_END': `
          vNoaSkyDark = ${SKY_ATTRIB};
        `,
      }
    }
    if (shaderType !== 'fragment') return null
    return {
      // Not '': Babylon skips a falsy injection, so an empty string left the line in and terrain wrote alpha 1 - block/15.
      // The canvas then went see-through near lamps and its orange diagnostic background (blackScreen.js) read as a glow, by day too.
      '!alpha\\*=vColor\\.a;': '/* vertex alpha is the block light lane, not opacity */',
      // GLSL allows the declaration at file scope but not the assignment, hence two hooks.
      'CUSTOM_FRAGMENT_DEFINITIONS': `
        vec3 noaBaseCol;
        varying float vNoaSkyDark;
        uniform float uDaylight;
      `,
      'CUSTOM_FRAGMENT_UPDATE_DIFFUSE': `
        noaBaseCol = baseColor.rgb;
      `,
      // Before fog. The floor matches vanilla's lightmap, which never reaches black.
      'CUSTOM_FRAGMENT_BEFORE_FOG': `
        #ifdef NORMAL
          /*
           * The five-value table, branchless. For a unit normal the SQUARES of
           * the components sum to 1, so weighting each axis's constant by its
           * squared component is an exact lookup on an axis-aligned face and a
           * smooth blend on anything else -- which is what a 45-degree stair
           * or a torch wants anyway. The ternary is the only place up and down
           * have to be told apart, because y*y cannot.
           */
          vec3 noaN = normalize(vNormalW);
          vec3 noaAxis = noaN * noaN;
          float noaFace = noaAxis.x * ${MC_FACE_SHADE.east.toFixed(3)}
                        + noaAxis.z * ${MC_FACE_SHADE.north.toFixed(3)}
                        + noaAxis.y * (noaN.y >= 0.0
                            ? ${MC_FACE_SHADE.up.toFixed(3)}
                            : ${MC_FACE_SHADE.down.toFixed(3)});
        #else
          float noaFace = 1.0;
        #endif
        /*
         * AND HERE THE BABYLON LIGHTS ARE THROWN AWAY. color arrives holding
         * finalDiffuse * baseAmbientColor + specular + reflection, all of
         * which for terrain is one directional light's Lambert term plus a
         * scene ambient that froze solid on the first frame. Replacing it
         * outright rather than trying to correct it is what lets sky.js point
         * that light wherever entities need it: terrain no longer reads it.
         *
         * Rejected: DISABLELIGHTING, which expresses the same intent as a
         * define. It also clears Babylon's _needNormals, and NORMAL going
         * off takes vNormalW -- the table's only input -- with it.
         */
        color.rgb = noaBaseCol * uDaylight;
        /*
         * Vanilla LightTexture's block colour, warm at mid levels and white at
         * 15. Taken per channel against the sky term, so full sky at noon is
         * already the top of every channel and a lamp outdoors changes nothing.
         */
        float noaB = 1.0 - vColor.a;
        vec3 noaBlock = noaB * vec3(1.0, (noaB * 0.6 + 0.4) * 0.6 + 0.4, noaB * noaB * 0.6 + 0.4);
        color.rgb = max(color.rgb * (1.0 - vNoaSkyDark), noaBaseCol * noaBlock);
        color.rgb = max(color.rgb, noaBaseCol * ${LIGHT_FLOOR.toFixed(3)});
        /*
         * Face shade multiplies the LIGHT, last, so it scales the sky term,
         * the block term and the floor alike. That is vanilla's order --
         * texture * lightmap * shade -- and it is also the line that makes
         * the underside of a glowstone-lit ceiling dimmer than the floor under
         * it, which the old comment in this file listed as not done.
         */
        color.rgb *= noaFace;
      `,
    }
  }
}

function ensurePlugin(material) {
  if (!material || material._noaBlockLight) return
  material._noaBlockLight = true
  // A frozen material skips the isReady path that would compile the plugin in.
  const wasFrozen = material.isFrozen
  if (wasFrozen) material.unfreeze()
  material._noaBlockLightPlugin = new BlockLightPlugin(material)
  if (wasFrozen) material.freeze()
}

export function installBlockLight(noa, { ids = {} } = {}) {
  const world = noa.world
  const CS = world._chunkSize
  const CS2 = CS * CS

  const emissionById = new Uint8Array(65536)
  for (const [ownKey, id] of Object.entries(ids)) {
    // By name, because blocks.js imports EMISSION from here.
    const key = EMISSION[ownKey] === undefined && id >= 6000
      ? ownKey.replace(/_(north|south|east|west|up|down|x|z)$/, '') : ownKey
    let level = EMISSION[key] ?? 0
    if (!level) {
      for (const [prefix, lv] of EMISSION_PREFIXES) {
        if (key === prefix || key.startsWith(prefix + '_')) { level = lv; break }
      }
    }
    if (level && id < emissionById.length) emissionById[id] = level
  }

  const opaqueById = new Uint8Array(65536)
  for (let id = 0; id < emissionById.length; id++) {
    opaqueById[id] = noa.registry.getBlockOpacity(id) ? 1 : 0
  }
  // A second table: block light still passes the barrier, which specs 56 and 58 measure.
  const skyOpaqueById = opaqueById.slice()
  for (const key of SKY_OPAQUE) {
    const id = ids[key]
    if (id !== undefined && id < skyOpaqueById.length) skyOpaqueById[id] = 1
  }

  // Index 3 is DOWN; sky light's no-decay rule is d === DOWN.
  const NEIGHBOURS = [
    [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1],
  ]
  const DOWN = 3

  const ckey = (ci, cj, ck) => ci + '|' + cj + '|' + ck
  const cdiv = (v) => Math.floor(v / CS)
  const cmod = (v) => ((v % CS) + CS) % CS

  const coords = new Map()
  const dirty = new Set()

  // One-chunk memo over noa's getBlockID, same shift/mask and strides. Dropped on chunk store/remove; voxels compared on every hit.
  const SHIFT = Math.log2(CS) | 0
  const MASK = CS - 1
  let bmI = 0, bmJ = 0, bmK = 0, bmValid = false, bmChunk = null, bmVox = null
  let bmData = null, bmOff = 0, bmS0 = 0, bmS1 = 0, bmS2 = 0
  const storage = world._storage
  const pow2 = (CS & MASK) === 0 && storage?.getChunkByIndexes
  if (pow2) {
    for (const name of ['storeChunkByIndexes', 'removeChunkByIndexes']) {
      const orig = storage[name]
      if (typeof orig !== 'function') continue
      storage[name] = function (...a) { bmValid = false; bmChunk = null; return orig.apply(this, a) }
    }
  }
  const blockAt = !pow2 ? (x, y, z) => world.getBlockID(x, y, z) : (x, y, z) => {
    const ci = (x >> SHIFT) | 0, cj = (y >> SHIFT) | 0, ck = (z >> SHIFT) | 0
    if (!bmValid || ci !== bmI || cj !== bmJ || ck !== bmK) {
      bmI = ci; bmJ = cj; bmK = ck; bmValid = true
      bmChunk = storage.getChunkByIndexes(ci, cj, ck)
      bmVox = null
    }
    if (!bmChunk) return 0
    const v = bmChunk.voxels
    if (v !== bmVox) {
      bmVox = v; bmData = v.data; bmOff = v.offset
      bmS0 = v.stride[0]; bmS1 = v.stride[1]; bmS2 = v.stride[2]
    }
    return bmData[bmOff + (x & MASK) * bmS0 + (y & MASK) * bmS1 + (z & MASK) * bmS2]
  }
  // window.__lightSlowPath = true disables the fast paths so a spec can assert identical light.
  const FAST = !(typeof window !== 'undefined' && window.__lightSlowPath)
  const fastStats = { pops: 0, fastPops: 0, uniformSky: 0, skippedLayers: 0 }
  const isOpaque = (x, y, z) => opaqueById[blockAt(x, y, z)] === 1
  const blocksSky = (x, y, z) => skyOpaqueById[blockAt(x, y, z)] === 1

  // Sky light going down never decays, so only the loaded-world edge stops it. Without this check removal walked down forever (RangeError).
  let memoI = NaN, memoJ = NaN, memoK = NaN, memoOK = false
  function chunkLoaded(ci, cj, ck) {
    if (ci !== memoI || cj !== memoJ || ck !== memoK) {
      memoI = ci; memoJ = cj; memoK = ck
      memoOK = !!world._storage.getChunkByIndexes(ci, cj, ck)
    }
    return memoOK
  }
  const forgetChunkMemo = () => { memoI = NaN }
  const loadedAt = (x, y, z) => chunkLoaded(cdiv(x), cdiv(y), cdiv(z))

  // One algorithm, two channels. Block defaults to 0, sky to 15, so an unreached voxel reads as the world did before light existed.
  function makeChannel({ isSky }) {
    const DEFAULT = isSky ? MAX_LIGHT : 0
    const blocked = isSky ? blocksSky : isOpaque
    const store = new Map()
    // Voxels off DEFAULT, per chunk. The mesh pass gate. A count so removal can take a chunk back to plain.
    const offCount = new Map()

    let gmI = 0, gmJ = 0, gmK = 0, gmValid = false, gmBuf = null
    const forget = () => { gmValid = false; gmBuf = null }

    // While a flood is sliced, the first write to a chunk snapshots its buffer and live readers see the snapshot until the flood ends.
    const prev = new Map()
    let snapping = false, lastSnap = null
    function snapshot(on) {
      snapping = on
      lastSnap = null
      if (!on) prev.clear()
    }
    function snap(k) {
      lastSnap = k
      if (prev.has(k)) return
      const buf = store.get(k)
      prev.set(k, buf ? buf.slice() : null)
    }
    function liveBuf(k) {
      if (prev.size && prev.has(k)) return prev.get(k)
      return store.get(k) ?? null
    }
    function live(x, y, z) {
      if (!prev.size) return get(x, y, z)
      const ci = cdiv(x), cj = cdiv(y), ck = cdiv(z)
      const k = ckey(ci, cj, ck)
      if (!prev.has(k)) return get(x, y, z)
      const buf = prev.get(k)
      if (!buf) return DEFAULT
      return buf[(x - ci * CS) * CS2 + (y - cj * CS) * CS + (z - ck * CS)]
    }

    function bufFor(k, ci, cj, ck) {
      if (snapping && k !== lastSnap) snap(k)
      let buf = store.get(k)
      if (!buf) {
        buf = new Uint8Array(CS * CS * CS)
        if (DEFAULT) buf.fill(DEFAULT)
        store.set(k, buf)
        forget()
        coords.set(k, [ci, cj, ck])
      }
      return buf
    }

    const chunkIsOff = (ci, cj, ck) => (offCount.get(ckey(ci, cj, ck)) || 0) > 0

    function get(x, y, z) {
      const ci = cdiv(x), cj = cdiv(y), ck = cdiv(z)
      if (!gmValid || ci !== gmI || cj !== gmJ || ck !== gmK) {
        gmI = ci; gmJ = cj; gmK = ck; gmValid = true
        gmBuf = store.get(ckey(ci, cj, ck)) || null
      }
      if (!gmBuf) return DEFAULT
      return gmBuf[(x - ci * CS) * CS2 + (y - cj * CS) * CS + (z - ck * CS)]
    }

    function set(x, y, z, v) {
      const ci = cdiv(x), cj = cdiv(y), ck = cdiv(z)
      const k = ckey(ci, cj, ck)
      const buf = bufFor(k, ci, cj, ck)
      const at = cmod(x) * CS2 + cmod(y) * CS + cmod(z)
      const was = buf[at]
      if (was === v) return
      buf[at] = v
      if (was === DEFAULT) offCount.set(k, (offCount.get(k) || 0) + 1)
      else if (v === DEFAULT) offCount.set(k, (offCount.get(k) || 1) - 1)
      markDirty(ci, cj, ck, x, y, z)
    }

    // FIFO with a read head; Array.shift is O(n).
    let queue = []
    let qhead = 0
    const push = (x, y, z) => { queue.push(x, y, z) }

    // Full-strength sky light loses nothing going down; anything else decays one per block.
    const give = (level, d) =>
      (isSky && d === DOWN && level === MAX_LIGHT) ? MAX_LIGHT : level - 1

    // Resumable with a deadline. Only raise-only work may interleave, so callers of remove settle first.
    const pending = () => qhead < queue.length
    // Interior fast path: all six neighbours share the chunk. Same reads and writes as the general loop, so byte identical.
    const opaqueTable = isSky ? skyOpaqueById : opaqueById
    const NOFF = [CS2, -CS2, CS, -CS, 1, -1]
    function propagate(deadline = Infinity) {
      let n = 0
      let fI = NaN, fJ = NaN, fK = NaN, fKey = '', fChunk = null, fBuf = null
      while (qhead < queue.length) {
        if ((++n & 255) === 0 && performance.now() > deadline) return false
        const x = queue[qhead++], y = queue[qhead++], z = queue[qhead++]
        fastStats.pops++
        if (pow2 && FAST) {
          const ci = x >> SHIFT, cj = y >> SHIFT, ck = z >> SHIFT
          const lx = x & MASK, ly = y & MASK, lz = z & MASK
          if (lx > 0 && lx < MASK && ly > 0 && ly < MASK && lz > 0 && lz < MASK) {
            if (ci !== fI || cj !== fJ || ck !== fK) {
              fI = ci; fJ = cj; fK = ck
              fKey = ckey(ci, cj, ck)
              fChunk = storage.getChunkByIndexes(ci, cj, ck) || null
              fBuf = store.get(fKey) || null
            } else if (!fBuf) fBuf = store.get(fKey) || null
            if (fChunk) {
              fastStats.fastPops++
              const at = lx * CS2 + ly * CS + lz
              const level = fBuf ? fBuf[at] : DEFAULT
              if (level <= 1) continue
              const vx = fChunk.voxels, vd = vx.data, s0 = vx.stride[0], s1 = vx.stride[1], s2 = vx.stride[2]
              const vat = vx.offset + lx * s0 + ly * s1 + lz * s2
              for (let d = 0; d < 6; d++) {
                const nb = NEIGHBOURS[d]
                if (opaqueTable[vd[vat + nb[0] * s0 + nb[1] * s1 + nb[2] * s2]] === 1) continue
                const next = give(level, d)
                const nat = at + NOFF[d]
                const was = fBuf ? fBuf[nat] : DEFAULT
                if (was >= next) continue
                const buf = bufFor(fKey, ci, cj, ck)
                fBuf = buf
                buf[nat] = next
                if (was === DEFAULT) offCount.set(fKey, (offCount.get(fKey) || 0) + 1)
                else if (next === DEFAULT) offCount.set(fKey, (offCount.get(fKey) || 1) - 1)
                markDirtyKey(fKey, ci, cj, ck, lx + nb[0], ly + nb[1], lz + nb[2])
                push(x + nb[0], y + nb[1], z + nb[2])
              }
              continue
            }
          }
        }
        const level = get(x, y, z)
        if (level <= 1) continue
        for (let d = 0; d < 6; d++) {
          const nx = x + NEIGHBOURS[d][0]
          const ny = y + NEIGHBOURS[d][1]
          const nz = z + NEIGHBOURS[d][2]
          if (isSky && !loadedAt(nx, ny, nz)) continue
          if (blocked(nx, ny, nz)) continue
          const next = give(level, d)
          if (get(nx, ny, nz) >= next) continue
          set(nx, ny, nz, next)
          push(nx, ny, nz)
        }
      }
      queue = []
      qhead = 0
      return true
    }

    // Removal zeroes everything lit by the source, then reseeds voxels too bright to have come from it. Using give() here makes sky removal follow a shadow to bedrock.
    function* removeGen(x, y, z, wasLevel) {
      const rq = [x, y, z, wasLevel]
      let head = 0
      set(x, y, z, 0)
      const reseed = []
      let n = 0
      while (head < rq.length) {
        if ((++n & 255) === 0) yield
        const cx = rq[head++], cy = rq[head++], cz = rq[head++], lv = rq[head++]
        for (let d = 0; d < 6; d++) {
          const nx = cx + NEIGHBOURS[d][0]
          const ny = cy + NEIGHBOURS[d][1]
          const nz = cz + NEIGHBOURS[d][2]
          if (isSky && !loadedAt(nx, ny, nz)) continue
          const nl = get(nx, ny, nz)
          if (nl === 0) continue
          if (nl <= give(lv, d)) {
            set(nx, ny, nz, 0)
            rq.push(nx, ny, nz, nl)
          } else {
            reseed.push(nx, ny, nz)
          }
        }
      }
      for (let i = 0; i < reseed.length; i += 3) push(reseed[i], reseed[i + 1], reseed[i + 2])
    }
    function remove(x, y, z, wasLevel) {
      const g = removeGen(x, y, z, wasLevel)
      while (!g.next().done) { /* run to the end */ }
    }

    // Test seam: offCount must equal a fresh recount (test/96-sky-gate).
    function audit(ci, cj, ck) {
      const k = ckey(ci, cj, ck)
      const buf = store.get(k)
      if (!buf) return { counted: offCount.get(k) ?? null, actual: null }
      let n = 0
      for (let i = 0; i < buf.length; i++) if (buf[i] !== DEFAULT) n++
      return { counted: offCount.get(k) ?? 0, actual: n }
    }

    return { DEFAULT, store, offCount, bufFor, chunkIsOff, get, set, push, propagate, pending, remove, removeGen, give, audit, forget, snapshot, live, liveBuf }
  }

  // A voxel on a seam is sampled by the neighbour's mesh too, so both chunks go dirty.
  function markDirty(ci, cj, ck, x, y, z) {
    markDirtyKey(ckey(ci, cj, ck), ci, cj, ck, cmod(x), cmod(y), cmod(z))
  }
  function markDirtyKey(key, ci, cj, ck, lx, ly, lz) {
    dirty.add(key)
    if (lx === 0) dirty.add(ckey(ci - 1, cj, ck))
    if (lx === CS - 1) dirty.add(ckey(ci + 1, cj, ck))
    if (ly === 0) dirty.add(ckey(ci, cj - 1, ck))
    if (ly === CS - 1) dirty.add(ckey(ci, cj + 1, ck))
    if (lz === 0) dirty.add(ckey(ci, cj, ck - 1))
    if (lz === CS - 1) dirty.add(ckey(ci, cj, ck + 1))
  }

  const blockCh = makeChannel({ isSky: false })
  const skyCh = makeChannel({ isSky: true })
  const getLight = blockCh.get
  const getSky = skyCh.get
  const chunkIsLit = blockCh.chunkIsOff
  const chunkIsShaded = skyCh.chunkIsOff

  const instanceLight = installInstanceLight(noa, {
    buffers: (ci, cj, ck) => {
      const k = ckey(ci, cj, ck)
      return [blockCh.liveBuf(k), skyCh.liveBuf(k)]
    },
    skyDefault: skyCh.DEFAULT,
    daylight: () => terrainLevel,
    shade: MC_FACE_SHADE,
    floor: LIGHT_FLOOR,
    max: MAX_LIGHT,
  })

  function flushDirty(skipChunk) {
    for (const k of dirty) {
      const c = coords.get(k)
      const ijk = c || k.split('|').map(Number)
      const chunk = world._storage.getChunkByIndexes(ijk[0], ijk[1], ijk[2])
      if (!chunk || chunk.isDisposed) continue
      instanceLight.relightChunk(chunk)
      if (chunk === skipChunk) continue
      // noa's possiblyQueueChunkForMeshing ignores chunks whose voxels did not change (test/58-glowstone-radial).
      chunk._terrainDirty = true
      // While neighbours are still arriving, mark but do not queue; each landing would remesh the chunk again. Edits always queue.
      if (skipChunk && chunk._neighborCount < 26 && neighbourPending(ijk[0], ijk[1], ijk[2])) continue
      world._queueChunkForRemesh(chunk)
    }
    dirty.clear()
  }

  function neighbourPending(ci, cj, ck) {
    const req = world._chunksToRequest, pend = world._chunksPending
    if (!req?.includes || !pend?.includes) return false
    for (let a = -1; a <= 1; a++) {
      for (let b = -1; b <= 1; b++) {
        for (let c = -1; c <= 1; c++) {
          if (!(a || b || c)) continue
          if (req.includes(ci + a, cj + b, ck + c) || pend.includes(ci + a, cj + b, ck + c)) return true
        }
      }
    }
    return false
  }

  function emitSlab(data, i, size, ox, oy, oz, skip) {
    let found = false
    for (let j = 0; j < size; j++) {
      if (skip && skip[j]) continue
      const base = (i * size + j) * size
      for (let k = 0; k < size; k++) {
        const lvl = emissionById[data[base + k]]
        if (!lvl) continue
        found = true
        blockCh.set(ox + i, oy + j, oz + k, lvl)
        blockCh.push(ox + i, oy + j, oz + k)
      }
    }
    return found
  }

  function* seedChunk(chunk) {
    const size = chunk.size
    const data = chunk.voxels.data
    const ox = chunk.x, oy = chunk.y, oz = chunk.z
    // noa's _wholeLayerVoxel lets a uniform non-glowing layer skip the scan.
    const layers = chunk._wholeLayerVoxel
    let skip = null
    if (FAST && Array.isArray(layers) && layers.length === size) {
      skip = new Uint8Array(size)
      for (let j = 0; j < size; j++) {
        const id = layers[j]
        if (id >= 0 && !emissionById[id]) { skip[j] = 1; fastStats.skippedLayers++ }
      }
    }
    let found = false
    for (let i = 0; i < size; i++) {
      yield
      if (emitSlab(data, i, size, ox, oy, oz, skip)) found = true
    }
    for (let d = 0; d < 6; d++) {
      const [dx, dy, dz] = NEIGHBOURS[d]
      const fx = dx > 0 ? ox + size : ox - 1
      const fy = dy > 0 ? oy + size : oy - 1
      const fz = dz > 0 ? oz + size : oz - 1
      yield
      for (let a = 0; a < size; a++) {
        for (let b = 0; b < size; b++) {
          let x, y, z
          if (dx !== 0) { x = fx; y = oy + a; z = oz + b }
          else if (dy !== 0) { x = ox + a; y = fy; z = oz + b }
          else { x = ox + a; y = oy + b; z = fz }
          if (getLight(x, y, z) > 1) { blockCh.push(x, y, z); found = true }
        }
      }
    }
    return found
  }

  // Sky seeding: column descent first, BFS only for sideways spread. An unloaded chunk overhead is assumed open sky and corrected when it arrives.
  function skySlab(buf, data, i, size, ox, oy, oz, aboveLoaded, above) {
    let off = 0
    for (let k = 0; k < size; k++) {
      let cur = MAX_LIGHT
      if (aboveLoaded) {
        const v = above ? above[(i * size) * size + k] : MAX_LIGHT
        cur = v === MAX_LIGHT ? MAX_LIGHT : 0
      }
      for (let j = size - 1; j >= 0; j--) {
        const at = (i * size + j) * size + k
        if (skyOpaqueById[data[at]] === 1) cur = 0
        buf[at] = cur
        if (cur !== MAX_LIGHT) off++
        if (i > 0) {
          const n = buf[at - size * size]
          if (n > cur + 1) skyCh.push(ox + i - 1, oy + j, oz + k)
          else if (cur > n + 1) skyCh.push(ox + i, oy + j, oz + k)
        }
        if (k > 0) {
          const n = buf[at - 1]
          if (n > cur + 1) skyCh.push(ox + i, oy + j, oz + k - 1)
          else if (cur > n + 1) skyCh.push(ox + i, oy + j, oz + k)
        }
      }
    }
    return off
  }

  // Whole-chunk shortcut for a chunk of one block id. Byte identical to the slabs.
  function uniformSky(chunk, size, aboveLoaded, ci, cj, ck) {
    const layers = chunk._wholeLayerVoxel
    if (!FAST || !Array.isArray(layers) || layers.length !== size) return -1
    const id = layers[0]
    if (!(id >= 0)) return -1
    for (let j = 1; j < size; j++) if (layers[j] !== id) return -1
    if (skyOpaqueById[id] === 1) return 0
    if (!aboveLoaded) return MAX_LIGHT
    const above = skyCh.store.get(ckey(ci, cj + 1, ck))
    if (!above) return MAX_LIGHT
    const first = above[0] === MAX_LIGHT ? MAX_LIGHT : 0
    for (let i = 0; i < size; i++) {
      const row = i * size * size
      for (let k = 0; k < size; k++) {
        if ((above[row + k] === MAX_LIGHT ? MAX_LIGHT : 0) !== first) return -1
      }
    }
    return first
  }

  function* seedSky(chunk) {
    const size = chunk.size
    const data = chunk.voxels.data
    const ox = chunk.x, oy = chunk.y, oz = chunk.z
    const ci = cdiv(ox), cj = cdiv(oy), ck = cdiv(oz)
    const k0 = ckey(ci, cj, ck)
    const buf = skyCh.bufFor(k0, ci, cj, ck)
    const aboveLoaded = !!world._storage.getChunkByIndexes(ci, cj + 1, ck)
    // Count every voxel off DEFAULT, solids included, to match how set() maintains offCount (test/96-sky-gate).
    let off = 0
    const uniform = uniformSky(chunk, size, aboveLoaded, ci, cj, ck)
    if (uniform >= 0) {
      fastStats.uniformSky++
      buf.fill(uniform)
      off = uniform === MAX_LIGHT ? 0 : size * size * size
    } else {
      for (let i = 0; i < size; i++) {
        yield
        const above = aboveLoaded ? skyCh.store.get(ckey(ci, cj + 1, ck)) ?? null : null
        off += skySlab(buf, chunk.voxels.data, i, size, ox, oy, oz, aboveLoaded, above)
      }
    }
    skyCh.offCount.set(k0, off)
    for (let a = -1; a <= 1; a++) {
      for (let b = -1; b <= 1; b++) {
        for (let c = -1; c <= 1; c++) dirty.add(ckey(ci + a, cj + b, ck + c))
      }
    }

    // Sky light flows both ways across the seam, and a new roof removes stale daylight from the chunk below. Unloaded neighbours are skipped, not read as 15.
    // Buffers are looked up once per face, and the neighbour's again after each yield or removal walk.
    const SKY_DEF = skyCh.DEFAULT
    for (let d = 0; d < 6; d++) {
      const [dx, dy, dz] = NEIGHBOURS[d]
      const ni = ci + dx, nj = cj + dy, nk = ck + dz
      if (!world._storage.getChunkByIndexes(ni, nj, nk)) continue
      const nkey = ckey(ni, nj, nk)
      const fx = dx > 0 ? ox + size : ox - 1
      const fy = dy > 0 ? oy + size : oy - 1
      const fz = dz > 0 ? oz + size : oz - 1
      const fin = dx + dy + dz > 0 ? size - 1 : 0
      const fout = size - 1 - fin
      let nbuf = null, vox = data
      for (let a = 0; a < size; a++) {
        yield
        nbuf = skyCh.store.get(nkey) ?? null
        vox = chunk.voxels.data
        for (let b = 0; b < size; b++) {
          let x, y, z, at, nat
          if (dx !== 0) { x = fx; y = oy + a; z = oz + b; at = (fin * size + a) * size + b; nat = (fout * size + a) * size + b }
          else if (dy !== 0) { x = ox + a; y = fy; z = oz + b; at = (a * size + fin) * size + b; nat = (a * size + fout) * size + b }
          else { x = ox + a; y = oy + b; z = fz; at = (a * size + b) * size + fin; nat = (a * size + b) * size + fout }
          const inx = x - dx, iny = y - dy, inz = z - dz
          const vin = buf[at]
          const vout = nbuf ? nbuf[nat] : SKY_DEF
          // d ^ 1 is the opposite direction.
          if (skyOpaqueById[vox[at]] !== 1 && skyCh.give(vout, d ^ 1) > vin) skyCh.push(x, y, z)
          if (!blocksSky(x, y, z) && skyCh.give(vin, d) > vout) skyCh.push(inx, iny, inz)
          if (d === DOWN && vout > 0 && vout > skyCh.give(vin, DOWN)) {
            yield* skyCh.removeGen(x, y, z, vout)
            nbuf = skyCh.store.get(nkey) ?? null
          }
        }
      }
    }
  }

  let seedMs = 0
  // Every world reuses chunk indices near the origin, so a new worldName clears the stores.
  let lightWorld = noa.worldName
  function resetForWorld() {
    lightWorld = noa.worldName
    for (const ch of [blockCh, skyCh]) { ch.store.clear(); ch.offCount.clear(); ch.forget(); ch.snapshot(false) }
    coords.clear()
    dirty.clear()
  }

  // Seeding runs in SLICE_MS slices via chunkBudget.js. The flood is raise-only so slicing is exact; edits, API reads and the next chunk settle first, and no chunk is meshed from unsettled light.
  const SLICE_MS = 5
  let settling = null
  let seeding = null
  const meshLater = new Set()
  let lightSlices = 0, worstSliceMs = 0, lightTotalMs = 0

  const lightPending = () => settling !== null
  function lightStep(ms = SLICE_MS) {
    if (!settling) return true
    const t0 = performance.now()
    const deadline = t0 + ms
    if (seeding) {
      for (;;) {
        if (seeding.next().done) { seeding = null; break }
        if (performance.now() >= deadline) {
          lightTotalMs += performance.now() - t0
          if (ms !== Infinity) { lightSlices++; worstSliceMs = Math.max(worstSliceMs, performance.now() - t0) }
          return false
        }
      }
    }
    const done = blockCh.propagate(deadline) && skyCh.propagate(deadline)
    const dt = performance.now() - t0
    lightTotalMs += dt
    if (ms !== Infinity) { lightSlices++; if (dt > worstSliceMs) worstSliceMs = dt }
    if (!done) return false
    const chunk = settling
    settling = null
    blockCh.snapshot(false); skyCh.snapshot(false)
    // seedSky does not mark its own chunk dirty.
    instanceLight.relightChunk(chunk)
    flushDirty(chunk)
    for (const c of meshLater) {
      if (c.isDisposed) continue
      c._terrainDirty = true
      world._queueChunkForRemesh(c)
    }
    meshLater.clear()
    releaseHeld()
    return true
  }
  let forced = 0, worstForcedMs = 0
  const forcedBy = {}
  function settle(why = 'api') {
    if (!settling) return
    forcedBy[why] = (forcedBy[why] || 0) + 1
    const t0 = performance.now()
    while (settling) lightStep(Infinity)
    forced++
    worstForcedMs = Math.max(worstForcedMs, performance.now() - t0)
  }
  addWork({ name: 'light', pending: lightPending, step: lightStep })

  world.on('chunkAdded', (chunk) => {
    forgetChunkMemo()
    settle('chunkAdded')
    if (noa.worldName !== lightWorld) resetForWorld()
    const t0 = performance.now()
    const scans = [seedChunk(chunk), seedSky(chunk)]
    seeding = (function* () { for (const g of scans) yield* g })()
    settling = chunk
    blockCh.snapshot(true); skyCh.snapshot(true)
    lightStep(SLICE_MS)
    seedMs = performance.now() - t0
  })

  world.on('chunkBeingRemoved', (requestID, voxels, userData) => {
    forgetChunkMemo()
    // Kept on unload: the chunk returns with the same index.
  })

  const origSetBlockID = world.setBlockID.bind(world)
  world.setBlockID = function (id, x, y, z) {
    const prev = blockAt(x, y, z)
    origSetBlockID(id, x, y, z)
    if (prev === id) return
    onBlockChanged(x, y, z, prev, id)
  }

  let editMs = 0
  function onBlockChanged(x, y, z, prevID, id) {
    settle('edit')
    const t0 = performance.now()
    const wasEmit = emissionById[prevID]
    const nowEmit = emissionById[id]
    const wasOpaque = opaqueById[prevID] === 1
    const nowOpaque = opaqueById[id] === 1

    const here = getLight(x, y, z)
    if (here > 0) {
      blockCh.remove(x, y, z, here)
    }
    if (nowEmit) {
      blockCh.set(x, y, z, nowEmit)
      blockCh.push(x, y, z)
    } else if (!nowOpaque) {
      for (let d = 0; d < 6; d++) {
        const nx = x + NEIGHBOURS[d][0]
        const ny = y + NEIGHBOURS[d][1]
        const nz = z + NEIGHBOURS[d][2]
        if (getLight(nx, ny, nz) > 1) blockCh.push(nx, ny, nz)
      }
    }

    // Only an opacity change touches sky light. remove() follows the shadow down; mining offers the neighbours through give().
    const wasSkyBlock = skyOpaqueById[prevID] === 1
    const nowSkyBlock = skyOpaqueById[id] === 1
    let skyMoved = false
    if (wasSkyBlock !== nowSkyBlock) {
      const skyHere = getSky(x, y, z)
      if (nowSkyBlock) {
        if (skyHere > 0) { skyCh.remove(x, y, z, skyHere); skyMoved = true }
      } else {
        for (let d = 0; d < 6; d++) {
          const nx = x + NEIGHBOURS[d][0]
          const ny = y + NEIGHBOURS[d][1]
          const nz = z + NEIGHBOURS[d][2]
          if (skyCh.give(getSky(nx, ny, nz), d ^ 1) > skyHere) {
            skyCh.push(nx, ny, nz)
            skyMoved = true
          }
        }
      }
    }

    if (!wasEmit && !nowEmit && wasOpaque === nowOpaque && here === 0 && !skyMoved) {
      editMs = performance.now() - t0
      dirty.clear()
      return
    }
    blockCh.propagate()
    skyCh.propagate()
    flushDirty(null)
    editMs = performance.now() - t0
  }

  const mesher = noa._terrainMesher
  // One wrap of noa's meshChunk (docs/lighting.md section 9). Passes run after noa's mesher in chunkBudget slices: vertex light, then addMeshPass passes, then the sky-length guard. New meshes stay hidden and swap in once all passes finish.
  // The wrap takes the old meshes out of chunk._terrainMeshes so noa's disposeChunk leaves them on screen. All passes rely on noa's 4 vertices / 6 indices per quad.
  const rawMeshChunk = mesher.meshChunk.bind(mesher)
  const rawDisposeChunk = mesher.disposeChunk.bind(mesher)
  const passes = []
  mesher.addMeshPass = (fn) => { passes.push(fn) }
  mesher.meshPending = (chunk) => jobs.has(chunk)

  const jobs = new Map()
  const INLINE_MS = 1
  let meshMs = 0
  let meshJobs = 0, meshSlices = 0, worstMeshSliceMs = 0, meshRestarts = 0

  function* meshPipeline(job) {
    const { chunk, meshes } = job
    for (const mesh of meshes) {
      ensurePlugin(mesh.material)
      yield* writeVertexLight(mesh, chunk)
    }
    for (const pass of passes) {
      for (const mesh of meshes) { pass(mesh, chunk); yield }
    }
    for (const mesh of meshes) {
      const sky = mesh.getVerticesData(SKY_ATTRIB)
      if (!sky) continue
      const pos = mesh.getVerticesData(VertexBuffer.PositionKind)
      if (pos && sky.length === pos.length / 3) continue
      mesh.removeVerticesData(SKY_ATTRIB)
    }
  }

  function disposeOld(job) {
    for (const mesh of job.old) {
      noa.emit('removingTerrainMesh', mesh)
      mesh.dispose()
    }
    job.old.length = 0
  }

  function runJob(job, deadline) {
    const t0 = performance.now()
    let done = false
    for (;;) {
      if (job.gen.next().done) { done = true; break }
      if (performance.now() >= deadline) break
    }
    job.ms += performance.now() - t0
    if (!done) return false
    jobs.delete(job.chunk)
    for (const mesh of job.meshes) mesh.setEnabled(true)
    disposeOld(job)
    meshMs = job.ms
    meshJobs++
    return true
  }

  let inMesh = false
  mesher.disposeChunk = function (chunk) {
    if (!inMesh) {
      const job = jobs.get(chunk)
      if (job) { disposeOld(job); jobs.delete(chunk) }
    }
    rawDisposeChunk(chunk)
  }

  mesher.meshChunk = function (chunk, ignoreMaterials) {
    // Light still flooding: skip and mesh after it settles. Undo updateMeshes' count.
    if (settling) { meshLater.add(chunk); chunk._timesMeshed--; return }
    if (chunk._timesMeshed === 0 && chunk._neighborCount < 26 &&
        neighbourPending(chunk.i, chunk.j, chunk.k)) {
      held.add(chunk); heldCalls++; chunk._timesMeshed--; return
    }
    const t0 = performance.now()
    let job = jobs.get(chunk)
    if (job) meshRestarts++
    if (!job) {
      job = { chunk, old: chunk._terrainMeshes.splice(0), meshes: null, gen: null, ms: 0 }
    }
    inMesh = true
    try { rawMeshChunk(chunk, ignoreMaterials) } finally { inMesh = false }
    job.meshes = chunk._terrainMeshes.slice()
    for (const mesh of job.meshes) mesh.setEnabled(false)
    job.gen = meshPipeline(job)
    job.ms = 0
    if (!runJob(job, t0 + INLINE_MS + (performance.now() - t0))) jobs.set(chunk, job)
  }

  // A chunk's first mesh waits until none of its 26 neighbours is pending, so it is built once. Later remeshes are never delayed.
  const held = new Set()
  let heldCalls = 0
  function releaseHeld() {
    for (const c of held) {
      if (c.isDisposed) { held.delete(c); continue }
      if (c._neighborCount < 26 && neighbourPending(c.i, c.j, c.k)) continue
      held.delete(c)
      c._terrainDirty = true
      world._queueChunkForRemesh(c)
    }
  }
  noa.on('tick', () => { if (held.size && !settling) releaseHeld() })
  mesher.meshHeld = () => held.size > 0

  const meshPending = () => jobs.size > 0
  function meshStep(ms) {
    const deadline = performance.now() + ms
    for (const job of jobs.values()) {
      const t = performance.now()
      if (job.chunk.isDisposed) { disposeOld(job); jobs.delete(job.chunk); continue }
      runJob(job, deadline)
      meshSlices++
      worstMeshSliceMs = Math.max(worstMeshSliceMs, performance.now() - t)
      if (performance.now() >= deadline) break
    }
    return jobs.size === 0
  }
  function settleMeshes() {
    for (const job of [...jobs.values()]) {
      if (job.chunk.isDisposed) { disposeOld(job); jobs.delete(job.chunk); continue }
      runJob(job, Infinity)
    }
  }
  addWork({ name: 'mesh', pending: meshPending, step: meshStep })

  // Light at a terrain vertex: average of the up to four non-opaque voxels outside the face at that corner. Pure in (position, normal), so adjacent quads agree.
  function sampleLight(get, blocked, px, py, pz, nx, ny, nz) {
    let sum = 0, count = 0
    for (let a = 0; a < 2; a++) {
      for (let b = 0; b < 2; b++) {
        let vx, vy, vz
        if (nx !== 0) {
          vx = Math.floor(px + nx * 0.5)
          vy = Math.floor(py) - a
          vz = Math.floor(pz) - b
        } else if (ny !== 0) {
          vy = Math.floor(py + ny * 0.5)
          vx = Math.floor(px) - a
          vz = Math.floor(pz) - b
        } else {
          vz = Math.floor(pz + nz * 0.5)
          vx = Math.floor(px) - a
          vy = Math.floor(py) - b
        }
        if (blocked(vx, vy, vz)) continue
        sum += get(vx, vy, vz)
        count++
      }
    }
    return count ? sum / count : (get === getSky ? MAX_LIGHT : 0)
  }

  function boxIsLit(x0, y0, z0, x1, y1, z1) {
    for (let ci = cdiv(x0); ci <= cdiv(x1); ci++) {
      for (let cj = cdiv(y0); cj <= cdiv(y1); cj++) {
        for (let ck = cdiv(z0); ck <= cdiv(z1); ck++) {
          if (chunkIsLit(ci, cj, ck)) return true
        }
      }
    }
    return false
  }

  function boxIsShaded(x0, y0, z0, x1, y1, z1) {
    for (let ci = cdiv(x0); ci <= cdiv(x1); ci++) {
      for (let cj = cdiv(y0); cj <= cdiv(y1); cj++) {
        for (let ck = cdiv(z0); ck <= cdiv(z1); ck++) {
          if (chunkIsShaded(ci, cj, ck)) return true
        }
      }
    }
    return false
  }

  // Finer sieve than the per-chunk gate: the uniform sky value over the box, or -1 if it varies.
  function boxSkyValue(x0, y0, z0, x1, y1, z1) {
    let seen = -1
    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) {
        for (let z = z0; z <= z1; z++) {
          if (blocksSky(x, y, z)) continue
          const v = getSky(x, y, z)
          if (seen < 0) seen = v
          else if (v !== seen) return -1
        }
      }
    }
    return seen < 0 ? MAX_LIGHT : seen
  }

  // Parent corner colours are read per triangle, matching decideTriDir's split, not bilinearly. (s, t): v0 (0,0), v1 (1,0), v2 (1,1), v3 (0,1).
  const TRI_W = [0, 0, 0, 0]
  function triWeights(s, t, diag02) {
    if (diag02) {
      if (s >= t) { TRI_W[0] = 1 - s; TRI_W[1] = s - t; TRI_W[2] = t; TRI_W[3] = 0 }
      else { TRI_W[0] = 1 - t; TRI_W[1] = 0; TRI_W[2] = s; TRI_W[3] = t - s }
    } else if (s + t >= 1) {
      TRI_W[0] = 0; TRI_W[1] = 1 - t; TRI_W[2] = s + t - 1; TRI_W[3] = 1 - s
    } else {
      TRI_W[0] = 1 - s - t; TRI_W[1] = s; TRI_W[2] = 0; TRI_W[3] = t
    }
    return TRI_W
  }

  // Writes per-vertex light into the finished mesh. Greedy-merged quads whose light varies are split into unit sub-quads (docs/REPORTED.md 5a, test/58-glowstone-radial).
  // Quads left whole have uniform light, so the T-junctions with split neighbours carry no seam.
  function* writeVertexLight(mesh, chunk) {
    const pos = mesh.getVerticesData(VertexBuffer.PositionKind)
    const norm = mesh.getVerticesData(VertexBuffer.NormalKind)
    const col = mesh.getVerticesData(VertexBuffer.ColorKind)
    if (!pos || !norm || !col) return

    const ox = chunk.x, oy = chunk.y, oz = chunk.z
    const ci = cdiv(ox), cj = cdiv(oy), ck = cdiv(oz)
    // Skip the mesh when no chunk in the 3x3x3 holds light or shadow.
    let near = false
    for (let a = -1; a <= 1 && !near; a++) {
      for (let b = -1; b <= 1 && !near; b++) {
        for (let c = -1; c <= 1 && !near; c++) {
          if (chunkIsLit(ci + a, cj + b, ck + c)) near = true
          if (chunkIsShaded(ci + a, cj + b, ck + c)) near = true
        }
      }
    }
    if (!near) return

    const uv = mesh.getVerticesData(VertexBuffer.UVKind)
    const atlas = mesh.getVerticesData('texAtlasIndices')
    const idx = mesh.getIndices()
    if (!idx || !uv) return
    const nq = (pos.length / 12) | 0

    const grids = new Array(nq).fill(null)
    let anySplit = false
    for (let f = 0; f < nq; f++) {
      if ((f & 7) === 7) yield
      const p = f * 12
      const x0 = pos[p], y0 = pos[p + 1], z0 = pos[p + 2]
      const ux = pos[p + 3] - x0, uy = pos[p + 4] - y0, uz = pos[p + 5] - z0
      const vx = pos[p + 9] - x0, vy = pos[p + 10] - y0, vz = pos[p + 11] - z0
      const w = Math.round(ux + uy + uz)
      const h = Math.round(vx + vy + vz)
      if (w < 1 || h < 1) continue

      const bx0 = ox + x0 - 1, by0 = oy + y0 - 1, bz0 = oz + z0 - 1
      const bx1 = ox + x0 + ux + vx, by1 = oy + y0 + uy + vy, bz1 = oz + z0 + uz + vz
      const lit = boxIsLit(bx0, by0, bz0, bx1, by1, bz1)
      const skyU = boxIsShaded(bx0, by0, bz0, bx1, by1, bz1)
        ? boxSkyValue(bx0, by0, bz0, bx1, by1, bz1) : MAX_LIGHT
      const shaded = skyU !== MAX_LIGHT
      if (!lit && !shaded) continue

      const nx = norm[p], ny = norm[p + 1], nz = norm[p + 2]
      const g = new Float32Array((w + 1) * (h + 1))
      const gs = new Float32Array((w + 1) * (h + 1))
      for (let b = 0; b <= h; b++) {
        const t = b / h
        for (let a = 0; a <= w; a++) {
          const sPar = a / w
          const wx = ox + x0 + ux * sPar + vx * t
          const wy = oy + y0 + uy * sPar + vy * t
          const wz = oz + z0 + uz * sPar + vz * t
          g[b * (w + 1) + a] = lit
            ? sampleLight(getLight, isOpaque, wx, wy, wz, nx, ny, nz) : 0
          gs[b * (w + 1) + a] = skyU >= 0
            ? skyU : sampleLight(getSky, blocksSky, wx, wy, wz, nx, ny, nz)
        }
      }
      // Split the bounding box of cells whose corners differ in either channel. Cells outside it are flat, so every remainder quad is uniform.
      let A0 = w, A1 = -1, B0 = h, B1 = -1
      const row = w + 1
      for (let b = 0; b < h; b++) {
        for (let a = 0; a < w; a++) {
          const i0 = b * row + a
          const l = g[i0], k = gs[i0]
          if (g[i0 + 1] === l && g[i0 + row] === l && g[i0 + row + 1] === l
            && gs[i0 + 1] === k && gs[i0 + row] === k && gs[i0 + row + 1] === k) continue
          if (a < A0) A0 = a
          if (a > A1) A1 = a
          if (b < B0) B0 = b
          if (b > B1) B1 = b
        }
      }
      const cA0 = A0, cA1 = A1, cB0 = B0, cB1 = B1
      const split = A1 >= 0 && (cA1 - cA0 + 1) * (cB1 - cB0 + 1) > 1
      grids[f] = { w, h, g, gs, cA0, cA1, cB0, cB1, split }
      if (split) anySplit = true
    }

    if (!grids.some(Boolean)) return

    // setVerticesData, not updateVerticesData: noa's buffers are non-updatable and the update path is a silent no-op on some backends.
    if (!anySplit) {
      // Zero-filled is full sky, since the value is stored inverted.
      const sky = new Float32Array(pos.length / 3)
      let anySky = false
      for (let f = 0; f < nq; f++) {
        const q = grids[f]
        if (!q) continue
        for (let c = 0; c < 4; c++) {
          const a = (c === 1 || c === 2) ? q.w : 0
          const b = (c === 2 || c === 3) ? q.h : 0
          const at = b * (q.w + 1) + a
          col[(f * 4 + c) * 4 + 3] = 1 - q.g[at] / MAX_LIGHT
          const sd = 1 - q.gs[at] / MAX_LIGHT
          sky[f * 4 + c] = sd
          if (sd > 0) anySky = true
        }
      }
      mesh.setVerticesData(VertexBuffer.ColorKind, col, false, 4)
      if (anySky) mesh.setVerticesData(SKY_ATTRIB, sky, false, 1)
      return
    }

    // Four vertices per quad, no sharing: fluidGeometry.js relies on noa's quad layout.
    const outPos = [], outNorm = [], outCol = [], outUV = [], outIdx = []
    const outAtlas = atlas ? [] : null
    const outSky = []
    let anySky = false
    let vcount = 0

    for (let f = 0; f < nq; f++) {
      if ((f & 7) === 7) yield
      const q = grids[f]
      const p = f * 12
      // Winding and diagonal read back off the index buffer.
      const pat = [0, 1, 2, 3, 4, 5].map((i) => idx[f * 6 + i] - f * 4)

      if (!q || !q.split) {
        for (let c = 0; c < 4; c++) {
          const src = f * 4 + c
          outPos.push(pos[src * 3], pos[src * 3 + 1], pos[src * 3 + 2])
          outNorm.push(norm[src * 3], norm[src * 3 + 1], norm[src * 3 + 2])
          const a = q ? ((c === 1 || c === 2) ? q.w : 0) : 0
          const b = q ? ((c === 2 || c === 3) ? q.h : 0) : 0
          outCol.push(col[src * 4], col[src * 4 + 1], col[src * 4 + 2],
            q ? 1 - q.g[b * (q.w + 1) + a] / MAX_LIGHT : col[src * 4 + 3])
          outUV.push(uv[src * 2], uv[src * 2 + 1])
          if (outAtlas) outAtlas.push(atlas[src])
          const sd = q ? 1 - q.gs[b * (q.w + 1) + a] / MAX_LIGHT : 0
          outSky.push(sd)
          if (sd > 0) anySky = true
        }
        for (let i = 0; i < 6; i++) outIdx.push(vcount + pat[i])
        vcount += 4
        continue
      }

      const { w, h, g, gs, cA0, cA1, cB0, cB1 } = q
      const x0 = pos[p], y0 = pos[p + 1], z0 = pos[p + 2]
      const ux = pos[p + 3] - x0, uy = pos[p + 4] - y0, uz = pos[p + 5] - z0
      const vx = pos[p + 9] - x0, vy = pos[p + 10] - y0, vz = pos[p + 11] - z0
      const diag02 = (pat[0] === 0 || pat[1] === 0 || pat[2] === 0)
        && (pat[0] === 2 || pat[1] === 2 || pat[2] === 2)

      const emit = (a0, b0, a1, b1) => {
        const as = [a0, a1, a1, a0], bs = [b0, b0, b1, b1]
        for (let c = 0; c < 4; c++) {
          const sPar = as[c] / w, t = bs[c] / h
          outPos.push(
            x0 + ux * sPar + vx * t,
            y0 + uy * sPar + vy * t,
            z0 + uz * sPar + vz * t)
          outNorm.push(norm[p], norm[p + 1], norm[p + 2])
          for (let e = 0; e < 2; e++) {
            outUV.push(
              (1 - sPar) * (1 - t) * uv[(f * 4) * 2 + e] +
              sPar * (1 - t) * uv[(f * 4 + 1) * 2 + e] +
              sPar * t * uv[(f * 4 + 2) * 2 + e] +
              (1 - sPar) * t * uv[(f * 4 + 3) * 2 + e])
          }
          if (outAtlas) outAtlas.push(atlas[f * 4])
          const tw = triWeights(sPar, t, diag02)
          for (let e = 0; e < 3; e++) {
            outCol.push(
              tw[0] * col[(f * 4) * 4 + e] +
              tw[1] * col[(f * 4 + 1) * 4 + e] +
              tw[2] * col[(f * 4 + 2) * 4 + e] +
              tw[3] * col[(f * 4 + 3) * 4 + e])
          }
          outCol.push(1 - g[bs[c] * (w + 1) + as[c]] / MAX_LIGHT)
          const sd = 1 - gs[bs[c] * (w + 1) + as[c]] / MAX_LIGHT
          outSky.push(sd)
          if (sd > 0) anySky = true
        }
        for (let i = 0; i < 6; i++) outIdx.push(vcount + pat[i])
        vcount += 4
      }

      for (let b = cB0; b <= cB1; b++) {
        for (let a = cA0; a <= cA1; a++) emit(a, b, a + 1, b + 1)
      }
      if (cA0 > 0) emit(0, 0, cA0, h)
      if (cA1 + 1 < w) emit(cA1 + 1, 0, w, h)
      if (cB0 > 0) emit(cA0, 0, cA1 + 1, cB0)
      if (cB1 + 1 < h) emit(cA0, cB1 + 1, cA1 + 1, h)
    }

    // applyToMesh because the vertex count changes. Uint32 indices since a lit chunk can pass 65536 vertices.
    const vdat = new VertexData()
    vdat.positions = new Float32Array(outPos)
    vdat.normals = new Float32Array(outNorm)
    vdat.colors = new Float32Array(outCol)
    vdat.uvs = new Float32Array(outUV)
    vdat.indices = vcount > 65535 ? new Uint32Array(outIdx) : new Uint16Array(outIdx)
    vdat.applyToMesh(mesh)
    if (outAtlas) mesh.setVerticesData('texAtlasIndices', new Float32Array(outAtlas), false, 1)
    if (anySky) mesh.setVerticesData(SKY_ATTRIB, new Float32Array(outSky), false, 1)
  }

  const api = {
    getBlockLight: (x, y, z) => getLight(Math.floor(x), Math.floor(y), Math.floor(z)),
    // Before the day/night multiplier.
    getSkyLight: (x, y, z) => getSky(Math.floor(x), Math.floor(y), Math.floor(z)),
    emissionOf: (id) => emissionById[id] || 0,
    lastEditMs: () => editMs,
    lastMeshMs: () => meshMs,
    lastSeedMs: () => seedMs,
    sliceStats: () => ({ slices: lightSlices, worstSliceMs, totalMs: lightTotalMs, pending: lightPending(), forced, worstForcedMs, forcedBy: { ...forcedBy } }),
    fastStats: () => ({ ...fastStats, fast: FAST }),
    resetSliceStats: () => { lightSlices = 0; worstSliceMs = 0; forced = 0; worstForcedMs = 0 },
    settle,
    settleMeshes,
    meshStats: () => ({ jobs: meshJobs, slices: meshSlices, worstSliceMs: worstMeshSliceMs, pending: jobs.size, held: held.size, heldCalls, restarts: meshRestarts }),
    chunkCount: () => new Set([...blockCh.store.keys(), ...skyCh.store.keys()]).size,
    // Test seam: FNV-1a digest per channel; equal digests mean identical light.
    digest: () => {
      const out = {}
      for (const [name, ch] of [['block', blockCh], ['sky', skyCh]]) {
        let h = 0x811c9dc5
        const mix = (b) => { h = Math.imul(h ^ b, 0x01000193) }
        for (const k of [...ch.store.keys()].sort()) {
          for (let i = 0; i < k.length; i++) mix(k.charCodeAt(i))
          const buf = ch.store.get(k)
          for (let i = 0; i < buf.length; i++) mix(buf[i])
          const n = ch.offCount.get(k) ?? -1
          mix(n & 255); mix((n >> 8) & 255); mix((n >> 16) & 255)
        }
        out[name] = { chunks: ch.store.size, hash: (h >>> 0).toString(16) }
      }
      return out
    },
    skyGateAudit: (x, y, z) =>
      skyCh.audit(cdiv(Math.floor(x)), cdiv(Math.floor(y)), cdiv(Math.floor(z))),
    terrainLight: () => terrainLevel,
    faceShade: MC_FACE_SHADE,
    instanceLightAt: (x, y, z) => instanceLight.lightOf(Math.floor(x), Math.floor(y), Math.floor(z)),
    instanceLightStats: () => ({ ...instanceLight.stats }),
    EMISSION,
    MAX_LIGHT,
  }
  // The window handle settles any running flood before reading; live getters do not.
  if (typeof window !== 'undefined') {
    window.blockLight = {
      ...api,
      getBlockLight: (x, y, z) => { settle(); return api.getBlockLight(x, y, z) },
      getSkyLight: (x, y, z) => { settle(); return api.getSkyLight(x, y, z) },
      skyGateAudit: (x, y, z) => { settle(); return api.skyGateAudit(x, y, z) },
      live: {
        ...api,
        getBlockLight: (x, y, z) => blockCh.live(Math.floor(x), Math.floor(y), Math.floor(z)),
        getSkyLight: (x, y, z) => skyCh.live(Math.floor(x), Math.floor(y), Math.floor(z)),
      },
    }
  }
  return api
}
