#!/usr/bin/env node
// Builds public/sounds/. npm run sounds (rebuild installed), sounds:free (committed set), sounds:vanilla (your install).
// Mojang audio is not redistributable, so public/sounds/ is gitignored. Both sources emit vanilla's flat asset names.
import {
  mkdirSync, rmSync, readdirSync, copyFileSync, existsSync, readFileSync,
  writeFileSync, renameSync, statSync,
} from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { homedir } from 'node:os'
// Imported, not restated, so this script can prove the table covers the palette.
import { SOUND_GROUPS, unmappedBlocks } from '../src/sounds.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const PUBLIC = process.env.WORLD_PUBLIC_DIR || join(ROOT, 'public')
const FREE_SRC = join(ROOT, 'sounds-src', 'free')
const ASSETS = join(homedir(), 'Library', 'Application Support', 'minecraft', 'assets')

const STAGE = join(PUBLIC, '.build-sounds')
const OUT = join(STAGE, 'sounds')
const LIVE = join(PUBLIC, 'sounds')

// Records the source of the current build so npm install rebuilds the same one.
const MARKER = join(LIVE, '.source')

const arg = (name, fallback) => {
  const found = process.argv.find(a => a.startsWith(`--${name}=`))
  return found ? found.split('=')[1] : fallback
}

const ensureOnly = process.argv.includes('--ensure')
let source = arg('source', null)
if (!source) source = existsSync(MARKER) ? readFileSync(MARKER, 'utf8').trim() : 'free'
if (source !== 'free' && source !== 'vanilla') {
  throw new Error(`unknown sound source "${source}" -- expected free or vanilla`)
}

// SoundType families. `dig` covers break and place, `step` covers steps, hit ticks and landings, at different pitch.
const GROUPS = ['grass', 'stone', 'wood', 'gravel', 'sand', 'snow']
const KINDS = ['step', 'dig']

// Families only a vanilla install supplies. `flat` is the original layout (wool is `cloth`), `dir` the 1.16+ block/<family>/
// layout where dig is called `break`. Families not built here resolve through sounds.js's `from` chain.
const VANILLA_ONLY = {
  cloth: { flat: 'cloth' },
  deepslate: { dir: 'deepslate' },
  tuff: { dir: 'tuff' },
  moss: { dir: 'moss' },
  sculk: { dir: 'sculk' },
  calcite: { dir: 'calcite' },
  amethyst: { dir: 'amethyst' },
  basalt: { dir: 'basalt' },
}

// Sounds with no block behind them, using vanilla's flat paths. hurt and death share damage/hit1-3, as in sounds.json.
const SETS = {
  hurt: ['damage/hit1', 'damage/hit2', 'damage/hit3'],
  fallBig: ['damage/fallbig'],
  fallSmall: ['damage/fallsmall'],
  uiClick: ['random/click_stereo'],

  // entity.item.pickup is random/pop at double pitch (sounds.js MIX does the doubling).
  pickup: ['random/pop'],

  // Potions (asset index 26, 1.21.8). Splash potion throw really is random/bow at lower pitch; lingering potions share both.
  drink: ['random/drink'],
  potionThrow: ['random/bow'],
  shatter: ['random/glass1', 'random/glass2', 'random/glass3'],

  // Water (entity.generic.splash, .swim, block.water.ambient, ambient.underwater.*, block.lava.*). Eighteen swim samples is
  // vanilla's own count. The underwater loop additions are skipped on purpose.
  splash: ['liquid/splash', 'liquid/splash2'],
  splashHigh: ['liquid/heavy_splash'],
  swim: Array.from({ length: 18 }, (_, i) => `liquid/swim${i + 1}`),
  waterAmbient: ['liquid/water'],
  underwaterLoop: ['ambient/underwater/underwater_ambience'],
  underwaterEnter: ['ambient/underwater/enter1', 'ambient/underwater/enter2',
    'ambient/underwater/enter3'],
  underwaterExit: ['ambient/underwater/exit1', 'ambient/underwater/exit2',
    'ambient/underwater/exit3'],
  lavaAmbient: ['liquid/lava'],
  lavaPop: ['liquid/lavapop'],
  breath: ['ui/hud/hud_bubble'],

  // Eating, cave mood and interactive blocks (asset index 26). Event names are in sounds.js VANILLA_EVENTS.
  eat: ['random/eat1', 'random/eat2', 'random/eat3'],
  burp: ['random/burp'],
  cave: Array.from({ length: 23 }, (_, i) => `ambient/cave/cave${i + 1}`),
  doorOpen: ['block/wooden_door/open1', 'block/wooden_door/open2'],
  doorClose: ['block/wooden_door/close1', 'block/wooden_door/close2', 'block/wooden_door/close3'],
  trapdoorOpen: Array.from({ length: 5 }, (_, i) => `block/wooden_trapdoor/open${i + 1}`),
  trapdoorClose: ['block/wooden_trapdoor/close1', 'block/wooden_trapdoor/close2', 'block/wooden_trapdoor/close3'],
  fenceGateOpen: ['block/fence_gate/open1', 'block/fence_gate/open2'],
  fenceGateClose: ['block/fence_gate/close1', 'block/fence_gate/close2'],
  chestOpen: ['block/chest/open'],
  chestClose: ['block/chest/close1', 'block/chest/close2', 'block/chest/close3'],
  buttonClick: ['random/wood_click'],
  click: ['random/click'],

  cowSay: ['mob/cow/say1', 'mob/cow/say2', 'mob/cow/say3', 'mob/cow/say4'],
  cowHurt: ['mob/cow/hurt1', 'mob/cow/hurt2', 'mob/cow/hurt3'],
  pigSay: ['mob/pig/say1', 'mob/pig/say2', 'mob/pig/say3'],
  pigDeath: ['mob/pig/death'],
  sheepSay: ['mob/sheep/say1', 'mob/sheep/say2', 'mob/sheep/say3'],
  chickenSay: ['mob/chicken/say1', 'mob/chicken/say2', 'mob/chicken/say3'],
  chickenHurt: ['mob/chicken/hurt1', 'mob/chicken/hurt2'],
  chickenPlop: ['mob/chicken/plop'],
}

