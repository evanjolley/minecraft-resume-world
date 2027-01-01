#!/usr/bin/env node
// Builds public/textures/ from a chosen source.
//   npm run textures          rebuild whatever is already installed
//   npm run textures:refi     REFI over Pixel Perfection CE (CC-BY-SA-4.0, the deploy set)
//   npm run textures:ce       Pixel Perfection CE only
//   npm run textures:vanilla  your own Minecraft install
// Output is gitignored because Mojang's textures are not redistributable. The texture list comes from src/blocks.js.
import {
  mkdirSync, rmSync, readdirSync, copyFileSync, existsSync, readFileSync,
  writeFileSync, renameSync,
} from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { homedir, tmpdir } from 'node:os'
import sharp from 'sharp'
import { ITEMS, ITEM_TEXTURES } from '../src/items.js'

import {
  BLOCK_TYPES, MATERIALS, ATLAS_PAGES, MATERIAL_RECIPES, faceMaterials,
} from '../src/blocks.js'
import { ANIMATIONS, STANDALONE, atlasLayout } from '../src/terrainAnimation.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
// WORLD_PUBLIC_DIR lets build:deploy stage the redistributable set outside the developer's public/.
const PUBLIC = process.env.WORLD_PUBLIC_DIR || join(ROOT, 'public')
const CE_SRC = join(ROOT, 'textures-src', 'ce')
// REFI Textures (MysticTempest, CC BY-SA 4.0) layered over CE. mapping.json maps upstream Luanti names to vanilla; unmapped names fall through to CE.
const REFI_SRC = join(ROOT, 'textures-src', 'refi')

// Built in a staging dir and renamed in at the end, so a running dev server never 404s textures.
const STAGE = join(PUBLIC, '.build')
const OUT = join(STAGE, 'textures')
const UI = join(STAGE, 'ui')
const SKINS = join(STAGE, 'skins')

// Records the source of the current build so npm install rebuilds the same one.
const MARKER = join(PUBLIC, 'textures', '.source')

const arg = (name, fallback) => {
  const found = process.argv.find(a => a.startsWith(`--${name}=`))
  return found ? found.split('=')[1] : fallback
}

const ensureOnly = process.argv.includes('--ensure')
let source = arg('source', null)

if (!source) {
  source = existsSync(MARKER) ? readFileSync(MARKER, 'utf8').trim() : 'ce'
}

// --ensure (postinstall) leaves a usable build alone; usable means it covers what blocks.js asks for.
// Item sprites are flat 16x16 files drawn by the DOM, not atlas pages.
async function emitItems(resolve) {
  const dir = join(OUT, 'item')
  mkdirSync(dir, { recursive: true })
  const missing = []
  for (const { name, from, layers } of ITEM_TEXTURES) {
    if (layers) {
      if (!await emitLayered(dir, name, layers, resolve)) missing.push(name)
      continue
    }
    const src = await resolve(name, from)
    if (!src || !existsSync(src)) { missing.push(name); continue }
    const meta = await sharp(src).metadata()
    const frame = Math.min(meta.width, meta.height)
    await sharp(src).extract({ left: 0, top: 0, width: frame, height: frame })
      .resize(TILE, TILE, { kernel: 'nearest' }).ensureAlpha()
      .png().toFile(join(dir, `${name}.png`))
  }
  return missing
}

// Multi-layer item sprites (potions). The tint is baked at build time so the three item renderers keep taking one URL.

/** Straight alpha "over": `top` composited onto `bottom`, both raw RGBA. */
function over(bottom, top) {
  for (let i = 0; i < bottom.length; i += 4) {
    const a = top[i + 3] / 255
    if (a === 0) continue
    const inv = 1 - a
    const ba = bottom[i + 3] / 255
    const outA = a + ba * inv
    for (let c = 0; c < 3; c++) {
      bottom[i + c] = Math.round((top[i + c] * a + bottom[i + c] * ba * inv) / outA)
    }
    bottom[i + 3] = Math.round(outA * 255)
  }
  return bottom
}

/**
 * One finished sprite from an ordered list of `{ texture, from, tint }`.
 *
 * `tint` is a `[r,g,b]` multiply, the same operation the biome tints and the
 * CE substitutes above use -- Minecraft's own tintindex is a multiply too.
 * Layers are listed bottom-first, matching layer0/layer1 in a vanilla model.
 *
 * @returns {boolean} false if any layer's art is missing, which is a reportable
 *   gap rather than a crash -- see the missing-item list in emitItems.
 */
async function emitLayered(dir, name, layers, resolve) {
  let acc = null
  for (const layer of layers) {
    const src = await resolve(layer.texture, layer.from ?? 'item')
    if (!src || !existsSync(src)) return false
    const data = await sharp(src)
      .resize(TILE, TILE, { kernel: 'nearest' }).ensureAlpha()
      .raw().toBuffer()
    if (layer.tint) multiply(data, layer.tint)
    acc = acc ? over(acc, data) : data
  }
  await sharp(acc, { raw: { width: TILE, height: TILE, channels: 4 } })
    .png().toFile(join(dir, `${name}.png`))
  return true
}

// Armor/offhand slot hints, derived from CE armor art since CE predates gui/sprites/container/slot/ (1.20.2).
async function deriveSlotHint(src, out) {
  const { data, info } = await sharp(src).ensureAlpha().raw()
    .toBuffer({ resolveWithObject: true })
  for (let i = 0; i < data.length; i += 4) {
    const lum = data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114
    const grey = Math.round(lum * 0.45)
    data[i] = data[i + 1] = data[i + 2] = grey
    data[i + 3] = Math.round(data[i + 3] * 0.55)
  }
  await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } })
    .png().toFile(out)
}

// Flame particle: torch flames are particles, not animated textures. Kept at native 8x8.
async function emitParticle(src, out) {
  mkdirSync(join(OUT, 'particle'), { recursive: true })
  await sharp(src).ensureAlpha().png().toFile(join(OUT, 'particle', `${out}.png`))
}

// Status-effect icons, copied as the whole jar directory because effects.js is browser code this script cannot import. Native 18x18.
async function emitEffectIcons(jar, tmp) {
  const dir = join(tmp, 'mob_effect')
  mkdirSync(dir, { recursive: true })
  execFileSync('unzip', ['-q', '-o', '-j', jar,
    'assets/minecraft/textures/mob_effect/*', '-d', dir])
  const out = join(OUT, 'mob_effect')
  mkdirSync(out, { recursive: true })
  const names = readdirSync(dir).filter(f => f.endsWith('.png'))
  for (const f of names) await sharp(join(dir, f)).ensureAlpha().png().toFile(join(out, f))
  return names.length
}

// CE ships 32 of the 39 effect icons; the seven newer ones are recoloured from the nearest CE icon.
const CE_EFFECT_SUBSTITUTES = {
  darkness: ['blindness', [80, 76, 70]],
  trial_omen: ['bad_omen', [40, 200, 200]],
  raid_omen: ['bad_omen', [235, 80, 100]],
  wind_charged: ['slow_falling', [189, 201, 255]],
  weaving: ['poison', [170, 150, 130]],
  oozing: ['poison', [153, 255, 163]],
  infested: ['hunger', [170, 185, 170]],
}
async function emitCeEffectIcons() {
  const src = join(CE_SRC, 'mob_effect')
  const out = join(OUT, 'mob_effect')
  mkdirSync(out, { recursive: true })
  for (const f of readdirSync(src).filter(f => f.endsWith('.png'))) {
    await sharp(join(src, f)).ensureAlpha().png().toFile(join(out, f))
  }
  for (const [name, [from, tint]] of Object.entries(CE_EFFECT_SUBSTITUTES)) {
    const { data, info } = await sharp(join(src, `${from}.png`)).ensureAlpha().raw()
      .toBuffer({ resolveWithObject: true })
    for (let i = 0; i < data.length; i += 4) {
      const l = Math.min(255, (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) * 1.6)
      data[i] = data[i + 1] = data[i + 2] = l
    }
    multiply(data, tint)
    await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } })
      .png().toFile(join(out, `${name}.png`))
  }
  return readdirSync(out).length
}

// entity_effect.json lists 8 hollow rings, effect_7 first, so a mote shrinks as it ages. Written in JSON order as one 8x64 strip.
// The invertY flip lives in particles.js frameV; do not also reverse here.
const SPELL_FRAMES = ['effect_7', 'effect_6', 'effect_5', 'effect_4',
                      'effect_3', 'effect_2', 'effect_1', 'effect_0']

