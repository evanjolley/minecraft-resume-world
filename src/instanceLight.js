import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase.js'

// Light for thin-instanced (shaped) blocks, as vanilla: max(block, sky x daylight) at the cell, on the
// terrain's curve. Stored in the instance matrix's projective column (element 3 block, 7 sky), which is
// always 0 for an affine matrix; the vertex shader reads and zeroes them. This rides along with noa's
// InstanceManager buffer moves and its known-good upload path. Written on add and for dirty chunks,
// uploaded once per manager per frame.

// Module-level: MaterialPluginBase's constructor asks getCustomCode before a subclass can set this.
let opts = null

class InstanceLightPlugin extends MaterialPluginBase {
  constructor(material) {
    super(material, 'NoaInstanceLight', 211, { NOA_INSTANCE_LIGHT: false })
    // Before _enable, or hardBindForSubMesh never fires (see blockLight.js).
    this.registerForExtraEvents = true
    this._enable(true)
  }

  prepareDefines(defines) { defines['NOA_INSTANCE_LIGHT'] = true }
  getClassName() { return 'NoaInstanceLightPlugin' }
  getUniforms() { return { ubo: [{ name: 'uDaylight' }] } }

  hardBindForSubMesh(uniformBuffer, scene, engine, subMesh) {
    const effect = subMesh?.effect
    if (effect) effect.setFloat('uDaylight', opts.daylight())
  }

  getCustomCode(shaderType) {
    const { shade, floor } = opts
    if (shaderType === 'vertex') {
      return {
        'CUSTOM_VERTEX_DEFINITIONS': `
          #ifdef THIN_INSTANCES
            varying vec2 vNoaInstLight;
          #endif
        `,
        // Rewrites Babylon's instancesVertex include. Zeroing the w lanes keeps the matrix affine.
        '!mat4 finalWorld=mat4\\(world0,world1,world2,world3\\);': `
          mat4 finalWorld=mat4(vec4(world0.xyz,0.0),vec4(world1.xyz,0.0),vec4(world2.xyz,0.0),world3);
          #ifdef THIN_INSTANCES
            vNoaInstLight=vec2(world0.w,world1.w);
          #endif
        `,
      }
    }
    if (shaderType !== 'fragment') return null
    return {
      'CUSTOM_FRAGMENT_DEFINITIONS': `
        vec3 noaInstBase;
        uniform float uDaylight;
        #ifdef THIN_INSTANCES
          varying vec2 vNoaInstLight;
        #endif
      `,
      'CUSTOM_FRAGMENT_UPDATE_DIFFUSE': `
        noaInstBase = baseColor.rgb;
      `,
      // The terrain formula from blockLight.js CUSTOM_FRAGMENT_BEFORE_FOG, for thin instances only.
      'CUSTOM_FRAGMENT_BEFORE_FOG': `
        #ifdef THIN_INSTANCES
          #ifdef NORMAL
            vec3 noaIN = normalize(vNormalW);
            vec3 noaIA = noaIN * noaIN;
            float noaIFace = noaIA.x * ${shade.east.toFixed(3)}
                           + noaIA.z * ${shade.north.toFixed(3)}
                           + noaIA.y * (noaIN.y >= 0.0 ? ${shade.up.toFixed(3)} : ${shade.down.toFixed(3)});
          #else
            float noaIFace = 1.0;
          #endif
          float noaIB = vNoaInstLight.x;
          vec3 noaILight = max(vec3(vNoaInstLight.y * uDaylight),
            noaIB * vec3(1.0, (noaIB * 0.6 + 0.4) * 0.6 + 0.4, noaIB * noaIB * 0.6 + 0.4));
          color.rgb = noaInstBase * max(noaILight, vec3(${floor.toFixed(3)})) * noaIFace;
        #endif
      `,
    }
  }
}

/**
 * @param noa
 * @param {object} o
 * @param {(ci:number,cj:number,ck:number) => [Uint8Array|null, Uint8Array|null]} o.buffers
 *   the chunk's block and sky light arrays, or null where absent
 * @param {number} o.skyDefault the sky level an absent sky buffer means
 * @param {() => number} o.daylight
 * @param {object} o.shade MC_FACE_SHADE
 * @param {number} o.floor LIGHT_FLOOR
 * @param {number} o.max MAX_LIGHT
 */
