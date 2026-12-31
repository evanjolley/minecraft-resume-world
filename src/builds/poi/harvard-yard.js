/*
 * HARVARD YARD AND THE SQUARE: Canaday, Stoughton, Phillips Brooks House,
 * Memorial Church, University Hall with the John Harvard statue, Johnston
 * Gate, Widener's steps and colonnade, the Yard elms and the Harvard Square
 * corner (T headhouse, kiosk, red brick).
 *
 * Research and every position: docs/pois/harvard-additions.md. PLOT
 * coordinates throughout (+x is WEST, +z is SOUTH). Ring 1 (Canaday,
 * Stoughton, Phillips Brooks) sits at 1:1 from OpenStreetMap; ring 2 (the
 * church, University Hall, the gate, Widener, the Square) is compressed by
 * 0.5 beyond 140 m along its real bearing, with building sizes kept 1:1.
 *
 * Every building is a closed volume with depth: windows sit one block back in
 * a reveal, piers and cornices stand proud, roofs are solid. Night light uses
 * night.js: litWindows behind the glass, entranceLight over doors, and lamps
 * along the Yard paths.
 */
import { cellHash, litWindows, entranceLight } from '../night.js'
import { streetLamp } from '../kit.js'
import { stairwell, storey, pendants, fireplace, stair } from './harvard-rooms.js'

const BRICK = 'bricks'
const TRIM = 'smooth_quartz'
const SLATE = 'deepslate_tiles'
const LIT = 'shroomlight'
const LAMP = 'sea_lantern'

/* Where each piece sits, exported for spec 186. */
export const YARD = {
  canaday: [
    { name: 'Canaday CD', x0: 108, x1: 146, z0: 155, z1: 167 },
    { name: 'Canaday AB', x0: 137, x1: 164, z0: 171, z1: 184 },
    { name: 'Canaday EFG', x0: 74, x1: 110, z0: 183, z1: 196 },
  ],
  stoughton: { x0: 266, x1: 279, z0: 152, z1: 184 },
  pbh: { x0: 279, x1: 299, z0: 131, z1: 144 },
  church: { x0: 127, x1: 147, z0: 188, z1: 222, tower: [133, 141, 214, 222] },
  universityHall: { x0: 203, x1: 217, z0: 212, z1: 248 },
  statue: { x: 223, z: 230 },
  gate: { x: 302, z0: 200, z1: 208 },
  widener: { x0: 137, x1: 212, z0: 270, z1: 289, steps: [252, 263] },
  kiosk: { x: 321, z: 276 },
  tHeadhouse: { x0: 308, x1: 316, z0: 288, z1: 298 },
}

export function harvardYard(p) {
  paths(p)
  YARD.canaday.forEach(c => canaday(p, c))
  georgian(p, { ...YARD.stoughton, H: 16, storeys: 4, ridge: 'z', door: 'e' })
  georgian(p, { ...YARD.pbh, H: 12, storeys: 3, ridge: 'x', door: 's' })
  memorialChurch(p)
  universityHall(p)
  johnHarvard(p)
  johnstonGate(p)
  widener(p)
  square(p)
  for (const [x, z] of ELMS) elm(p, x, z)
  lamps(p)
  interiors(p)
}

/* ---------------------------------------------------------------------- */
/* Shared pieces                                                           */
/* ---------------------------------------------------------------------- */

/**
 * A closed shell with storey floors and windows set back one block (the
 * reveal): the wall line is air at each window and the glass is one in. Piers
 * stand one proud between the bays. Lit rooms sit behind the glass.
 */
function shellWithReveals(p, { x0, x1, z0, z1, H, storeys, wall = BRICK, glass = 'glass', bay = 3, sill = TRIM, piers = true }) {
  p.rect([x0, z0], [x1, z1], -1, 'spruce_planks')
  p.hollow([x0, 0, z0], [x1, H, z1], { walls: wall, ceiling: wall, inside: 'air' })
  const sh = Math.floor((H - 1) / storeys)
  for (let k = 1; k < storeys; k++) p.box([x0 + 2, k * sh, z0 + 2], [x1 - 2, k * sh, z1 - 2], 'spruce_planks')
  const rows = []
  for (let k = 0; k < storeys; k++) rows.push(k * sh + 1)
  // windows on all four faces
  const faces = [
    { axis: 'x', at: z0, a0: x0 + 2, a1: x1 - 2, inward: 1 },
    { axis: 'x', at: z1, a0: x0 + 2, a1: x1 - 2, inward: -1 },
    { axis: 'z', at: x0, a0: z0 + 2, a1: z1 - 2, inward: 1 },
    { axis: 'z', at: x1, a0: z0 + 2, a1: z1 - 2, inward: -1 },
  ]
  for (const f of faces) {
    for (let a = f.a0; a <= f.a1; a++) {
      const off = a - f.a0
      if (off % bay !== 1) {
        if (piers && off % bay === 0) for (let y = 0; y < H; y++) put(p, f, a, y, -1, wall)   // pier, one proud
        continue
      }
      for (const y0 of rows) {
        for (let y = y0; y <= y0 + 1 && y < H; y++) { put(p, f, a, y, 0, 'air'); put(p, f, a, y, 1, glass) }
        put(p, f, a, y0 - 1, -1, sill)
      }
    }
    // light a scattered share of windows, one block behind the glass
    const inner = { ...f, at: f.at + f.inward }
    litWindows(p, inner, rows, (x, y, z) => ((f.axis === 'x' ? x : z) - f.a0) % bay === 1, { share: 0.28, salt: f.at * 3 + x0 })
  }
  // cornice, one proud all round
  ring(p, x0 - 1, x1 + 1, z0 - 1, z1 + 1, H, 'smooth_quartz_slab')
  // water table
  ring(p, x0 - 1, x1 + 1, z0 - 1, z1 + 1, 0, 'stone_bricks')
  return { rows, sh }
}

