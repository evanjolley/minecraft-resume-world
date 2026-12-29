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
 *   4. strip terrain and vanilla paintings, re-encode every PNG in dist/ at
 *      the smallest lossless setting (kept only when the decoded RGBA is
 *      byte-identical), add _headers, .assetsignore and robots.txt, then run
 *      check-deploy-assets.mjs on dist/
 *   5. assert public/'s source markers are byte-identical to before
 *
 * Rejected: build in place and restore from a backup afterwards. A failed or
 * interrupted build would leave public/ swapped, which is the bug this fixes.
 */
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, copyFileSync, readdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const PUBLIC = join(ROOT, 'public')
const DIST = join(ROOT, 'dist')

/*
 * Smaller PNGs, same pixels. build-textures.mjs writes sharp's default PNG
 * (zlib level 6, adaptive filtering), which is a sensible default for a dev
 * loop that rewrites thousands of files and leaves about 10% on the table for
 * a file that ships. Two candidates per file: level 9 with no filtering (wins
 * on the atlas pages, whose 16 px tiles defeat the per-row filter heuristics)
 * and an indexed palette (wins on few-colour sprites). A candidate is kept only
 * if it is smaller AND decodes to the identical RGBA buffer, so a palette that
 * would have to quantise is thrown away rather than shipped.
 *
 * Here and not in build-textures.mjs because it is a ship step: it costs a few
 * seconds per build, which the dev loop should not pay.
 * Rejected: KTX2/Basis. Every transcoder target is lossy for RGBA8, and the
 * transcoder itself is ~200 KB of wasm, more than all the atlas pages together.
 */
async function recompressPngs(dir) {
  const sharp = createRequire(import.meta.url)('sharp')
  const files = []
  const walk = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) {
    const p = join(d, e.name)
    if (e.isDirectory()) walk(p); else if (e.name.endsWith('.png')) files.push(p)
  } }
  walk(dir)
  const rgba = (buf) => sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  let before = 0, after = 0, i = 0
  const one = async (file) => {
    const src = readFileSync(file)
    before += src.length
    let best = src
    try {
      const ref = await rgba(src)
      for (const opts of [
        { compressionLevel: 9, adaptiveFiltering: false, palette: false },
        { compressionLevel: 9, palette: true, quality: 100, colours: 256, dither: 0, effort: 10 },
      ]) {
        const out = await sharp(src).png(opts).toBuffer()
        if (out.length >= best.length) continue
        const got = await rgba(out)
        if (got.info.width === ref.info.width && got.info.height === ref.info.height && got.data.equals(ref.data)) best = out
      }
    } catch { /* not a PNG sharp can read: ship it as it is */ }
    if (best !== src) writeFileSync(file, best)
    after += best.length
  }
  await Promise.all(Array.from({ length: 8 }, async () => { while (i < files.length) await one(files[i++]) }))
  console.log(`build:deploy: ${files.length} PNGs, ${(before / 1024).toFixed(0)} KB -> ${(after / 1024).toFixed(0)} KB, pixels unchanged`)
}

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
  await recompressPngs(DIST)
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
