/*
 * VISTA: far landmarks as real 3D meshes, past where chunks load (~128) and
 * above where builds stop (~96). Never billboards: every part has depth.
 * One POI's vista is two draws: vista-solid (shaded, sky-darkened, hazed per
 * vertex) and vista-lights (emissive at night, animated). docs/vista.md.
 */
import { Mesh } from '@babylonjs/core/Meshes/mesh'
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData'
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial'
import { Vector3 } from '@babylonjs/core/Maths/math.vector'
import { POI_GROUND_Y, poiGeometry, poiOfDimension } from './poi.js'
import { skyDarken, fogColor } from './celestial.js'

export type V3 = [number, number, number]
export type LightKind = 'steady' | 'blink' | 'wave' | 'flash'

/** A ring of a loft: centre height and the two half-widths. */
export type Ring = { y: number; rx: number; rz: number }

export type Part =
  | { kind: 'loft'; x: number; z: number; rings: Ring[]; sides: number; color: string; turn?: number }
  | { kind: 'tube'; a: V3; b: V3; r: number | [number, number]; sides: number; color: string }
  | { kind: 'light'; at: V3; size: number | V3; color: string; light: LightKind; phase: number }

export type Kit = {
  /** Axis-aligned box: centre x/z, bottom y, full sizes. */
  box(x: number, y: number, z: number, w: number, h: number, d: number, color: string): Part
  /** Vertical n-gon prism. */
  prism(x: number, z: number, y0: number, y1: number, r: number, sides: number, color: string): Part
  /** A bar between two points (cables, struts, decks). */
  tube(a: V3, b: V3, r: number | [number, number], color: string, sides?: number): Part
  /** Stacked n-gon rings: hills, towers that taper. */
  loft(x: number, z: number, rings: Ring[], sides: number, color: string): Part
  /** A lit cube, or a box when size is [w, h, d] (a row of windows). */
  light(x: number, y: number, z: number, size: number | V3, color: string, light: LightKind, phase?: number): Part
}

export type Ctx = { rand: () => number }

export type Landmark = {
  id: string
  /** Compass degrees from the anchor (0 north, 90 east). */
  bearing: number
  /** Drawn distance in blocks; realDistance (metres) is for the docs. */
  distance: number
  realDistance?: number
  /** Blocks per unit (e.g. 0.38 for metres), and vertical stretch on top. */
  scale?: number
  stretch?: number
  /** Degrees; turns local +x toward world (cos, sin) in x/z. */
  yaw?: number
  /** Base height above ground, in blocks. */
  y?: number
  build(kit: Kit, ctx: Ctx): Part[]
}

export type VistaDef = {
  /** Plot coordinates (full build plot) the bearings are measured from. */
  anchor: { x: number; z: number }
  haze: { near: number; far: number; max: number }
  landmarks: Landmark[]
}

/** What was drawn, next to what the definition asked for. */
type Drawn = { id: string; center: V3; bearing: number; distance: number; declared: { bearing: number; distance: number } }

const LIGHT_KIND: Record<LightKind, number> = { steady: 0, blink: 1, wave: 2, flash: 3 }
const SQ2 = Math.SQRT2

const kit: Kit = {
  box: (x, y, z, w, h, d, color) => ({ kind: 'loft', x, z, sides: 4, turn: 45, color,
    rings: [{ y, rx: w / 2 * SQ2, rz: d / 2 * SQ2 }, { y: y + h, rx: w / 2 * SQ2, rz: d / 2 * SQ2 }] }),
  prism: (x, z, y0, y1, r, sides, color) => ({ kind: 'loft', x, z, sides, color,
    rings: [{ y: y0, rx: r, rz: r }, { y: y1, rx: r, rz: r }] }),
  tube: (a, b, r, color, sides = 4) => ({ kind: 'tube', a, b, r, sides, color }),
  loft: (x, z, rings, sides, color) => ({ kind: 'loft', x, z, rings, sides, color }),
  light: (x, y, z, size, color, light, phase = 0) => ({ kind: 'light', at: [x, y, z], size, color, light, phase }),
}

const hex = (c: string): V3 => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16) / 255) as V3
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const norm = (a: V3): V3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l] }
const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
/** Compass bearing to an x/z direction: +x is west, +z is south. */
export const dirOf = (b: number): [number, number] => [-Math.sin(b * Math.PI / 180), -Math.cos(b * Math.PI / 180)]
export const bearingOf = (x: number, z: number) => ((Math.atan2(-x, -z) * 180 / Math.PI) + 360) % 360

/** Quads between consecutive rings plus end caps, wound outward. */
type Quad = [V3, V3, V3, V3]
function ringQuads(rings: V3[][], cap: boolean): Quad[] {
  const out: Quad[] = []
  const n = rings[0].length
  for (let r = 0; r + 1 < rings.length; r++) {
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n
      out.push([rings[r][i], rings[r + 1][i], rings[r + 1][j], rings[r][j]])
    }
  }
  if (cap) {
    const fan = (ring: V3[]) => { for (let i = 1; i + 1 < ring.length; i += 2) out.push([ring[0], ring[i], ring[i + 1], ring[Math.min(i + 2, ring.length - 1)]]) }
    fan([...rings[rings.length - 1]].reverse()); fan(rings[0])
  }
  return out
}