/** Set a cell on face f at offset `d` from the wall line (+ inward). */
function put(p, f, a, y, d, k) {
  if (f.axis === 'x') p.set(a, y, f.at + d * f.inward, k)
  else p.set(f.at + d * f.inward, y, a, k)
}

function ring(p, x0, x1, z0, z1, y, k) {
  p.box([x0, y, z0], [x1, y, z0], k); p.box([x0, y, z1], [x1, y, z1], k)
  p.box([x0, y, z0], [x0, y, z1], k); p.box([x1, y, z0], [x1, y, z1], k)
}

function hipRoof(p, x0, x1, z0, z1, y, k = SLATE) {
  for (let i = 0; x0 + i <= x1 - i && z0 + i <= z1 - i; i++) p.box([x0 + i, y + i, z0 + i], [x1 - i, y + i, z1 - i], k)
}

/** A solid gable roof with the ridge along `axis`, brick gable ends. */
function gableRoof(p, x0, x1, z0, z1, y, axis, k = SLATE) {
  const [lo, hi] = axis === 'x' ? [z0, z1] : [x0, x1]
  for (let i = 0; lo + i <= hi - i; i++) {
    if (axis === 'x') p.box([x0, y + i, lo + i], [x1, y + i, hi - i], k)
    else p.box([lo + i, y + i, z0], [hi - i, y + i, z1], k)
  }
  // brick gable ends set in one block so the slate overhangs them
  for (let i = 0; lo + i <= hi - i; i++) {
    if (axis === 'x') { p.box([x0 + 1, y + i, lo + i + 1], [x0 + 1, y + i, hi - i - 1], BRICK); p.box([x1 - 1, y + i, lo + i + 1], [x1 - 1, y + i, hi - i - 1], BRICK) }
    else { p.box([lo + i + 1, y + i, z0 + 1], [hi - i - 1, y + i, z0 + 1], BRICK); p.box([lo + i + 1, y + i, z1 - 1], [hi - i - 1, y + i, z1 - 1], BRICK) }
  }
}

/** A doorway cut through the wall line with a stone surround and a lamp. */
function door(p, axis, at, a, out, h = 3) {
  for (let y = 0; y < h; y++) {
    if (axis === 'x') { p.set(a, y, at, 'air'); p.set(a, y, at + out, 'air'); p.set(a - 1, y, at + out, TRIM); p.set(a + 1, y, at + out, TRIM) }
    else { p.set(at, y, a, 'air'); p.set(at + out, y, a, 'air'); p.set(at + out, y, a - 1, TRIM); p.set(at + out, y, a + 1, TRIM) }
  }
  if (axis === 'x') { p.box([a - 1, h, at + out], [a + 1, h, at + out], TRIM); entranceLight(p, a, h + 1, at + out) }
  else { p.box([at + out, h, a - 1], [at + out, h, a + 1], TRIM); entranceLight(p, at + out, h + 1, a) }
}

/* ---------------------------------------------------------------------- */
/* Ring 1: Canaday, Stoughton, Phillips Brooks House                       */
/* ---------------------------------------------------------------------- */

/** Canaday (1974): brick, deep-set windows, brown terracotta bands, flat roof. */
function canaday(p, { x0, x1, z0, z1 }) {
  const H = 17
  const { rows } = shellWithReveals(p, { x0, x1, z0, z1, H, storeys: 5, glass: 'gray_stained_glass', bay: 4 })
  for (const y of rows) ring(p, x0, x1, z0, z1, y - 1, 'brown_terracotta')
  // parapet and roof plant
  ring(p, x0, x1, z0, z1, H + 1, BRICK)
  p.box([x0 + 4, H + 1, z0 + 4], [x0 + 9, H + 3, z0 + 8], 'stone_bricks')
  // entries on the long faces
  door(p, 'x', z0, (x0 + x1) >> 1, 0)
  door(p, 'x', z1, (x0 + x1) >> 1, 0)
}

/** Stoughton (1805) and Phillips Brooks House (1898): Georgian brick, gabled. */
function georgian(p, { x0, x1, z0, z1, H, storeys, ridge, door: d }) {
  shellWithReveals(p, { x0, x1, z0, z1, H, storeys })
  gableRoof(p, x0 - 1, x1 + 1, z0 - 1, z1 + 1, H + 1, ridge)
  // chimneys at the gable ends
  if (ridge === 'z') for (const z of [z0 + 2, z1 - 3]) p.box([((x0 + x1) >> 1) - 1, H + 1, z], [((x0 + x1) >> 1) + 1, H + 9, z + 1], BRICK)
  else for (const x of [x0 + 2, x1 - 3]) p.box([x, H + 1, ((z0 + z1) >> 1) - 1], [x + 1, H + 7, ((z0 + z1) >> 1) + 1], BRICK)
  if (d === 'e') { door(p, 'z', x0, z0 + 8, 0); door(p, 'z', x0, z1 - 8, 0) }
  if (d === 's') door(p, 'x', z1, (x0 + x1) >> 1, 0)
}

