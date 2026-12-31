/*
 * Animated block textures without re-meshing. The atlas layer is a per-vertex attribute baked at mesh time,
 * so each frame gets its own appended layer and the fragment shader remaps layers through a uniform table
 * (docs/water.md section 3). The page material is built here and handed to noa via `renderMaterial`.
 * The build script verifies this table against the jar's `.mcmeta` files.
 */
import { stripToArray } from './atlasArray.js'
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase.js'
import { Texture } from '@babylonjs/core/Materials/Textures/texture.js'
import { Color3 } from '@babylonjs/core/Maths/math.color.js'
import { ATLAS_PAGES } from './blocks.js'

// Measured from 1.21.8. `frametime` is in Minecraft ticks. Interpolation is recorded but not yet rendered.
export const ANIMATIONS = {
  water_still: { frames: 32, frametime: 2, order: null, interpolate: false },
  lava_still: {
    frames: 20,
    frametime: 2,
    interpolate: false,
    // Vanilla's explicit ping-pong, written out so the build compares against the mcmeta.
    order: [
      0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19,
      18, 17, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1,
    ],
  },
  magma: { frames: 3, frametime: 8, order: [0, 1, 2], interpolate: true },
  sea_lantern: { frames: 5, frametime: 5, order: null, interpolate: false },
  prismarine: {
    frames: 4,
    frametime: 300,
    interpolate: true,
    order: [
      0, 1, 0, 2, 0, 3, 0, 1, 2, 1, 3, 1, 0, 2, 1, 2, 3, 2, 0, 3, 1, 3,
    ],
  },
  sculk: { frames: 4, frametime: 20, order: null, interpolate: true },
  crimson_stem: { frames: 5, frametime: 10, order: null, interpolate: true },
  warped_stem: { frames: 5, frametime: 10, order: null, interpolate: true },
}

/*
 * Animations no block points at: nether_portal (dimensions.js registers it) and the directional
 * water_flow / lava_flow, picked per quad by fluidGeometry.js. `pairedWith` is the material whose atlas
 * page the run must share, and whose recipe and fallback frames it uses.
 */
export const STANDALONE = {
  nether_portal: { page: 'alpha', frames: 32, frametime: 1, order: null, interpolate: false },
  water_flow: { pairedWith: 'water_still', frames: 32, frametime: 1, order: null, interpolate: false },
  lava_flow: { pairedWith: 'lava_still', frames: 16, frametime: 3, order: null, interpolate: false },
}

const orientedBase = (name) => name.replace(/__o[a-d]{2}$/, '')

const TICK_MS = 50

// 192 stays 25% under WebGL2's guaranteed 256 layers; a material's frames must be on its own page.
const MAX_PAGE_LAYERS = 192

// Pure function of ATLAS_PAGES so the build script and runtime agree.
export function atlasLayout(pages = ATLAS_PAGES) {
  // 'alpha' means the blend page.
  const alphaPage = pages.findIndex(p => p.blend ?? p.hasAlpha)
  return pages.map((page, pageIndex) => {
    const extra = []
    let next = page.names.length
    const anims = []
    for (const [i, name] of page.names.entries()) {
      const anim = ANIMATIONS[name] ?? ANIMATIONS[orientedBase(name)]
      if (!anim) continue
      anims.push({ name, index: i, base: next, ...anim })
      for (let f = 0; f < anim.frames; f++) extra.push({ name, frame: f })
      next += anim.frames
    }
    for (const [name, anim] of Object.entries(STANDALONE)) {
      const home = anim.pairedWith
        ? pages.findIndex(p => p.names.includes(anim.pairedWith))
        : anim.page === 'alpha' ? alphaPage : pages.findIndex(p => p.file === anim.page)
      if (home !== pageIndex) continue
      // A standalone run's first frame layer is also the layer its material samples.
      anims.push({ name, index: next, base: next, standalone: true, ...anim })
      for (let f = 0; f < anim.frames; f++) extra.push({ name, frame: f })
      next += anim.frames
    }
    if (next > MAX_PAGE_LAYERS) {
      throw new Error(`${page.file} would need ${next} layers, over the ${MAX_PAGE_LAYERS} cap`)
    }
    return { ...page, pageIndex, extra, anims, layers: next }
  })
}