async function emitSpellStrip(tmp) {
  mkdirSync(join(OUT, 'particle'), { recursive: true })
  const size = 8
  const px = Buffer.alloc(size * size * SPELL_FRAMES.length * 4)
  for (let i = 0; i < SPELL_FRAMES.length; i++) {
    const { data } = await sharp(join(tmp, `${SPELL_FRAMES[i]}.png`)).ensureAlpha()
      .raw().toBuffer({ resolveWithObject: true })
    data.copy(px, i * size * size * 4, 0, size * size * 4)
  }
  await sharp(px, { raw: { width: size, height: size * SPELL_FRAMES.length, channels: 4 } })
    .png().toFile(join(OUT, 'particle', 'spell.png'))
}

// CE has no particle sheet. This flame used to be cropped from CE's torch head, which is a grey cap with a
// two-texel ember, so every torch on the free sets (CI's CE and the deployed REFI) burned grey. Drawn here
// instead, our own art: a teardrop four texels wide, red tip, orange body, pale white-hot base, the shape
// 77-torch-flame measures (width, white-hot end at the bottom).
const FLAME_ROWS = [
  '........',
  '....r...',
  '...rr...',
  '...or...',
  '..royo..',
  '..oywo..',
  '..ywwy..',
  '...yy...',
]
const FLAME_COLOURS = {
  r: [236, 52, 18], o: [255, 132, 24], y: [255, 214, 70], w: [255, 248, 214],
}

async function drawFlameParticle(out) {
  mkdirSync(join(OUT, 'particle'), { recursive: true })
  const size = 8
  const px = Buffer.alloc(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const c = FLAME_COLOURS[FLAME_ROWS[y].charAt(x)]
      if (!c) continue
      const i = (y * size + x) * 4
      px[i] = c[0]; px[i + 1] = c[1]; px[i + 2] = c[2]; px[i + 3] = 255
    }
  }
  await sharp(px, { raw: { width: size, height: size, channels: 4 } })
    .png().toFile(join(OUT, 'particle', `${out}.png`))
}

// CE spell strip, drawn as hollow circles at vanilla's diameters. White, because particles.js multiplies by the vertex colour.
const SPELL_DIAMETERS = [8, 8, 7, 6, 5, 4, 3, 2]

async function deriveSpellStrip() {
  mkdirSync(join(OUT, 'particle'), { recursive: true })
  const size = 8
  const px = Buffer.alloc(size * size * SPELL_DIAMETERS.length * 4)
  SPELL_DIAMETERS.forEach((d, f) => {
    const r = d / 2
    const c = (size - 1) / 2
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dist = Math.hypot(x - c, y - c)
        if (Math.abs(dist - (r - 0.5)) > 0.6) continue
        const i = (f * size * size + y * size + x) * 4
        px[i] = px[i + 1] = px[i + 2] = px[i + 3] = 255
      }
    }
  })
  await sharp(px, { raw: { width: size, height: size * SPELL_DIAMETERS.length, channels: 4 } })
    .png().toFile(join(OUT, 'particle', 'spell.png'))
}

// CE has no sign item, so vanilla's silhouette is filled with CE oak plank pixels.
const SIGN_SPRITE_MASK = { board: [2, 2, 13, 9], post: [7, 11, 3, 5] }

const DOOR_SPRITE_MASK = { door: [4, 0, 8, 16] }
const HANGING_SIGN_SPRITE_MASK = { chainL: [3, 1, 2, 4], chainR: [11, 1, 2, 4], board: [1, 5, 14, 10] }

async function deriveSignFromPlanks(planksPng, out, mask = SIGN_SPRITE_MASK) {
  const { data, info } = await sharp(planksPng).ensureAlpha()
    .resize(TILE, TILE, { kernel: 'nearest' })
    .raw().toBuffer({ resolveWithObject: true })
  const px = Buffer.alloc(info.width * info.height * 4)
  for (const [x0, y0, w, h] of Object.values(mask)) {
    for (let y = y0; y < y0 + h; y++) {
      for (let x = x0; x < x0 + w; x++) {
        const i = (y * info.width + x) * 4
        data.copy(px, i, i, i + 4)
      }
    }
  }
  await sharp(px, { raw: { width: info.width, height: info.height, channels: 4 } })
    .png().toFile(out)
  return out
}

function looksComplete() {
  const dir = join(PUBLIC, 'textures')
  if (!existsSync(MARKER)) return false
  if (!ATLAS_PAGES.every(p => existsSync(join(dir, p.file)))) return false
  const itemDir = join(dir, 'item')
  if (!existsSync(itemDir)) return false
  if (readdirSync(itemDir).length < ITEM_TEXTURES.length) return false
  if (!existsSync(join(dir, 'particle', 'flame.png'))) return false
  if (!existsSync(join(dir, 'particle', 'spell.png'))) return false
  if (!existsSync(join(dir, 'moon_phases.png'))) return false
  if (!existsSync(join(dir, 'entity', 'chicken.png'))) return false
  if (!existsSync(join(dir, 'mob_effect', 'speed.png'))) return false
  return readdirSync(dir).filter(f => f.endsWith('.png')).length >= MATERIALS.length
}

if (ensureOnly && looksComplete()) {
  console.log(`textures already built from "${source}" -- leaving them alone`)
  process.exit(0)
}

const TILE = 16

// Pixel Perfection CE is a 1.16 pack. Blocks it lacks get a colour-multiplied derivative of the nearest CE texture so block ids
// decode the same under both sources (CC-BY-SA, see textures-src/ce/NOTICE.txt). `mul` is an 8-bit per-channel multiply.

const DEEPSLATE = [140, 148, 160]
const DEEPSLATE_DARK = [112, 120, 134]
const TUFF = [198, 204, 188]
const COPPER = [255, 150, 110]
const EXPOSED = [215, 165, 135]
const WEATHERED = [150, 200, 165]
const OXIDIZED = [110, 215, 180]

const sub = (from, mul = [255, 255, 255]) => ({ from, mul })

// Items CE lacks are colour-shifted too, since item ids are save data.
// Slot hint art for sources that predate gui/sprites/container/slot/ (1.20.2).
const SLOT_HINT_SOURCE = {
  helmet: 'iron_helmet',
  chestplate: 'iron_chestplate',
  leggings: 'iron_leggings',
  boots: 'iron_boots',
  shield: 'iron_ingot',
}

const CE_ITEM_SUBSTITUTES = {
  water_bucket: sub('bucket', [90, 150, 255]),
  lava_bucket: sub('bucket', [255, 130, 40]),
  copper_ingot: sub('gold_ingot', [200, 115, 75]),
  raw_copper: sub('gold_ingot', [190, 110, 80]),
  raw_iron: sub('iron_ingot', [215, 175, 155]),
  raw_gold: sub('gold_ingot', [235, 195, 90]),
  amethyst_shard: sub('diamond', [190, 130, 235]),
}

