/*
 * THE SPAWN HUB: where every visitor lands, and the one place every POI is
 * reachable from.
 *
 * A compact server-hub plaza on plains: a round stone-brick plaza with a
 * fountain in the middle, a ring of travel signs facing the fountain (one
 * per row of src/poi.js, in its order), lamp posts round the rim, four paths
 * out into the grass, and a plaque by the spawn point that says AI Evan is
 * here and how to talk to him. Nothing else carries text: the repo's rule of
 * no trivia signs holds.
 *
 * Local coordinates: (0, 0, 0) is the hub's centre on the ground, which is
 * world (0, 136, 0). In this engine +x is WEST (blockMeshes.js FACINGS), so a
 * wall sign whose text faces +x is `_west` and one facing -x is `_east`.
 */
import { generateSpace } from './terrain.js'
import { stamper } from './stamp.js'
import { setSignText } from '../signText.js'
import { hash } from './noise.js'
import { GLYPHS } from './font.js'
import { HUB, POIS, POI_GROUND_Y, visitedPois } from '../poi.js'

/** World key "x,y,z" -> POI id, for every travel sign. Read by src/travel.js. */
export const TRAVEL_SIGNS = new Map()

/**
 * A travel sign's four lines. The last line marks a place you have already
 * been, so the ring doubles as a checklist. src/travel.js rewrites every sign
 * with this on each return to the hub; the build uses it for the first draw.
 */
export function travelSignLines(poi, visited = visitedPois().includes(poi.id)) {
  return ['', poi.name, poi.label, visited ? 'Visited' : '']
}

const R_PLAZA = 18

/** The block letter and concrete colour over each POI's travel sign. */
export const HUB_MARKS = {
  omaha: { letter: 'O', colour: 'blue' },
  harvard: { letter: 'H', colour: 'red' },
  bilibili: { letter: 'B', colour: 'light_blue' },
  'nologo-ny': { letter: 'N', colour: 'black' },
  'patronus-sf': { letter: 'P', colour: 'purple' },
  'the-climb': { letter: 'C', colour: 'orange' },
}

/*
 * Where travel signs stand, in the order POIs fill them: up the left side
 * for somebody looking north from spawn, across the top, down the right.
 * `facing` is the way the text faces (toward the fountain).
 */
const SLOTS = [
  { x: 12, z: 4, facing: 'east' },
  { x: 12, z: -4, facing: 'east' },
  { x: 4, z: -12, facing: 'south' },
  { x: -4, z: -12, facing: 'south' },
  { x: -12, z: -4, facing: 'west' },
  { x: -12, z: 4, facing: 'west' },
  { x: 8, z: 12, facing: 'north' },
  { x: -8, z: 12, facing: 'north' },
]
/* The step from a sign to the wall it hangs on: opposite the text. */
const BACK = { east: [1, 0], west: [-1, 0], south: [0, -1], north: [0, 1] }