// The free set. Every file is credited in sounds-src/free/credits.json and NOTICE.txt; no sample without a traceable author.
// freesound/ holds the CC BY/CC0 originals Mojang credits (https://www.minecraft.net/en-us/attribution/sound), trimmed and
// loudness-matched. Digging, sand steps and some mob voices stay VoxeLibre. `dig/*` is fed from upstream `dug` and `place`.
const FREE = {
  step: {
    grass: ['freesound/snoman_grass1', 'freesound/snoman_grass2', 'freesound/snoman_grass3',
      'freesound/snoman_grass4', 'freesound/snoman_grass5'],
    stone: ['freesound/carrigsound_step1', 'freesound/carrigsound_step2',
      'freesound/carrigsound_step3', 'freesound/carrigsound_step4', 'freesound/carrigsound_step5'],
    wood: ['freesound/snoman_wood1', 'freesound/snoman_wood2', 'freesound/snoman_wood3',
      'freesound/snoman_wood4'],
    gravel: ['freesound/snoman_gravel1', 'freesound/snoman_gravel2', 'freesound/snoman_gravel3',
      'freesound/snoman_gravel4'],
    sand: ['voxelibre/default_sand_footstep.1', 'voxelibre/default_sand_footstep.2',
      'voxelibre/default_sand_footstep.3'],
    snow: ['freesound/snoman_snow1', 'freesound/snoman_snow2', 'freesound/snoman_snow3',
      'freesound/snoman_snow4'],
  },
  dig: {
    grass: ['voxelibre/default_dug_node.1', 'voxelibre/default_dug_node.2',
      'voxelibre/default_dig_crumbly'],
    stone: ['voxelibre/default_dig_cracky.1', 'voxelibre/default_dig_cracky.2',
      'voxelibre/default_dig_cracky.3'],
    wood: ['voxelibre/default_dig_choppy.1', 'voxelibre/default_dig_choppy.2',
      'voxelibre/default_dig_choppy.3'],
    gravel: ['voxelibre/default_gravel_dug.1', 'voxelibre/default_gravel_dug.2',
      'voxelibre/default_gravel_dug.3'],
    // Sand dig is worthahep88's CC0 sand steps slowed 15% and low-passed at 5 kHz, so its PCM differs from the steps.
    sand: ['derived/worthahep88_sand_dig1', 'derived/worthahep88_sand_dig2',
      'derived/worthahep88_sand_dig3'],
    // Snow's dig is its step byte for byte, as in vanilla; test/12-sounds.spec.js asserts those collisions.
    snow: ['freesound/snoman_snow1', 'freesound/snoman_snow2', 'freesound/snoman_snow3',
      'freesound/snoman_snow4'],
  },
  // Keyed by vanilla path. A set with no rows is silent in the free build. Still silent (no credited source): drink, eat, burp,
  // fence gate, lava pop, underwater bed, breath. No other set may reuse bytes; test/12-sounds.spec.js pins collisions.
  sets: {
    'damage/hit1': 'freesound/thecheeseman_hurt1',
    'damage/hit2': 'freesound/thecheeseman_hurt2',
    'damage/hit3': 'freesound/thecheeseman_hurt3',
    'damage/fallbig': 'voxelibre/player_falling_damage',
    'damage/fallsmall': 'opengameart/macro_jump_landing',
    'random/click_stereo': 'opengameart/kenney_ui_click',
    // el_boss's pop (CC0) sits near vanilla's ~1.2 kHz centroid.
    'random/pop': 'freesound/el_boss_pop',
    'block/chest/open': 'freesound/frisbee_chest_open',
    'block/chest/close1': 'freesound/frisbee_chest_close1',
    'block/chest/close2': 'freesound/frisbee_chest_close2',
    'block/chest/close3': 'freesound/frisbee_chest_close3',
    'random/click': 'opengameart/kenney_ui_switch2',
    'random/wood_click': 'opengameart/kenney_ui_mouseclick1',
    'random/bow': 'freesound/erdie_bow02',
    'random/glass1': 'freesound/cmusounddesign_glass_break',
    'random/glass2': 'freesound/datasoundsample_glass_shatter',
    'liquid/splash': 'freesound/petenice_splash',
    'liquid/splash2': 'freesound/nicstage_rocksplash7',
    'liquid/heavy_splash': 'freesound/lukeirl_splash_rock',
    'liquid/swim1': 'freesound/agfx_slosh1',
    'liquid/swim2': 'freesound/agfx_slosh2',
    'liquid/swim3': 'freesound/agfx_slosh3',
    'liquid/swim4': 'freesound/agfx_slosh4',
    'liquid/swim5': 'freesound/agfx_slosh5',
    'liquid/swim6': 'freesound/agfx_slosh6',
    'liquid/swim7': 'freesound/agfx_slosh7',
    'liquid/water': 'voxelibre/env_sounds_water.1',
    'liquid/lava': 'voxelibre/env_sounds_lava.1',
    'ambient/cave/cave1': 'voxelibre/cave1',
    'ambient/cave/cave2': 'voxelibre/cave2',
    'ambient/cave/cave3': 'voxelibre/cave4',
    'block/wooden_door/open1': 'freesound/fresco_door_open',
    'block/wooden_door/close1': 'freesound/fresco_door_close',
    'block/wooden_trapdoor/open1': 'voxelibre/doors_door_open',
    'block/wooden_trapdoor/close1': 'voxelibre/doors_door_close',
    'mob/cow/say1': 'voxelibre/mobs_mc_cow',
    'mob/cow/say2': 'freesound/benboncan_cow',
    'mob/cow/say3': 'freesound/reinsamba_cow_close',
    'mob/cow/hurt1': 'voxelibre/mobs_mc_cow_hurt',
    'mob/pig/say1': 'freesound/erdie_pig04',
    'mob/pig/say2': 'freesound/dobroide_pig1',
    'mob/pig/say3': 'freesound/dobroide_pig2',
    'mob/pig/death': 'freesound/dobroide_pig_death',
    'mob/sheep/say1': 'voxelibre/mobs_sheep',
    'mob/chicken/say1': 'voxelibre/mobs_mc_chicken_buck.1',
    'mob/chicken/say2': 'voxelibre/mobs_mc_chicken_buck.2',
    'mob/chicken/say3': 'voxelibre/mobs_mc_chicken_buck.3',
    'mob/chicken/hurt1': 'voxelibre/mobs_mc_chicken_hurt',
    'mob/chicken/plop': 'voxelibre/mobs_mc_chicken_lay_egg',
  },
}