// Pure, so fluidGeometry.js can derive the layer without the animation API.
export function standaloneLayer(name, pages = ATLAS_PAGES) {
  for (const page of atlasLayout(pages)) {
    const anim = page.anims.find(a => a.name === name && a.standalone)
    if (anim) return anim.index
  }
  return -1
}

function frameAt(anim, t) {
  const order = anim.order || Array.from({ length: anim.frames }, (_, i) => i)
  const step = Math.floor(t / anim.frametime) % order.length
  return order[step]
}

/*
 * A copy of noa's TerrainMaterialPlugin (terrainMaterials.js:184-263) with the remap added; there is no seam
 * to extend. The table is vec4[] because std140 pads float[] to 16 bytes.
 * Ambient is a live uniform here because noa's performancePriority makes every material frozen, so
 * StandardMaterial writes vAmbientColor into its UBO only once (standardMaterial.js:1116).
 * Non-cube block materials have the same stale ambient.
 */
class AnimatedTerrainPlugin extends MaterialPluginBase {
  constructor(material, texture, vec4Count) {
    super(material, 'NoaAnimatedTerrain', 200, { NOA_TWOD_ARRAY_TEXTURE: false })
    // Before _enable: it calls getCustomCode() immediately.
    this._vec4Count = vec4Count
    this._mat = material
    this._ambient = new Color3(0, 0, 0)
    this._enable(true)
    this._atlasTextureArray = null
    this.remap = new Float32Array(vec4Count * 4)
    for (let i = 0; i < this.remap.length; i++) this.remap[i] = i
    this.layers = 0
    texture.onLoadObservable.add(tex => this.setTextureArrayData(tex))
  }

  setTextureArrayData(texture) {
    const { width, height } = texture.getSize()
    const numLayers = Math.round(height / width)
    this.layers = numLayers
    this._atlasTextureArray = stripToArray(texture)
  }

  prepareDefines(defines) { defines['NOA_TWOD_ARRAY_TEXTURE'] = true }
  getClassName() { return 'NoaAnimatedTerrainPlugin' }
  getSamplers(samplers) { samplers.push('atlasTexture') }
  getAttributes(attributes) { attributes.push('texAtlasIndices') }

  /*
   * A plain uniform, not a UBO entry: StandardMaterial builds its UBO layout before plugins attach.
   * The declaration goes in CUSTOM_FRAGMENT_DEFINITIONS because ADDITIONAL_FRAGMENT_DECLARATION exists
   * in no Babylon 6 shader, and String.replace on a missing token fails silently.
   */
  getUniforms() {
    return { ubo: [{ name: 'uAnimRemap' }, { name: 'uNoaAmbient' }] }
  }

  bindForSubMesh(uniformBuffer, scene, engine, subMesh) {
    if (this._atlasTextureArray) uniformBuffer.setTexture('atlasTexture', this._atlasTextureArray)
    const effect = subMesh?.effect
    if (!effect) return
    effect.setArray4('uAnimRemap', this.remap)
    scene.ambientColor.multiplyToRef(this._mat.ambientColor, this._ambient)
    effect.setColor3('uNoaAmbient', this._ambient)
  }

