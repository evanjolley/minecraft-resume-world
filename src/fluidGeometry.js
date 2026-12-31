import { VertexBuffer } from '@babylonjs/core/Buffers/buffer.js'
import { standaloneLayer } from './terrainAnimation.js'

// Flowing water's sloped surface. Vanilla BlockLiquid.getLiquidHeightPercent (MCP-919): a level-L cell stands (8 - L)/9 blocks tall; a source is 8/9.
// A mesh pass, not a block `shape`: noa, physics and raycasts still see full cubes. The greedy mesher merges fluid runs into one quad,
// so merged quads are split back into unit cells here and each corner set to its averaged height.

export function ownHeight(meta) {
  // The flow engine flags falling columns; vanilla reaches full height via the corner rule.
  if (meta.falling) return 1
  return (8 - meta.level) / 9
}

// Corner height, vanilla getFluidHeight: average of the four columns sharing the corner, heights >= 0.8 weighted x10.
// Air counts as 0 so runs taper; solids are skipped. x, z is the corner; the columns are x-1..x by z-1..z.
export function cornerHeight(world, fluid, x, y, z) {
  let sum = 0
  let count = 0
  for (let j = 0; j < 4; j++) {
    const bx = x - (j & 1)
    const bz = z - ((j >> 1) & 1)
    // Fluid above any column means the corner is at full height, as in vanilla.
    const above = world.fluidAt(bx, y + 1, bz)
    if (above && above.fluid === fluid) return 1
    const here = world.fluidAt(bx, y, bz)
    if (here && here.fluid === fluid) {
      const h = ownHeight(here)
      if (h >= 0.8) { sum += h * 10; count += 10 } else { sum += h; count++ }
    } else if (!world.isSolid(bx, y, bz)) {
      count++
    }
  }
  return count ? sum / count : 0
}

/**
 * BlockLiquid.getFlowVector (MCP-919). A thinner neighbour weighs j - i; air over fluid (a ledge) weighs j - (i - 8);
 * a falling column beside a solid gets -6 down. The one vector both rotates the flow texture and pushes entities.
 *
 * @returns {[number, number, number]} a unit vector, or [0,0,0] if still.
 */
export function flowVector(world, x, y, z) {
  const me = world.fluidAt(x, y, z)
  if (!me) return [0, 0, 0]
  const fluid = me.fluid
  const decay = (bx, by, bz) => {
    const m = world.fluidAt(bx, by, bz)
    if (!m || m.fluid !== fluid) return -1
    return m.falling ? 0 : m.level
  }
  const i = decay(x, y, z)
  let vx = 0, vy = 0, vz = 0
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const j = decay(x + dx, y, z + dz)
    if (j >= 0) {
      const l = j - i
      vx += dx * l
      vz += dz * l
    } else if (!world.isSolid(x + dx, y, z + dz)) {
      const below = decay(x + dx, y - 1, z + dz)
      if (below >= 0) {
        const k = below - (i - 8)
        vx += dx * k
        vz += dz * k
      }
    }
  }
  if (me.falling) {
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (world.isSolid(x + dx, y, z + dz) || world.isSolid(x + dx, y + 1, z + dz)) {
        const n = Math.hypot(vx, vy, vz)
        if (n > 0) { vx /= n; vy /= n; vz /= n }
        vy -= 6
        break
      }
    }
  }
  const n = Math.hypot(vx, vy, vz)
  if (n === 0) return [0, 0, 0]
  return [vx / n, vy / n, vz / n]
}

/**
 * Corner UVs of a top face, rotated to the flow. Vanilla samples the middle 8x8 of the sprite at 0.25 scale:
 * u = 0.5 + 0.5 * (d . perp), v = 0.5 + 0.5 * (d . flow), so the streaks run downhill.
 * perp is (-fz, fx), opposite vanilla's sign, because noa's v decreases with +z (terrainMesher.addUVs).
 *
 * @returns {[number, number]} u, v
 */
function flowUV(fx, fz, dx, dz) {
  return [
    0.5 + 0.5 * (dx * -fz + dz * fx),
    0.5 + 0.5 * (dx * fx + dz * fz),
  ]
}

// Duplicated from blockLight.js on purpose, so a rename breaks loudly. Holds 1 - sky/15.
const SKY_ATTRIB = 'noaSkyLight'

