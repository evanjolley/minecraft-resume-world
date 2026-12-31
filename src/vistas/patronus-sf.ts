/*
 * The bay as a postcard from the lookout on 33 New Montgomery: the Golden
 * Gate, Alcatraz, Coit Tower, the Bay Bridge, Marin and the East Bay.
 * Composed, not mapped: the skyline blocks the real bearings, so each
 * landmark sits where the deck sees it best (Evan's call, 2026-12-31).
 */
import type { Kit, Part, VistaDef, V3 } from '../vista'

const ORANGE = '#F04A00'
const WATER = '#2E5A78'
const LAND = '#7C8455'
const HILL = '#6F7A4E'
const DRY = '#9A8F5E'
const WARM = '#FFC873'
const FACADES = ['#E8E0CC', '#D9CBB0', '#F2EEE6', '#C9B79C', '#B9A88C', '#E4D6BE']

/** A rounded hill: rings from base radius to a soft top. */
const hill = (k: Kit, x: number, z: number, r: number, h: number, color: string, squash = 1): Part =>
  k.loft(x, z, [0, 0.35, 0.7, 0.92, 1].map(t => ({ y: h * Math.sin(t * Math.PI / 2) ** 1.5, rx: r * (1 - t * 0.85), rz: r * squash * (1 - t * 0.85) })), 10, color)

/** Cream and white SF blocks on a hill, with rows of lit windows. */
function blocks(k: Kit, rand: () => number, n: number, r: number, base: (x: number, z: number) => number): Part[] {
  const out: Part[] = []
  for (let i = 0; i < n; i++) {
    const a = rand() * Math.PI * 2, d = Math.sqrt(rand()) * r
    const x = Math.cos(a) * d, z = Math.sin(a) * d, w = 5 + rand() * 6, dd = w * (0.7 + rand() * 0.6), h = 4 + rand() * 9, y = base(x, z) - 1
    out.push(k.box(x, y, z, w, h, dd, FACADES[Math.floor(rand() * FACADES.length)]))
    for (let f = 2.5; f < h; f += 3) if (rand() < 0.6) out.push(k.light(x, y + f, z, [w + 0.3, 0.9, dd + 0.3], WARM, 'steady'))
  }
  return out
}

/** One suspension tower: two stepped legs, portal struts, red beacons. */
function ggTower(k: Kit, x: number): Part[] {
  const out: Part[] = []
  for (const z of [-15, 15]) {
    out.push(k.loft(x, z, [{ y: 0, rx: 8, rz: 11 }, { y: 70, rx: 7, rz: 9.5 }, { y: 70, rx: 6.2, rz: 8.4 },
      { y: 150, rx: 5.6, rz: 7.6 }, { y: 150, rx: 4.9, rz: 6.6 }, { y: 227, rx: 4.4, rz: 5.8 }], 4, ORANGE))
    out.push(k.light(x, 232, z, 4, '#FF2A1A', 'blink', z > 0 ? 0.5 : 0), k.light(x, 150, z * 1.5, 2.5, '#FF3020', 'blink', 0.25))
  }
  for (const y of [60, 118, 160, 198, 220]) out.push(k.box(x, y, 0, 6, 7, 26, ORANGE))
  // Floodlights washing each tower.
  out.push(k.light(x, 80, 0, [3, 3, 40], '#FFB070', 'steady'))
  return out
}

/** A sagging cable from a to b, lowest point `low` at mid span. */
function cable(k: Kit, a: V3, b: V3, low: number, r: number, color: string, segs = 14): Part[] {
  const at = (t: number): V3 => {
    const sag = 4 * t * (1 - t)
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - sag * ((a[1] + b[1]) / 2 - low), a[2] + (b[2] - a[2]) * t]
  }
  return Array.from({ length: segs }, (_, i) => k.tube(at(i / segs), at((i + 1) / segs), r, color))
}

/** The Golden Gate in metres along local x; the landmark's scale shrinks it. */
function goldenGate(k: Kit): Part[] {
  const T = 640, A = 983, deck = 67
  const out: Part[] = [...ggTower(k, -T), ...ggTower(k, T)]
  out.push(k.box(0, deck - 8, 0, 2 * A, 8, 27, '#B83A08'), k.box(0, deck, 0, 2 * A, 2.5, 30, ORANGE))
  for (const z of [-15, 15]) {
    out.push(...cable(k, [-T, 227, z], [T, 227, z], deck + 4, 3, ORANGE, 20))
    out.push(...cable(k, [-A, deck + 6, z], [-T, 227, z], deck + 40, 3, ORANGE, 6))
    out.push(...cable(k, [T, 227, z], [A, deck + 6, z], deck + 40, 3, ORANGE, 6))
    for (let x = -T + 32; x < T; x += 32) {
      const t = (x + T) / (2 * T), y = 227 - 4 * t * (1 - t) * (227 - deck - 4)
      out.push(k.tube([x, deck + 2, z], [x, y, z], 1.4, ORANGE))
    }
    for (let x = -A + 40; x < A; x += 45) out.push(k.light(x, deck + 6, z, 3, '#FFD27A', 'steady'))
  }
  // Headlands at both ends, and the tower footings.
  out.push(hill(k, -A - 80, 0, 170, 90, HILL), hill(k, A + 90, 0, 200, 120, DRY))
  for (const x of [-T, T]) out.push(k.box(x, 0, 0, 30, 12, 50, '#8F8F8F'))
  return out
}