const CE_SUBSTITUTES = {
  tuff: sub('andesite', TUFF),
  polished_tuff: sub('polished_andesite', TUFF),
  tuff_bricks: sub('stone_bricks', TUFF),
  chiseled_tuff: sub('chiseled_stone_bricks', TUFF),
  chiseled_tuff_top: sub('polished_andesite', TUFF),
  chiseled_tuff_bricks: sub('chiseled_stone_bricks', TUFF),
  chiseled_tuff_bricks_top: sub('stone_bricks', TUFF),
  calcite: sub('polished_diorite', [252, 250, 243]),
  dripstone_block: sub('granite', [200, 185, 170]),
  amethyst_block: sub('purpur_block', [190, 130, 235]),
  budding_amethyst: sub('purpur_block', [175, 115, 220]),
  moss_block: sub('grass_block_top', [160, 215, 105]),

  deepslate: sub('stone', DEEPSLATE),
  deepslate_top: sub('stone', DEEPSLATE),
  cobbled_deepslate: sub('cobblestone', DEEPSLATE),
  polished_deepslate: sub('polished_andesite', DEEPSLATE),
  deepslate_bricks: sub('stone_bricks', DEEPSLATE),
  cracked_deepslate_bricks: sub('cracked_stone_bricks', DEEPSLATE),
  deepslate_tiles: sub('stone_bricks', DEEPSLATE_DARK),
  cracked_deepslate_tiles: sub('cracked_stone_bricks', DEEPSLATE_DARK),
  chiseled_deepslate: sub('chiseled_stone_bricks', DEEPSLATE),
  reinforced_deepslate_top: sub('chiseled_stone_bricks', DEEPSLATE_DARK),
  reinforced_deepslate_bottom: sub('stone_bricks', DEEPSLATE_DARK),
  reinforced_deepslate_side: sub('stone_bricks', DEEPSLATE_DARK),

  rooted_dirt: sub('dirt', [232, 226, 220]),
  mud: sub('dirt', [150, 150, 165]),
  packed_mud: sub('coarse_dirt', [215, 197, 178]),
  mud_bricks: sub('bricks', [190, 235, 215]),

  // Deepslate ores are the CE ore with deepslate's shift on top.
  copper_ore: sub('iron_ore', [255, 190, 150]),
  ...Object.fromEntries(['coal', 'iron', 'gold', 'redstone', 'lapis', 'diamond', 'emerald']
    .map(o => [`deepslate_${o}_ore`, sub(`${o}_ore`, DEEPSLATE)])),
  deepslate_copper_ore: sub('iron_ore', [190, 150, 130]),

  raw_iron_block: sub('iron_block', [235, 215, 195]),
  raw_copper_block: sub('iron_block', [255, 165, 120]),
  raw_gold_block: sub('gold_block', [255, 240, 200]),

  copper_block: sub('iron_block', COPPER),
  exposed_copper: sub('iron_block', EXPOSED),
  weathered_copper: sub('iron_block', WEATHERED),
  oxidized_copper: sub('iron_block', OXIDIZED),
  cut_copper: sub('stone_bricks', COPPER),
  exposed_cut_copper: sub('stone_bricks', EXPOSED),
  weathered_cut_copper: sub('stone_bricks', WEATHERED),
  oxidized_cut_copper: sub('stone_bricks', OXIDIZED),
  chiseled_copper: sub('chiseled_stone_bricks', COPPER),
  exposed_chiseled_copper: sub('chiseled_stone_bricks', EXPOSED),
  weathered_chiseled_copper: sub('chiseled_stone_bricks', WEATHERED),
  oxidized_chiseled_copper: sub('chiseled_stone_bricks', OXIDIZED),
  copper_bulb: sub('redstone_lamp', [255, 175, 120]),
  // Grate is the only cutout in this group, so the base has to be a cutout too.
  copper_grate: sub('iron_bars', COPPER),

  smooth_basalt: sub('basalt_top', [190, 190, 200]),

  // Sculk, off warped wart -- the only teal-on-dark texture CE has
  sculk: sub('warped_wart_block', [90, 110, 120]),
  sculk_catalyst_top: sub('warped_wart_block', [140, 160, 170]),
  sculk_catalyst_side: sub('warped_wart_block', [100, 115, 125]),
  sculk_catalyst_bottom: sub('warped_wart_block', [90, 110, 120]),

  ochre_froglight_side: sub('sea_lantern', [255, 205, 110]),
  ochre_froglight_top: sub('sea_lantern', [255, 220, 140]),
  verdant_froglight_side: sub('sea_lantern', [150, 235, 150]),
  verdant_froglight_top: sub('sea_lantern', [175, 240, 175]),
  pearlescent_froglight_side: sub('sea_lantern', [245, 190, 225]),
  pearlescent_froglight_top: sub('sea_lantern', [250, 210, 235]),

  resin_block: sub('honeycomb_block', [255, 150, 110]),
  resin_bricks: sub('bricks', [255, 190, 150]),

  mangrove_planks: sub('dark_oak_planks', [225, 140, 130]),
  mangrove_log: sub('dark_oak_log', [220, 150, 140]),
  mangrove_log_top: sub('dark_oak_log_top', [220, 150, 140]),
  stripped_mangrove_log: sub('stripped_dark_oak_log', [230, 150, 140]),
  stripped_mangrove_log_top: sub('stripped_dark_oak_log_top', [230, 150, 140]),
  cherry_planks: sub('birch_planks', [235, 175, 180]),
  cherry_log: sub('birch_log', [190, 150, 155]),
  cherry_log_top: sub('birch_log_top', [235, 175, 180]),
  stripped_cherry_log: sub('stripped_birch_log', [235, 165, 170]),
  stripped_cherry_log_top: sub('stripped_birch_log_top', [235, 165, 170]),
  pale_oak_planks: sub('birch_planks', [245, 240, 235]),
  pale_oak_log: sub('birch_log', [235, 235, 235]),
  pale_oak_log_top: sub('birch_log_top', [240, 235, 230]),
  stripped_pale_oak_log: sub('stripped_birch_log', [245, 242, 238]),
  stripped_pale_oak_log_top: sub('stripped_birch_log_top', [245, 242, 238]),
  bamboo_planks: sub('birch_planks', [235, 215, 140]),
  bamboo_mosaic: sub('birch_planks', [228, 203, 128]),
  bamboo_block: sub('stripped_birch_log', [230, 215, 130]),
  bamboo_block_top: sub('stripped_birch_log_top', [220, 210, 140]),
  stripped_bamboo_block: sub('stripped_birch_log', [242, 222, 142]),
  stripped_bamboo_block_top: sub('stripped_birch_log_top', [242, 222, 142]),

  // Bamboo plant: CE ships no plant cross-sprites, so the cane borrows stripped birch and the leaves jungle leaves.
  bamboo_stalk: sub('stripped_birch_log', [115, 210, 25]),
  bamboo_small_leaves: sub('jungle_leaves', [235, 245, 210]),
  bamboo_large_leaves: sub('jungle_leaves', [255, 255, 255]),
  bamboo_stage0: sub('jungle_leaves', [210, 235, 180]),

  mangrove_leaves: sub('oak_leaves'),
  cherry_leaves: sub('oak_leaves'),
  pale_oak_leaves: sub('oak_leaves', [225, 228, 222]),

  chiseled_bookshelf_side: sub('oak_planks'),
  chiseled_bookshelf_top: sub('oak_planks'),
  chiseled_bookshelf_empty: sub('bookshelf'),

  tinted_glass: sub('black_stained_glass', [210, 210, 210]),

  // CE has no water or lava: ice stands in for water, magma for lava.
  // CE draws no glass_pane_top; glass is the closest art.
  glass_pane_top: sub('glass'),
  ...Object.fromEntries(['white', 'orange', 'magenta', 'light_blue', 'yellow', 'lime', 'pink',
    'gray', 'light_gray', 'cyan', 'purple', 'blue', 'brown', 'green', 'red', 'black']
    .map(c => [`${c}_stained_glass_pane_top`, sub(`${c}_stained_glass`)])),
  // CE has no trapdoors or rail: trapdoors use their planks, iron's the iron block, and the rail borrows the ladder.
  ...Object.fromEntries(['oak', 'spruce', 'birch', 'jungle', 'acacia', 'dark_oak', 'crimson', 'warped']
    .map(w => [`${w}_trapdoor`, sub(`${w}_planks`)])),
  iron_trapdoor: sub('iron_block'),
  rail: sub('ladder', [190, 190, 190]),
  water_still: sub('ice', [150, 180, 235]),
  lava_still: sub('magma', [255, 255, 255]),
}

// CE lacks doors, lanterns, soul torch, lever, crops and saplings; each borrows the nearest CE art, tinted.
{
  const planks = (w) => CE_SUBSTITUTES[`${w}_planks`] ?? sub(`${w}_planks`)
  for (const w of ['oak', 'spruce', 'birch', 'jungle', 'acacia', 'dark_oak', 'mangrove', 'cherry',
    'pale_oak', 'crimson', 'warped', 'bamboo']) {
    CE_SUBSTITUTES[`${w}_door_bottom`] = planks(w)
    CE_SUBSTITUTES[`${w}_door_top`] = planks(w)
  }
  for (const w of ['mangrove', 'cherry', 'pale_oak', 'bamboo']) CE_SUBSTITUTES[`${w}_trapdoor`] = planks(w)
  CE_SUBSTITUTES.iron_door_bottom = sub('iron_block')
  CE_SUBSTITUTES.iron_door_top = sub('iron_block')
  CE_SUBSTITUTES.lantern = sub('iron_bars', [255, 205, 130])
  CE_SUBSTITUTES.soul_lantern = sub('iron_bars', [140, 215, 230])
  CE_SUBSTITUTES.soul_torch = sub('torch', [120, 210, 255])
  CE_SUBSTITUTES.lever = sub('torch', [150, 150, 150])
  for (let n = 0; n < 8; n++) {
    CE_SUBSTITUTES[`wheat_stage${n}`] = sub('short_grass', n === 7 ? [220, 190, 90] : [110 + n * 15, 190, 70])
  }
  const crop = { carrots: [255, 150, 60], potatoes: [200, 190, 110], beetroots: [190, 70, 80] }
  for (const [c, ripe] of Object.entries(crop)) {
    for (let n = 0; n < 4; n++) CE_SUBSTITUTES[`${c}_stage${n}`] = sub('short_grass', n === 3 ? ripe : [100, 190, 70])
  }
  const sapling = { oak: [90, 160, 50], spruce: [70, 110, 70], birch: [130, 170, 90], jungle: [60, 150, 40],
    acacia: [120, 150, 40], dark_oak: [50, 110, 30], cherry: [235, 160, 195], pale_oak: [190, 195, 180] }
  for (const [w, t] of Object.entries(sapling)) CE_SUBSTITUTES[`${w}_sapling`] = sub('fern', t)
  CE_SUBSTITUTES.sugar_cane = sub('short_grass', [255, 255, 255])
  Object.assign(CE_ITEM_SUBSTITUTES, {
    lantern: sub('iron_nugget', [255, 205, 130]),
    soul_lantern: sub('iron_nugget', [140, 215, 230]),
    wheat_seeds: sub('wheat', [120, 170, 70]),
    beetroot_seeds: sub('wheat', [170, 140, 100]),
    carrot: sub('wheat', [255, 140, 40]),
    potato: sub('egg', [205, 165, 95]),
    beetroot: sub('egg', [165, 40, 60]),
  })
}

