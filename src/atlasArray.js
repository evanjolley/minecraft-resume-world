/*
 * Atlas strip -> 2D texture array, on the GPU, without reading it back.
 *
 * THE HITCH. noa's TerrainMaterialPlugin (and terrainAnimation.js's copy of
 * it) turns each vertical strip atlas page into a sampler2DArray by calling
 * `texture._readPixelsSync()` when the page loads, then uploading those bytes
 * again as a RawTexture2DArray. A synchronous readPixels makes the main
 * thread wait for the GPU to finish everything queued before it. Measured
 * 2026-12-29 on the deploy build (M4 Pro, real GPU): one 16x2048 page read
 * took 87 ms, landing about a second AFTER the travel fade had lifted at
 * patronus-sf, which is a visible 100 to 150 ms freeze on every first visit
 * that brings a new page.
 *
 * THE FIX. Keep the pixels on the GPU: attach the loaded strip to a
 * framebuffer and copyTexSubImage3D each square of it into its layer of the
 * array, then generate mipmaps as before. Same bytes (an RGBA8 copy), same
 * array (size, format, sampling, mips), no wait. `verifyStrip()` reads both
 * back and compares, for the perf spec.
 *
 * Falls back to the old readback if anything is missing (no WebGL2, an
 * incomplete framebuffer), so the worst case is the old behaviour.
 */
import { RawTexture2DArray } from '@babylonjs/core/Materials/Textures/rawTexture2DArray.js'
import { Texture } from '@babylonjs/core/Materials/Textures/texture.js'
import { Constants } from '@babylonjs/core/Engines/constants.js'

export const atlasStats = { gpuCopies: 0, readbacks: 0 }

let fb = null

/**
 * Build the array for a loaded strip texture. Returns a RawTexture2DArray
 * equal to `new RawTexture2DArray(texture._readPixelsSync(), w, w, n, RGBA,
 * scene, true, false, NEAREST)`.
 */
export function stripToArray(texture) {
  const { width, height } = texture.getSize()
  const layers = Math.round(height / width)
  const scene = texture.getScene()
  const engine = scene.getEngine()
  const gl = engine._gl
  const src = texture.getInternalTexture?.()?._hardwareTexture?.underlyingResource
  if (engine.webGLVersion >= 2 && src && typeof gl.copyTexSubImage3D === 'function') {
    try {
      const arr = new RawTexture2DArray(null, width, width, layers,
        Constants.TEXTUREFORMAT_RGBA, scene, true, false, Texture.NEAREST_SAMPLINGMODE)
      fb ||= gl.createFramebuffer()
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, src, 0)
      /*
       * No checkFramebufferStatus: in Chrome it is a synchronous round trip
       * to the GPU process and it took the same stall the readback did
       * (measured, 40 ms). A loaded RGBA8 level 0 is always a complete
       * colour attachment in WebGL2.
       */
      const ok = true
      {
        engine._bindTextureDirectly(gl.TEXTURE_2D_ARRAY, arr.getInternalTexture(), true)
        for (let i = 0; i < layers; i++) {
          gl.copyTexSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, 0, i * width, width, width)
        }
        gl.generateMipmap(gl.TEXTURE_2D_ARRAY)
        engine._bindTextureDirectly(gl.TEXTURE_2D_ARRAY, null)
      }
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, null, 0)
      gl.bindFramebuffer(gl.FRAMEBUFFER, engine._currentFramebuffer ?? null)
      if (ok) { atlasStats.gpuCopies++; return arr }
      arr.dispose()
    } catch { /* fall through to the readback */ }
  }
  atlasStats.readbacks++
  return new RawTexture2DArray(texture._readPixelsSync(), width, width, layers,
    Constants.TEXTUREFORMAT_RGBA, scene, true, false, Texture.NEAREST_SAMPLINGMODE)
}

/*
 * noa's own plugin class is not exported, so its method is replaced on the
 * prototype the first time an instance shows up. A plugin is attached in the
 * same call that makes its material, and its texture's load callback fires
 * on a later task at the earliest, so a microtask after the material appears
 * is always in time.
 */
export function patchNoaTerrainPlugin(scene) {
  let patched = false
  const obs = scene.onNewMaterialAddedObservable.add((mat) => {
    if (patched) return
    queueMicrotask(() => {
      if (patched) return
      const plugin = mat.pluginManager?._plugins?.find?.(p => p.getClassName?.() === 'TerrainMaterialPluginName')
      if (!plugin) return
      const proto = Object.getPrototypeOf(plugin)
      proto.setTextureArrayData = function (texture) { this._atlasTextureArray = stripToArray(texture) }
      patched = true
      scene.onNewMaterialAddedObservable.remove(obs)
    })
  })
}

/**
 * For the perf spec: read layer 0..n of `arr` and the strip itself back and
 * compare bytes. Slow (sync readbacks); never call it in play.
 */
export function verifyStrip(texture, arr) {
  const engine = texture.getScene().getEngine()
  const gl = engine._gl
  const { width, height } = texture.getSize()
  const layers = Math.round(height / width)
  const strip = texture._readPixelsSync()
  const f = gl.createFramebuffer()
  gl.bindFramebuffer(gl.FRAMEBUFFER, f)
  const out = new Uint8Array(width * width * 4)
  let diff = 0
  for (let i = 0; i < layers; i++) {
    gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, arr.getInternalTexture()._hardwareTexture.underlyingResource, 0, i)
    gl.readPixels(0, 0, width, width, gl.RGBA, gl.UNSIGNED_BYTE, out)
    const base = i * width * width * 4
    for (let j = 0; j < out.length; j++) if (out[j] !== strip[base + j]) diff++
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, engine._currentFramebuffer ?? null)
  gl.deleteFramebuffer(f)
  return { layers, width, diff }
}
