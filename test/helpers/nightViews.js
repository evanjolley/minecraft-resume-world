/*
 * The views the night pass photographs (99-night-shots) and asserts on
 * (181-night-light). Plot-local [x, y, z] (centre of the block is added
 * here); heading 0 looks +z, PI looks -z, PI/2 looks +x; pitch > 0 looks
 * down. `kind` is 'spawn' (the POIS row's own arrival view), 'interior' or
 * 'outdoor'. The hub's coordinates are world x, z with y above the ground.
 */
import { POI_BY_ID, poiGeometry, POI_GROUND_Y } from '../../src/poi.js'

const N = Math.PI, S = 0, E = -Math.PI / 2, W = Math.PI / 2

export function toPoiWorld(id, [lx, ly, lz]) {
  if (id === 'hub') return [lx + 0.5, POI_GROUND_Y + ly, lz + 0.5]
  const g = poiGeometry(POI_BY_ID[id])
  return [g.plot.x0 + lx + 0.5 - g.originX, POI_GROUND_Y + ly, g.plot.z0 + lz + 0.5 - g.originZ]
}

function spawn(id, name) {
  const { spawn: sp } = POI_BY_ID[id]
  return {
    name, kind: 'spawn', at: [sp.x, 1.6, sp.z],
    heading: (sp.facing ?? 0) * Math.PI / 180, pitch: -(sp.pitch ?? 0) * Math.PI / 180,
  }
}

export const NIGHT_VIEWS = {
  hub: [
    { name: 'hub-spawn', kind: 'spawn', at: [0, 1.6, 11], heading: N, pitch: 0.05 },
    { name: 'hub-sign', kind: 'outdoor', at: [9, 1.6, 0], heading: W - 0.45, pitch: 0.05 },
    { name: 'hub-aerial', kind: 'outdoor', at: [0, 28, 34], heading: N, pitch: 0.7 },
  ],
  omaha: [
    spawn('omaha', 'omaha-spawn'),
    // The school is src/builds/poi/millard-north.js, drawn at MILLARD = x 340
    // in the district (src/builds/poi/omaha.js), so its rooms are at x + 340.
    { name: 'omaha-commons', kind: 'interior', at: [47 + 340, 1, 120], heading: W, pitch: -0.15 },
    { name: 'omaha-gym', kind: 'interior', at: [80 + 340, 8, 26], heading: S + 0.3, pitch: 0.35 },
    { name: 'omaha-aerial', kind: 'outdoor', at: [-10 + 340, 50, 260], heading: Math.atan2(110, -140), pitch: 0.35 },
  ],
  harvard: [
    spawn('harvard', 'harvard-spawn'),
    // The Science Center is drawn DX = 106 in from the plot's low-x edge
    // (src/builds/poi/harvard.js), so its rooms are at frame x + 106.
    { name: 'harvard-lecture-hall', kind: 'interior', at: [128 + 106, 1, 52], heading: W, pitch: -0.1 },
    { name: 'harvard-cabot', kind: 'interior', at: [44 + 106, 2, 76], heading: W, pitch: 0.05 },
    { name: 'harvard-aerial', kind: 'outdoor', at: [199 + 106, 45, 194], heading: Math.atan2(-100, -105), pitch: 0.35 },
  ],
  bilibili: [
    spawn('bilibili', 'bilibili-spawn'),
    { name: 'bilibili-studio', kind: 'interior', at: [44, 9.5, 20], heading: N, pitch: -0.1 },
    { name: 'bilibili-chart', kind: 'outdoor', at: [44, 6, 50], heading: S, pitch: -0.1 },
    { name: 'bilibili-aerial', kind: 'outdoor', at: [89, 30, 79], heading: Math.atan2(-45, -40), pitch: 0.3 },
  ],
  'nologo-ny': [
    spawn('nologo-ny', 'ny-spawn'),
    { name: 'ny-office', kind: 'interior', at: [65, 16, 100], heading: W, pitch: 0.1 },
    { name: 'ny-houston', kind: 'outdoor', at: [83, 1, 144], heading: N, pitch: -0.45 },
    { name: 'ny-aerial', kind: 'outdoor', at: [135, 45, 159], heading: Math.atan2(-57, -49), pitch: 0.35 },
  ],
  'patronus-sf': [
    spawn('patronus-sf', 'sf-spawn'),
    // The SF plot is padded +20 x, +48 z (PAD in patronus-sf.js), so the
    // build's old local coordinates are shifted by it here.
    { name: 'sf-lobby', kind: 'interior', at: [98 + 20, 1, 55 + 48], heading: -2.3, pitch: 0.05 },
    { name: 'sf-plaza', kind: 'outdoor', at: [44 + 20, 3, 46 + 48], heading: 2.3, pitch: 0.3 },
    { name: 'sf-aerial', kind: 'outdoor', at: [0 + 20, 45, 0 + 48], heading: Math.atan2(80, 50), pitch: 0.25 },
  ],
  'the-climb': [
    spawn('the-climb', 'climb-spawn'),
    { name: 'climb-stage2', kind: 'outdoor', at: [56, 10, 22], heading: Math.atan2(9, 7), pitch: -0.15 },
    { name: 'climb-from-far', kind: 'outdoor', at: [73, 40, 75], heading: Math.atan2(-37, -37), pitch: 0.4 },
  ],
}
