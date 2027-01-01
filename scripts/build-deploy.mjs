#!/usr/bin/env node
// `npm run build:deploy`: builds the shipped dist/ without touching public/, which may hold local vanilla assets.
// Steps: stage public/, build free textures and sounds into the stage, vite build, strip and recompress, hash asset dirs,
// add the gated vanilla set, then assert public/ is byte-identical to before.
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

// Lossless PNG recompression (level 9 unfiltered, or indexed palette), kept only if the decoded RGBA is identical.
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

// Content-hashed asset dirs (dist/h/<hash>/<dir>/) so /h/* can be immutable (deploy/_headers) and only index.html revalidates.
// One hash per directory so call sites need no runtime manifest. paintings/ is excluded: its URLs are page-relative.
const HASHED_DIRS = ['textures', 'sounds', 'ui', 'skins']
const files = (d, out = []) => {
  for (const e of readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const p = join(d, e.name)
    if (e.isDirectory()) files(p, out); else out.push(p)
  }
  return out
}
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
  // Only where a URL can start (quote, backtick, `url(`) and only as a whole segment.
  const ref = new RegExp(`(["'\`(])/(${dirs})(?=[/"'\`)])`, 'g')
  const text = [join(dist, 'index.html'), ...files(join(dist, 'assets')).filter(f => /\.(js|css|html)$/.test(f))]
  let n = 0
  for (const f of text) {
    const src = readFileSync(f, 'utf8')
    const out = src.replace(ref, (_, q, d) => { n++; return q + map[d] })
    if (out !== src) writeFileSync(f, out)
  }
  // A missed reference fails; a missing literal file is only reported (the cape is absent on purpose).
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

// Evan's vanilla set under dist/v/<hash>/, served only with the signed dev cookie (worker/dev/vanilla.js, `npm run
// dev-unlock`) and swapped in by deploy/vanilla-sw.js. Built fresh, since a stale atlas draws wrong blocks. Skipped with
// no Minecraft install, --no-vanilla or WORLD_VANILLA=0.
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
  const SKIP = new Set(['textures', 'sounds', 'skins', 'terrain'])
  cpSync(PUBLIC, stage, {
    recursive: true,
    filter: (src) => {
      const rel = src.slice(PUBLIC.length + 1)
      if (!rel) return true
      return !SKIP.has(rel.split('/')[0]) && !rel.startsWith('paintings/vanilla')
    },
  })

  const env = { WORLD_PUBLIC_DIR: stage }
  run('node', ['scripts/build-textures.mjs', '--source=refi', '--no-cape'], env)
  run('node', ['scripts/build-sounds.mjs', '--source=free'], env)

  rmSync(DIST, { recursive: true, force: true })
  run('npx', ['vite', 'build'], env)

  rmSync(join(DIST, 'terrain'), { recursive: true, force: true })
  rmSync(join(DIST, 'paintings', 'vanilla'), { recursive: true, force: true })
  await recompressPngs(DIST)
  for (const f of ['_headers', '.assetsignore', 'robots.txt']) copyFileSync(join(ROOT, 'deploy', f), join(DIST, f))
  run('node', ['scripts/check-deploy-assets.mjs'])
  // 5. After the check, which reads dist/textures/.source at its plain path.
  hashAssetDirs(DIST)
  copyFileSync(join(ROOT, 'deploy', 'vanilla-sw.js'), join(DIST, 'vanilla-sw.js'))
  addVanilla(DIST)
  checkAssetLimits(DIST)
} finally {
  rmSync(stage, { recursive: true, force: true })
}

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