const manifest = { source: null, groups: {}, sets: {} }
const missing = []
let files = 0, bytes = 0

const shipped = []
function emit(logical, src) {
  shipped.push(`${logical}.ogg`)
  mkdirSync(join(OUT, dirname(logical)), { recursive: true })
  copyFileSync(src, join(OUT, `${logical}.ogg`))
  files++
  bytes += statSync(src).size
}

// --ensure (postinstall) leaves a usable build alone; usable means every manifest sample is present.
function looksComplete() {
  const path = join(LIVE, 'manifest.json')
  if (!existsSync(path) || !existsSync(MARKER)) return false
  let m
  try { m = JSON.parse(readFileSync(path, 'utf8')) } catch { return false }
  for (const [group, kinds] of Object.entries(m.groups ?? {})) {
    for (const [kind, count] of Object.entries(kinds)) {
      for (let i = 1; i <= count; i++) {
        if (!existsSync(join(LIVE, kind, `${group}${i}.ogg`))) return false
      }
    }
  }
  for (const paths of Object.values(m.sets ?? {})) {
    for (const p of paths) if (!existsSync(join(LIVE, `${p}.ogg`))) return false
  }
  return true
}

if (ensureOnly && looksComplete()) {
  console.log(`sounds already built from "${source}" -- leaving them alone`)
  process.exit(0)
}