function partQuads(p: Exclude<Part, { kind: 'light' }>): Quad[] {
  if (p.kind === 'loft') {
    const t0 = (p.turn ?? 0) * Math.PI / 180
    return ringQuads(p.rings.map(r => Array.from({ length: p.sides }, (_, i): V3 => {
      const a = t0 + i / p.sides * Math.PI * 2
      return [p.x + Math.cos(a) * r.rx, r.y, p.z + Math.sin(a) * r.rz]
    })), true)
  }
  const d = norm(sub(p.b, p.a))
  const u = norm(cross(d, Math.abs(d[1]) > 0.99 ? [1, 0, 0] : [0, 1, 0]))
  const v = cross(u, d)
  const [ru, rv] = typeof p.r === 'number' ? [p.r, p.r] : p.r
  const ring = (c: V3) => Array.from({ length: p.sides }, (_, i): V3 => {
    const a = (i + 0.5) / p.sides * Math.PI * 2, cu = Math.cos(a) * ru * SQ2 ** +(p.sides === 4), cv = Math.sin(a) * rv * SQ2 ** +(p.sides === 4)
    return [c[0] + u[0] * cu + v[0] * cv, c[1] + u[1] * cu + v[1] * cv, c[2] + u[2] * cu + v[2] * cv]
  })
  return ringQuads([ring(p.a), ring(p.b)], true)
}

/** Minecraft-style face shade from a world normal. */
const shadeOf = (n: V3) => (n[1] > 0.7 ? 1 : n[1] < -0.7 ? 0.5 : 0.6 + 0.2 * Math.abs(n[2]) + 0.1 * Math.max(0, n[1]))

class Buf {
  pos: number[] = []; col: number[] = []; uv: number[] = []; idx: number[] = []
  quad(q: Quad, rgb: V3, haze: (p: V3) => number, uv: [number, number] = [0, 0]) {
    const n = norm(cross(sub(q[1], q[0]), sub(q[3], q[0])))
    const s = shadeOf(n)
    const base = this.pos.length / 3
    for (const p of q) { this.pos.push(...p); this.col.push(rgb[0] * s, rgb[1] * s, rgb[2] * s, haze(p)); this.uv.push(...uv) }
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }
  mesh(name: string, mat: ShaderMaterial): Mesh {
    const m = new Mesh(name, mat.getScene())
    const vd = new VertexData()
    vd.positions = this.pos; vd.colors = this.col; vd.uvs = this.uv; vd.indices = this.idx
    vd.applyToMesh(m, false)
    m.material = mat
    m.isPickable = false
    return m
  }
}

const VERT = `precision highp float;
attribute vec3 position; attribute vec4 color; attribute vec2 uv;
uniform mat4 worldViewProjection; varying vec4 vC; varying vec2 vL;
void main() { vC = color; vL = uv; gl_Position = worldViewProjection * vec4(position, 1.0); }`
const SOLID = `precision highp float; varying vec4 vC; varying vec2 vL;
uniform float dark; uniform vec3 fog;
void main() { gl_FragColor = vec4(mix(vC.rgb * max(dark, 0.32), fog, vC.a), 1.0); }`
const LIGHTS = `precision highp float; varying vec4 vC; varying vec2 vL;
uniform float dark; uniform vec3 fog; uniform float night; uniform float time;
void main() {
  float k = 1.0, p = vL.y;
  if (vL.x > 0.5 && vL.x < 1.5) k = step(0.5, fract(time * 0.5 + p));
  else if (vL.x > 1.5 && vL.x < 2.5) k = 0.25 + 0.75 * pow(0.5 + 0.5 * sin(time * 3.0 - p), 2.0);
  else if (vL.x > 2.5) k = pow(max(0.0, sin(time * 1.2566 + p)), 24.0);
  vec3 on = vC.rgb * k * 1.4, off = vC.rgb * 0.6 * dark;
  gl_FragColor = vec4(mix(mix(off, fog, vC.a), on, night), 1.0);
}`

function material(scene: unknown, name: string, frag: string, uniforms: string[]): ShaderMaterial {
  return new ShaderMaterial(name, scene as never, { vertexSource: VERT, fragmentSource: frag }, {
    attributes: ['position', 'color', 'uv'], uniforms: ['worldViewProjection', ...uniforms],
  })
}

type Sky = { celestialAngle: number; rainLevel: number; thunderLevel: number }
type Dims = { active: string }
type Built = { dim: string; solid: Mesh; lights: Mesh; mats: ShaderMaterial[]; drawn: Drawn[]; anchor: V3 }