  getCustomCode(shaderType) {
    if (shaderType === 'vertex') return {
      'CUSTOM_VERTEX_MAIN_BEGIN': `
        texAtlasIndex = texAtlasIndices;
      `,
      'CUSTOM_VERTEX_DEFINITIONS': `
        uniform highp sampler2DArray atlasTexture;
        attribute float texAtlasIndices;
        varying float texAtlasIndex;
      `,
    }
    if (shaderType === 'fragment') return {
      '!baseColor\\=texture2D\\(diffuseSampler,vDiffuseUV\\+uvOffset\\);':
        `int noaLayer = int(texAtlasIndex + 0.5);
         float noaMapped = uAnimRemap[noaLayer >> 2][noaLayer & 3];
         baseColor = texture(atlasTexture, vec3(vDiffuseUV, noaMapped));`,
      '!vec3 finalDiffuse\\=clamp\\(diffuseBase\\*diffuseColor\\+emissiveColor\\+vAmbientColor,0\\.0,1\\.0\\)\\*baseColor\\.rgb;':
        `vec3 finalDiffuse=clamp(diffuseBase*diffuseColor+emissiveColor+uNoaAmbient,0.0,1.0)*baseColor.rgb;`,
      'CUSTOM_FRAGMENT_DEFINITIONS': `
        uniform highp sampler2DArray atlasTexture;
        uniform vec4 uAnimRemap[${this._vec4Count}];
        uniform vec3 uNoaAmbient;
        varying float texAtlasIndex;
      `,
    }
    return null
  }
}

// Call after registerBlocks and before any chunk is meshed.
export function installTerrainAnimation(noa, { pages = ATLAS_PAGES } = {}) {
  const layout = atlasLayout(pages)
  const scene = noa.rendering.getScene()
  const installed = []

  for (const page of layout) {
    if (!page.anims.length) continue

    // The name must match noa's `terrain-textured-<blockMatID>` for blocks.js's hook. registry.js:182 reuses
    // the id for a known name, which is how the id is requested.
    const firstId = noa.registry.registerMaterial(page.names[0], {
      textureURL: page.file, atlasIndex: 0, texHasAlpha: page.hasAlpha,
    })
    const url = noa.registry.getMaterialData(firstId).texture
    const mat = noa.rendering.makeStandardMaterial('terrain-textured-' + firstId)
    const tex = new Texture(url, scene, true, false, Texture.NEAREST_SAMPLINGMODE)
    if (page.hasAlpha) tex.hasAlpha = true
    mat.diffuseTexture = tex
    const plugin = new AnimatedTerrainPlugin(mat, tex, Math.ceil(page.layers / 4))

    for (const [i, name] of page.names.entries()) {
      noa.registry.registerMaterial(name, {
        textureURL: page.file,
        atlasIndex: i,
        texHasAlpha: page.hasAlpha,
        renderMaterial: mat,
      })
    }
    // Standalone runs are registered on this page's material so they get the remap for free.
    for (const anim of page.anims) {
      if (!anim.standalone) continue
      noa.registry.registerMaterial(anim.name, {
        textureURL: page.file,
        atlasIndex: anim.index,
        texHasAlpha: page.hasAlpha,
        renderMaterial: mat,
      })
    }
    installed.push({ page, mat, plugin })
  }

  let ticks = 0
  let paused = false
  let carry = 0

  // If the atlas lacks frame layers (CE build), keep identity rather than sample missing layers.
  const apply = () => {
    for (const { plugin, page } of installed) {
      if (plugin.layers && plugin.layers < page.layers) continue
      for (const anim of page.anims) {
        plugin.remap[anim.index] = anim.base + frameAt(anim, ticks)
      }
    }
  }
  apply()

  const api = {
    advance(ms) {
      if (paused) return
      carry += ms
      const whole = Math.floor(carry / TICK_MS)
      if (whole <= 0) return
      carry -= whole * TICK_MS
      ticks += whole
      apply()
    },
    setPaused(v) { paused = !!v },
    get paused() { return paused },
    get tick() { return ticks },
    layerOf(name) {
      for (const { page, plugin } of installed) {
        for (const anim of page.anims) {
          if (anim.name === name) return plugin.remap[anim.index]
        }
      }
      return -1
    },
    framesLoaded(name) {
      for (const { page, plugin } of installed) {
        if (!page.anims.some(a => a.name === name)) continue
        return plugin.layers >= page.layers
      }
      return false
    },
    layout,
    standaloneSlot(name) {
      for (const page of layout) {
        const anim = page.anims.find(a => a.name === name && a.standalone)
        if (anim) return { file: page.file, index: anim.index, hasAlpha: page.hasAlpha }
      }
      return null
    },
  }

  noa.on('tick', dt => api.advance(dt))
  return api
}
