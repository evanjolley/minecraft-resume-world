#!/usr/bin/env node
// Pick the Playwright specs a change touches, for fast local and agent loops. Never a gate: CI still runs the whole suite on tags and dispatch.
//   node scripts/affected-specs.mjs [--base <ref>] [--list] [--why] [-- <playwright args>]
//   npm run test:affected                     # base origin/main, runs the picked specs
//   npm run test:affected -- --list --why     # print the picks and the reason for each file
//   npm run test:affected -- --strict         # boot-loaded src files run the full suite
// Changed files are the diff from merge-base(base, HEAD) plus uncommitted and untracked files.
// A spec is picked when its import closure reaches a changed file. The closure starts at the spec and at every repo
// path it names as a string (a script it spawns, a file it reads), and follows static imports plus literal
// `import('/src/...')` strings it evaluates in the page. A spec that only boots the world and plays is NOT picked
// for a src file it never reaches that way, so root inputs, core boot files and unmapped files run the FULL suite.
// Limits in docs/CI.md.
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, lstatSync, readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const GIT = '/usr/bin/git'
const PLAYWRIGHT = path.join(ROOT, 'node_modules', '@playwright', 'test', 'cli.js')

// A change here can move every spec, so it runs everything.
const ROOT_INPUTS = [
  /^package(-lock)?\.json$/, /^vite\.config\.js$/, /^index\.html$/, /^wrangler\.toml$/,
  /^test\/playwright\.config\.js$/, /^test\/helpers\//,
  // The page boots through these; a spec never has to name them to depend on them.
  /^src\/main\.js$/, /^src\/(blocks|blockMeshes|physics|island|poi|settings|persistence)\.js$/,
  // Inputs to public/ and to the generated modules every boot loads.
  /^scripts\/build-(textures|sounds|paintings|prompt|splashes|deploy)\.mjs$/,
  /^public\//, /^(textures|sounds|skins|paintings|fonts)-src\//, /^deploy\//,
]
// Nothing a spec can observe: docs and root prose, CI and lint config.
const INERT = [
  /^docs\//, /^[^/]+\.md$/, /^LICENSE$/, /^\.github\//, /^\.gitignore$/,
  /^eslint\.config\.js$/, /^eslint-suppressions\.json$/, /^knip\.json$/, /^lefthook\.yml$/, /^tsconfig\.json$/,
  /^scripts\/affected-specs\.mjs$/,
]
// The shader-compile pair rides along with any narrowed run; it is cheap and guards the invisible-world failure.
const SMOKE = ['test/01-world.spec.js', 'test/43-browsers.spec.js']

const argv = process.argv.slice(2)
const dash = argv.indexOf('--')
const own = dash === -1 ? argv : argv.slice(0, dash)
const passthrough = dash === -1 ? [] : argv.slice(dash + 1)
const base = own.includes('--base') ? own[own.indexOf('--base') + 1] : 'origin/main'