/* ---------------------------------------------------------------------- */
/* Memorial Church (1932)                                                  */
/* ---------------------------------------------------------------------- */

/*
 * Georgian Revival brick nave, a white columned portico facing south onto
 * Tercentenary Theatre and Widener, a square tower over the portico rising in
 * white stages to an octagonal lantern and a copper and slate needle spire.
 * The 1932 Crimson puts the spire five feet over Memorial Hall's battlements;
 * here it tops out at y 61 with the vane, two over Memorial Hall's tower.
 */
function memorialChurch(p) {
  const { x0, x1, z0, z1 } = YARD.church
  const H = 14
  shellWithReveals(p, { x0, x1, z0, z1, H, storeys: 1, bay: 4, glass: 'glass' })
  // tall round-headed windows: open the second row up the sides
  for (let z = z0 + 3; z <= z1 - 3; z += 4) for (let y = 3; y <= 10; y++) {
    p.set(x0, y, z, 'air'); p.set(x0 + 1, y, z, 'glass'); p.set(x1, y, z, 'air'); p.set(x1 - 1, y, z, 'glass')
    if (y === 6 && cellHash(z, y, 3) < 0.5) { p.set(x0 + 2, y, z, LIT); p.set(x1 - 2, y, z, LIT) }
  }
  gableRoof(p, x0 - 1, x1 + 1, z0 - 1, z1 + 1, H + 1, 'z')
  // pews and chandeliers inside
  const pew = stair('dark_oak', 'south')
  for (let z = z0 + 4; z <= z1 - 12; z += 3) { p.box([x0 + 3, 0, z], [((x0 + x1) >> 1) - 2, 0, z], pew); p.box([((x0 + x1) >> 1) + 2, 0, z], [x1 - 3, 0, z], pew) }
  for (let z = z0 + 5; z <= z1 - 8; z += 8) { p.box([(x0 + x1) >> 1, 8, z], [(x0 + x1) >> 1, H - 1, z], 'iron_bars'); p.set((x0 + x1) >> 1, 7, z, LAMP) }

  // the portico: six columns under a pediment, on a stone porch
  const px0 = 129, px1 = 145, pz0 = z1 + 1, pz1 = z1 + 6
  p.box([px0, -1, pz0], [px1, 0, pz1], TRIM)
  for (let x = px0; x <= px1; x++) p.set(x, 0, pz1 + 1, 'smooth_quartz_slab')
  for (let x = px0 + 1; x <= px1 - 1; x += 3) p.pillar(x, pz1, 1, 10, 'quartz_pillar')
  p.box([px0, 11, pz0], [px1, 12, pz1], TRIM)
  for (let i = 0; px0 + i <= px1 - i; i++) p.box([px0 + i, 13 + (i >> 1), pz0], [px1 - i, 13 + (i >> 1), pz1], i % 2 ? TRIM : 'smooth_quartz')
  // the door under the portico
  for (let y = 0; y <= 5; y++) for (let x = 136; x <= 138; x++) { p.set(x, y, z1, 'air'); p.set(x, y, z1 - 1, 'air') }
  entranceLight(p, 137, 9, pz0 + 1)
  p.set(132, 10, pz0 + 2, LAMP); p.set(142, 10, pz0 + 2, LAMP)

  // the tower over the south end: brick base, then white stages
  const [tx0, tx1, tz0, tz1] = YARD.church.tower
  p.box([tx0, H + 1, tz0], [tx1, 24, tz1], BRICK)
  ring(p, tx0 - 1, tx1 + 1, tz0 - 1, tz1 + 1, 24, TRIM)
  // belfry stage: white, open arches on four sides, a light inside
  p.box([tx0 + 1, 25, tz0 + 1], [tx1 - 1, 32, tz1 - 1], 'white_concrete')
  for (let y = 27; y <= 30; y++) {
    const mx = (tx0 + tx1) >> 1, mz = (tz0 + tz1) >> 1
    p.set(mx, y, tz0 + 1, 'air'); p.set(mx, y, tz1 - 1, 'air'); p.set(tx0 + 1, y, mz, 'air'); p.set(tx1 - 1, y, mz, 'air')
    p.set(mx, y, tz0 + 2, 'air'); p.set(mx, y, tz1 - 2, 'air'); p.set(tx0 + 2, y, mz, 'air'); p.set(tx1 - 2, y, mz, 'air')
  }
  p.set((tx0 + tx1) >> 1, 27, (tz0 + tz1) >> 1, LAMP)
  for (const [x, z] of [[tx0 + 1, tz0 + 1], [tx1 - 1, tz0 + 1], [tx0 + 1, tz1 - 1], [tx1 - 1, tz1 - 1]]) p.pillar(x, z, 25, 32, 'quartz_pillar')
  ring(p, tx0, tx1, tz0, tz1, 33, TRIM)
  // second stage, 5 x 5
  p.box([tx0 + 2, 34, tz0 + 2], [tx1 - 2, 39, tz1 - 2], 'white_concrete')
  for (const [x, z] of [[tx0 + 2, tz0 + 2], [tx1 - 2, tz0 + 2], [tx0 + 2, tz1 - 2], [tx1 - 2, tz1 - 2]]) p.pillar(x, z, 34, 39, 'quartz_pillar')
  ring(p, tx0 + 1, tx1 - 1, tz0 + 1, tz1 - 1, 40, 'smooth_quartz_slab')
  // octagonal lantern, glass round a light
  const cx = (tx0 + tx1) >> 1, cz = (tz0 + tz1) >> 1
  for (let y = 41; y <= 44; y++) for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) {
    if (Math.abs(dx) + Math.abs(dz) > 3) continue
    const edge = Math.abs(dx) === 2 || Math.abs(dz) === 2 || Math.abs(dx) + Math.abs(dz) === 3
    p.set(cx + dx, y, cz + dz, edge ? (y === 44 ? TRIM : (Math.abs(dx) + Math.abs(dz) === 3 || dx === 0 || dz === 0 ? 'white_concrete' : 'glass')) : 'air')
  }
  p.set(cx, 42, cz, LAMP)
  // needle spire, copper over slate
  for (let y = 45; y <= 58; y++) {
    const r = y < 49 ? 1 : 0
    for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) {
      if (r && Math.abs(dx) + Math.abs(dz) > 1) continue
      p.set(cx + dx, y, cz + dz, y % 4 === 0 ? SLATE : 'oxidized_copper')
    }
  }
  // the six foot copper vane
  p.pillar(cx, cz, 59, 61, 'iron_bars')
  p.set(cx + 1, 60, cz, 'copper_block')
}