// Installed from fluids.js after installBlockLight, so both light lanes are already written and the split interpolates them.
// Every per-vertex buffer, noaSkyLight included, must come out at the new vertex count (69-fluid-sky).
export function installFluidGeometry(noa, world) {
  const mesher = noa._terrainMesher
  // Meshchunk contract: docs/lighting.md section 9. A stale-length attribute makes the chunk vanish.
  let meshMs = 0
  let splitFaces = 0
  let flowFaces = 0

  // Atlas layer of each fluid's flow texture; texAtlasIndices is per vertex, so a quad can point at another layer. -1 falls back to still.
  const FLOW_LAYER = {
    water: standaloneLayer('water_flow'),
    lava: standaloneLayer('lava_flow'),
  }

  mesher.addMeshPass((mesh, chunk) => {
    const t0 = performance.now()
    reshape(mesh, chunk)
    meshMs = performance.now() - t0
  })

  function reshape(mesh, chunk) {
    const pos = mesh.getVerticesData(VertexBuffer.PositionKind)
    const norm = mesh.getVerticesData(VertexBuffer.NormalKind)
    const col = mesh.getVerticesData(VertexBuffer.ColorKind)
    const uv = mesh.getVerticesData(VertexBuffer.UVKind)
    const atlas = mesh.getVerticesData('texAtlasIndices')
    // Sky light is its own attribute (not packable with alpha), so it is carried by hand like texAtlasIndices. Null when blockLight never wrote one.
    const sky = mesh.getVerticesData(SKY_ATTRIB)
    const idx = mesh.getIndices()
    if (!pos || !norm || !col || !uv || !idx) return
    const ox = chunk.x, oy = chunk.y, oz = chunk.z
    const nf = pos.length / 12

    let any = false
    const owner = new Int8Array(nf)
    for (let f = 0; f < nf; f++) {
      if (!faceIsFluid(pos, norm, f, ox, oy, oz)) continue
      owner[f] = 1
      any = true
    }
    if (!any) return

    const outPos = [], outNorm = [], outCol = [], outUV = [], outIdx = []
    const outAtlas = atlas ? [] : null
    const outSky = sky ? [] : null
    let vcount = 0

    for (let f = 0; f < nf; f++) {
      const o = f * 12
      const p0 = [pos[o], pos[o + 1], pos[o + 2]]
      const p1 = [pos[o + 3], pos[o + 4], pos[o + 5]]
      const p3 = [pos[o + 9], pos[o + 10], pos[o + 11]]
      const du = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]]
      const dv = [p3[0] - p0[0], p3[1] - p0[1], p3[2] - p0[2]]
      const w = Math.round(Math.abs(du[0]) + Math.abs(du[1]) + Math.abs(du[2])) || 1
      const h = Math.round(Math.abs(dv[0]) + Math.abs(dv[1]) + Math.abs(dv[2])) || 1
      // noa's winding (decideTriDir), copied so split cells triangulate the same way.
      const pattern = [0, 1, 2, 3, 4, 5].map(i => idx[f * 6 + i] - f * 4)
      const nx = norm[o], ny = norm[o + 1], nz = norm[o + 2]

      const emit = (s0, t0, s1, t1) => {
        // Owner voxel: half a block back along the normal from the cell's centre.
        const mx = (s0 + s1) / 2, mt = (t0 + t1) / 2
        const vox = [0, 0, 0]
        for (let c = 0; c < 3; c++) {
          vox[c] = Math.floor(p0[c] + du[c] * mx + dv[c] * mt - norm[o + c] * 0.5)
        }
        // Only vertices on the voxel's top plane move.
        const topY = vox[1] + oy + 1
        // Flow texture on top faces with horizontal flow (as vanilla). Side faces get it only when flowing; vanilla does it unconditionally.
        // flowVector is shared with the player push so the picture and the shove agree.
        let dir = null
        let layer = -1
        let cell = null
        if (owner[f]) {
          cell = world.fluidAt(vox[0] + ox, vox[1] + oy, vox[2] + oz)
          const run = cell ? FLOW_LAYER[cell.fluid] : -1
          if (cell && run >= 0) {
            if (ny > 0.5) {
              const [fx, , fz] = flowVector(world, vox[0] + ox, vox[1] + oy, vox[2] + oz)
              // Horizontal only; drop the -6 falling term.
              const len = Math.hypot(fx, fz)
              if (len > 1e-6) { dir = [fx / len, fz / len]; layer = run }
            } else if (Math.abs(ny) < 0.5 && (cell.level > 0 || cell.falling)) {
              // Side faces keep the split UVs; the streaks already run down the tile. Vanilla's half-width u squeeze is skipped.
              layer = run
            }
          }
          if (layer >= 0) flowFaces++
        }
        const corners = [[s0, t0], [s1, t0], [s1, t1], [s0, t1]]
        for (const [s, t] of corners) {
          const vx = p0[0] + du[0] * s + dv[0] * t
          let vy = p0[1] + du[1] * s + dv[1] * t
          const vz = p0[2] + du[2] * s + dv[2] * t
          if (cell && Math.round(vy + oy) === topY) {
            const hgt = cornerHeight(
              world, cell.fluid, Math.round(vx + ox), vox[1] + oy, Math.round(vz + oz))
            vy = vox[1] + hgt
          }
          outPos.push(vx, vy, vz)
          outNorm.push(nx, ny, nz)
          if (dir) {
            const [u, v] = flowUV(dir[0], dir[1], vx - vox[0] - 0.5, vz - vox[2] - 0.5)
            outUV.push(u, v)
          } else {
            bilinear(uv, f, 2, s, t, outUV)
          }
          bilinear(col, f, 4, s, t, outCol)
          // Sky light interpolated from the parent's corners, at the pre-drop position; sky light does not decay downward.
          if (outSky) bilinear(sky, f, 1, s, t, outSky)
          if (outAtlas) outAtlas.push(layer >= 0 ? layer : atlas[f * 4])
        }
        for (const i of pattern) outIdx.push(vcount + i)
        vcount += 4
      }

      if (!owner[f]) {
        emit(0, 0, 1, 1)
        continue
      }
      splitFaces++
      for (let a = 0; a < w; a++) {
        for (let b = 0; b < h; b++) emit(a / w, b / h, (a + 1) / w, (b + 1) / h)
      }
    }

    mesh.setVerticesData(VertexBuffer.PositionKind, new Float32Array(outPos), false, 3)
    mesh.setVerticesData(VertexBuffer.NormalKind, new Float32Array(outNorm), false, 3)
    mesh.setVerticesData(VertexBuffer.ColorKind, new Float32Array(outCol), false, 4)
    mesh.setVerticesData(VertexBuffer.UVKind, new Float32Array(outUV), false, 2)
    if (outAtlas) mesh.setVerticesData('texAtlasIndices', new Float32Array(outAtlas), false, 1)
    if (outSky) mesh.setVerticesData(SKY_ATTRIB, new Float32Array(outSky), false, 1)
    mesh.setIndices(outIdx)
  }

  function bilinear(src, f, stride, s, t, out) {
    const base = f * 4 * stride
    for (let c = 0; c < stride; c++) {
      const a = src[base + c]
      const b = src[base + stride + c]
      const d = src[base + 2 * stride + c]
      const e = src[base + 3 * stride + c]
      // noa's corner order: p0, p1 (+du), p2 (+du+dv), p3 (+dv)
      out.push(a * (1 - s) * (1 - t) + b * s * (1 - t) + d * s * t + e * (1 - s) * t)
    }
  }

  function faceIsFluid(pos, norm, f, ox, oy, oz) {
    const o = f * 12
    const cx = (pos[o] + pos[o + 6]) / 2 - norm[o] * 0.5
    const cy = (pos[o + 1] + pos[o + 7]) / 2 - norm[o + 1] * 0.5
    const cz = (pos[o + 2] + pos[o + 8]) / 2 - norm[o + 2] * 0.5
    return !!world.fluidAt(
      Math.floor(cx + ox), Math.floor(cy + oy), Math.floor(cz + oz))
  }

  return {
    lastMeshMs: () => meshMs,
    splitFaces: () => splitFaces,
    flowFaces: () => flowFaces,
    flowLayer: (fluid) => (fluid in FLOW_LAYER ? FLOW_LAYER[fluid] : -1),
    cornerHeightAt: (x, y, z) => {
      const m = world.fluidAt(x, y, z)
      return m ? cornerHeight(world, m.fluid, x, y, z) : 0
    },
  }
}
