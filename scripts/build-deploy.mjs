#!/usr/bin/env node
/*
 * `npm run build:deploy`: the dist/ that ships, built WITHOUT touching public/.
 *
 * public/ is a developer's working state and may hold vanilla textures and
 * sounds extracted from a local Minecraft install. Those must never ship, and
 * the old build:deploy rebuilt public/textures and public/sounds in place
 * with the free sets, which silently replaced Evan's local assets every time
 * he deployed. Now:
 *
 *   1. copy public/ into a temp staging dir, minus what is rebuilt or banned
 *   2. build the free textures (ce, no cape) and free sounds INTO the staging
 *      dir (WORLD_PUBLIC_DIR, read by both asset scripts)
 *   3. vite build with publicDir = the staging dir
 *   4. strip terrain and vanilla paintings, add _headers, .assetsignore and
 *      robots.txt, then run check-deploy-assets.mjs on dist/
 *   5. assert public/'s source markers are byte-identical to before
 *
 * Rejected: build in place and restore from a backup afterwards. A failed or
 * interrupted build would leave public/ swapped, which is the bug this fixes.
 */
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, copyFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const PUBLIC = join(ROOT, 'public')
const DIST = join(ROOT, 'dist')

const marker = (dir) => {
  const f = join(PUBLIC, dir, '.source')
  return existsSync(f) ? readFileSync(f, 'utf8') : null
}
const before = { textures: marker('textures'), sounds: marker('sounds') }

const stage = mkdtempSync(join(tmpdir(), 'world-deploy-public-'))
const run = (cmd, args, env = {}) =>
  execFileSync(cmd, args, { cwd: ROOT, stdio: 'inherit', env: { ...process.env, ...env } })

try {
  /* 1. Everything in public/ except what step 2 rebuilds and what never ships. */
  const SKIP = new Set(['textures', 'sounds', 'skins', 'terrain'])
  cpSync(PUBLIC, stage, {
    recursive: true,
    filter: (src) => {
      const rel = src.slice(PUBLIC.length + 1)
      if (!rel) return true
      return !SKIP.has(rel.split('/')[0]) && !rel.startsWith('paintings/vanilla')
    },
  })

  /* 2. Free assets into the staging dir. */
  const env = { WORLD_PUBLIC_DIR: stage }
  run('node', ['scripts/build-textures.mjs', '--source=ce', '--no-cape'], env)
  run('node', ['scripts/build-sounds.mjs', '--source=free'], env)

  /* 3. The bundle. */
  rmSync(DIST, { recursive: true, force: true })
  run('npx', ['vite', 'build'], env)

  /* 4. Strip, add deploy files, check. */
  rmSync(join(DIST, 'terrain'), { recursive: true, force: true })
  rmSync(join(DIST, 'paintings', 'vanilla'), { recursive: true, force: true })
  for (const f of ['_headers', '.assetsignore', 'robots.txt']) copyFileSync(join(ROOT, 'deploy', f), join(DIST, f))
  run('node', ['scripts/check-deploy-assets.mjs'])
} finally {
  rmSync(stage, { recursive: true, force: true })
}

/* 5. public/ untouched. */
const after = { textures: marker('textures'), sounds: marker('sounds') }
for (const k of Object.keys(before)) {
  if (before[k] !== after[k]) {
    console.error(`build:deploy changed public/${k}/.source. It must never touch public/.`)
    process.exit(1)
  }
}
console.log('build:deploy: dist/ ready; public/ untouched.')
