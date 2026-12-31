/*
 * What One Post sees past the chunks: the bay to the north and east, the
 * Golden Gate, Alcatraz, Telegraph Hill, Nob and Russian Hill, the Bay
 * Bridge, Marin and the East Bay. Bearings are real; distances compressed.
 * Research: docs/pois/patronus-sf-additions.md.
 */
import type { Kit, Part, VistaDef, V3 } from '../vista'

const ORANGE = '#F04A00'
const WATER = '#2E5A78'
const CITY = '#8E8A82'
const HILL = '#6F7A4E'
const DRY = '#8A8456'
const WARM = '#FFC873'

/** A rounded hill: n rings from base radius to a soft top. */
const hill = (k: Kit, x: number, z: number, r: number, h: number, color: string, squash = 1): Part =>
  k.loft(x, z, [0, 0.35, 0.7, 0.92, 1].map(t => ({ y: h * Math.sin(t * Math.PI / 2) ** 1.5, rx: r * (1 - t * 0.85), rz: r * squash * (1 - t * 0.85) })), 10, color)

/** Low city blocks on a hill, so a ridge reads as built-up. */
function blocks(k: Kit, rand: () => number, n: number, r: number, base: (x: number, z: number) => number): Part[] {
  const out: Part[] = []
  for (let i = 0; i < n; i++) {
    const a = rand() * Math.PI * 2, d = Math.sqrt(rand()) * r
    const x = Math.cos(a) * d, z = Math.sin(a) * d, w = 6 + rand() * 8, h = 6 + rand() * 18
    out.push(k.box(x, base(x, z) - 2, z, w, h, w * (0.7 + rand() * 0.6), rand() < 0.5 ? '#B9B2A4' : '#D8D2C4'))
    if (rand() < 0.4) out.push(k.light(x, base(x, z) + h * 0.6, z, 1.6, WARM, 'steady'))
  }
  return out
}

/** One suspension tower: two stepped legs and portal struts. */
function ggTower(k: Kit, x: number): Part[] {
  const out: Part[] = []
  for (const z of [-15, 15]) {
    out.push(k.loft(x, z, [{ y: 0, rx: 8, rz: 11 }, { y: 70, rx: 7, rz: 9.5 }, { y: 70, rx: 6.2, rz: 8.4 },
      { y: 150, rx: 5.6, rz: 7.6 }, { y: 150, rx: 4.9, rz: 6.6 }, { y: 227, rx: 4.4, rz: 5.8 }], 4, ORANGE))
  }
  for (const y of [60, 118, 160, 198, 220]) out.push(k.box(x, y, 0, 6, 7, 26, ORANGE))
  out.push(k.light(x, 232, -15, 3, '#FF2A1A', 'blink'), k.light(x, 232, 15, 3, '#FF2A1A', 'blink', 0.5))
  return out
}

/** A sagging cable from a to b, lowest point `low` at t = mid. */
function cable(k: Kit, a: V3, b: V3, low: number, r: number, color: string, segs = 14): Part[] {
  const at = (t: number): V3 => {
    const sag = 4 * t * (1 - t)
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - sag * ((a[1] + b[1]) / 2 - low), a[2] + (b[2] - a[2]) * t]
  }
  return Array.from({ length: segs }, (_, i) => k.tube(at(i / segs), at((i + 1) / segs), r, color))
}

function goldenGate(k: Kit): Part[] {
  const T = 640, A = 983, deck = 67
  const out: Part[] = [...ggTower(k, -T), ...ggTower(k, T)]
  out.push(k.box(0, deck - 8, 0, 2 * A, 8, 27, '#B83A08'), k.box(0, deck, 0, 2 * A, 2.5, 30, ORANGE))
  for (const z of [-15, 15]) {
    out.push(...cable(k, [-T, 227, z], [T, 227, z], deck + 4, 2.2, ORANGE, 18))
    out.push(...cable(k, [-A, deck + 6, z], [-T, 227, z], deck + 40, 2.2, ORANGE, 6))
    out.push(...cable(k, [T, 227, z], [A, deck + 6, z], deck + 40, 2.2, ORANGE, 6))
    for (let x = -T + 40; x < T; x += 40) {
      const t = (x + T) / (2 * T), y = 227 - 4 * t * (1 - t) * (227 - deck - 4)
      out.push(k.tube([x, deck + 2, z], [x, y, z], 0.9, ORANGE))
    }
  }
  // Fort Point and the Marin anchorage, and the approach viaducts.
  out.push(k.box(-A - 30, 0, 0, 60, deck + 6, 40, '#9C8F7E'), k.box(A + 30, 0, 0, 60, deck + 6, 40, '#9C8F7E'))
  for (const x of [-T, T]) out.push(k.box(x, 0, 0, 30, 12, 50, '#8F8F8F'))
  return out
}

function alcatraz(k: Kit): Part[] {
  return [
    hill(k, 0, 0, 70, 16, '#7E7462', 0.42),
    k.box(-6, 12, 0, 54, 10, 14, '#D7CFC0'),
    k.box(26, 10, 6, 16, 7, 10, '#C9C0B0'),
    k.box(-36, 10, -4, 4, 14, 4, '#9A8F80'),
    k.prism(-30, 10, 12, 30, 2.2, 8, '#E8E4DA'),
    k.light(-30, 32, 10, 3.5, '#FFF4D0', 'flash'),
  ]
}

function telegraph(k: Kit): Part[] {
  return [
    hill(k, 0, 0, 70, 46, HILL),
    k.loft(0, 0, [{ y: 44, rx: 5, rz: 5 }, { y: 46, rx: 4, rz: 4 }, { y: 76, rx: 3.6, rz: 3.6 }, { y: 76, rx: 4.4, rz: 4.4 }, { y: 79, rx: 4.4, rz: 4.4 }, { y: 79, rx: 3, rz: 3 }, { y: 82, rx: 3, rz: 3 }], 16, '#EDE6D6'),
    k.light(0, 78, 0, 2, WARM, 'steady'),
  ]
}