function checkFreeCredits(credits, shippedPaths) {
  const problems = []
  const seen = new Map()
  for (const c of credits) {
    for (const k of ['author', 'title', 'url', 'licence', 'licenceUrl']) {
      if (!c[k]) problems.push(`entry "${c.title ?? '?'}" has no ${k}`)
    }
    for (const f of c.files ?? []) {
      if (seen.has(f)) problems.push(`${f} is credited twice ("${seen.get(f)}" and "${c.title}")`)
      seen.set(f, c.title)
    }
  }
  const ship = new Set(shippedPaths)
  for (const f of ship) if (!seen.has(f)) problems.push(`${f} ships with no credit`)
  for (const f of seen.keys()) if (!ship.has(f)) problems.push(`${f} is credited but not shipped`)
  return problems
}

function fromFree() {
  if (!existsSync(FREE_SRC)) throw new Error(`no free sound set at ${FREE_SRC}`)
  const file = (name) => join(FREE_SRC, `${name}.ogg`)

  for (const kind of KINDS) {
    for (const group of GROUPS) {
      const names = FREE[kind][group] ?? []
      let n = 0
      for (const name of names) {
        const src = file(name)
        if (!existsSync(src)) { missing.push(`${kind}/${group}: ${name}.ogg`); continue }
        // Numbered from 1 by position: sounds.js picks a variant by counting, so a hole would 404 the tail.
        emit(`${kind}/${group}${++n}`, src)
      }
      if (n === 0) missing.push(`${kind}/${group}*`)
      else (manifest.groups[group] ??= {})[kind] = n
    }
  }

  for (const [set, paths] of Object.entries(SETS)) {
    const kept = []
    for (const path of paths) {
      const name = FREE.sets[path]
      if (!name) { missing.push(path); continue }
      const src = file(name)
      if (!existsSync(src)) { missing.push(`${path}: ${name}.ogg`); continue }
      emit(path, src)
      kept.push(path)
    }
    if (kept.length) manifest.sets[set] = kept
  }

  manifest.source = 'free set (sounds-src/free -- see NOTICE.txt)'
  copyFileSync(join(FREE_SRC, 'NOTICE.txt'), join(OUT, 'NOTICE.txt'))
  // A credit that drifted from the table is a CC BY violation, so it fails the build.
  const problems = checkFreeCredits(JSON.parse(readFileSync(join(FREE_SRC, 'credits.json'), 'utf8')), shipped)
  if (problems.length) throw new Error(`sounds-src/free/credits.json is out of step:\n  ${problems.join('\n  ')}`)
  copyFileSync(join(FREE_SRC, 'credits.json'), join(OUT, 'credits.json'))
  console.log('built from the committed free set')
}

function loadIndex() {
  const indexes = join(ASSETS, 'indexes')
  if (!existsSync(indexes)) throw new Error(`no Minecraft assets found at ${ASSETS}`)

  // Use the index of the newest release, not the highest file; snapshots sort above releases.
  const versions = join(homedir(), 'Library', 'Application Support', 'minecraft', 'versions')
  let picked = null, version = null
  if (existsSync(versions)) {
    const release = readdirSync(versions)
      .filter(v => /^\d+\.\d+(\.\d+)?$/.test(v) && existsSync(join(versions, v, `${v}.json`)))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).pop()
    if (release) {
      const meta = JSON.parse(readFileSync(join(versions, release, `${release}.json`), 'utf8'))
      if (meta.assetIndex?.id && existsSync(join(indexes, `${meta.assetIndex.id}.json`))) {
        picked = `${meta.assetIndex.id}.json`
        version = release
      }
    }
  }
  if (!picked) {
    picked = readdirSync(indexes).filter(f => f.endsWith('.json'))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).pop()
    if (!picked) throw new Error(`no asset index in ${indexes}`)
  }

  const objects = JSON.parse(readFileSync(join(indexes, picked), 'utf8')).objects
  return { objects, label: version ? `Minecraft ${version}` : `asset index ${picked}`, index: picked }
}

