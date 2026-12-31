import { test, expect } from '@playwright/test'
import { generateSpace, BIOMES, UNDER } from '../src/builds/terrain.js'
import { POIS, poiGeometry, POI_GROUND_Y } from '../src/poi.js'

// Biomes around every POI, in node against src/builds/terrain.js: the plot is flat, the biome's trees and ground stand around it, vanilla strata below. Exact for a fixed seed.

const SEED = 7
const space = (poi) => {
  const g = poiGeometry(poi)
  const { world, h } = generateSpace({
    W: g.sizeX, D: g.sizeZ, surfaceY: POI_GROUND_Y, biome: poi.biome,
    flat: { x0: g.plot.x0, z0: g.plot.z0, x1: g.plot.x1, z1: g.plot.z1 }, seed: SEED,
  })
  const at = (x, y, z) => world.palette[world.cols[z * world.width + x][y - world.yMin]] ?? 'air'
  return { g, world, h, at }
}

const count = (world, pred) => {
  let n = 0
  for (const col of world.cols) for (const id of col) if (pred(world.palette[id])) n++
  return n
}

test('every POI names a biome the generator knows', () => {
  for (const p of POIS) expect(Object.keys(BIOMES), p.id).toContain(p.biome)
})

for (const poi of POIS) {
  test(`${poi.id}: plot held flat, strata under it, ${poi.biome} around it`, () => {
    const { g, world, h, at } = space(poi)
    expect(world.yMin).toBe(POI_GROUND_Y - UNDER)

    let off = 0
    for (let z = g.plot.z0; z <= g.plot.z1; z++)
      for (let x = g.plot.x0; x <= g.plot.x1; x++) if (h[z * world.width + x] !== 0) off++
    expect(off, 'columns inside the plot off ground level').toBe(0)

    const cx = (g.plot.x0 + g.plot.x1) >> 1, cz = (g.plot.z0 + g.plot.z1) >> 1
    expect(at(cx, POI_GROUND_Y, cz)).toBe('air')
    expect(['grass', 'podzol', 'coarse_dirt']).toContain(at(cx, POI_GROUND_Y - 1, cz))
    expect(at(cx, POI_GROUND_Y - 2, cz)).toBe('dirt')
    expect(at(cx, world.yMin, cz)).toBe('bedrock')
    expect(at(cx, POI_GROUND_Y - 8, cz)).not.toBe('air')

    const logs = new Set(BIOMES[poi.biome].pick.map(([k]) => k))
    const species = { oak: 'oak_log', fancyOak: 'oak_log', birch: 'birch_log', darkOak: 'dark_oak_log', spruce: 'spruce_log', pine: 'spruce_log' }
    const want = [...logs].map(k => species[k]).filter(Boolean)
    const found = want.filter(log => count(world, k => k === log) > 0)
    expect(found.length, `${poi.biome} trees (${want.join(', ')})`).toBeGreaterThan(0)

    if (BIOMES[poi.biome].podzol) expect(count(world, k => k === 'podzol')).toBeGreaterThan(50)
    if (BIOMES[poi.biome].river || BIOMES[poi.biome].coast) expect(count(world, k => k === 'water')).toBeGreaterThan(50)
  })
}