function alcatraz(k: Kit): Part[] {
  return [
    hill(k, 0, 0, 60, 14, '#7E7462', 0.42),
    k.box(-4, 10, 0, 44, 9, 12, '#E2DACB'),
    k.box(22, 8, 5, 14, 6, 9, '#CFC6B5'),
    k.box(-30, 8, -3, 4, 14, 4, '#9A8F80'),
    k.prism(-24, 8, 10, 28, 2, 8, '#F2EEE6'),
    k.light(-24, 30, 8, 4, '#FFF4D0', 'flash'),
    k.light(-4, 15, 0, [44.4, 1, 12.4], WARM, 'steady'),
  ]
}

function telegraph(k: Kit): Part[] {
  return [
    hill(k, 0, 0, 60, 34, HILL),
    k.loft(0, 0, [{ y: 32, rx: 5, rz: 5 }, { y: 34, rx: 4, rz: 4 }, { y: 62, rx: 3.6, rz: 3.6 }, { y: 62, rx: 4.4, rz: 4.4 }, { y: 65, rx: 4.4, rz: 4.4 }, { y: 65, rx: 3, rz: 3 }, { y: 68, rx: 3, rz: 3 }], 16, '#F2ECDD'),
    k.light(0, 50, 0, [7.6, 22, 7.6], '#FFE2B0', 'steady'),
  ]
}

const ridge = (h: number) => (k: Kit, { rand }: { rand: () => number }): Part[] =>
  [hill(k, 0, 0, 110, h, LAND), ...blocks(k, rand, 40, 85, (x, z) => h * Math.max(0, 1 - Math.hypot(x, z) / 110) ** 0.8)]

/** The Bay Bridge along local x: SF end at -x, Yerba Buena, the white east span. */
function bayBridge(k: Kit): Part[] {
  const deck = 30, top = 72, out: Part[] = [
    k.tube([-300, deck, 0], [10, deck, 0], [5, 2], '#9AA3A8'),
    k.tube([70, deck - 2, 0], [300, 14, 0], [5, 2], '#D5D9DC'),
    hill(k, 40, 0, 45, 34, '#5E6E44'),
  ]
  // West span: two suspension spans either side of the centre anchorage.
  const towers = [-270, -190, -110, -30]
  for (const x of towers) out.push(k.box(x, 0, 0, 5, top, 8, '#8E979C'))
  out.push(k.box(-150, 0, 0, 14, 40, 14, '#7F8589'))
  for (const [a, b] of [[0, 1], [2, 3]]) {
    out.push(...cable(k, [towers[a], top, 0], [towers[b], top, 0], deck + 4, 1, '#9AA3A8', 12))
    for (let i = 1; i < 16; i++) {
      const t = i / 16, x = towers[a] + (towers[b] - towers[a]) * t, y = top - 4 * t * (1 - t) * (top - deck - 4)
      out.push(k.light(x, (y + deck) / 2, 0, [1.8, y - deck, 1.8], '#F4F8FF', 'wave', (a * 16 + i) * 0.45))
    }
  }
  // East span: the white single tower, self-anchored.
  out.push(k.box(140, 0, 0, 6, 80, 6, '#EEF0F2'), ...cable(k, [80, deck, 0], [140, 80, 0], 45, 1, '#EEF0F2', 6),
    ...cable(k, [140, 80, 0], [240, deck - 8, 0], 40, 1, '#EEF0F2', 8))
  for (let x = -290; x <= 290; x += 16) out.push(k.light(x, deck + 2.5, 0, 2.4, '#FFD9A0', 'steady'))
  out.push(k.light(140, 82, 0, 3, '#FF2A1A', 'blink'))
  return out
}

/** Bay water in tiles (haze is per vertex), and the city's land under the plot. */
function bay(k: Kit): Part[] {
  const out: Part[] = []
  for (let x = -1800; x < 1800; x += 300) for (let z = -1800; z < 1800; z += 300) out.push(k.box(x + 150, -2.6, z + 150, 300, 2, 300, WATER))
  // The plot sits at the bay's south-west shore; the land stays under the voxel horizon.
  out.push(k.box(500, -2.4, 500, 1150, 2.2, 1150, LAND))
  return out
}

/** The deck on 33 New Montgomery sees north-east round to south; everything is placed in that arc. */
const vista: VistaDef = {
  anchor: { x: 12, z: 124 },
  haze: { near: 250, far: 2600, max: 0.8 },
  landmarks: [
    { id: 'bay', bearing: 0, distance: 0, build: bay },
    { id: 'golden-gate', bearing: 62, distance: 430, scale: 0.27, stretch: 1.5, yaw: -62, y: -0.6, build: goldenGate },
    { id: 'alcatraz', bearing: 84, distance: 250, scale: 1.3, y: -0.6, build: alcatraz },
    { id: 'telegraph-hill', bearing: 104, distance: 190, y: -0.6, build: telegraph },
    { id: 'bay-bridge', bearing: 130, distance: 340, yaw: -130, y: -0.6, build: bayBridge },
    { id: 'nob-hill', bearing: 185, distance: 300, y: -0.6, build: ridge(26) },
    { id: 'russian-hill', bearing: 160, distance: 300, y: -0.6, build: ridge(22) },
    { id: 'marin', bearing: 55, distance: 1100, yaw: -55, y: -1,
      build: (k) => [hill(k, 0, 0, 380, 150, DRY, 0.5), hill(k, -300, 120, 260, 95, HILL, 0.6), hill(k, 360, -60, 300, 120, DRY, 0.5), hill(k, 120, -260, 420, 210, HILL, 0.6)] },
    { id: 'east-bay', bearing: 125, distance: 1100, yaw: 55, y: -1,
      build: (k) => [-700, -350, 0, 350, 700].map((x, i) => hill(k, x, 0, 320, 70 + (i % 2) * 30, i % 2 ? HILL : DRY, 0.45)) },
  ],
}

export default vista
