import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder'
import { Mesh } from '@babylonjs/core/Meshes/mesh'
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData'
import { Texture } from '@babylonjs/core/Materials/Textures/texture'
import { Color3 } from '@babylonjs/core/Maths/math.color'
import { MC } from './physics.js'
import { setEntityLight, setSunLight, keepMaterialLive } from './entityLight.js'
import { setTerrainLight, MC_FACE_SHADE } from './blockLight.js'
import {
  celestialAngle, sunDirection, skyColor, fogColor, sunriseColor, starBrightness,
  skyDarken, cloudColor, moonPhase,
} from './celestial.js'
import { installSkyDome } from './skyDome.js'

// Vanilla face shading is a fixed symmetric table (BlockModelRenderer), so the light points straight down.
// A tilted directional light lights opposite faces 2:1. The full table lives in blockLight.js.

// Mean of vanilla's 0.8 and 0.6: one ambient term cannot tell north from east.
const SIDE_SHADE = (MC_FACE_SHADE.north + MC_FACE_SHADE.east) / 2

export const LIGHT_VECTOR = [0, -1, 0]


// Clouds are Fancy boxes in one mesh (interior faces skipped, they are translucent).
// Clock is Minecraft's: 24000 ticks a day, t=0 sunrise. Weather levels come from weather.js; their look is owned here.

const TICKS_PER_DAY = 24000
// Minecraft starts a new world at ~1000, just after sunrise.
const START_TIME = 1000

const clamp01 = v => v < 0 ? 0 : v > 1 ? 1 : v

// Vanilla CloudRenderer numbers: level 192 drawn at +0.33, 12-block cells, 4 thick, alpha 0.8, 0.6 b/s westward.
// West is +X here (Babylon is left-handed). Face shades: top 1.0, under 0.7, N/S 0.8, E/W 0.9.
const CLOUD_HEIGHT = 192.33
const CLOUD_CELL = 12
const CLOUD_DEPTH = 4
const CLOUD_ALPHA = 0.8
const CLOUD_DRIFT = 0.6

const SHADE_TOP = 1.0
const SHADE_BOTTOM = 0.7
const SHADE_NS = 0.8
const SHADE_EW = 0.9

// Half vanilla's 2048-block round radius. The radius decides whether 192 reads as a ceiling.
const CLOUD_GRID = 96
const CLOUD_RADIUS = CLOUD_GRID / 2

// The field repeats every 48 cells in X so the drift can wrap without the sky jumping. Octave periods must divide it.
const CLOUD_PERIOD = 48
const CLOUD_PERIOD_BLOCKS = CLOUD_PERIOD * CLOUD_CELL

// Slack so the wrapped drift never pulls the rim into view.
const DRIFT_SLACK = CLOUD_PERIOD / 2

// Deterministic so the sky is stable across loads and rebuilds.
function hash01(i, j) {
  let h = Math.imul(i * 374761393 + j * 668265263, 1274126177)
  h = (h ^ (h >>> 13)) >>> 0
  return (h % 1000) / 1000
}

const smoothstep = t => t * t * (3 - 2 * t)
const lerp = (a, b, t) => a + (b - a) * t

// The lattice column wraps so the field repeats seamlessly every CLOUD_PERIOD cells.
function valueNoise(i, j, period) {
  const x = i / period, z = j / period
  const x0 = Math.floor(x), z0 = Math.floor(z)
  const fx = smoothstep(x - x0), fz = smoothstep(z - z0)
  const columns = CLOUD_PERIOD / period
  const xa = ((x0 % columns) + columns) % columns
  const xb = (xa + 1) % columns
  return lerp(
    lerp(hash01(xa, z0), hash01(xb, z0), fx),
    lerp(hash01(xa, z0 + 1), hash01(xb, z0 + 1), fx),
    fz)
}

function cellFilled(i, j) {
  return valueNoise(i, j, 8) * 0.7 + valueNoise(i, j, 3) * 0.3 > 0.55
}