/* ---------------------------------------------------------------------- */
/* University Hall (Bulfinch, 1815), John Harvard, Johnston Gate           */
/* ---------------------------------------------------------------------- */

function universityHall(p) {
  const { x0, x1, z0, z1 } = YARD.universityHall
  const H = 14
  shellWithReveals(p, { x0, x1, z0, z1, H, storeys: 3, wall: 'calcite', sill: 'polished_diorite' })
  // granite quoins at the corners
  for (const [x, z] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) for (let y = 0; y <= H; y += 2) p.set(x, y, z, 'polished_diorite')
  hipRoof(p, x0 - 1, x1 + 1, z0 - 1, z1 + 1, H + 1)
  // doors on both long faces: the Yard (west, +x) and Tercentenary (east)
  const mz = (z0 + z1) >> 1
  door(p, 'z', x1, mz, 0); door(p, 'z', x0, mz, 0)
  // a pediment over the west door
  p.box([x1 + 1, 4, mz - 3], [x1 + 1, 4, mz + 3], 'polished_diorite')
}

/**
 * Daniel Chester French, 1884, seated bronze on a granite plinth, west of
 * University Hall and facing west (+x) toward Johnston Gate. One gold block
 * is the left shoe tourists rub bright.
 */
function johnHarvard(p) {
  const { x, z } = YARD.statue
  p.box([x - 1, 0, z - 1], [x + 1, 2, z + 1], 'polished_andesite')
  p.box([x - 2, -1, z - 2], [x + 2, -1, z + 2], 'polished_granite')
  // chair
  p.box([x - 1, 3, z - 1], [x - 1, 5, z + 1], 'copper_block')
  // seated figure: lap, body, head, all facing +x
  p.box([x, 3, z - 1], [x + 1, 3, z + 1], 'exposed_copper')
  p.box([x, 4, z], [x, 5, z], 'exposed_copper')
  p.set(x, 6, z, 'weathered_copper')
  p.set(x + 1, 3, z + 1, 'gold_block')         // the rubbed left shoe (his left is +z facing +x)
  // two lamps lighting it at night
  streetLamp(p, x + 3, z - 3); streetLamp(p, x + 3, z + 3)
}

/** Johnston Gate (McKim, Mead & White, 1889): brick piers, urns, iron gates. */
function johnstonGate(p) {
  const { x, z0, z1 } = YARD.gate
  // the Yard's west wall, low brick with a stone cap, gaps for the gate
  for (let z = 148; z <= 262; z++) {
    if (z >= z0 - 2 && z <= z1 + 2) continue
    p.box([x, 0, z], [x, 1, z], BRICK); p.set(x, 2, z, 'stone_brick_slab')
    if ((z - 148) % 8 === 0) { p.box([x, 2, z], [x, 3, z], BRICK); p.set(x, 4, z, 'stone_brick_slab') }
  }
  // the two great piers, 2 x 2, with a quartz cap and an urn
  for (const z of [z0 - 2, z1 + 1]) {
    p.box([x - 1, 0, z], [x, 6, z + 1], BRICK)
    p.box([x - 1, 7, z], [x, 7, z + 1], TRIM)
    p.set(x, 8, z, 'chiseled_quartz_block'); p.set(x, 9, z, 'smooth_quartz_slab')
    for (const y of [2, 4]) p.box([x - 1, y, z], [x, y, z + 1], 'smooth_stone')
  }
  // the iron overthrow with a lantern hung under it
  p.box([x, 7, z0], [x, 8, z1], 'iron_bars')
  p.set(x, 9, (z0 + z1) >> 1, 'iron_bars')
  p.set(x, 6, (z0 + z1) >> 1, 'lantern')
  // the gates stand open, swung in against the Yard side
  p.box([x - 4, 0, z0], [x - 1, 3, z0], 'iron_bars')
  p.box([x - 4, 0, z1], [x - 1, 3, z1], 'iron_bars')
}

