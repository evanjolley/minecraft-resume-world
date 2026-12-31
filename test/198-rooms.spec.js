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
const DONE = new Set(['hub', 'harvard', 'omaha', 'nologo-ny', 'patronus-sf', 'bilibili'])

test.describe('rooms', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'node only, once')

  test('the audit finds rooms, sealed volumes and the Millard gym open', async () => {
    const r = await audit('omaha')
    expect(r.counts.rooms).toBeGreaterThan(20)
    expect(r.counts.sealed).toBeGreaterThan(0)
    // the gym floor, plot local (school x + 340), reached through its doors
    const gym = r.rooms.find(m => m.layer === 0 && m.bounds.min.x <= 415 && m.bounds.max.x >= 445 && m.bounds.min.z <= 30 && m.bounds.max.z >= 40)
    expect(gym?.reachable).toBe(true)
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