function buildCloudLayer(noa, scene) {
  const mat = noa.rendering.makeStandardMaterial('cloud-mat')
  mat.disableLighting = true
  mat.emissiveColor = new Color3(1, 1, 1)
  // noa freezes materials; a frozen material stops uploading emissiveColor.
  keepMaterialLive(mat)
  mat.specularColor = new Color3(0, 0, 0)
  // Babylon adds ambientColor even with lighting off.
  mat.ambientColor = new Color3(0, 0, 0)
  mat.alpha = CLOUD_ALPHA
  mat.backFaceCulling = true
  // Do not set needDepthPrePass: under swiftshader it renders the layer solid black.

  const positions = []
  const colors = []
  const indices = []

  // Babylon's front face is clockwise, so indices are emitted backwards.
  const quad = (shade, ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz) => {
    const v = positions.length / 3
    positions.push(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz)
    for (let k = 0; k < 4; k++) colors.push(shade, shade, shade, 1)
    indices.push(v, v + 2, v + 1, v, v + 3, v + 2)
  }

  const R = CLOUD_RADIUS
  // Outside the capsule counts as empty, so the rim keeps its side faces.
  const filled = (i, j) => {
    const ci = Math.max(0, Math.abs(i + 0.5) - DRIFT_SLACK), cj = j + 0.5
    if (ci * ci + cj * cj > R * R) return false
    return cellFilled(i, j)
  }

  const RX = R + DRIFT_SLACK
  let cells = 0
  for (let i = -RX; i < RX; i++) {
    for (let j = -R; j < R; j++) {
      if (!filled(i, j)) continue
      cells++
      const x0 = i * CLOUD_CELL, x1 = x0 + CLOUD_CELL
      const z0 = j * CLOUD_CELL, z1 = z0 + CLOUD_CELL
      const y0 = 0, y1 = CLOUD_DEPTH

      quad(SHADE_TOP, x0, y1, z0, x0, y1, z1, x1, y1, z1, x1, y1, z0)
      quad(SHADE_BOTTOM, x0, y0, z0, x1, y0, z0, x1, y0, z1, x0, y0, z1)
      if (!filled(i - 1, j)) quad(SHADE_EW, x0, y0, z0, x0, y0, z1, x0, y1, z1, x0, y1, z0)
      if (!filled(i + 1, j)) quad(SHADE_EW, x1, y0, z0, x1, y1, z0, x1, y1, z1, x1, y0, z1)
      if (!filled(i, j - 1)) quad(SHADE_NS, x0, y0, z0, x0, y1, z0, x1, y1, z0, x1, y0, z0)
      if (!filled(i, j + 1)) quad(SHADE_NS, x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1)
    }
  }

  const layer = new Mesh('clouds', scene)
  const vd = new VertexData()
  vd.positions = new Float32Array(positions)
  vd.colors = new Float32Array(colors)
  // 32-bit: the layer is close to the 16-bit index limit.
  vd.indices = new Uint32Array(indices)
  vd.applyToMesh(layer, false)
  layer.material = mat
  layer.isPickable = false
  layer.alwaysSelectAsActiveMesh = true

  // Required: noa renders from its own octree, unregistered meshes never draw.
  noa.rendering.addMeshToScene(layer)
  return { mesh: layer, mat, cells, quads: indices.length / 6 }
}