// CE lacks farmland and the rail variants: darkened dirt and tinted rail substitutes.
CE_SUBSTITUTES.farmland = sub('dirt', [150, 120, 100])
CE_SUBSTITUTES.rail_corner = sub('ladder', [190, 190, 190])
CE_SUBSTITUTES.powered_rail = sub('ladder', [240, 200, 90])
CE_SUBSTITUTES.detector_rail = sub('ladder', [190, 160, 150])
CE_SUBSTITUTES.activator_rail = sub('ladder', [220, 130, 110])

// Oriented cube faces CE lacks (src/cubeFacing.js) use the nearest CE art.
CE_SUBSTITUTES.dispenser_front_vertical = sub('dispenser_front')
CE_SUBSTITUTES.dropper_front_vertical = sub('dropper_front')
CE_SUBSTITUTES.observer_back = sub('observer_side', [200, 170, 170])
CE_SUBSTITUTES.cartography_table_side2 = sub('cartography_table_side1')

// These CE files were removed on 2026-12-30 as edited Mojang art. REFI draws them for deploy; a CE build gets recolours.
for (const c of ['green', 'light_blue', 'red', 'purple', 'yellow', 'lime', 'pink']) {
  CE_SUBSTITUTES[`${c}_glazed_terracotta`] = sub(`${c}_terracotta`, [255, 255, 255])
}
for (const f of ['side', 'bottom', 'top', 'front']) CE_SUBSTITUTES[`loom_${f}`] = sub('oak_planks', [235, 225, 205])
CE_SUBSTITUTES.smithing_table_front = sub('dark_oak_planks')
CE_SUBSTITUTES.smithing_table_side = sub('dark_oak_planks')
CE_SUBSTITUTES.smithing_table_bottom = sub('dark_oak_planks')
CE_SUBSTITUTES.bee_nest_front = sub('hay_block_side', [255, 225, 150])
CE_SUBSTITUTES.bee_nest_side = sub('hay_block_side', [255, 225, 150])
CE_SUBSTITUTES.bee_nest_top = sub('hay_block_top', [255, 225, 150])
CE_SUBSTITUTES.bee_nest_bottom = sub('hay_block_top', [255, 225, 150])
CE_SUBSTITUTES.beehive_front = sub('oak_planks', [255, 235, 180])
CE_SUBSTITUTES.beehive_side = sub('oak_planks', [255, 235, 180])
CE_SUBSTITUTES.beehive_end = sub('oak_planks', [255, 235, 180])
CE_SUBSTITUTES.tnt_bottom = sub('tnt_top')

async function decode(file) {
  const img = sharp(file)
  const { width, height } = await img.metadata()
  const frame = Math.min(width, height)
  return sharp(file)
    .extract({ left: 0, top: 0, width: frame, height: frame })
    .resize(TILE, TILE, { kernel: 'nearest' })
    .ensureAlpha()
    .raw().toBuffer()
}

// Decode an animation strip to N 16x16 frames, looping a short source so terrainAnimation.js layer indices stay fixed.
async function decodeFrames(file, count) {
  const { width, height } = await sharp(file).metadata()
  const available = Math.floor(height / width)
  const out = []
  for (let i = 0; i < count; i++) {
    const top = (i % available) * width
    out.push(await sharp(file)
      .extract({ left: 0, top, width, height: width })
      .resize(TILE, TILE, { kernel: 'nearest' })
      .ensureAlpha()
      .raw().toBuffer())
  }
  return out
}

// Throws if the pack's .mcmeta disagrees with the constants in src/terrainAnimation.js.
function verifyMcmeta(dir, name, anim) {
  const meta = join(dir, `${name}.png.mcmeta`)
  if (!existsSync(meta)) return false
  const a = JSON.parse(readFileSync(meta, 'utf8')).animation
  if (!a) return false
  const want = (label, mine, theirs) => {
    if (JSON.stringify(mine) !== JSON.stringify(theirs)) {
      throw new Error(`${name}: terrainAnimation.js says ${label} ${JSON.stringify(mine)}, `
        + `${name}.png.mcmeta says ${JSON.stringify(theirs)}`)
    }
  }
  want('frametime', anim.frametime, a.frametime ?? 1)
  want('order', anim.order, a.frames ?? null)
  want('interpolate', anim.interpolate, !!a.interpolate)
  return true
}

function setAlpha(buf, a) {
  for (let i = 3; i < buf.length; i += 4) if (buf[i] > 0) buf[i] = a
  return buf
}

function multiply(buf, [r, g, b]) {
  for (let i = 0; i < buf.length; i += 4) {
    buf[i] = (buf[i] * r) / 255
    buf[i + 1] = (buf[i + 1] * g) / 255
    buf[i + 2] = (buf[i + 2] * b) / 255
  }
  return buf
}

// Mean chroma, 0..1. Only near-grey sources get tinted; tinting a coloured texture turns it to mud.
function chroma(buf) {
  let total = 0, n = 0
  for (let i = 0; i < buf.length; i += 4) {
    if (buf[i + 3] === 0) continue
    const max = Math.max(buf[i], buf[i + 1], buf[i + 2])
    const min = Math.min(buf[i], buf[i + 1], buf[i + 2])
    total += max === 0 ? 0 : (max - min) / max
    n++
  }
  return n ? total / n : 0
}

const GREY_ENOUGH_TO_TINT = 0.22

// Luminance rescaled so opaque pixels average REGREY_MEAN, near vanilla's greyscale leaves.
const REGREY_MEAN = 165
// REFI leaves are pre-coloured; regreyed() levels them so the biome tint lands right. Cherry and pale oak keep REFI's colours.
const CUTOUT_NAMES = new Set(ATLAS_PAGES.filter(p => p.hasAlpha && !p.blend).flatMap(p => p.names))
const REFI_REGREY = new Set(['oak_leaves', 'spruce_leaves', 'birch_leaves', 'jungle_leaves',
  'acacia_leaves', 'dark_oak_leaves', 'mangrove_leaves',
  // Water too: REFI's is pre-coloured purple-blue.
  'water_still', 'water_flow'])
function regreyed(buf) {
  let sum = 0, n = 0
  for (let i = 0; i < buf.length; i += 4) {
    if (buf[i + 3] === 0) continue
    sum += 0.2126 * buf[i] + 0.7152 * buf[i + 1] + 0.0722 * buf[i + 2]
    n++
  }
  const k = n && sum ? REGREY_MEAN / (sum / n) : 1
  for (let i = 0; i < buf.length; i += 4) {
    const l = Math.min(255, (0.2126 * buf[i] + 0.7152 * buf[i + 1] + 0.0722 * buf[i + 2]) * k)
    buf[i] = buf[i + 1] = buf[i + 2] = l
  }
  return buf
}

function composite(base, over) {
  for (let i = 0; i < base.length; i += 4) {
    const a = over[i + 3] / 255
    if (a === 0) continue
    for (let c = 0; c < 3; c++) base[i + c] = over[i + c] * a + base[i + c] * (1 - a)
    base[i + 3] = Math.max(base[i + 3], over[i + 3])
  }
  return base
}

const toPng = (raw, w, h) => sharp(raw, { raw: { width: w, height: h, channels: 4 } }).png()

// Mob skins always come from CE: mobs.js uses the classic 64x32 UVs that 1.21.5 changed.
const MOB_TEXTURES = ['cow', 'pig', 'sheep', 'sheep_fur', 'chicken']
async function emitMobTextures() {
  mkdirSync(join(OUT, 'entity'), { recursive: true })
  for (const n of MOB_TEXTURES) {
    await sharp(join(CE_SRC, 'entity', `${n}.png`)).ensureAlpha().png()
      .toFile(join(OUT, 'entity', `${n}.png`))
  }
}