function fromVanilla() {
  const { objects, label, index } = loadIndex()

  // Counts differ per group, so the real number is found by counting up to the first miss.
  const MAX_VARIANTS = 8

  // An index entry is not a promise the blob is on disk: the launcher fetches lazily.
  const blobFor = (logical) => {
    const entry = objects[logical]
    if (!entry) return null
    const blob = join(ASSETS, 'objects', entry.hash.slice(0, 2), entry.hash)
    return existsSync(blob) ? blob : null
  }

  const families = [
    ...GROUPS.map(g => [g, (kind, i) => `${kind}/${g}${i}`]),
    ...Object.entries(VANILLA_ONLY).map(([g, where]) => [g, where.flat
      ? (kind, i) => `${kind}/${where.flat}${i}`
      // On disk the modern layout calls dig break.
      : (kind, i) => `block/${where.dir}/${kind === 'dig' ? 'break' : 'step'}${i}`]),
  ]

  for (const kind of KINDS) {
    for (const [group, source] of families) {
      let n = 0
      for (let i = 1; i <= MAX_VARIANTS; i++) {
        const blob = blobFor(`minecraft/sounds/${source(kind, i)}.ogg`)
        if (!blob) break
        emit(`${kind}/${group}${i}`, blob)
        n++
      }
      if (n === 0) missing.push(`${kind}/${group}*`)
      else (manifest.groups[group] ??= {})[kind] = n
    }
  }

  for (const [set, paths] of Object.entries(SETS)) {
    const kept = []
    for (const path of paths) {
      const blob = blobFor(`minecraft/sounds/${path}.ogg`)
      if (!blob) { missing.push(path); continue }
      // Emitted under vanilla paths so the manifest names samples by the fetched string.
      emit(path, blob)
      kept.push(path)
    }
    // An empty set is omitted: sounds.js treats a present set as fetchable.
    if (kept.length) manifest.sets[set] = kept
  }

  manifest.source = label
  manifest.index = index
  writeFileSync(join(OUT, 'NOTICE.txt'),
    `Extracted from a local Minecraft install (${label}, asset index ${index})\n` +
    `by scripts/build-sounds.mjs.\n\n` +
    `These are Mojang assets. Fine on your own machine; NOT redistributable.\n` +
    `public/sounds/ is gitignored so they stay local-only.\n`)
  console.log(`extracted vanilla sounds from ${label}`)
}

const started = Date.now()
rmSync(STAGE, { recursive: true, force: true })
mkdirSync(OUT, { recursive: true })

if (source === 'vanilla') fromVanilla()
else fromFree()

if (files === 0) throw new Error(`extracted nothing from source "${source}"`)

// The manifest carries variant counts for sounds.js; its absence tells sounds.js to stay quiet.
writeFileSync(join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2))
writeFileSync(join(OUT, '.source'), source)

const old = `${LIVE}.old`
rmSync(old, { recursive: true, force: true })
if (existsSync(LIVE)) renameSync(LIVE, old)
renameSync(OUT, LIVE)
rmSync(old, { recursive: true, force: true })
rmSync(STAGE, { recursive: true, force: true })

console.log(`${files} sounds, ${(bytes / 1024).toFixed(0)} KB`)
for (const [group, kinds] of Object.entries(manifest.groups)) {
  console.log(`  ${group.padEnd(7)} step x${kinds.step ?? 0}  dig x${kinds.dig ?? 0}`)
}
for (const [set, paths] of Object.entries(manifest.sets)) {
  console.log(`  ${set.padEnd(9)} x${paths.length}  ${paths.join(' ')}`)
}
if (missing.length) console.log(`  no sample for: ${missing.join(', ')}`)

// Fatal: an unmapped block silently plays stone, and nobody files that as a bug.
const unmapped = unmappedBlocks()
if (unmapped.length) {
  throw new Error(
    `${unmapped.length} block(s) in blocks.js have no SoundType family in ` +
    `src/sounds.js and would play stone: ${unmapped.join(', ')}`)
}

const unreachable = Object.keys(SOUND_GROUPS).filter(group => {
  let g = group
  for (let i = 0; g && i < 8; i++) {
    if (manifest.groups[g]) return false
    g = SOUND_GROUPS[g].from
  }
  return true
})
if (unreachable.length) {
  throw new Error(`sound families with no built samples to fall back to: ${unreachable.join(', ')}`)
}
console.log(`  ${Object.keys(SOUND_GROUPS).length} SoundType families mapped, ` +
  `${Object.keys(manifest.groups).length} built, 0 blocks unmapped`)

if (source === 'vanilla') {
  console.log('\n  These are Mojang assets. Fine on your own machine; do NOT')
  console.log('  commit them or deploy them publicly. public/sounds/ is')
  console.log('  gitignored so this stays hard to do by accident.\n')
}
console.log(`active sound source: ${source} (${((Date.now() - started) / 1000).toFixed(1)}s)`)