/** @param {string[]} args */
const git = (args) => execFileSync(GIT, args, { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean)
const byName = (/** @type {string} */ a, /** @type {string} */ b) => a.localeCompare(b)

function changedFiles() {
  const mergeBase = git(['merge-base', base, 'HEAD'])[0]
  // Untracked symlinks are worktree setup (node_modules, public/ asset folders linked from the main checkout), not changes.
  const untracked = git(['ls-files', '--others', '--exclude-standard']).filter((f) => !lstatSync(path.join(ROOT, f)).isSymbolicLink())
  return [...new Set([...git(['diff', '--name-only', mergeBase, '--']), ...untracked])]
}

// Three regexes, not one: each stays simple and linear.
const FROM = /\bfrom\s*['"]([^'"\n]+)['"]/g
const BARE = /^import ['"]([^'"\n]+)['"]/gm
const DYNAMIC = /\bimport\(\s*['"`]([^'"`$\n]+)['"`]\s*\)/g
const NAMED_PATH = /\b(?:src|worker|scripts)\/[\w./-]+\.(?:m?js|ts)\b/g

/** @param {string} file */
const isFile = (file) => existsSync(path.join(ROOT, file)) && statSync(path.join(ROOT, file)).isFile()

/** Repo path for one import specifier, or null for packages and misses. @param {string} from @param {string} spec */
function resolveSpec(from, spec) {
  const q = spec.indexOf('?')
  const bare = q === -1 ? spec : spec.slice(0, q)
  const rooted = bare.startsWith('/src/') || bare.startsWith('/test/')
  if (!rooted && !bare.startsWith('.')) return null
  const p = rooted ? bare.slice(1) : path.relative(ROOT, path.join(ROOT, path.dirname(from), bare)).replaceAll('\\', '/')
  return [p, `${p}.js`, `${p}.mjs`, `${p}.ts`, `${p}/index.js`].find((c) => isFile(c)) ?? null
}

/** @type {Map<string, string[]>} */
const edges = new Map()
/** @param {string} file */
function importsOf(file) {
  const known = edges.get(file)
  if (known) return known
  const text = readFileSync(path.join(ROOT, file), 'utf8')
  const found = []
  for (const re of [FROM, BARE, DYNAMIC]) {
    for (const m of text.matchAll(re)) {
      const r = resolveSpec(file, m[1])
      if (r) found.push(r)
    }
  }
  edges.set(file, found)
  return found
}

/** Everything a spec reaches. @param {string} spec */
function closure(spec) {
  const named = readFileSync(path.join(ROOT, spec), 'utf8').matchAll(NAMED_PATH).map((m) => m[0]).filter((f) => isFile(f)).toArray()
  const seen = new Set([spec, ...named])
  const queue = [spec, ...named]
  while (queue.length > 0) {
    for (const n of importsOf(/** @type {string} */ (queue.pop()))) {
      if (seen.has(n)) continue
      seen.add(n)
      queue.push(n)
    }
  }
  return seen
}

const specs = readdirSync(path.join(ROOT, 'test')).filter((n) => n.endsWith('.spec.js')).map((n) => `test/${n}`).toSorted(byName)
const closures = new Map(specs.map((s) => [s, closure(s)]))
const strict = own.includes('--strict')
const bootGraph = closure('src/main.js')
const texts = new Map(specs.map((s) => [s, readFileSync(path.join(ROOT, s), 'utf8')]))

/** The file's stem as spec file names spell it: src/commands.js gives `command`, which picks 11-commands and
 * 171-command-usage, specs that drive commands through the page and never import the module. @param {string} file */
function stemOf(file) {
  const stem = path.basename(file).replace(/\.\w+$/, '').replaceAll(/([a-z])([A-Z])/g, '$1-$2').toLowerCase()
  return stem.length > 4 && stem.endsWith('s') ? stem.slice(0, -1) : stem
}

/** @param {string} file @returns {string[] | 'full' | 'inert'} */
function mapFile(file) {
  if (ROOT_INPUTS.some((r) => r.test(file))) return 'full'
  // --strict: a src file the page loads at boot is exercised by every world spec, so it runs everything.
  if (strict && bootGraph.has(file)) return 'full'
  if (INERT.some((r) => r.test(file))) return 'inert'
  if (/^test\/[^/]+\.spec\.js$/.test(file)) return isFile(file) ? [file] : 'inert'
  // A path tail like `builds/hub.js` is specific enough to trust; a bare `hub.js` is not.
  const tail = file.replace(/^(src|worker|scripts|test)\//, '')
  const needle = tail.includes('/') ? tail : file
  const root = stemOf(file)
  const picks = specs.filter((s) => (closures.get(s)?.has(file) ?? false) || (texts.get(s)?.includes(needle) ?? false)
    || (root.length > 3 && path.basename(s).includes(root)))
  return picks.length > 0 ? picks : 'full'
}

const files = changedFiles()
const picked = new Set()
/** @type {string | null} */
let fullBecause = null
const why = []
for (const f of files) {
  const r = mapFile(f)
  if (r === 'full') fullBecause ??= f
  else if (r !== 'inert') for (const s of r) picked.add(s)
  let reason = 'inert'
  if (r === 'full') reason = 'root input or unmapped: FULL SUITE'
  else if (r !== 'inert') reason = r.join(' ')
  if (r !== 'full' && r !== 'inert' && bootGraph.has(f)) reason += '\n    (loaded at every boot: these are the specs that target it, not every spec that runs it; --strict runs all)'
  why.push(`  ${f}\n    ${reason}`)
}
if (fullBecause === null && picked.size > 0) for (const s of SMOKE) picked.add(s)
const list = [...picked].toSorted(byName)

if (own.includes('--why') || own.includes('--list')) {
  console.error(`base ${base}: ${files.length} changed file(s)`)
  if (own.includes('--why')) console.error(why.join('\n'))
  let verdict = 'nothing to run'
  if (fullBecause !== null) verdict = `FULL SUITE (first trigger: ${fullBecause})`
  else if (list.length > 0) verdict = `${list.length} spec(s)`
  console.error(verdict)
}
if (own.includes('--list')) {
  console.log(fullBecause === null ? list.join('\n') : 'ALL')
  process.exit(0)
}
if (fullBecause === null && list.length === 0) {
  console.error('No spec can observe these changes. Nothing to run.')
  process.exit(0)
}
const args = ['test', '-c', 'test/playwright.config.js', ...(fullBecause === null ? list : []), ...passthrough]
console.error(`> playwright ${args.join(' ')}`)
const run = spawnSync(process.execPath, [PLAYWRIGHT, ...args], { cwd: ROOT, stdio: 'inherit' })
process.exit(run.status ?? 1)