export function hubPatch() {
  if (POIS.length > SLOTS.length) {
    throw new Error(`hub: ${POIS.length} POIs and ${SLOTS.length} sign slots. Add a slot in src/builds/hub.js.`)
  }
  const W = HUB.sizeX, D = HUB.sizeZ
  const cx = HUB.originX, cz = HUB.originZ
  const R = R_PLAZA + 3
  const { world } = generateSpace({
    W, D, surfaceY: POI_GROUND_Y, ceilingY: POI_GROUND_Y + 64, biome: 'plains',
    flat: { x0: cx - R, z0: cz - R, x1: cx + R, z1: cz + R }, blend: 22, seed: 434,
  })
  /* One stamper over the whole patch, with (0,0,0) at the centre. */
  const all = { id: 'hub', label: 'Spawn hub', x0: 0, z0: 0, x1: W - 1, z1: D - 1 }
  const worldOf = (px, py, pz) => [px - HUB.originX, py, pz - HUB.originZ]
  const s = stamper(world, all, { label: 'hub', worldOf, x: cx, z: cz })

  const dist = (x, z) => Math.hypot(x, z)

  /* Paths: four spokes out of the plaza into the grass, gravel with a ragged edge. */
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    for (let t = R_PLAZA - 1; t < R_PLAZA + 22; t++) {
      for (let w = -2; w <= 2; w++) {
        const x = dx * t + dz * w, z = dz * t + dx * w
        const edge = Math.abs(w) === 2
        if (edge && hash(x, z, 91) < 0.5) continue
        s.set(x, -1, z, edge ? 'coarse_dirt' : 'gravel')
        s.clear([x, 0, z], [x, 1, z])
      }
    }
    /* Path lights: a lantern on a fence post either side, every eight
     * blocks, so the spokes read at night as well as the plaza. */
    for (let t = R_PLAZA + 6; t < R_PLAZA + 22; t += 8) {
      for (const w of [-3, 3]) {
        const x = dx * t + dz * w, z = dz * t + dx * w
        s.clear([x, 0, z], [x, 3, z])
        s.pillar(x, z, -3, -2, 'dirt'); s.set(x, -1, z, 'grass')
        s.pillar(x, z, 0, 1, 'dark_oak_fence')
        s.set(x, 2, z, 'lantern')
      }
    }
  }

  /* The plaza floor: stone bricks, weathered, with two rings of trim. */
  for (let z = -R_PLAZA; z <= R_PLAZA; z++) {
    for (let x = -R_PLAZA; x <= R_PLAZA; x++) {
      const r = dist(x, z)
      if (r > R_PLAZA + 0.5) continue
      let key = 'stone_bricks'
      const u = hash(x, z, 17)
      if (u < 0.10) key = 'mossy_stone_bricks'
      else if (u < 0.18) key = 'cracked_stone_bricks'
      if (r > R_PLAZA - 0.6) key = 'polished_andesite'
      else if (r > 8.5 && r < 9.6) key = 'polished_andesite'
      else if (r > 5.4 && r < 6.5) key = 'chiseled_stone_bricks'
      s.set(x, -1, z, key)
      s.set(x, -2, z, 'stone')
      s.clear([x, 0, z], [x, 3, z])   // grass, flowers, anything the terrain grew
    }
  }

  /* The fountain: a round basin, water, and a lit column in the middle. */
  for (let z = -4; z <= 4; z++) {
    for (let x = -4; x <= 4; x++) {
      const r = dist(x, z)
      if (r > 4.5) continue
      if (r > 3.4) { s.set(x, 0, z, 'stone_bricks'); s.set(x, -1, z, 'stone_bricks') }
      else { s.set(x, -1, z, 'water'); s.set(x, -2, z, 'stone_bricks') }
    }
  }
  s.pillar(0, 0, -1, 2, 'chiseled_stone_bricks')
  s.set(0, 3, 0, 'sea_lantern')
  s.set(0, 4, 0, 'stone_brick_slab')
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) s.set(dx, 0, dz, 'stone_brick_slab')

  /* Lamp posts round the rim, between the signs and clear of the paths. */
  for (let k = 0; k < 8; k++) {
    const a = (k + 0.5) * Math.PI / 4
    const x = Math.round(Math.cos(a) * (R_PLAZA - 2)), z = Math.round(Math.sin(a) * (R_PLAZA - 2))
    s.set(x, 0, z, 'chiseled_stone_bricks')
    s.pillar(x, z, 1, 2, 'stripped_dark_oak_log')
    s.set(x, 3, z, 'sea_lantern')
    s.set(x, 4, z, 'dark_oak_slab')
  }

  /* The travel signs: a short stone-brick wall per POI, lit from above, with
   * a wall sign on the fountain side, and a block letter on the wall in the
   * POI's colour so the ring reads from the fountain (a sign's text only
   * reads at a few blocks). One 3x5 glyph exactly as wide as the wall. */
  POIS.forEach((poi, i) => {
    const { x, z, facing } = SLOTS[i]
    const [bx, bz] = BACK[facing]
    const wx = x + bx, wz = z + bz
    /* The wall runs across the sign's facing. */
    const along = bx === 0 ? [1, 0] : [0, 1]
    for (let k = -1; k <= 1; k++) {
      const px = wx + along[0] * k, pz = wz + along[1] * k
      s.pillar(px, pz, 0, 2, k === 0 ? 'chiseled_stone_bricks' : 'stone_bricks')
      s.set(px, 3, pz, k === 0 ? 'sea_lantern' : 'stone_brick_slab')
    }
    const mark = HUB_MARKS[poi.id] ?? { letter: poi.name[0].toUpperCase(), colour: 'white' }
    const glyph = GLYPHS[mark.letter]
    /* Seen from the fountain the viewer looks along BACK, and their right
     * is (bz, -bx) in noa's left-handed frame. Checked by screenshot from
     * the fountain toward all four walls (B, N, P, C are the asymmetric
     * ones). Column 0 is the viewer's left. */
    const right = [bz, -bx]
    for (const k of [-1, 1]) s.set(wx + along[0] * k, 3, wz + along[1] * k, 'stone_bricks')
    for (let r = 0; r < 5; r++) {
      for (let c = 0; c < 3; c++) {
        if (glyph[r][c] !== '#') continue
        s.set(wx + right[0] * (c - 1), 8 - r, wz + right[1] * (c - 1), `${mark.colour}_concrete`)
      }
    }
    s.set(x, 1, z, `oak_wall_sign_${facing}`)
    const at = s.toWorld(x, 1, z)
    setSignText(...at, travelSignLines(poi))
    TRAVEL_SIGNS.set(at.join(','), poi.id)
  })

  /* The plaque by spawn: what this place is and that AI Evan is here. */
  const plaque = (x, z, lines) => {
    s.pillar(x, z - 1, 0, 1, 'stone_bricks')
    /* A lantern on top: at night these four were the darkest signs in the
     * hub (nothing within reach lit them), and they are the first read. A
     * full block under it, because a lantern needs centre support and a
     * bottom slab's top face is half a block down. */
    s.set(x, 2, z - 1, 'chiseled_stone_bricks')
    s.set(x, 3, z - 1, 'lantern')
    s.set(x, 1, z, 'oak_wall_sign_south')
    setSignText(...s.toWorld(x, 1, z), lines)
  }
  /* Spawn is at z = HUB.spawnZ looking north, so these sit just to its
   * sides at arm's length, text toward the spawn point. */
  const sz = HUB.spawnZ - 3
  plaque(3, sz, ['Talk to AI Evan', 'Press T', 'and type', ''])
  plaque(-3, sz, ['Your agents can', 'talk to him at', 'evanjolley.com', ''])
  plaque(4, sz, ['Right-click a', 'sign to travel', '/hub returns', 'you here'])
  plaque(-4, sz, ['', '/help lists', 'commands', ''])

  return world
}
