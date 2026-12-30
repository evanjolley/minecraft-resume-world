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
 *   2. build the free textures (refi over ce, no cape) and free sounds INTO the staging
 *      dir (WORLD_PUBLIC_DIR, read by both asset scripts)
 *   3. vite build with publicDir = the staging dir
 *   4. strip terrain and vanilla paintings, re-encode every PNG in dist/ at
 *      the smallest lossless setting (kept only when the decoded RGBA is
 *      byte-identical), add _headers, .assetsignore and robots.txt, then run
 *      check-deploy-assets.mjs on dist/
 *   5. move textures/ sounds/ ui/ skins/ under content-hashed directories and
 *      point the bundle at them (hashAssetDirs below)
 *   5b. add Evan's gated vanilla set under dist/v/ (addVanilla below)
 *   6. assert public/'s source markers, and every byte of its asset dirs,
 *      are identical to before
 *
 * Rejected: build in place and restore from a backup afterwards. A failed or
 * interrupted build would leave public/ swapped, which is the bug this fixes.
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, copyFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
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

/*
 * CONTENT-HASHED ASSET DIRECTORIES, so a warm visit asks the network nothing.
 *
 * dist/textures/atlas0.png is a permanent URL whose bytes change whenever the
 * block palette does, so it could only be cached for a day and every visit
 * after that revalidated hundreds of files one round trip each. Here each
 * shipped asset directory moves to dist/h/<hash>/<dir>/, where <hash> covers
 * every path and byte under it, and every literal "/<dir>/" prefix in the
 * built JS, CSS and index.html is rewritten to "/h/<hash>/<dir>/". A changed
 * file changes its directory's hash, which changes the bundle that names it,
 * which Vite has already content-hashed. So /h/* can be `immutable`
 * (deploy/_headers) and only index.html revalidates.
 *
 * One hash per DIRECTORY, not per file. Per-file names would need every call
 * site that builds a URL from a texture name (twenty-odd, in files other
 * agents own) to look the name up in a manifest at runtime. The price is that
 * one changed texture re-downloads all of textures/ once, which is a deploy
 * that changes art, which is rare.
 *
 * The "<dir>/" segment is kept after the hash on purpose: anything matching
 * "/textures/atlas3.png" by suffix (150-boot-network's resource observer)
 * still matches. Dev mode never runs this, so vite dev serves plain names.
 * Rejected: `?v=<hash>` query strings. _headers matches paths only, so the
 * immutable rule would also cover any request the rewrite missed, and a
 * missed one would then be stale for a year. A missed path here 404s instead,
 * and the check below refuses to ship one.
 *
 * paintings/ is left out: paintings.js builds those URLs relative to the page
 * ("paintings/x.png"), which a prefix rewrite cannot find safely.
 */
