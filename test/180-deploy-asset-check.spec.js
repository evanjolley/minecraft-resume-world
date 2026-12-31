// scripts/check-deploy-assets.mjs allows the refi texture source and still refuses vanilla; fixture dist/ dirs, no browser.
import { test, expect } from '@playwright/test'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

function check(markers, extra = []) {
  const dist = mkdtempSync(join(tmpdir(), 'world-deploy-check-'))
  try {
    for (const [dir, source] of Object.entries(markers)) {
      mkdirSync(join(dist, dir), { recursive: true })
      writeFileSync(join(dist, dir, '.source'), source)
    }
    for (const p of extra) mkdirSync(join(dist, p), { recursive: true })
    const r = spawnSync('node', [join(ROOT, 'scripts/check-deploy-assets.mjs')],
      { env: { ...process.env, DEPLOY_CHECK_DIST: dist }, encoding: 'utf8' })
    return { code: r.status, out: r.stdout + r.stderr }
  } finally {
    rmSync(dist, { recursive: true, force: true })
  }
}

test.describe('deploy asset gate', () => {
  test('accepts refi and ce textures with free sounds', () => {
    for (const t of ['refi', 'ce']) {
      const r = check({ textures: t, sounds: 'free' })
      expect(r.code, r.out).toBe(0)
      expect(r.out).toContain(`textures=${t}`)
    }
  })

  test('refuses vanilla, unknown and missing markers', () => {
    expect(check({ textures: 'vanilla', sounds: 'free' }).code).toBe(1)
    expect(check({ textures: 'refi', sounds: 'vanilla' }).code).toBe(1)
    expect(check({ textures: 'faithful', sounds: 'free' }).code).toBe(1)
    expect(check({ sounds: 'free' }).code).toBe(1)
  })

  test('still refuses terrain and vanilla paintings', () => {
    expect(check({ textures: 'refi', sounds: 'free' }, ['terrain']).code).toBe(1)
    expect(check({ textures: 'refi', sounds: 'free' }, ['paintings/vanilla']).code).toBe(1)
  })
})