export function installInstanceLight(noa, o) {
  opts = o
  const mesher = noa._objectMesher
  const CS = noa.world._chunkSize
  const CS2 = CS * CS
  const INV = 1 / o.max
  const SKY_DEFAULT = o.skyDefault * INV

  const where = new Map()
  const touched = new Set()
  const stats = { relitChunks: 0, relitInstances: 0, uploads: 0 }

  const adopted = new WeakSet()
  function adopt(mesh) {
    const mats = mesh?.material?.subMaterials ?? [mesh?.material]
    for (const mat of mats) {
      if (!mat || adopted.has(mat) || mat._noaBlockLight) continue
      adopted.add(mat)
      const wasFrozen = mat.isFrozen
      if (wasFrozen) mat.unfreeze()
      mat._noaInstanceLight = new InstanceLightPlugin(mat)
      if (wasFrozen) mat.freeze()
    }
  }

  function write(m, ix, bb, sb, at) {
    const buf = m.buffer
    const b = bb ? bb[at] * INV : 0
    const s = sb ? sb[at] * INV : SKY_DEFAULT
    if (buf[ix + 3] === b && buf[ix + 7] === s) return false
    buf[ix + 3] = b
    buf[ix + 7] = s
    return true
  }

  function patch(proto) {
    if (proto._noaInstanceLight) return
    proto._noaInstanceLight = true
    const add = proto.addInstance
    proto.addInstance = function (chunk, key, i, j, k, xform, rebase) {
      add.call(this, chunk, key, i, j, k, xform, rebase)
      adopt(this.mesh)
      const at = i * CS2 + j * CS + k
      where.set(key, { m: this, at })
      const [bb, sb] = o.buffers(Math.floor(chunk.x / CS), Math.floor(chunk.y / CS), Math.floor(chunk.z / CS))
      write(this, this.keyToIndex[key], bb, sb, at)
    }
    const remove = proto.removeInstance
    proto.removeInstance = function (chunk, key) {
      remove.call(this, chunk, key)
      if (where.get(key)?.m === this) where.delete(key)
    }
  }

  // noa's InstanceManager is module-private, so its prototype is caught via a self-removing setter for
  // locToKey on Object.prototype. Patching node_modules is lost on reinstall.
  if (mesher.allBaseMeshes.length) {
    console.warn('instanceLight: object meshes existed before install; shaped blocks stay unlit')
  } else {
    const P = Object.prototype
    Object.defineProperty(P, 'locToKey', {
      configurable: true,
      set(v) {
        delete P.locToKey
        Object.defineProperty(this, 'locToKey', { value: v, writable: true, enumerable: true, configurable: true })
        if (typeof this.addInstance === 'function' && this.keyToIndex) patch(Object.getPrototypeOf(this))
      },
    })
  }

  function relightChunk(chunk) {
    const blocks = chunk?._objectBlocks
    if (!blocks) return
    const [bb, sb] = o.buffers(Math.floor(chunk.x / CS), Math.floor(chunk.y / CS), Math.floor(chunk.z / CS))
    stats.relitChunks++
    for (const key in blocks) {
      const w = where.get(key)
      if (!w || w.m.disposed) continue
      stats.relitInstances++
      if (write(w.m, w.m.keyToIndex[key], bb, sb, w.at)) touched.add(w.m)
    }
  }

  noa.on('beforeRender', () => {
    if (!touched.size) return
    for (const m of touched) {
      if (m.disposed) continue
      m.dirty = true
      m.updateMatrix()
      stats.uploads++
    }
    touched.clear()
  })

  function lightOf(x, y, z) {
    const w = where.get(`${x}:${y}:${z}`)
    if (!w) return null
    const ix = w.m.keyToIndex[`${x}:${y}:${z}`]
    return { block: Math.round(w.m.buffer[ix + 3] * o.max), sky: Math.round(w.m.buffer[ix + 7] * o.max) }
  }

  return { relightChunk, lightOf, stats }
}
