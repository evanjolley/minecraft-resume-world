/*
 * The free sound set's credits are complete, and only name licences a public
 * site may use.
 *
 * sounds-src/free/credits.json is what the in-game credits screen lists and
 * what ships as /sounds/credits.json. CC BY requires a credit for every file
 * it covers, so the claim under test is: build the free set the way
 * `npm run build:deploy` does, then every .ogg it produced is named by
 * exactly one entry, and every entry names a file that shipped.
 *
 * Node only, no page: it runs build-sounds.mjs into a temp dir (never into
 * public/, which may hold Evan's vanilla set).
 */
import { test, expect } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const LICENCES = new Set(['CC0 1.0', 'CC BY 3.0', 'CC BY 4.0', 'CC BY-SA 3.0'])

const walk = (d, out = []) => {
  for (const e of readdirSync(d, { withFileTypes: true })) {
    const p = join(d, e.name)
    if (e.isDirectory()) walk(p, out); else out.push(p)
  }
  return out
}

test.describe('free sound credits', () => {
  let stage, sounds, credits, manifest
  test.beforeAll(() => {
    stage = mkdtempSync(join(tmpdir(), 'world-free-sounds-'))
    execFileSync('node', ['scripts/build-sounds.mjs', '--source=free'],
      { cwd: ROOT, stdio: 'ignore', env: { ...process.env, WORLD_PUBLIC_DIR: stage } })
    sounds = join(stage, 'sounds')
    credits = JSON.parse(readFileSync(join(sounds, 'credits.json'), 'utf8'))
    manifest = JSON.parse(readFileSync(join(sounds, 'manifest.json'), 'utf8'))
  })
  test.afterAll(() => rmSync(stage, { recursive: true, force: true }))

  test('every shipped sound is credited exactly once', () => {
    const shipped = walk(sounds).filter(f => f.endsWith('.ogg')).map(f => relative(sounds, f)).sort()
    const credited = credits.flatMap(c => c.files)
    expect(new Set(credited).size, 'a file is credited twice').toBe(credited.length)
    expect([...credited].sort()).toEqual(shipped)
    // The shipped copy is the committed one, byte for byte.
    expect(readFileSync(join(sounds, 'credits.json'), 'utf8'))
      .toBe(readFileSync(join(ROOT, 'sounds-src', 'free', 'credits.json'), 'utf8'))
  })

  test('only CC0, CC BY and CC BY-SA, each with an author and a source link', () => {
    for (const c of credits) {
      expect(LICENCES.has(c.licence), `${c.title}: ${c.licence}`).toBe(true)
      expect(c.author, c.title).toBeTruthy()
      expect(c.url, c.title).toMatch(/^https:\/\//)
      expect(c.licenceUrl, c.title).toMatch(/^https:\/\/creativecommons\.org\//)
      expect(c.licenceUrl, c.title).not.toMatch(/-nc|sampling/i)
    }
  })

  test('the gaps the free set used to have are filled', () => {
    // Three hurt samples like vanilla, pigs that make a sound, sand that
    // breaks with its own sample rather than gravel's.
    expect(manifest.sets.hurt).toEqual(['damage/hit1', 'damage/hit2', 'damage/hit3'])
    for (const set of ['pigSay', 'pigDeath', 'shatter', 'potionThrow', 'splash', 'swim',
      'doorOpen', 'doorClose', 'cave', 'waterAmbient', 'chestOpen', 'chestClose', 'pickup']) {
      expect(manifest.sets[set]?.length, set).toBeGreaterThan(0)
    }
    expect(manifest.sets.chestClose).toEqual(['block/chest/close1', 'block/chest/close2', 'block/chest/close3'])
    const sandDig = credits.find(c => c.files.includes('dig/sand1.ogg'))
    const gravelDig = credits.find(c => c.files.includes('dig/gravel1.ogg'))
    expect(sandDig).not.toBe(gravelDig)
  })
})