async function cutOutBlack(src, out) {
  const { data, info } = await sharp(src).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  for (let i = 0; i < data.length; i += 4) {
    const lum = (data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114)
    data[i + 3] = Math.min(255, Math.round(lum * 1.25))
  }
  await toPng(data, info.width, info.height).toFile(out)
}
const emitMoonPhases = (src) => cutOutBlack(src, join(OUT, 'moon_phases.png'))

// Bounded concurrency. Unbounded Promise.all over ~800 libvips jobs is slower.
async function pooled(items, limit, fn) {
  let next = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) await fn(items[next++])
  })
  await Promise.all(workers)
}

// Derived materials: a shape mesh gets one material, so bamboo's cane and leaves are folded into one image. `stripe` copies columns.
const DERIVED = Object.entries(MATERIAL_RECIPES).filter(([, r]) => r.base)

const derivedSources = () => DERIVED.flatMap(([, r]) => (r.stripe ? [r.base, r.stripe.from] : [r.base]))

// Copies src columns from0.. onto dst columns x0..x1.
function stripe(dst, src, { x0, x1, from0 = x0 }) {
  for (let y = 0; y < TILE; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * TILE + x) * 4, j = (y * TILE + from0 + x - x0) * 4
      src.copy(dst, i, j, j + 4)
    }
  }
}

// Copies a w x h texel block from (sx, sy) to (dx, dy) within one tile.
function blit(buf, [sx, sy, dx, dy, w, h]) {
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const s = ((sy + y) * TILE + sx + x) * 4
      buf.copy(buf, ((dy + y) * TILE + dx + x) * 4, s, s + 4)
    }
  }
}

// REFI art whose layout differs from vanilla's, moved into vanilla's places so the
// vanilla uvs in src/blockMeshes.js read it. Each entry: [sx, sy, dx, dy, w, h].
// bamboo_stalk: REFI keeps the side in columns 0..3 like vanilla but draws its one
// 3x3 cap at (3, 0); vanilla reads the up cap at (13, 0) and the down cap at (13, 4).
// Bare canes sit on the opaque page, where a transparent texel draws black.
const REFI_RELAYOUT = {
  bamboo_stalk: [[3, 0, 13, 0, 3, 3], [3, 0, 13, 4, 3, 3]],
}

// `orient` code: a/b = along/against columns, c/d = along/against rows (src/cubeFacing.js).
function orient(src, code) {
  const dst = Buffer.alloc(src.length)
  const at = (ch, c, r) => (ch === 'a' ? c : ch === 'b' ? TILE - 1 - c : ch === 'c' ? r : TILE - 1 - r)
  for (let r = 0; r < TILE; r++) {
    for (let c = 0; c < TILE; c++) {
      const s = (at(code[1], c, r) * TILE + at(code[0], c, r)) * 4
      src.copy(dst, (r * TILE + c) * 4, s, s + 4)
    }
  }
  return dst
}

/**
 * Resolve every material name to a file path, per source.
 * Returns { path(name) -> file, substituted: Set<string> }.
 */
function resolver(dir, allowSubstitutes, alt = null) {
  const file = (n) => alt?.get(n) ?? join(dir, `${n}.png`)
  const substituted = new Map()
  const need = new Set(MATERIALS)
  for (const r of Object.values(MATERIAL_RECIPES)) if (r.overlay) need.add(r.overlay)
  for (const [name] of DERIVED) need.delete(name)
  for (const n of derivedSources()) need.add(n)

  const missing = []
  for (const name of need) {
    if (existsSync(file(name))) continue
    const s = allowSubstitutes && CE_SUBSTITUTES[name]
    if (!s) { missing.push(name); continue }
    if (!existsSync(file(s.from))) { missing.push(`${name} (via ${s.from})`); continue }
    substituted.set(name, s)
  }
  if (missing.length) {
    throw new Error(`no source texture for ${missing.length} material(s):\n  ${missing.join('\n  ')}`)
  }
  return { file, substituted }
}

async function decodeAll(dir, allowSubstitutes, alt = null) {
  const { file, substituted } = resolver(dir, allowSubstitutes, alt)
  const raw = new Map()
  const need = new Set(MATERIALS)
  for (const r of Object.values(MATERIAL_RECIPES)) if (r.overlay) need.add(r.overlay)
  for (const [name] of DERIVED) need.delete(name)
  for (const n of derivedSources()) need.add(n)

  await pooled([...need], 16, async (name) => {
    const s = substituted.get(name)
    const buf = await decode(file(s ? s.from : name))
    if (s) multiply(buf, s.mul)
    if (!s && alt?.has(name) && REFI_REGREY.has(name)) regreyed(buf)
    const moves = !s && alt?.has(name) ? REFI_RELAYOUT[name] ?? [] : []
    for (const m of moves) blit(buf, m)
    // REFI anti-aliases some cutout edges; snap alpha at 50% to match the shader cutoff.
    if (!s && alt?.has(name) && CUTOUT_NAMES.has(name)) {
      for (let i = 3; i < buf.length; i += 4) buf[i] = buf[i] >= 128 ? 255 : 0
    }
    raw.set(name, buf)
  })

  for (const [name, r] of DERIVED) {
    if (r.orient) continue
    const buf = Buffer.from(raw.get(r.base))
    stripe(buf, raw.get(r.stripe.from), r.stripe)
    raw.set(name, buf)
  }

  let tinted = 0
  for (const [name, recipe] of Object.entries(MATERIAL_RECIPES)) {
    const buf = raw.get(name)
    if (!buf) continue
    // `regrey`: wrongly pre-coloured art (CE's orange birch leaves) is greyed before tinting.
    if (recipe.tint && recipe.regrey && chroma(buf) >= GREY_ENOUGH_TO_TINT) regreyed(buf)
    if (recipe.tint && chroma(buf) < GREY_ENOUGH_TO_TINT) { multiply(buf, recipe.tint); tinted++ }
    if (recipe.alpha !== undefined) setAlpha(buf, recipe.alpha)
    if (recipe.overlay) {
      const over = Buffer.from(raw.get(recipe.overlay))
      if (recipe.overlayTint && chroma(over) < GREY_ENOUGH_TO_TINT) multiply(over, recipe.overlayTint)
      composite(buf, over)
    }
  }
  // Turned copies come from the finished base so tint and alpha match.
  for (const [name, r] of DERIVED) if (r.orient) raw.set(name, orient(raw.get(r.base), r.orient))
  const frames = new Map()
  let verified = 0
  for (const [name, anim] of Object.entries(ANIMATIONS)) {
    if (!raw.has(name)) continue
    const s = substituted.get(name)
    const bufs = await decodeFrames(file(s ? s.from : name), anim.frames)
    if (!s && alt?.has(name) && REFI_REGREY.has(name)) bufs.forEach(regreyed)
    if (!s && verifyMcmeta(dir, name, anim)) verified++
    const recipe = MATERIAL_RECIPES[name] || {}
    // Greyscale test on the untouched frame: `raw` was already tinted in place.
    const tint = recipe.tint && chroma(bufs[0]) < GREY_ENOUGH_TO_TINT
    for (const buf of bufs) {
      if (s) multiply(buf, s.mul)
      if (tint) multiply(buf, recipe.tint)
      if (recipe.alpha !== undefined) setAlpha(buf, recipe.alpha)
    }
    frames.set(name, bufs)
  }

  for (const [name, r] of DERIVED) {
    if (r.orient && frames.has(r.base)) frames.set(name, frames.get(r.base).map(b => orient(b, r.orient)))
  }

  // Standalone runs are optional (CE has no portal). A `pairedWith` run reuses its material's recipe and, when the file
  // is missing, its processed frames, so CE flow water matches still water.
  for (const [name, anim] of Object.entries(STANDALONE)) {
    const recipe = (anim.pairedWith && MATERIAL_RECIPES[anim.pairedWith]) || {}
    if (existsSync(file(name))) {
      const bufs = await decodeFrames(file(name), anim.frames)
      if (alt?.has(name) && REFI_REGREY.has(name)) bufs.forEach(regreyed)
      verifyMcmeta(dir, name, anim)
      const tint = recipe.tint && chroma(bufs[0]) < GREY_ENOUGH_TO_TINT
      for (const buf of bufs) {
        if (tint) multiply(buf, recipe.tint)
        if (recipe.alpha !== undefined) setAlpha(buf, recipe.alpha)
      }
      frames.set(name, bufs)
    } else if (anim.pairedWith && frames.has(anim.pairedWith)) {
      const src = frames.get(anim.pairedWith)
      frames.set(name, Array.from({ length: anim.frames },
        (_, i) => Buffer.from(src[i % src.length])))
    } else {
      const flat = Buffer.alloc(TILE * TILE * 4)
      for (let i = 0; i < flat.length; i += 4) {
        flat[i] = 94; flat[i + 1] = 27; flat[i + 2] = 152; flat[i + 3] = 200
      }
      frames.set(name, Array.from({ length: anim.frames }, () => Buffer.from(flat)))
    }
  }
  raw.frames = frames

  const frameCount = [...frames.values()].reduce((n, f) => n + f.length, 0)
  console.log(`  decoded ${raw.size} textures (${substituted.size} substituted, ${tinted} biome-tinted)`)
  if (alt) {
    const fromAlt = [...need].filter(n => alt.has(n))
    const fromBase = [...need].filter(n => !alt.has(n) && !substituted.has(n))
    console.log(`  coverage: ${fromAlt.length} REFI, ${fromBase.length} CE, ${substituted.size} CE recolours `
      + `(of ${need.size} block textures)`)
    if (process.env.TEXTURE_COVERAGE) {
      writeFileSync(process.env.TEXTURE_COVERAGE, JSON.stringify({
        refi: fromAlt.sort(), ce: fromBase.sort(), recolour: [...substituted.keys()].sort(),
      }, null, 1))
    }
  }
  console.log(`  ${frameCount} animation frames across ${frames.size} textures `
    + `(${verified} verified against .mcmeta)`)
  return raw
}

