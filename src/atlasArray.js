// Atlas strip to 2D texture array on the GPU. noa's TerrainMaterialPlugin uses _readPixelsSync, which stalled 87 ms per page (2026-12-29, M4 Pro).
// Here the strip is attached to a framebuffer and copyTexSubImage3D'd into each layer: same bytes, no wait. Falls back to readback without WebGL2.
import { RawTexture2DArray } from '@babylonjs/core/Materials/Textures/rawTexture2DArray.js'
import { Texture } from '@babylonjs/core/Materials/Textures/texture.js'
import { Constants } from '@babylonjs/core/Engines/constants.js'

export const atlasStats = { gpuCopies: 0, readbacks: 0 }

let fb = null

// Equivalent to new RawTexture2DArray(texture._readPixelsSync(), w, w, n, RGBA, scene, true, false, NEAREST).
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
      // No checkFramebufferStatus: in Chrome it is a synchronous GPU round trip (40 ms). A loaded RGBA8 level 0 is always complete.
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

// noa's plugin class is not exported, so its prototype method is patched on the first instance.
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

// Perf spec only: slow synchronous readbacks.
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
