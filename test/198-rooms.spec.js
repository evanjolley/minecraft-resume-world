/*
 * Every room in every POI and the hub is walkable from spawn, furnished and
 * lit at midnight. Node only: scripts/room-audit.mjs builds each world and
 * reports its rooms. `node scripts/room-audit.mjs <id> --out <dir>` prints
 * the table with the cells to fix.
 */
import { test, expect } from '@playwright/test'
import { POIS } from '../src/poi.js'
import { audit, markdown } from '../scripts/room-audit.mjs'

const IDS = ['hub', ...POIS.map(p => p.id)]
/* POIs whose room pass has landed. */
const DONE = new Set(['nologo-ny', 'patronus-sf', 'bilibili'])

test.describe('rooms', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'node only, once')

  test('the audit finds rooms, sealed volumes and the closed Millard gym', async () => {
    const r = await audit('omaha')
    expect(r.counts.rooms).toBeGreaterThan(20)
    expect(r.counts.sealed).toBeGreaterThan(0)
    const gym = r.rooms.find(m => m.bounds.min.x === 71 && m.bounds.min.z === 20 && m.layer === 0)
    expect(gym?.issues).toContain('unreachable')
  })

  test('furniture never drops a room: the Science Center slab floor is still found', async () => {
    const r = await audit('harvard')
    const floor = r.rooms.find(m => m.layer === 5 && m.bounds.min.x === 119 && m.bounds.min.z === 7)
    expect(floor?.area).toBeGreaterThan(1000)
  })

  test('trapdoor monitors never drop a room: every No Logo office floor is found', async () => {
    const r = await audit('nologo-ny')
    expect(r.rooms.filter(m => m.area > 1500).map(m => m.layer)).toEqual([0, 6, 11, 15, 19, 23, 28, 32, 36])
  })

  for (const id of IDS) {
    // TODO(room pass): add each POI to DONE as its fix pass lands.
    const run = DONE.has(id) ? test : test.fixme
    run(`${id}: every room reachable, furnished and lit`, async () => {
      const r = await audit(id)
      const bad = r.rooms.filter(m => m.issues.length)
      expect(bad.length, markdown({ ...r, rooms: bad })).toBe(0)
    })
  }
})