// Checks blocks.js's TRANSLUCENT list against the pixels. Warns rather than throws because CE alpha differs from vanilla 1.21.8.
function assertAlphaClasses(raw) {
  const bad = []
  for (const page of ATLAS_PAGES) {
    if (!page.hasAlpha) continue
    for (const name of page.names) {
      const buf = raw.get(name)
      let partial = false
      for (let i = 3; i < buf.length; i += 4) {
        if (buf[i] !== 0 && buf[i] !== 255) { partial = true; break }
      }
      if (partial !== page.blend) {
        bad.push(`${name} is ${partial ? 'translucent' : 'a cutout'} but sits on `
          + `${page.file}, the ${page.blend ? 'blend' : 'cutout'} page`)
      }
    }
  }
  for (const line of bad) console.log(`  WARNING: ${line}`)
  return bad
}

async function writeTextures(raw) {
  assertAlphaClasses(raw)
  const bases = DERIVED.filter(([, r]) => r.orient).map(([, r]) => r.base)
  await pooled([...new Set([...MATERIALS, ...bases])], 16, async (name) => {
    await toPng(raw.get(name), TILE, TILE).toFile(join(OUT, `${name}.png`))
  })

  // noa uploads a vertical strip as a sampler2DArray, so a page is its tiles' buffers concatenated.
  const layout = atlasLayout()
  for (const page of layout) {
    // Animation frames go after the page's materials so static indices never move and saves stay valid.
    const tiles = page.names.map(n => raw.get(n))
    for (const { name, frame } of page.extra) tiles.push(raw.frames.get(name)[frame])
    await toPng(Buffer.concat(tiles), TILE, TILE * tiles.length).toFile(join(OUT, page.file))
  }
  console.log(`  ${MATERIALS.length} textures, ${layout.length} atlas pages `
    + `(${layout.map(p => p.layers).join('+')} layers, `
    + `${layout.reduce((n, p) => n + p.extra.length, 0)} of them animation frames)`)
}

async function buildHeldAtlases(raw) {
  mkdirSync(join(OUT, 'held'), { recursive: true })
  const holdable = new Set(ITEMS.filter(i => i.places && !i.flat).map(i => i.places))
  const held = BLOCK_TYPES.filter(def => holdable.has(def.id) && !def.invisible)
  await pooled(held, 16, async (def) => {
    // 48x16 [side | top | bottom] strip, mapped by heldItem.js with faceUV.
    const [side, , top, bottom] = faceMaterials(def)
    const src = [raw.get(side), raw.get(top), raw.get(bottom)]
    const strip = Buffer.alloc(48 * TILE * 4)
    for (let y = 0; y < TILE; y++) {
      for (let t = 0; t < 3; t++) {
        src[t].copy(strip, (y * 48 + t * TILE) * 4, y * TILE * 4, (y + 1) * TILE * 4)
      }
    }
    await toPng(strip, 48, TILE).toFile(join(OUT, 'held', `${def.key}.png`))
  })
  console.log(`  ${held.length} held-item atlases`)
}

// UI sprites normalised to fixed names whether the source ships atlases or one file per sprite.
const UI_ATLAS_CROPS = {
  widgets: {
    hotbar: [0, 0, 182, 22],
    hotbar_selection: [0, 22, 24, 24],
    button: [0, 66, 200, 20],
    button_hover: [0, 86, 200, 20],
  },
  icons: {
    heart_empty: [16, 0, 9, 9], heart_full: [52, 0, 9, 9], heart_half: [61, 0, 9, 9],
    food_empty: [16, 27, 9, 9], food_full: [52, 27, 9, 9], food_half: [61, 27, 9, 9],
    xp_bg: [0, 64, 182, 5], xp_fill: [0, 69, 182, 5],
    // Verified against the vanilla sprites by luminance.
    armor_empty: [16, 9, 9, 9], armor_half: [25, 9, 9, 9], armor_full: [34, 9, 9, 9],
    air_full: [16, 18, 9, 9], air_bursting: [25, 18, 9, 9],
  },
  inventory: { inventory: [0, 0, 176, 166] },
}

const ui = (name) => join(UI, `${name}.png`)

async function uiFromAtlases(dir) {
  mkdirSync(UI, { recursive: true })
  for (const [atlas, crops] of Object.entries(UI_ATLAS_CROPS)) {
    const file = join(dir, `${atlas}.png`)
    for (const [name, [left, top, width, height]] of Object.entries(crops)) {
      await sharp(file).extract({ left, top, width, height }).png().toFile(ui(name))
    }
  }
  await deriveBlinkHearts()
  console.log(`  sliced ${Object.values(UI_ATLAS_CROPS).reduce((n, c) => n + Object.keys(c).length, 0)} UI sprites from atlases`)
}

// Damage-flash hearts for the atlas path. CE's slots copy the plain sprite, so opaque pixels are lerped 60% to white
// (this matches vanilla's blinking heart red).
async function deriveBlinkHearts() {
  for (const [from, to] of [
    ['heart_empty', 'heart_empty_blink'],
    ['heart_full', 'heart_full_blink'],
    ['heart_half', 'heart_half_blink'],
  ]) {
    const img = sharp(ui(from)).ensureAlpha()
    const { data, info } = await img.raw().toBuffer({ resolveWithObject: true })
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] === 0) continue
      for (let c = 0; c < 3; c++) data[i + c] = Math.round(data[i + c] + (255 - data[i + c]) * 0.6)
    }
    await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } })
      .png().toFile(ui(to))
  }
}

async function uiFromVanilla(jar, tmp) {
  mkdirSync(UI, { recursive: true })
  const SPRITES = {
    hotbar: 'gui/sprites/hud/hotbar', hotbar_selection: 'gui/sprites/hud/hotbar_selection',
    heart_full: 'gui/sprites/hud/heart/full', heart_half: 'gui/sprites/hud/heart/half',
    heart_empty: 'gui/sprites/hud/heart/container',
    heart_empty_blink: 'gui/sprites/hud/heart/container_blinking',
    heart_full_blink: 'gui/sprites/hud/heart/full_blinking',
    heart_half_blink: 'gui/sprites/hud/heart/half_blinking',
    food_full: 'gui/sprites/hud/food_full', food_half: 'gui/sprites/hud/food_half',
    food_empty: 'gui/sprites/hud/food_empty',
    xp_bg: 'gui/sprites/hud/experience_bar_background',
    xp_fill: 'gui/sprites/hud/experience_bar_progress',
    air_full: 'gui/sprites/hud/air', air_bursting: 'gui/sprites/hud/air_bursting',
    button: 'gui/sprites/widget/button', button_hover: 'gui/sprites/widget/button_highlighted',
  }
  execFileSync('unzip', ['-q', '-o', '-j', jar,
    ...Object.values(SPRITES).map(p => `assets/minecraft/textures/${p}.png`),
    'assets/minecraft/textures/gui/container/inventory.png', '-d', tmp])
  for (const [name, path] of Object.entries(SPRITES)) {
    copyFileSync(join(tmp, `${path.split('/').pop()}.png`), ui(name))
  }
  // The inventory GUI is the top-left 176x166 of the 256x256 container sheet.
  await sharp(join(tmp, 'inventory.png'))
    .extract({ left: 0, top: 0, width: 176, height: 166 }).png().toFile(ui('inventory'))
  console.log(`  extracted ${Object.keys(SPRITES).length + 1} UI sprites`)
}