/* ---------------------------------------------------------------------- */
/* Widener Library (Trumbauer, 1915): the north front                      */
/* ---------------------------------------------------------------------- */

/*
 * Built as a closed volume 76 wide by 20 deep (only the front matters, per
 * the research). Brick with limestone trim, a podium 6 up, a wide flight of
 * steps the full width of the colonnade (half-block steps, so you walk up),
 * twelve 2 x 2 Corinthian columns 16 tall, an entablature and a balustrade.
 */
function widener(p) {
  const { x0, x1, z0, z1, steps: [s0, s1] } = YARD.widener
  const POD = 6, H = 30
  // the podium and the porch under the colonnade
  p.box([x0 + 4, -1, s1 + 1], [x1 - 4, POD - 1, z0 - 1], TRIM)
  // the steps: half a block per row, rising POD over s0..s1
  for (let z = s0; z <= s1; z++) {
    const h = (z - s0 + 1) / 2
    const full = Math.floor(h)
    if (full > 0) p.box([x0 + 4, 0, z], [x1 - 4, full - 1, z], TRIM)
    if (h % 1) p.box([x0 + 4, full, z], [x1 - 4, full, z], 'smooth_quartz_slab')
  }
  // cheek walls either side of the flight
  for (const x of [x0 + 3, x1 - 3]) p.box([x, 0, s0], [x, POD, z0 - 1], 'stone_bricks')
  // the main block: brick, three tiers of tall windows, limestone bands
  p.rect([x0, z0], [x1, z1], -1, 'polished_granite')
  p.hollow([x0, 0, z0], [x1, H, z1], { walls: BRICK, ceiling: BRICK, inside: 'air' })
  p.box([x0 + 1, POD - 1, z0 + 1], [x1 - 1, POD - 1, z1 - 1], 'spruce_planks')
  ring(p, x0, x1, z0, z1, POD, TRIM)
  ring(p, x0 - 1, x1 + 1, z0 - 1, z1 + 1, H - 3, TRIM)
  ring(p, x0 - 1, x1 + 1, z0 - 1, z1 + 1, H - 2, TRIM)
  // windows in reveals on the front and sides, behind the colonnade too
  const rows = [POD + 2, POD + 9, POD + 16]
  const front = { axis: 'x', at: z0, a0: x0 + 3, a1: x1 - 3, inward: 1 }
  for (let x = x0 + 3; x <= x1 - 3; x += 4) for (const y0 of rows) for (let y = y0; y <= y0 + 4; y++) {
    p.set(x, y, z0, 'air'); p.set(x, y, z0 + 1, 'glass')
  }
  litWindows(p, { ...front, at: z0 + 1 }, rows.map(y => y + 2), (x) => (x - x0 - 3) % 4 === 0, { share: 0.35, salt: 41 })
  for (const x of [x0, x1]) for (let z = z0 + 3; z <= z1 - 3; z += 4) for (const y0 of rows) for (let y = y0; y <= y0 + 4; y++) {
    p.set(x, y, z, 'air'); p.set(x + (x === x0 ? 1 : -1), y, z, 'glass')
  }
  // the colonnade: twelve 2 x 2 columns on the porch, capitals, entablature
  const cz = z0 - 4
  const xs = []
  for (let i = 0; i < 12; i++) xs.push(x0 + 8 + i * 5 + (i >= 6 ? 1 : 0))
  for (const x of xs) {
    p.box([x, POD, cz], [x + 1, POD, cz + 1], 'smooth_stone')               // base
    p.box([x, POD + 1, cz], [x + 1, POD + 16, cz + 1], 'quartz_pillar')
    p.box([x, POD + 17, cz], [x + 1, POD + 17, cz + 1], 'chiseled_quartz_block')
  }
  const ex0 = xs[0] - 2, ex1 = xs[11] + 3
  p.box([ex0, POD + 18, cz - 1], [ex1, POD + 20, z0 - 1], TRIM)
  p.box([ex0, POD + 21, cz - 1], [ex1, POD + 21, z0 - 1], 'smooth_quartz_slab')
  // the colonnade ceiling lights the porch and the column shafts at night
  for (let x = ex0 + 3; x <= ex1 - 3; x += 6) p.set(x, POD + 17, z0 - 2, LAMP)
  // three bronze doors at the head of the steps
  for (const mx of [((x0 + x1) >> 1) - 8, (x0 + x1) >> 1, ((x0 + x1) >> 1) + 8]) {
    for (let y = POD + 1; y <= POD + 5; y++) for (let x = mx - 1; x <= mx + 1; x++) { p.set(x, y, z0, 'air'); p.set(x, y, z0 + 1, 'air') }
    p.box([mx - 1, POD + 1, z0 + 2], [mx + 1, POD + 5, z0 + 2], 'copper_block')
    entranceLight(p, mx, POD + 6, z0)
  }
  // flat roof with a balustrade
  ring(p, x0, x1, z0, z1, H + 1, 'smooth_quartz_slab')
  for (let x = x0; x <= x1; x += 3) { p.set(x, H + 1, z0, TRIM); p.set(x, H + 1, z1, TRIM) }
  // lamps either side of the foot of the steps
  for (const x of [x0 + 2, x1 - 2]) { p.pillar(x, s0 - 1, 0, 3, 'polished_andesite'); p.set(x, 4, s0 - 1, LAMP) }
}

