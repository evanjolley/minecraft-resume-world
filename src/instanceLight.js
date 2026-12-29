import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase.js'

/*
 * LIGHT FOR SHAPED BLOCKS.
 *
 * Torches, fences, signs, plants, slabs: everything noa draws as a THIN
 * INSTANCE of a template mesh rather than as greedy-meshed terrain. Those used
 * to render with plain StandardMaterial lighting, which is the scene's one
 * directional light and a frozen ambient, so at midnight they were black: a
 * torch post measured 0 px in test/77 and a fence beside it vanished. Vanilla
 * lights a block model by the light AT ITS CELL, max(block, sky x daylight),
 * on the same curve as the terrain around it, and that is what this does.
 *
 * WHERE THE NUMBER LIVES: in the instance's own matrix. A thin instance's
 * world matrix is affine, so its projective column (elements 3, 7 and 11)
 * is always 0. Block light goes in element 3 and sky light in 7, and the
 * vertex shader reads them back out and zeroes them before the matrix is
 * used. Two reasons this beats a second instance buffer:
 *   - noa's InstanceManager swap-removes, grows and shrinks its matrix
 *     buffer internally. Light stored IN the matrix rides along with every
 *     one of those moves for free; a parallel buffer would have to mirror
 *     each one, and a mirror that drifts lights the wrong fence.
 *   - It reuses the one upload path that is known to work on Babylon 6.49
 *     (blockMeshes.js installThinInstanceUploadFix). A second instance
 *     attribute would need that bug worked around a second time.
 * Road not taken: a 3D light texture sampled by world position. No CPU
 * bookkeeping at all, but a texture upload per light edit and a new sampler
 * in every shaped-block shader.
 *
 * WHEN IT IS WRITTEN: when noa adds the instance (the light at that moment),
 * and again for every chunk blockLight.js marks dirty, which is exactly the
 * set of chunks whose light changed. Re-uploads are batched to once per
 * manager per frame. Nothing loops over all instances per frame.
 */

/*
 * Module-level rather than on the plugin: MaterialPluginBase's constructor
 * already asks getCustomCode for its GLSL, before a subclass can set `this`.
 */
let opts = null

/** blockLight.js's terrain plugin with the light coming from the instance. */
class InstanceLightPlugin extends MaterialPluginBase {
  constructor(material) {
    super(material, 'NoaInstanceLight', 211, { NOA_INSTANCE_LIGHT: false })
    // Before _enable, or hardBindForSubMesh never fires. blockLight.js's
    // BlockLightPlugin constructor has the long version of why.
    this.registerForExtraEvents = true
    this._enable(true)
  }

  prepareDefines(defines) { defines['NOA_INSTANCE_LIGHT'] = true }
  getClassName() { return 'NoaInstanceLightPlugin' }
  // Name only; the GLSL is declared by hand below, as in blockLight.js.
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
        /*
         * Babylon's instancesVertex include, rewritten. A regex point is
         * applied after includes are expanded, so this sees the include's
         * text. Zeroing the w lanes is what keeps the matrix affine; without
         * it every lit instance would have its clip-space w scaled by its
         * light and fly off toward the camera.
         */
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
      /*
       * The terrain's formula exactly (blockLight.js CUSTOM_FRAGMENT_BEFORE_FOG):
       * linear in level, sky scaled by daylight, block light not, a floor,
       * then the face table. Only for thin instances; the same material drawn
       * any other way keeps Babylon's lighting.
       */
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
          float noaILight = max(vNoaInstLight.y * uDaylight, vNoaInstLight.x);
          color.rgb = noaInstBase * max(noaILight, ${floor.toFixed(3)}) * noaIFace;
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

  /** "x:y:z" -> { m: InstanceManager, at: index into the chunk's light arrays } */
  const where = new Map()
  /** Managers with light written since their last upload. */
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

  /*
   * REACHING noa's InstanceManager. It is module-private in objectMesher.js
   * and nothing outside holds one, so its prototype is caught the first time
   * a manager is constructed: the constructor assigns `this.locToKey`, and a
   * setter briefly parked on Object.prototype under that one name sees
   * `this`. The setter removes itself on first use. Roads not taken:
   * patching node_modules (lost on reinstall, which is why blockMeshes.js
   * refused it too) and a vite transform of objectMesher.js (one more build
   * step that has to agree with the optimizer's prebundle).
   */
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

  /** Re-read the light of every shaped block in a chunk. Called for dirty chunks. */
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

  /** One upload per changed manager per frame, however many flushes wrote to it. */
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

  /** Test seam: the light a shaped block at (x, y, z) is being drawn with. */
  function lightOf(x, y, z) {
    const w = where.get(`${x}:${y}:${z}`)
    if (!w) return null
    const ix = w.m.keyToIndex[`${x}:${y}:${z}`]
    return { block: Math.round(w.m.buffer[ix + 3] * o.max), sky: Math.round(w.m.buffer[ix + 7] * o.max) }
  }

  return { relightChunk, lightOf, stats }
}