function refiMaps() {
  const m = JSON.parse(readFileSync(join(REFI_SRC, 'mapping.json'), 'utf8'))
  // `refined:<file>` is one of the few Refined Textures files (awuuwa's REFI
  // fork, textures-src/refined/) that replace REFI's own; see its NOTICE.
  const path = (f) => (f.startsWith('refined:')
    ? join(ROOT, 'textures-src', 'refined', 'textures', `${f.slice(8)}.png`)
    : join(REFI_SRC, 'textures', `${f}.png`))
  const toMap = (o) => new Map(Object.entries(o).map(([k, f]) => [k, path(f)]))
  const blocks = toMap(m.blocks), items = toMap(m.items)
  const absent = [...blocks.values(), ...items.values()].filter(f => !existsSync(f))
  if (absent.length) throw new Error(`mapping.json names ${absent.length} missing REFI file(s):\n  ${absent.join('\n  ')}`)
  return { blocks, items }
}

// refi false: CE alone. refi true: REFI blocks and items over CE; GUI, effects, crack, sky, mobs and Steve stay CE.
async function fromCE(refi = false) {
  const R = refi ? refiMaps() : null
  const raw = await decodeAll(join(CE_SRC, 'block'), true, R?.blocks)
  await writeTextures(raw)
  await buildHeldAtlases(raw)

  for (const f of readdirSync(CE_SRC)) {
    if (f.endsWith('.png')) copyFileSync(join(CE_SRC, f), join(OUT, f))
  }
  // CC-BY-SA attribution ships with the textures, since public/ is what deploys.
  if (R) {
    writeFileSync(join(OUT, 'NOTICE.txt'), readFileSync(join(REFI_SRC, 'NOTICE.txt'), 'utf8')
      + '\n' + '-'.repeat(72) + '\n\n' + readFileSync(join(CE_SRC, 'NOTICE.txt'), 'utf8'))
  } else copyFileSync(join(CE_SRC, 'NOTICE.txt'), join(OUT, 'NOTICE.txt'))
  await emitMoonPhases(join(CE_SRC, 'moon_phases.png'))
  // CE's sun and moon are opaque discs on black; cut them out or they draw as squares.
  await cutOutBlack(join(CE_SRC, 'sun.png'), join(OUT, 'sun.png'))
  await cutOutBlack(join(CE_SRC, 'moon.png'), join(OUT, 'moon.png'))
  await emitMobTextures()

  await drawFlameParticle('flame')
  await deriveSpellStrip()
  console.log(`  effect icons: ${await emitCeEffectIcons()} of 39`)

  await uiFromAtlases(join(CE_SRC, 'gui'))

  const plankSrc = (mat) => {
    const ce = join(CE_SRC, 'block', `${mat}.png`)
    return !R && existsSync(ce) ? ce : join(OUT, `${mat}.png`)
  }
  const missingItems = await emitItems(async (name, from) => {
    if (R) {
      const hit = from === 'block' ? R.blocks.get(name) : R.items.get(name)
      if (hit) return hit
    }
    if (from === 'block') {
      const ce = join(CE_SRC, 'block', `${name}.png`)
      return existsSync(ce) || !existsSync(join(OUT, `${name}.png`)) ? ce : join(OUT, `${name}.png`)
    }
    const direct = join(CE_SRC, 'item', `${name}.png`)
    if (existsSync(direct)) return direct
    const sign = /^(\w+?)_(hanging_)?sign$/.exec(name)
    if (sign) {
      const [, w, hanging] = sign
      const mat = !hanging ? `${w}_planks`
        : w === 'crimson' || w === 'warped' ? `stripped_${w}_stem`
          : w === 'bamboo' ? 'stripped_bamboo_block' : `stripped_${w}_log`
      const src = plankSrc(mat)
      if (!existsSync(src)) return null
      mkdirSync(join(OUT, 'item'), { recursive: true })
      return deriveSignFromPlanks(src, join(OUT, 'item', `.tmp-${name}.png`),
        hanging ? HANGING_SIGN_SPRITE_MASK : SIGN_SPRITE_MASK)
    }
    const door = /^(\w+)_door$/.exec(name)
    if (door) {
      const mat = door[1] === 'iron' ? 'iron_block' : `${door[1]}_planks`
      const src = plankSrc(mat)
      if (!existsSync(src)) return null
      mkdirSync(join(OUT, 'item'), { recursive: true })
      return deriveSignFromPlanks(src, join(OUT, 'item', `.tmp-${name}.png`), DOOR_SPRITE_MASK)
    }
    const s = CE_ITEM_SUBSTITUTES[name]
    if (!s) return null
    const base = join(CE_SRC, 'item', `${s.from}.png`)
    if (!existsSync(base)) return null
    const tinted = join(OUT, 'item', `.tmp-${name}.png`)
    mkdirSync(join(OUT, 'item'), { recursive: true })
    const { data, info } = await sharp(base).ensureAlpha().raw()
      .toBuffer({ resolveWithObject: true })
    multiply(data, s.mul)
    await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } })
      .png().toFile(tinted)
    return tinted
  })
  for (const f of readdirSync(join(OUT, 'item'))) {
    if (f.startsWith('.tmp-')) rmSync(join(OUT, 'item', f))
  }
  if (missingItems.length) console.log(`  no CE art for: ${missingItems.join(' ')}`)

  await sharp(join(CE_SRC, 'gui', 'crafting_table.png'))
    .extract({ left: 0, top: 0, width: 176, height: 166 })
    .png().toFile(join(UI, 'crafting_table.png'))

  for (const [slot, art] of Object.entries(SLOT_HINT_SOURCE)) {
    const src = join(OUT, 'item', `${art}.png`)
    if (existsSync(src)) await deriveSlotHint(src, join(UI, `slot_${slot}.png`))
  }

  mkdirSync(SKINS, { recursive: true })
  await sharp(join(CE_SRC, 'entity', 'steve.png')).ensureAlpha().png().toFile(join(SKINS, 'default.png'))
  console.log(R ? 'built from REFI Textures over Pixel Perfection CE' : 'built from Pixel Perfection CE')
}