const ridge = (h: number) => (k: Kit, { rand }: { rand: () => number }): Part[] =>
  [hill(k, 0, 0, 110, h, CITY), ...blocks(k, rand, 26, 70, (x, z) => h * (1 - Math.hypot(x, z) / 110) ** 0.8)]

function bayBridge(k: Kit): Part[] {
  // Engine offsets from One Post, shifted to the landmark's centre (-407, -181).
  const sf: V3 = [111, 0, 233], ybi: V3 = [0, 0, 0], east: V3 = [-105, 0, -191]
  const along = (a: V3, b: V3, t: number, y: number): V3 => [a[0] + (b[0] - a[0]) * t, y, a[2] + (b[2] - a[2]) * t]
  const out: Part[] = [
    k.tube(along(sf, ybi, 0, 26), along(sf, ybi, 0.82, 26), [4, 1.6], '#9AA3A8'),
    k.tube(along(ybi, east, 0.12, 22), along(ybi, east, 1, 10), [4, 1.6], '#C9CDD0'),
    hill(k, 0, 0, 46, 30, '#5E6E44'),
  ]
  // West span: two suspension spans either side of the centre anchorage.
  const tw = [0.18, 0.36, 0.52, 0.7].map(t => along(sf, ybi, t, 0))
  for (const p of tw) out.push(k.box(p[0], 0, p[2], 4, 58, 4, '#8E979C'))
  const anchorage = along(sf, ybi, 0.44, 0)
  out.push(k.box(anchorage[0], 0, anchorage[2], 10, 34, 10, '#7F8589'))
  const tops = tw.map(p => [p[0], 58, p[2]] as V3)
  for (const [a, b] of [[0, 1], [2, 3]]) {
    out.push(...cable(k, tops[a], tops[b], 30, 0.8, '#9AA3A8', 10))
    for (let i = 1; i < 12; i++) {
      const t = i / 12, sag = 58 - 4 * t * (1 - t) * 28
      out.push(k.light(tops[a][0] + (tops[b][0] - tops[a][0]) * t, sag - 2, tops[a][2] + (tops[b][2] - tops[a][2]) * t, 1.2, '#F4F8FF', 'wave', (a * 12 + i) * 0.5))
    }
  }
  // East span: the white single tower, self-anchored.
  const et = along(ybi, east, 0.35, 0)
  out.push(k.box(et[0], 0, et[2], 5, 64, 5, '#E9ECEE'), ...cable(k, along(ybi, east, 0.15, 24), [et[0], 64, et[2]], 40, 0.8, '#E9ECEE', 5),
    ...cable(k, [et[0], 64, et[2]], along(ybi, east, 0.75, 18), 30, 0.8, '#E9ECEE', 6))
  for (let i = 0; i < 9; i++) {
    const p = along(sf, east, i / 8, 28)
    out.push(k.light(p[0], p[1], p[2], 1, '#FFD9A0', 'steady'))
  }
  return out
}

/** Bay water in tiles (haze is per vertex), then the city's land, just under the ground line. */
function bay(k: Kit): Part[] {
  const water: Part[] = []
  for (let x = -1800; x < 1800; x += 300) for (let z = -1800; z < 1800; z += 300) water.push(k.box(x + 150, -2.6, z + 150, 300, 2, 300, WATER))
  return [
    ...water,
    k.box(-215, -2.4, 300, 130, 2.2, 1200, CITY),      // South of Market to the Embarcadero
    k.box(480, -2.4, 260, 1100, 2.2, 1300, CITY),      // the peninsula west and south
    k.box(380, -2.4, -330, 700, 2.2, 260, CITY),       // north to the Marina
  ]
}

const vista: VistaDef = {
  anchor: { x: 106, z: 90 },
  haze: { near: 150, far: 2400, max: 0.85 },
  landmarks: [
    { id: 'bay', bearing: 0, distance: 0, build: bay },
    { id: 'golden-gate', bearing: 304, distance: 1150, realDistance: 7400, scale: 0.38, yaw: -80, y: -0.6, build: goldenGate },
    { id: 'alcatraz', bearing: 337, distance: 710, realDistance: 3600, y: -0.6, build: alcatraz },
    { id: 'telegraph-hill', bearing: 350, distance: 345, realDistance: 1500, stretch: 0.8, y: -0.6, build: telegraph },
    { id: 'nob-hill', bearing: 294, distance: 305, realDistance: 1000, y: -0.6, build: ridge(36) },
    { id: 'russian-hill', bearing: 312, distance: 336, realDistance: 1700, y: -0.6, build: ridge(30) },
    { id: 'bay-bridge', bearing: 66, distance: 445, realDistance: 3000, y: -0.6, build: bayBridge },
    { id: 'marin', bearing: 318, distance: 1700, realDistance: 12000, y: -1,
      build: (k) => [hill(k, 0, 0, 380, 150, DRY, 0.5), hill(k, -300, 120, 260, 95, HILL, 0.6), hill(k, 360, -60, 300, 120, DRY, 0.5), hill(k, 120, -260, 420, 210, HILL, 0.6)] },
    { id: 'east-bay', bearing: 75, distance: 1500, realDistance: 14000, yaw: 75, y: -1,
      build: (k) => [-700, -350, 0, 350, 700].map((x, i) => hill(k, x, 0, 320, 70 + (i % 2) * 30, i % 2 ? HILL : DRY, 0.45)) },
  ],
}

export default vista