/* ---------------------------------------------------------------------- */
/* Harvard Square corner                                                   */
/* ---------------------------------------------------------------------- */

function square(p) {
  // the street outside Johnston Gate, then a red brick square at the south
  p.rect([305, 148], [310, 258], -1, 'gray_concrete')
  for (let z = 150; z <= 256; z++) if (z % 6 < 3) p.set(307, -1, z, 'white_concrete')
  p.rect([303, 148], [304, 258], -1, BRICK)
  p.rect([311, 148], [330, 325], -1, BRICK)
  p.rect([303, 259], [310, 325], -1, BRICK)
  for (let x = 305; x <= 310; x++) if (x % 2) p.rect([x, 256], [x, 258], -1, 'white_concrete')
  for (let z = 152; z <= 320; z += 12) streetLamp(p, 312, z, { post: 'polished_blackstone_wall', head: 'lantern', h: 4 })
  kiosk(p)
  tHeadhouse(p)
}

/** The old headhouse, now a newsstand and information kiosk. Unsigned. */
function kiosk(p) {
  const { x: cx, z: cz } = YARD.kiosk
  const RX = 4.6, RZ = 6.6
  const inE = (x, z, sx = RX, sz = RZ) => ((x - cx) / sx) ** 2 + ((z - cz) / sz) ** 2 <= 1
  for (let x = cx - 5; x <= cx + 5; x++) for (let z = cz - 7; z <= cz + 7; z++) {
    if (!inE(x, z)) continue
    const edge = !inE(x - 1, z) || !inE(x + 1, z) || !inE(x, z - 1) || !inE(x, z + 1)
    p.set(x, -1, z, 'polished_granite')
    for (let y = 0; y <= 4; y++) {
      if (!edge) { p.set(x, y, z, 'air'); continue }
      const win = y >= 1 && y <= 2 && (x + z) % 3 !== 0
      p.set(x, y, z, win ? 'glass' : 'calcite')
    }
    // copper dome stepping in
    p.set(x, 5, z, 'oxidized_cut_copper')
    if (inE(x, z, RX - 1.5, RZ - 1.5)) p.set(x, 6, z, 'oxidized_cut_copper')
    if (inE(x, z, RX - 3, RZ - 3)) p.set(x, 7, z, 'oxidized_copper')
  }
  // stone cornice
  for (let x = cx - 6; x <= cx + 6; x++) for (let z = cz - 8; z <= cz + 8; z++)
    if (!inE(x, z) && inE(x, z, RX + 1, RZ + 1)) p.set(x, 4, z, 'smooth_quartz_slab')
  // newspaper racks outside, a counter and a warm light within
  for (const dz of [-3, 0, 3]) p.set(cx - 6, 0, cz + dz, 'bookshelf')
  p.box([cx - 2, 0, cz - 2], [cx - 2, 0, cz + 2], 'spruce_planks')
  p.set(cx, 3, cz, LIT)
  p.set(cx - 6, 1, cz, 'red_concrete')
  p.box([cx + 5, 0, cz], [cx + 5, 2, cz], 'air')
}

/** The glass-and-steel T headhouse: a canopy over a stair down. */
function tHeadhouse(p) {
  const { x0, x1, z0, z1 } = YARD.tHeadhouse
  // the stair well: stone sides, steps down half a block a row
  p.box([x0, -9, z0], [x1, -1, z1], 'smooth_stone')
  const sx0 = x0 + 2, sx1 = x1 - 2
  for (let z = z0 + 1; z <= z1 - 1; z++) {
    const d = (z - z0) / 2, full = Math.floor(d)
    p.box([sx0, -full - 1, z], [sx1, -full - 1, z], d % 1 ? 'smooth_stone_slab' : 'smooth_stone')
    p.box([sx0, -full, z], [sx1, 3, z], 'air')
  }
  // the stair ends at a black wall, nothing beyond
  p.box([sx0, -7, z1], [sx1, 0, z1], 'black_concrete')
  p.set((sx0 + sx1) >> 1, -2, z1 - 1, LAMP)
  // the canopy: steel posts and a pitched glass roof
  for (const x of [x0, x1]) for (const z of [z0, (z0 + z1) >> 1, z1]) p.pillar(x, z, 0, 4, 'iron_block')
  for (let x = x0; x <= x1; x++) {
    const y = 5 + (Math.min(x - x0, x1 - x) >> 1)
    p.box([x, y, z0], [x, y, z1], x === x0 || x === x1 || x === ((x0 + x1) >> 1) ? 'iron_block' : 'glass')
  }
  for (let z = z0; z <= z1; z += 5) for (let x = x0; x <= x1; x++) p.set(x, 5 + (Math.min(x - x0, x1 - x) >> 1), z, 'iron_block')
  // glass side screens on the long sides, the T sign as a red and white panel
  for (let z = z0 + 1; z <= z1 - 1; z++) for (let y = 1; y <= 4; y++) { p.set(x0, y, z, 'glass'); p.set(x1, y, z, 'glass') }
  p.box([x0 - 1, 3, z0], [x0 - 1, 4, z0 + 1], 'red_concrete')
  p.set(x0 - 1, 3, z0, 'white_concrete')
  for (const x of [x0 + 2, x1 - 2]) p.set(x, 4, z0 + 2, LAMP)
}