const HASHED_DIRS = ['textures', 'sounds', 'ui', 'skins']
const files = (d, out = []) => {
  for (const e of readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const p = join(d, e.name)
    if (e.isDirectory()) files(p, out); else out.push(p)
  }
  return out
}
/* Every relative path and byte under `from`, so any change renames the dir. */
function dirHash(from, len = 12) {
  const h = createHash('sha256')
  for (const f of files(from)) h.update(f.slice(from.length)).update('\0').update(readFileSync(f))
  return h.digest('hex').slice(0, len)
}
function hashAssetDirs(dist) {
  const map = {}
  for (const dir of HASHED_DIRS) {
    const from = join(dist, dir)
    if (!existsSync(from)) continue
    const hash = dirHash(from)
    const to = join(dist, 'h', hash)
    mkdirSync(to, { recursive: true })
    renameSync(from, join(to, dir))
    map[dir] = `/h/${hash}/${dir}`
  }
  const dirs = Object.keys(map).join('|')
  if (!dirs) return map
  // A prefix only where a URL can start (after a quote, a backtick or `url(`)
  // and only as a whole segment: "/textures/x.png", and also a bare
  // "/textures/mob_effect" that the code joins a name onto later.
  const ref = new RegExp(`(["'\`(])/(${dirs})(?=[/"'\`)])`, 'g')
  const text = [join(dist, 'index.html'), ...files(join(dist, 'assets')).filter(f => /\.(js|css|html)$/.test(f))]
  let n = 0
  for (const f of text) {
    const src = readFileSync(f, 'utf8')
    const out = src.replace(ref, (_, q, d) => { n++; return q + map[d] })
    if (out !== src) writeFileSync(f, out)
  }
  /* Refuse to ship a reference the rewrite missed. A complete literal
   * filename that does not exist is only reported: some are absent on purpose
   * (the cape is built with --no-cape, and main.js handles its 404), and they
   * were just as absent at their plain path. */
  const problems = [], missing = []
  for (const f of text) {
    const src = readFileSync(f, 'utf8')
    for (const m of src.matchAll(ref)) problems.push(`${f}: unrewritten ${m[0]}`)
    for (const m of src.matchAll(/["'`(](\/h\/[0-9a-f]{12}\/[\w./-]+\.(?:png|ogg|json|txt))(?=["'`)])/g)) {
      if (!existsSync(join(dist, m[1]))) missing.push(m[1])
    }
  }
  if (missing.length) console.log(`build:deploy: referenced but not shipped (as before hashing): ${[...new Set(missing)].join(', ')}`)
  if (problems.length) {
    console.error('build:deploy: hashed asset references are broken:\n  ' + problems.slice(0, 20).join('\n  '))
    process.exit(1)
  }
  writeFileSync(join(dist, 'asset-dirs.json'), JSON.stringify(map, null, 2) + '\n')
  console.log(`build:deploy: hashed ${Object.entries(map).map(([d, p]) => `${d} -> ${p}`).join(', ')}; ${n} references rewritten`)
  return map
}

/*
 * EVAN'S VANILLA SET, which never reaches a public visitor.
 *
 * Mojang's textures and sounds may not be served publicly, and Evan wants to
 * see them on the real site while he builds it. So when this machine has a
 * Minecraft install, the same two asset scripts build the vanilla set into a
 * SECOND staging dir, and each directory lands at dist/v/<hash>/<dir>/.
 * wrangler.toml routes /v/* through the Worker first, and worker/dev/vanilla.js
 * serves it only to a browser holding the signed dev cookie (`npm run
 * dev-unlock`); everyone else gets a 404. The page swaps /h/ for /v/ at
 * fetch time through a service worker (deploy/vanilla-sw.js,
 * src/vanillaDev.js), which reads dist/v/vanilla-dirs.json, also gated.
 *
 * Built fresh, not copied out of public/: public/textures can lag the code
 * (an atlas layer index IS a block identity, so a stale atlas draws the wrong
 * blocks) and it carries old files the current build no longer makes.
 * Rejected: a second bundle with /v/ baked in. Vite's chunk preloads use
 * absolute /assets/ paths, so a copied bundle under /v/ would load half of
 * itself from the public one.
 *
 * No Minecraft install (CI, a cloud session) or `--no-vanilla` or
 * WORLD_VANILLA=0: skipped with one line, and the public build is unchanged.
 */
function addVanilla(dist) {
  if (process.argv.includes('--no-vanilla') || process.env.WORLD_VANILLA === '0') {
    console.log('build:deploy: vanilla set skipped (--no-vanilla)')
    return
  }
  const vstage = mkdtempSync(join(tmpdir(), 'world-deploy-vanilla-'))
  try {
    try {
      const quiet = { cwd: ROOT, stdio: 'ignore', env: { ...process.env, WORLD_PUBLIC_DIR: vstage } }
      execFileSync('node', ['scripts/build-textures.mjs', '--source=vanilla'], quiet)
      execFileSync('node', ['scripts/build-sounds.mjs', '--source=vanilla'], quiet)
    } catch {
      console.log('build:deploy: vanilla set skipped (no local Minecraft install to build it from)')
      return
    }
    const map = {}
    let count = 0, bytes = 0, largest = 0
    for (const dir of HASHED_DIRS) {
      const from = join(vstage, dir)
      if (!existsSync(from)) continue
      for (const f of files(from)) { const n = statSync(f).size; count++; bytes += n; largest = Math.max(largest, n) }
      const hash = dirHash(from)
      mkdirSync(join(dist, 'v', hash), { recursive: true })
      cpSync(from, join(dist, 'v', hash, dir), { recursive: true })
      map[dir] = `/v/${hash}/${dir}`
    }
    writeFileSync(join(dist, 'v', 'vanilla-dirs.json'), JSON.stringify(map, null, 2) + '\n')
    console.log(`build:deploy: vanilla set (Evan-only, behind the Worker): ${count} files, `
      + `${(bytes / 1048576).toFixed(1)} MB, largest ${(largest / 1048576).toFixed(2)} MB`)
  } finally {
    rmSync(vstage, { recursive: true, force: true })
  }
}

/* Cloudflare Workers static assets: 20,000 files (Free) and 25 MiB per file. */
function checkAssetLimits(dist) {
  const all = files(dist).filter((f) => !/\/(_headers|\.assetsignore)$/.test(f))
  const big = all.filter((f) => statSync(f).size > 25 * 1048576)
  const total = all.reduce((n, f) => n + statSync(f).size, 0)
  console.log(`build:deploy: dist/ ${all.length} files, ${(total / 1048576).toFixed(1)} MB`)
  if (all.length > 20000 || big.length) {
    console.error(`build:deploy: over Cloudflare's asset limits: ${all.length} files (max 20000); `
      + `over 25 MiB: ${big.join(', ') || 'none'}`)
    process.exit(1)
  }
}

/* Proof that public/ is untouched: every path and byte of the asset dirs. */
const publicHash = () => HASHED_DIRS.map((d) => (existsSync(join(PUBLIC, d)) ? `${d}:${dirHash(join(PUBLIC, d), 64)}` : `${d}:-`)).join(' ')
const publicBefore = publicHash()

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
  run('node', ['scripts/build-textures.mjs', '--source=refi', '--no-cape'], env)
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
  /* 5. After the check, which reads dist/textures/.source at its plain path. */
  hashAssetDirs(DIST)
  /* 5b. Evan's vanilla set and the service worker that swaps it in. */
  copyFileSync(join(ROOT, 'deploy', 'vanilla-sw.js'), join(DIST, 'vanilla-sw.js'))
  addVanilla(DIST)
  checkAssetLimits(DIST)
} finally {
  rmSync(stage, { recursive: true, force: true })
}

/* 6. public/ untouched. */
const after = { textures: marker('textures'), sounds: marker('sounds') }
for (const k of Object.keys(before)) {
  if (before[k] !== after[k]) {
    console.error(`build:deploy changed public/${k}/.source. It must never touch public/.`)
    process.exit(1)
  }
}
if (publicHash() !== publicBefore) {
  console.error('build:deploy changed a file under public/. It must never touch public/.')
  process.exit(1)
}
console.log('build:deploy: dist/ ready; public/ untouched (content hash of textures, sounds, ui, skins identical).')