export function installSky(noa) {
  const scene = noa.rendering.getScene()
  const player = noa.playerEntity

  const clouds = buildCloudLayer(noa, scene)

  const celestial = (name, file, size) => {
    const tex = new Texture(file, scene, true, false, Texture.NEAREST_SAMPLINGMODE)
    tex.hasAlpha = true
    const mat = noa.rendering.makeStandardMaterial(`${name}-mat`)
    // build-textures derives alpha from luminance; opacityTexture reads it.
    mat.emissiveTexture = tex
    mat.opacityTexture = tex
    mat.diffuseColor = new Color3(0, 0, 0)
    mat.emissiveColor = new Color3(1, 1, 1)
    // Babylon adds ambientColor even with lighting off.
    mat.ambientColor = new Color3(0, 0, 0)
    mat.specularColor = new Color3(0, 0, 0)
    mat.disableLighting = true
    mat.backFaceCulling = false

    const mesh = CreatePlane(name, { size }, scene)
    mesh.material = mat
    mesh.isPickable = false
    mesh.billboardMode = 7 // BILLBOARDMODE_ALL
    noa.rendering.addMeshToScene(mesh)
    return { mesh, mat }
  }

  // Vanilla: sun 30 and moon 20 half-size at distance 100, scaled to SKY_DIST.
  const SKY_DIST = 260
  const sun = celestial('sun', '/textures/sun.png', 0.6 * SKY_DIST)
  const moon = celestial('moon', '/textures/moon_phases.png', 0.4 * SKY_DIST)
  const moonTex = moon.mat.emissiveTexture
  moonTex.uScale = 0.25
  moonTex.vScale = 0.5
  let shownPhase = -1
  const showPhase = (phase) => {
    if (phase === shownPhase) return
    shownPhase = phase
    moonTex.uOffset = (phase % 4) * 0.25
    // invertY is false, so row 0 is the top half.
    moonTex.vOffset = Math.floor(phase / 4) * 0.5
  }
  showPhase(0)

  const dome = installSkyDome(noa)

  const local = [0, 0, 0]
  const global = [0, 0, 0]
  let drift = 0
  let time = START_TIME
  let day = 0
  let gameTime = 0

  // Gates only the advance, so /time set still works with the cycle stopped.
  let running = true

  let underwaterFog = () => null

  let rainLevel = 0
  let thunderLevel = 0
  let flash = 0

  const scene_ = scene
  // Terrain and entities no longer read this light; only blockMeshes.js's non-cube meshes do.
  const light = noa.rendering.light
  setSunLight(light)

  const place = (mesh, dx, dy, dz, px, py, pz) => {
    global[0] = px + dx * SKY_DIST
    global[1] = py + dy * SKY_DIST
    global[2] = pz + dz * SKY_DIST
    noa.globalToLocal(global, null, local)
    mesh.position.set(local[0], local[1], local[2])
  }

  noa.on('tick', (dt) => {
    const secs = dt / 1000
    const p = noa.ents.getPositionData(player).position

    gameTime += secs * MC.TICKS_PER_SECOND
    if (running) {
      time += secs * MC.TICKS_PER_SECOND
      if (time >= TICKS_PER_DAY) { day += Math.floor(time / TICKS_PER_DAY); time %= TICKS_PER_DAY }
    }

    // East is -X here (left-handed), so the sun rises at -X.
    const angle = celestialAngle(time)
    const [sunX, elevation] = sunDirection(angle)

    place(sun.mesh, sunX, elevation, 0, p[0], p[1], p[2])
    place(moon.mesh, -sunX, -elevation, 0, p[0], p[1], p[2])
    showPhase(moonPhase(day * TICKS_PER_DAY + time))
    sun.mesh.setEnabled(elevation > -0.15)
    moon.mesh.setEnabled(elevation < 0.15)
    const celestialAlpha = 1 - rainLevel
    const wet = underwaterFog()
    sun.mat.alpha = wet ? 0 : celestialAlpha
    moon.mat.alpha = wet ? 0 : celestialAlpha

    const sky = skyColor(angle, rainLevel, thunderLevel, flash)
    dome.setEnabled(true)
    dome.update({
      sky,
      fog: fogColor(angle, rainLevel, thunderLevel),
      sunrise: rainLevel < 1 ? sunriseColor(angle) : null,
      sunX,
      angle,
      stars: starBrightness(angle, rainLevel),
    })
    scene_.clearColor.set(sky[0], sky[1], sky[2], 1)
    // Under water vanilla's fog hides the sky entirely, so hide the dome and clear to fog colour.
    if (wet) {
      dome.setEnabled(false)
      scene_.clearColor.set(wet[0], wet[1], wet[2], 1)
    }

    // Level.getSkyDarken
    const level = Math.max(skyDarken(angle, rainLevel, thunderLevel), flash)
    if (light) {
      light.intensity = level
      light.direction.set(...LIGHT_VECTOR)
    }
    scene_.ambientColor.set(level * SIDE_SHADE, level * SIDE_SHADE, level * SIDE_SHADE)
    setEntityLight(level)
    setTerrainLight(level)

    // Level.getCloudColor
    const [cr, cg, cb] = cloudColor(angle, rainLevel, thunderLevel)
    clouds.mat.emissiveColor.set(
      Math.min(1, cr + flash * 0.6),
      Math.min(1, cg + flash * 0.6),
      Math.min(1, cb + flash * 0.6))

    // The layer follows the player exactly (an owner's choice over world-anchored clouds); only the drift moves it.
    drift += secs * CLOUD_DRIFT
    if (drift < -CLOUD_PERIOD_BLOCKS / 2) drift += CLOUD_PERIOD_BLOCKS
    if (drift > CLOUD_PERIOD_BLOCKS / 2) drift -= CLOUD_PERIOD_BLOCKS
    global[0] = p[0] + drift
    global[1] = CLOUD_HEIGHT
    global[2] = p[2]
    noa.globalToLocal(global, null, local)
    clouds.mesh.position.set(local[0], local[1], local[2])
  })

  return {
    getTime: () => time,
    setTime: (t) => {
      day = Math.max(0, Math.floor(t / TICKS_PER_DAY))
      time = ((t % TICKS_PER_DAY) + TICKS_PER_DAY) % TICKS_PER_DAY
    },
    get day() { return day },
    get gameTime() { return Math.floor(gameTime) },
    get dayTime() { return day * TICKS_PER_DAY + Math.floor(time) },
    get celestialAngle() { return celestialAngle(time) },
    get moonPhase() { return moonPhase(day * TICKS_PER_DAY + time) },
    dome,
    TICKS_PER_DAY,

    setRunning(on) { running = !!on },
    get running() { return running },

    setUnderwaterFog(fn) { underwaterFog = fn ?? (() => null) },

    setWeatherLevels({ rain = 0, thunder = 0, flash: f = 0 } = {}) {
      rainLevel = clamp01(rain)
      thunderLevel = clamp01(thunder)
      flash = clamp01(f)
    },
    get rainLevel() { return rainLevel },
    get thunderLevel() { return thunderLevel },

    clouds: {
      get mesh() { return clouds.mesh },
      get cells() { return clouds.cells },
      get quads() { return clouds.quads },
      height: CLOUD_HEIGHT,
      cell: CLOUD_CELL,
      depth: CLOUD_DEPTH,
      period: CLOUD_PERIOD_BLOCKS,
      periodCells: CLOUD_PERIOD,
      cellAt: cellFilled,
      get offset() { return drift },
      resetDrift() { drift = 0 },
    },
  }
}