/** Build one POI's vista as geometry relative to its anchor. */
export function buildVista(def: VistaDef) {
  const solid = new Buf(), lights = new Buf()
  const drawn: Drawn[] = []
  const { near, far, max } = def.haze
  for (const l of def.landmarks) {
    let seed = [...l.id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)
    const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32)
    const s = l.scale ?? 1, st = l.stretch ?? 1, yaw = (l.yaw ?? 0) * Math.PI / 180
    const [dx, dz] = dirOf(l.bearing)
    const ox = dx * l.distance, oz = dz * l.distance, oy = l.y ?? 0
    const place = (p: V3): V3 => {
      const x = p[0] * s, z = p[2] * s
      return [ox + x * Math.cos(yaw) - z * Math.sin(yaw), oy + p[1] * s * st, oz + x * Math.sin(yaw) + z * Math.cos(yaw)]
    }
    const haze = (p: V3) => clamp01((Math.hypot(p[0], p[2]) - near) / (far - near)) * max
    const lo: V3 = [Infinity, Infinity, Infinity], hi: V3 = [-Infinity, -Infinity, -Infinity]
    const grow = (q: Quad) => q.forEach(p => p.forEach((v, i) => { lo[i] = Math.min(lo[i], v); hi[i] = Math.max(hi[i], v) }))
    for (const part of l.build(kit, { rand })) {
      if (part.kind === 'light') {
        const c = place(part.at)
        const [w, h, d] = (typeof part.size === 'number' ? [part.size, part.size, part.size] : part.size).map(v => v / 2)
        const box = partQuads({ kind: 'loft', x: c[0], z: c[2], sides: 4, turn: 45, color: part.color,
          rings: [{ y: c[1] - h, rx: w * SQ2, rz: d * SQ2 }, { y: c[1] + h, rx: w * SQ2, rz: d * SQ2 }] })
        for (const q of box) lights.quad(q, hex(part.color), p => haze(p) * 0.5, [LIGHT_KIND[part.light], part.phase])
        continue
      }
      const rgb = hex(part.color)
      for (const q0 of partQuads(part)) {
        const q = q0.map(place) as Quad
        grow(q)
        solid.quad(q, rgb, haze)
      }
    }
    const center: V3 = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2]
    drawn.push({ id: l.id, center, bearing: bearingOf(center[0], center[2]), distance: Math.hypot(center[0], center[2]),
      declared: { bearing: l.bearing, distance: l.distance } })
  }
  return { solid, lights, drawn }
}

type Noa = {
  on(e: 'tick', fn: () => void): void
  rendering: { getScene(): unknown; addMeshToScene(m: Mesh, isStatic: boolean, pos: V3): void }
}

export function installVista(noa: Noa, { dimensions, sky }: { dimensions: Dims; sky: Sky }) {
  let built: Built | null = null
  let want = ''
  const scene = noa.rendering.getScene()
  const t0 = performance.now()

  const dispose = () => {
    if (!built) return
    built.solid.dispose(); built.lights.dispose()
    built.mats.forEach(m => m.dispose())
    built = null
  }

  async function load(dim: string) {
    const poi = poiOfDimension(dim) as null | { vista?: () => Promise<{ default: VistaDef }> }
    if (!poi?.vista) return
    const def = (await poi.vista()).default
    if (want !== dim) return
    const g = poiGeometry(poi)
    const anchor: V3 = [g.plot.x0 + def.anchor.x - g.originX, POI_GROUND_Y, g.plot.z0 + def.anchor.z - g.originZ]
    const v = buildVista(def)
    const mats = [material(scene, 'vista-solid', SOLID, ['dark', 'fog']),
      material(scene, 'vista-lights', LIGHTS, ['dark', 'fog', 'night', 'time'])]
    const solid = v.solid.mesh('vista-solid', mats[0]), lights = v.lights.mesh('vista-lights', mats[1])
    for (const m of [solid, lights]) noa.rendering.addMeshToScene(m, false, anchor)
    built = { dim, solid, lights, mats, drawn: v.drawn, anchor }
    paint()
  }

  function paint() {
    if (!built) return
    const { celestialAngle: a, rainLevel: r, thunderLevel: th } = sky
    const dark = skyDarken(a, r, th), fog = fogColor(a, r, th)
    const night = clamp01((0.75 - dark) / 0.5)
    for (const m of built.mats) {
      m.setFloat('dark', dark); m.setVector3('fog', new Vector3(...fog))
      m.setFloat('night', night); m.setFloat('time', (performance.now() - t0) / 1000)
    }
  }

  noa.on('tick', () => {
    if (dimensions.active !== want) {
      want = dimensions.active
      dispose()
      load(want).catch(e => console.warn('vista', e))
    }
    paint()
  })

  return {
    state: () => ({ dimension: built?.dim ?? null, meshes: built ? 2 : 0,
      vertices: built ? built.solid.getTotalVertices() + built.lights.getTotalVertices() : 0 }),
    /** Drawn landmark centres, relative to the anchor (x/z) and as bearings. */
    landmarks: () => built?.drawn ?? [],
    get anchor() { return built?.anchor ?? null },
  }
}