async function fromVanilla() {
  const versions = join(homedir(), 'Library', 'Application Support', 'minecraft', 'versions')
  if (!existsSync(versions)) throw new Error(`no Minecraft install found at ${versions}`)
  // Prefer 1.21.8, the fidelity audit target (26.x moved the sun/moon art). --mc=<version> overrides.
  const releases = readdirSync(versions)
    .filter(v => /^\d+\.\d+(\.\d+)?$/.test(v) && existsSync(join(versions, v, `${v}.jar`)))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
  const want = arg('mc', '1.21.8')
  const picked = releases.includes(want) ? want : releases.pop()
  if (!picked) throw new Error('no release jar found (only snapshots?)')

  const jar = join(versions, picked, `${picked}.jar`)
  const tmp = join(tmpdir(), `mcjar-${process.pid}`)
  rmSync(tmp, { recursive: true, force: true })
  mkdirSync(tmp, { recursive: true })

  // Unzip the whole block dir: unzip fails the run if any single pattern matches nothing.
  execFileSync('unzip', ['-q', '-o', '-j', jar, 'assets/minecraft/textures/block/*', '-d', tmp])
  execFileSync('unzip', ['-q', '-o', '-j', jar,
    'assets/minecraft/textures/environment/sun.png',
    'assets/minecraft/textures/environment/moon_phases.png',
    'assets/minecraft/textures/particle/flame.png',
    'assets/minecraft/textures/particle/effect_*.png',
    'assets/minecraft/textures/colormap/grass.png', '-d', tmp])

  const t = (n) => join(tmp, `${n}.png`)

  // Plains grass colour from the colormap at temperature 0.8, downfall 0.4, pixel (51, 173). blocks.js hardcodes it for CE.
  const cmap = await sharp(t('grass')).raw().toBuffer({ resolveWithObject: true })
  const px = (51 + 173 * cmap.info.width) * cmap.info.channels
  const tint = [cmap.data[px], cmap.data[px + 1], cmap.data[px + 2]]
  console.log(`  biome tint from colormap: rgb(${tint.join(', ')})`)
  MATERIAL_RECIPES.grass_block_top.tint = tint
  MATERIAL_RECIPES.grass_block_side.overlayTint = tint

  const raw = await decodeAll(tmp, false)
  await writeTextures(raw)
  await buildHeldAtlases(raw)

  // Ten destroy stages as the 16x160 strip crackOverlay.js expects, flattened to a black alpha mask.
  const frames = await Promise.all(Array.from({ length: 10 }, (_, i) => decode(t(`destroy_stage_${i}`))))
  const strip = Buffer.alloc(TILE * 160 * 4)
  frames.forEach((f, i) => {
    for (let p = 0; p < TILE * TILE; p++) {
      const o = (i * 256 + p) * 4
      strip[o] = 0; strip[o + 1] = 0; strip[o + 2] = 0; strip[o + 3] = f[p * 4 + 3]
    }
  })
  await toPng(strip, TILE, 160).toFile(join(OUT, 'crack.png'))

  // Sun and moon ship without alpha (Minecraft blends additively); alpha from luminance gives the same look with plain blending.
  const alphaFromLuminance = async (input, out) => {
    const { data, info } = await sharp(input).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    for (let i = 0; i < data.length; i += 4) {
      const lum = (data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114)
      data[i + 3] = Math.min(255, Math.round(lum * 1.25))
    }
    await toPng(data, info.width, info.height).toFile(out)
  }

  await alphaFromLuminance(t('sun'), join(OUT, 'sun.png'))
  const moon = await sharp(t('moon_phases')).metadata()
  const cell = Math.floor(moon.width / 4)
  const moonCell = await sharp(t('moon_phases'))
    .extract({ left: 0, top: 0, width: cell, height: cell }).png().toBuffer()
  await alphaFromLuminance(moonCell, join(OUT, 'moon.png'))
  await emitMoonPhases(t('moon_phases'))
  await emitMobTextures()

  await emitParticle(t('flame'), 'flame')
  await emitSpellStrip(tmp)
  console.log(`  effect icons: ${await emitEffectIcons(jar, tmp)} of 39`)

  for (const f of ['cloud.png', 'hand.png']) copyFileSync(join(CE_SRC, f), join(OUT, f))

  await uiFromVanilla(jar, tmp)

  const itemTmp = join(tmp, 'item')
  const blockTmp = join(tmp, 'block')
  mkdirSync(itemTmp, { recursive: true })
  mkdirSync(blockTmp, { recursive: true })
  execFileSync('unzip', ['-q', '-o', '-j', jar, 'assets/minecraft/textures/item/*', '-d', itemTmp])
  execFileSync('unzip', ['-q', '-o', '-j', jar, 'assets/minecraft/textures/block/*', '-d', blockTmp])
  const missingItems = await emitItems(async (name, from) => {
    const src = join(from === 'block' ? blockTmp : itemTmp, `${name}.png`)
    return existsSync(src) ? src : null
  })
  if (missingItems.length) console.log(`  missing from jar: ${missingItems.join(' ')}`)

  execFileSync('unzip', ['-q', '-o', '-j', jar,
    'assets/minecraft/textures/gui/sprites/hud/armor_full.png',
    'assets/minecraft/textures/gui/sprites/hud/armor_half.png',
    'assets/minecraft/textures/gui/sprites/hud/armor_empty.png',
    'assets/minecraft/textures/gui/container/crafting_table.png',
    ...Object.keys(SLOT_HINT_SOURCE).map(n =>
      `assets/minecraft/textures/gui/sprites/container/slot/${n}.png`), '-d', tmp])
  for (const n of ['armor_full', 'armor_half', 'armor_empty']) {
    copyFileSync(join(tmp, `${n}.png`), join(UI, `${n}.png`))
  }
  for (const n of Object.keys(SLOT_HINT_SOURCE)) {
    const src = join(tmp, `${n}.png`)
    if (existsSync(src)) copyFileSync(src, join(UI, `slot_${n}.png`))
  }
  await sharp(join(tmp, 'crafting_table.png'))
    .extract({ left: 0, top: 0, width: 176, height: 166 })
    .png().toFile(join(UI, 'crafting_table.png'))

  // Default skin is 64x64 classic (4px arms), matching playerModel.js UVs.
  mkdirSync(SKINS, { recursive: true })
  execFileSync('unzip', ['-q', '-o', '-j', jar,
    'assets/minecraft/textures/entity/player/wide/steve.png', '-d', tmp])
  await sharp(join(tmp, 'steve.png')).ensureAlpha().png().toFile(join(SKINS, 'default.png'))

  rmSync(tmp, { recursive: true, force: true })
  console.log(`extracted vanilla textures from Minecraft ${picked}`)
  console.log('\n  These are Mojang assets. Fine on your own machine; do NOT')
  console.log('  commit them or deploy them publicly. public/textures/ is')
  console.log('  gitignored so this stays hard to do by accident.\n')
}


// Evan's skin, from skins-src/jollyboys/ (see SOURCE.txt). Whether the Mojang cape may be served is open
// (docs/DEPLOYMENT.md), so --no-cape builds without it.
const wantsCape = !process.argv.includes('--no-cape')
const EVAN_SRC = join(ROOT, 'skins-src', 'jollyboys')

// Legacy 64x32 to 64x64, from SkinTextureDownloader.processLegacySkin. Rows are [srcX, srcY, dx, dy, w, h], copied flipped.
const LEGACY_LIMB_COPIES = [
  [4, 16, 16, 32, 4, 4], [8, 16, 16, 32, 4, 4],
  [0, 20, 24, 32, 4, 12], [4, 20, 16, 32, 4, 12],
  [8, 20, 8, 32, 4, 12], [12, 20, 16, 32, 4, 12],
  [44, 16, -8, 32, 4, 4], [48, 16, -8, 32, 4, 4],
  [40, 20, 0, 32, 4, 12], [44, 20, -8, 32, 4, 12],
  [48, 20, -16, 32, 4, 12], [52, 20, -8, 32, 4, 12],
]

// Base regions vanilla forces opaque after conversion; a transparent pixel there is a hole.
const BASE_LAYER_REGIONS = [
  [0, 0, 32, 16],
  [0, 16, 64, 16],
  [16, 48, 16, 16],
  [32, 48, 16, 16],
]

async function emitEvanSkin() {
  const src = join(EVAN_SRC, 'skin.png')
  const meta = await sharp(src).metadata()
  const legacy = meta.height === 32
  if (meta.width !== 64 || (meta.height !== 32 && meta.height !== 64)) {
    throw new Error(`skins-src/jollyboys/skin.png is ${meta.width}x${meta.height}, not a skin`)
  }

  const px = Buffer.alloc(64 * 64 * 4)
  const { data } = await sharp(src).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  data.copy(px, 0, 0, Math.min(data.length, 64 * 64 * 4))

  const at = (x, y) => (y * 64 + x) * 4
  if (legacy) {
    for (const [sx, sy, dx, dy, w, h] of LEGACY_LIMB_COPIES) {
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          px.copy(px, at(sx + dx + x, sy + dy + y),
            at(sx + w - 1 - x, sy + y), at(sx + w - 1 - x, sy + y) + 4)
        }
      }
    }
  }
  for (const [x0, y0, w, h] of BASE_LAYER_REGIONS) {
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) px[at(x, y) + 3] = 255
  }
  // Vanilla's doNotchTransparencyHack is skipped: playerModel.js draws no overlay layer.
  await toPng(px, 64, 64).toFile(join(SKINS, 'evan.png'))
  return legacy
}

const started = Date.now()
rmSync(STAGE, { recursive: true, force: true })
mkdirSync(OUT, { recursive: true })
if (source === 'vanilla') await fromVanilla()
else if (source === 'refi') await fromCE(true)
else if (source === 'ce') await fromCE()
else throw new Error(`unknown texture source "${source}" (vanilla, refi or ce)`)

writeFileSync(join(OUT, '.source'), source)

const wasLegacy = await emitEvanSkin()
if (wantsCape) {
  await sharp(join(EVAN_SRC, 'cape.png')).ensureAlpha().png().toFile(join(SKINS, 'evan-cape.png'))
}
console.log(`  evan skin: ${wasLegacy ? '64x32 legacy, converted to 64x64' : '64x64'}`
  + `, cape ${wantsCape ? 'included (LOCAL ONLY -- see docs/DEPLOYMENT.md)' : 'excluded'}`)

// Swap the staged build in; renames are near-instant for a running dev server.
for (const name of ['textures', 'ui', 'skins']) {
  const live = join(PUBLIC, name)
  const staged = join(STAGE, name)
  if (!existsSync(staged)) continue
  const old = `${live}.old`
  rmSync(old, { recursive: true, force: true })
  if (existsSync(live)) renameSync(live, old)
  renameSync(staged, live)
  rmSync(old, { recursive: true, force: true })
}
rmSync(STAGE, { recursive: true, force: true })
console.log(`active texture source: ${source} (${((Date.now() - started) / 1000).toFixed(1)}s)`)