/* ---------------------------------------------------------------------- */
/* The Yard: brick paths, elms, lamps                                      */
/* ---------------------------------------------------------------------- */

function paths(p) {
  const B = BRICK
  // the gate path on south past University Hall's east front to Widener's steps
  p.rect([197, 195], [201, 251], -1, B)
  // Tercentenary Theatre's cross walk, Memorial Church portico to the hall
  p.rect([130, 230], [202, 232], -1, B)
  // round the north end of University Hall to the statue
  p.rect([201, 207], [226, 209], -1, B)
  p.rect([218, 209], [226, 251], -1, B)
  // the diagonal from John Harvard to Johnston Gate, three wide
  const { x: sx, z: sz } = YARD.statue, g = YARD.gate
  const gx = g.x - 2, gz = (g.z0 + g.z1) >> 1
  const n = Math.max(Math.abs(gx - sx), Math.abs(gz - sz))
  for (let i = 0; i <= n; i++) {
    const x = Math.round(sx + 3 + (gx - sx - 3) * i / n), z = Math.round(sz + (gz - sz) * i / n)
    for (let d = -1; d <= 1; d++) p.set(x, -1, z + d, B)
  }
  // the lane along Stoughton to the north fence
  p.rect([260, 150], [262, 230], -1, B)
}

/* Vase-shaped Yard elms, kept clear of every building. */
const ELMS = [
  [240, 196], [262, 240], [284, 188], [250, 212], [278, 222], [290, 246], [240, 252], [268, 262],
  [128, 238], [190, 240], [112, 230], [112, 254], [168, 204], [184, 190], [172, 167], [116, 206],
  [292, 168],
]

function elm(p, x, z) {
  p.pillar(x, z, 0, 9, 'dark_oak_log')
  // branches fanning out from the trunk top
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { p.set(x + dx, 8, z + dz, 'dark_oak_log'); p.set(x + 2 * dx, 9, z + 2 * dz, 'dark_oak_log') }
  for (let y = 9; y <= 13; y++) {
    const r = y === 9 ? 4 : y === 13 ? 3.5 : 6.5 - (y - 10) * 0.4
    for (let dx = -7; dx <= 7; dx++) for (let dz = -7; dz <= 7; dz++) {
      const d = Math.hypot(dx, dz)
      if (d > r || (y === 9 && d < 2.5)) continue
      if (d > r - 1 && cellHash(x + dx, y, z + dz, 9) < 0.3) continue
      if (dx === 0 && dz === 0 && y <= 9) continue
      p.set(x + dx, y, z + dz, 'oak_leaves')
    }
  }
}

function lamps(p) {
  const L = (x, z) => streetLamp(p, x, z)
  for (let z = 200; z <= 250; z += 10) L(196, z)
  for (let x = 136; x <= 196; x += 12) L(x, 233)
  for (let z = 214; z <= 250; z += 12) L(227, z)
  for (let i = 1; i <= 6; i++) {
    const { x: sx, z: sz } = YARD.statue
    L(Math.round(sx + 3 + (298 - sx - 3) * i / 7), Math.round(sz + (204 - sz) * i / 7) + 3)
  }
  for (let z = 156; z <= 228; z += 12) L(263, z)
  for (const [x, z] of [[160, 192], [120, 228], [175, 250], [150, 250], [290, 150]]) L(x, z)
}

/* ---------------------------------------------------------------------- */
/* Inside: floors to the walls, a stair to every storey, furniture, lamps  */
/* ---------------------------------------------------------------------- */

/**
 * Re-floor a shellWithReveals building with three blocks of head room a
 * storey (its own slabs leave two): the old slabs come out, new ones go in
 * every four blocks and step round the glass where they cross a window row.
 */
function refloor(p, { x0, x1, z0, z1 }, H, storeys, bay) {
  const old = Math.floor((H - 1) / storeys)
  for (let k = 1; k < storeys; k++) p.box([x0 + 2, k * old, z0 + 2], [x1 - 2, k * old, z1 - 2], 'air')
  const ys = [0]
  for (let y = 3; y < H - 3; y += 4) ys.push(y + 1)
  const glassRow = (/** @type {number} */ y) => y % old === 1 || y % old === 2
  const pane = (/** @type {number} */ a, /** @type {number} */ a0) => (a - a0) % bay === 1
  for (const y of ys.slice(1)) for (let x = x0 + 1; x < x1; x++) for (let z = z0 + 1; z < z1; z++) {
    const glass = ((z === z0 + 1 || z === z1 - 1) && pane(x, x0 + 2)) || ((x === x0 + 1 || x === x1 - 1) && pane(z, z0 + 2))
    if (!(glass && glassRow(y - 1))) p.set(x, y - 1, z, 'spruce_planks')
  }
  return { ys, ceils: ys.map((_, k) => k < ys.length - 1 ? ys[k + 1] - 1 : H) }
}

/** A doorway through a reveal wall: the wall line, the glass behind it, the pier or sill before it. */
function opening(p, axis, at, a) {
  if (axis === 'x') p.clear([a, 0, at - 1], [a, 2, at + 1])
  else p.clear([at - 1, 0, a], [at + 1, 2, a])
}

/**
 * One building: `doors` as [axis, wall, a], ground floor `first`, upper floors `rest`.
 */
function fitOut(p, { x0, x1, z0, z1 }, H, storeys, doors, first, rest, at = [x0 + 3, z0 + 5], bay = 3) {
  const { ys, ceils } = refloor(p, { x0, x1, z0, z1 }, H, storeys, bay)
  const well = stairwell(p, at[0], at[1], ys, { fam: 'spruce' })
  const keep = [well]
  for (const [axis, wall, a] of doors) {
    opening(p, axis, wall, a)
    const inX = axis === 'z' ? [Math.min(wall + 1, x1 - 1), Math.max(wall - 1, x0 + 1)] : [a - 1, a + 1]
    const inZ = axis === 'x' ? [Math.min(wall + 1, z1 - 1), Math.max(wall - 1, z0 + 1)] : [a - 1, a + 1]
    keep.push({ x0: Math.min(...inX) - (axis === 'z' ? 1 : 0), x1: Math.max(...inX) + (axis === 'z' ? 1 : 0), z0: Math.min(...inZ) - (axis === 'x' ? 1 : 0), z1: Math.max(...inZ) + (axis === 'x' ? 1 : 0) })
  }
  const r = { x0: x0 + 1, x1: x1 - 1, z0: z0 + 1, z1: z1 - 1 }
  ys.forEach((y, k) => storey(p, r, y, ceils[k], k ? rest : first, { keep, wood: 'dark_oak' }))
  return keep
}

function interiors(p) {
  for (const c of YARD.canaday) {
    const mx = (c.x0 + c.x1) >> 1
    fitOut(p, c, 17, 5, [['x', c.z0, mx], ['x', c.z1, mx]], 'common', 'dorm', undefined, 4)
  }
  const st = YARD.stoughton
  fitOut(p, st, 16, 4, [['z', st.x0, st.z0 + 8], ['z', st.x0, st.z1 - 8]], 'common', 'dorm', [st.x0 + 3, st.z0 + 14])
  const pbh = YARD.pbh
  fitOut(p, pbh, 12, 3, [['x', pbh.z1, (pbh.x0 + pbh.x1) >> 1]], 'common', 'office')
  fireplace(p, pbh.x1 - 1, 0, pbh.z0 + 6, 'z')
  const uh = YARD.universityHall, mz = (uh.z0 + uh.z1) >> 1
  fitOut(p, uh, 14, 3, [['z', uh.x1, mz], ['z', uh.x0, mz]], 'office', 'office', [uh.x0 + 3, uh.z0 + 5])
  church(p)
  widenerInside(p)
  kioskInside(p)
}

/** Memorial Church: a red runner up the aisle, the altar rail, low lamps over the pews. */
function church(p) {
  const { x0, x1, z0, z1 } = YARD.church
  const mx = (x0 + x1) >> 1
  p.box([mx - 1, 0, z0 + 4], [mx + 1, 0, z1 - 2], 'red_carpet')
  p.box([x0 + 4, 0, z0 + 2], [x1 - 4, 0, z0 + 2], 'smooth_quartz_slab')
  p.box([mx - 2, 0, z0 + 1], [mx + 2, 0, z0 + 1], 'smooth_quartz')
  for (let x = x0 + 4; x <= x1 - 4; x++) if (Math.abs(x - mx) > 1) p.set(x, 0, z0 + 3, 'red_carpet')
  pendants(p, { x0: x0 + 2, x1: x1 - 2, z0: z0 + 2, z1: z1 - 2 }, 14, undefined, 7)
}

/** Widener: open the bronze doors, a reading room above and the stacks below. */
function widenerInside(p) {
  const { x0, x1, z0, z1 } = YARD.widener
  const POD = 6, mid = (x0 + x1) >> 1
  const keep = []
  for (const mx of [mid - 8, mid, mid + 8]) {
    p.box([mx - 1, POD + 1, z0 + 2], [mx + 1, POD + 3, z0 + 2], 'air')
    keep.push({ x0: mx - 2, x1: mx + 2, z0: z0 + 1, z1: z0 + 4 })
  }
  keep.push(stairwell(p, x0 + 3, z0 + 4, [0, POD], { fam: 'spruce' }))
  const r = { x0: x0 + 1, x1: x1 - 1, z0: z0 + 1, z1: z1 - 1 }
  storey(p, r, 0, POD - 1, 'library', { keep, wood: 'dark_oak', lamps: false })
  storey(p, r, POD, POD + 5, 'dining', { keep, wood: 'dark_oak', lamps: false })
  for (let x = x0 + 2; x <= x1 - 2; x++) if (x % 8) p.box([x, POD, z1 - 1], [x, POD + 2, z1 - 1], 'bookshelf')
  pendants(p, r, POD - 1, () => 0, 4)
  pendants(p, r, 30, () => POD, 4)
}

/** The kiosk: a door that reaches the inside, racks and a counter, lit. */
function kioskInside(p) {
  const { x: cx, z: cz } = YARD.kiosk
  p.box([cx + 4, 0, cz], [cx + 5, 2, cz], 'air')
  for (const dz of [-4, 4]) { p.set(cx, 3, cz + dz, LIT); p.set(cx + 1, 0, cz + dz, 'barrel') }
  for (const dz of [-3, -2, 2, 3]) p.set(cx - 3, 0, cz + dz, 'bookshelf')
  p.box([cx - 1, 0, cz - 1], [cx + 2, 0, cz + 1], 'brown_carpet')
}
