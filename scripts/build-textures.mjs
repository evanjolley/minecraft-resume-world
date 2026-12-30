#!/usr/bin/env node
/*
 * Builds public/textures/ from a chosen source.
 *
 *   npm run textures            -> rebuild whatever is already installed
 *   npm run textures:refi       -> REFI blocks/items + Pixel Perfection CE for
 *                                  the rest (committed, CC-BY-SA-4.0; the deploy set)
 *   npm run textures:ce         -> Pixel Perfection CE only (committed, CC-BY-SA-4.0)
 *   npm run textures:vanilla    -> your own Minecraft install
 *
 * The plain `textures` script deliberately names no source, so it means
 * "build this again" rather than "switch to CE". It used to mean the latter,
 * and running it to check an unrelated change to this file silently replaced
 * a developer's vanilla textures with CE -- a five-second command that undoes
 * a deliberate choice and says nothing about it. Switching sources is now
 * something you can only ask for by name.
 *
 * public/textures/ is generated and gitignored. That split exists for one
 * reason: Mojang's textures are not redistributable. Extracting them from a
 * copy of Minecraft you own, onto your own machine, is fine; committing them
 * to a public repo or serving them from a public site is redistribution.
 * Keeping the output untracked makes the wrong thing hard to do by accident.
 *
 * The list of textures to produce is NOT kept here. It's imported from
 * src/blocks.js, which is the same list noa registers materials from, so a
 * block cannot reference a texture the build doesn't know to produce. The
 * previous arrangement duplicated the names in both files and only found out
 * they'd drifted when a block rendered as missing-texture checkerboard.
 *
 * Three artifacts come out of one decode pass:
 *   - textures/<name>.png    one per material, for blockIcon.js's CSS cubes
 *   - textures/atlasN.png    vertical strips noa uploads as sampler2DArray
 *   - textures/held/<key>.png  48x16 [side|top|bottom] strips for heldItem.js
 */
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
/* WORLD_PUBLIC_DIR redirects the output, so `npm run build:deploy` can build
 * the redistributable set in a staging copy and never touch the developer's
 * own public/ (which may hold local vanilla assets). See scripts/build-deploy.mjs. */
const PUBLIC = process.env.WORLD_PUBLIC_DIR || join(ROOT, 'public')
const CE_SRC = join(ROOT, 'textures-src', 'ce')
/*
 * REFI Textures (MysticTempest, CC BY-SA 4.0), the public build's block and
 * item source since 2026-12-30. Its palette is far closer to vanilla than
 * CE's browns, and it draws the 1.17+ blocks CE predates, so most of the
 * CE_SUBSTITUTES recolours below stop being needed under `--source=refi`.
 * The files keep their upstream Luanti names; mapping.json says which vanilla
 * name each one draws. Anything unmapped falls through to CE exactly as before,
 * so `refi` is "CE with REFI on top", never a world with holes in it.
 * Road not taken: renaming the files to vanilla names on import. The upstream
 * names make every file traceable to its source path without a lookup.
 */
const REFI_SRC = join(ROOT, 'textures-src', 'refi')

/*
 * Output is built into a staging directory and swapped in at the end.
 *
 * Building in place meant deleting public/textures first and regenerating it
 * over several seconds, during which a running dev server 404s every texture
 * and the world renders as missing-texture checkerboard. Staging reduces that
 * window to a directory rename.
 */
const STAGE = join(PUBLIC, '.build')
const OUT = join(STAGE, 'textures')
const UI = join(STAGE, 'ui')
const SKINS = join(STAGE, 'skins')

// Records which source produced the current build, so `npm install` can
// rebuild the SAME one instead of silently reverting a vanilla build to CE.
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

/*
 * --ensure is what postinstall runs. If a usable build is already present it
 * does nothing at all, so installing a dependency never disturbs the textures
 * a developer deliberately chose.
 *
 * "Usable" used to mean "more than five files exist", which was true of a
 * build made before the palette grew -- so pulling new blocks and running
 * `npm install` left the old textures in place and every new material
 * resolved to a 404. The check is now against what blocks.js actually asks
 * for: every atlas page present, and at least as many PNGs as materials.
 */
/*
 * Item sprites and the GUI art that only crafting/armor needs.
 *
 * `resolve(name, from)` differs per source, so both paths share this and only
 * supply the lookup. Items are flat 16x16 sprites, unlike blocks -- they are
 * NOT atlas pages, because they're drawn by the DOM inventory rather than by
 * the terrain shader.
 */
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
    // A missing sprite is a reportable gap, not a crash. One absent file
    // used to take the whole build down and leave public/ half-written.
    if (!src || !existsSync(src)) { missing.push(name); continue }
    // Same first-square-frame rule as blocks: some item textures are
    // vertical animation strips.
    const meta = await sharp(src).metadata()
    const frame = Math.min(meta.width, meta.height)
    await sharp(src).extract({ left: 0, top: 0, width: frame, height: frame })
      .resize(TILE, TILE, { kernel: 'nearest' }).ensureAlpha()
      .png().toFile(join(dir, `${name}.png`))
  }
  return missing
}

/* ------------------------------------------------------------------ *
 * MULTI-LAYER ITEM SPRITES, which arrived with potions and which vanilla has
 * had all along.
 *
 * `models/item/potion.json` is an `item/generated` with TWO textures:
 *
 *   layer0  item/potion_overlay   the liquid, greyscale, TINTED at render time
 *   layer1  item/potion           the glass bottle, full colour, untinted
 *
 * The liquid is underneath and the glass goes over it, which is why a potion
 * reads as a coloured fluid seen THROUGH glass rather than as a coloured
 * bottle. Vanilla decides the tint at runtime from the item's
 * `potion_contents` component; here the tint is baked in at build time and one
 * finished PNG comes out per potion colour.
 *
 * WHY BAKE IT. Three renderers draw an item sprite in this world -- the DOM
 * inventory, heldItem.js's extruded mesh and itemEntity.js's floating plane --
 * and each of them takes a URL. Tinting at runtime means teaching all three
 * about a second layer and a colour, in files two other agents own. Baking
 * means they keep taking one URL and never learn that potions exist.
 *
 * The cost is one PNG per distinct colour rather than two PNGs total: 17
 * bottles and 17 splash bottles at 16x16, which is about 6 KB of build output.
 * The extended and enhanced variants of a potion share their base's colour
 * (they are the same effect at a different length or strength), so they share
 * a sprite -- see POTION_SPRITE in items.js.
 *
 * Rejected: a CSS filter over a greyscale layer in the inventory. `filter`
 * can hue-rotate but cannot multiply by an arbitrary RGB, so the colour would
 * be approximate in exactly the way the effect colours are not allowed to be,
 * and it would still leave the other two renderers untinted.
 * ------------------------------------------------------------------ */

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

/*
 * The empty-slot hints Minecraft draws in armor and offhand slots. Those live
 * at gui/sprites/container/slot/ from 1.20.2, which CE (pack_format 6)
 * predates entirely -- so for CE they're derived from that pack's own armor
 * item art: desaturated, darkened and made translucent, which is what the
 * vanilla hints look like anyway.
 */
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

/*
 * textures/particle/. The first output here that is not a block face, an item
 * sprite or a piece of GUI, and it exists because a torch's flame is a
 * PARTICLE, not an animated texture -- block/torch.png in 1.21.8 is a plain
 * 16x16 with no .mcmeta beside it, and every frame of motion you see on a lit
 * torch comes from TorchBlock.animateTick spawning particle/flame.png.
 *
 * Kept at its native 8x8 rather than resized to TILE. Everything else here is
 * normalised to 16x16 so it can be packed into an atlas page the terrain
 * shader indexes by layer; a particle is drawn by particles.js from its own
 * standalone texture, so there is no page to fit and nothing to gain from
 * doubling it. Resizing a 4-pixel-wide flame with a nearest kernel also
 * doubles the cost of a mistake in the UV maths from invisible to obvious.
 */
async function emitParticle(src, out) {
  mkdirSync(join(OUT, 'particle'), { recursive: true })
  // ensureAlpha because the flame ships RGBA but CE's derived one comes out of
  // a crop, and a particle with no alpha channel draws as a black square.
  await sharp(src).ensureAlpha().png().toFile(join(OUT, 'particle', `${out}.png`))
}

/*
 * textures/mob_effect/ -- the 39 status-effect icons the HUD blits.
 *
 * WHY THE WHOLE DIRECTORY, rather than a list of the 39 names. effects.js
 * already holds that list and this script cannot import it (it is browser
 * code, and it pulls in physics.js and blocks.js behind it). Writing the
 * names out a second time creates two lists that have to agree, and the one
 * in this file would be the one nobody updates the day Mojang adds a
 * fortieth effect. The jar's directory IS the list, so it is copied whole --
 * 39 files and 8 KB, which is less than one block texture.
 *
 * Kept at native 18x18, which is not a typo for 16. Effect icons are the one
 * piece of vanilla art that is not on the 16-pixel grid: Gui.renderEffects
 * blits them into a 24x24 frame at a 3-pixel inset, so 18 is the real size
 * and hud.js's EFFECT_ICON already says so.
 *
 * Rejected: packing them into an atlas page like the block textures. The
 * atlas exists so the terrain shader can index a layer; these are drawn by
 * the DOM as 39 separate <div> backgrounds, so a page would have to be
 * unpacked again in CSS for nothing.
 */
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

/*
 * textures/mob_effect/ for the CE build, the one the deployed site ships.
 *
 * Until this existed the CE build had NO mob_effect/ at all, so production
 * 404ed hud.js's probe and every status effect drew as a coloured square with
 * a numeral, while dev (usually vanilla) looked right. test/160-deploy-404
 * is the spec that would have caught it.
 *
 * Pixel Perfection CE has 32 of the 39 icons, at vanilla's native 18x18
 * (textures-src/ce/mob_effect/, copied unmodified). The other seven arrived
 * after 1.16 and are colour-shifted from the nearest CE icon, the same
 * "right family, wrong pack" rule CE_SUBSTITUTES uses for blocks: greyed to
 * luminance, then multiplied by the effect's own colour from effects.js.
 * Rejected: drawing new glyphs by hand. They would be art in nobody's style,
 * and a recoloured CE icon is at least CE's.
 */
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
      // Luminance, brightened so the multiply lands near the target colour.
      const l = Math.min(255, (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) * 1.6)
      data[i] = data[i + 1] = data[i + 2] = l
    }
    multiply(data, tint)
    await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } })
      .png().toFile(join(out, `${name}.png`))
  }
  return readdirSync(out).length
}

/*
 * The spell mote's sprite strip, for the effect swirl.
 *
 * WHAT ENTITY_EFFECT ACTUALLY LOOKS LIKE, because this is the detail the
 * first version of the swirl guessed at and got backwards. It is NOT a soft
 * radial blob. `assets/minecraft/particles/entity_effect.json` names eight
 * 8x8 sprites and every one of them is a hollow RING OUTLINE at a different
 * diameter -- effect_0 is a two-pixel speck, effect_7 is a ring that fills
 * the tile. SpellParticle picks the frame from its own age
 * (`setSpriteFromAge`), so a mote is an animation, not a still.
 *
 * AND THE LIST IS IN REVERSE. entity_effect.json lists effect_7 FIRST and
 * effect_0 last:
 *
 *     { "textures": [ "minecraft:effect_7", ..., "minecraft:effect_0" ] }
 *
 * so index 0 -- which is age 0 -- is the BIGGEST ring, and the mote collapses
 * inward to a dot as it dies. That is the whole motion, and it is the
 * opposite of the "grow and fade" a blob implies.
 *
 * So the strip is written in the JSON'S OWN ORDER, 8 frames stacked into one
 * 8x64 column: age frame 0 is the FIRST 8 rows of the PNG, and the file reads
 * top-to-bottom as the animation plays.
 *
 * THAT IS ALL THIS FUNCTION PROMISES, and the sentence that used to be here
 * -- "particles.js indexes it straight off age with no reversal at its end"
 * -- was wrong and cost a shipped bug. particles.js samples with invertY, so
 * V=0 is the BOTTOM row of this image; turning an age frame into a V takes a
 * flip, and that flip lives in particles.js's frameV, next to the invertY
 * that causes it. DO NOT ALSO REVERSE THE ORDER HERE to compensate -- two
 * reversals is the original bug, where every mote expanded instead of
 * collapsing. Same trap for deriveSpellStrip below, which writes the CE
 * version of this same strip in this same order.
 *
 * ONE TEXTURE, not eight. particles.js keys a pooled system by texture name,
 * so eight files would be eight meshes and eight draw calls for one effect,
 * and a mote would have to migrate between them as it aged.
 */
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

/*
 * CE has no particle/ directory at all. It is a pack_format 6 pack and it
 * never redrew Mojang's particle sheet, so there is nothing to copy. The
 * flame is therefore cropped out of CE'S OWN TORCH -- x 4..11, y 0..7, which
 * on that texture is the burning end and no stick at all (the post starts at
 * y = 8) -- giving an 8x8 sprite, exactly the size vanilla's flame particle
 * is. Same "right family, wrong pack" rule every CE block substitute above
 * follows, and a crop of a CC-BY-SA texture is CC-BY-SA.
 *
 * Rejected: generating a soft orange blob procedurally. It would look better
 * in isolation and wrong next to CE's torch, which is the only thing it is
 * ever seen against -- and a hand-tuned gradient is new art pretending to be
 * a derivative, which is exactly what NOTICE.txt should not have to cover.
 */
async function deriveParticleFromTorch(torchPng, out) {
  mkdirSync(join(OUT, 'particle'), { recursive: true })
  await sharp(torchPng).ensureAlpha()
    .extract({ left: 4, top: 0, width: 8, height: 8 })
    .png().toFile(join(OUT, 'particle', `${out}.png`))
}

/*
 * The same strip for CE, drawn rather than copied -- and this is the one
 * place in this file where that is defensible.
 *
 * CE has no particle/ directory, which is the hole deriveParticleFromTorch
 * above already works around by cropping CE's own torch. There is nothing to
 * crop here: no pack_format 6 texture is a spell mote, and the flame is the
 * wrong shape, the wrong colour and the wrong size.
 *
 * What saves it from being "new art pretending to be a derivative" is that a
 * spell mote is not art. Vanilla's eight frames are eight HOLLOW CIRCLES at
 * diameters 2, 3, 4, 5, 6, 7, 8, 8 -- the shape is fully described by its own
 * geometry, which is the same argument this file makes for the sun's alpha
 * mask. Mojang's are hand-drawn and a pixel wobbly; these are the circle they
 * are wobbling around, in the same order, at the same sizes.
 *
 * WHITE, and the alpha carries the shape. particles.js multiplies this by the
 * per-particle vertex colour, so any tint baked in here would multiply
 * against all 39 effect colours and darken every one of them.
 */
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
        // On the ring, not inside it: vanilla's frames are outlines, and a
        // filled disc is the blob this whole change exists to stop drawing.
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

/* ------------------------------------------------------------------ *
 * THE SIGN ITEM SPRITE, for CE only.
 *
 * Vanilla ships `item/oak_sign.png` and fromVanilla() below picks it up with
 * no special case at all -- it is an ordinary `item/` sprite and the jar's
 * whole item directory is already unzipped. This exists because CE DOES NOT
 * HAVE ONE, in either directory: `textures-src/ce/item/` is an 89-file subset
 * with nothing sign-shaped in it, and CE has no `entity/` beyond steve.png,
 * which is the same hole that made the torch's flame a crop of CE's own torch
 * (deriveParticleFromTorch above). Without this the deployed build -- which
 * is the CE one -- would hold a sign whose sprite 404s in three renderers.
 *
 * So the SILHOUETTE is vanilla's, read straight off its own sprite's alpha
 * channel (a 13x9 board at y 2..10, on a 3x5 post at x 7..9), and the PIXELS
 * are CE's oak planks. That is not a coincidence dressed up as a rule: the
 * board this world actually renders is cut from `oak_planks` too, by the same
 * slice every slab uses (blocks.js's sign note). The CE item therefore shows
 * the material the CE block is made of, which is the strongest version of the
 * "right family, wrong pack" rule the substitutes above already follow.
 *
 * Rejected: drawing a sign by hand at 16x16. It would look better and it is
 * new art pretending to be a derivative -- the exact thing the flame's note
 * refuses, and the thing NOTICE.txt should not have to cover.
 *
 * Rejected: colour-shifting some other CE item through CE_ITEM_SUBSTITUTES,
 * which is how every other gap here is filled. Nothing in that 89-file subset
 * is a board on a post; a tinted stick is a worse lie than a real plank in
 * the right outline.
 */
const SIGN_SPRITE_MASK = { board: [2, 2, 13, 9], post: [7, 11, 3, 5] }

/* The door item (vanilla item/<wood>_door.png): an 8 px wide door, full height. */
const DOOR_SPRITE_MASK = { door: [4, 0, 8, 16] }
/* The hanging sign item (vanilla item/<wood>_hanging_sign.png): two chains over a 14x10 board. */
const HANGING_SIGN_SPRITE_MASK = { chainL: [3, 1, 2, 4], chainR: [11, 1, 2, 4], board: [1, 5, 14, 10] }

async function deriveSignFromPlanks(planksPng, out, mask = SIGN_SPRITE_MASK) {
  const { data, info } = await sharp(planksPng).ensureAlpha()
    .resize(TILE, TILE, { kernel: 'nearest' })
    .raw().toBuffer({ resolveWithObject: true })
  // Start fully transparent and copy the plank pixel back in where vanilla's
  // sprite has one, so the plank art keeps its own position and grain rather
  // than being stretched into the outline.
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
  // Without this, switching sources after items existed leaves the old
  // item sprites in place and they silently belong to the wrong pack.
  const itemDir = join(dir, 'item')
  if (!existsSync(itemDir)) return false
  if (readdirSync(itemDir).length < ITEM_TEXTURES.length) return false
  // Same reasoning one line up, for the directory that arrived after it: a
  // build made before particle/ existed is complete by every other test here,
  // and leaving it alone means every torch in the world 404s its flame.
  if (!existsSync(join(dir, 'particle', 'flame.png'))) return false
  // Same again for the two directories potions brought. A build from before
  // them passes every test above and leaves the HUD drawing coloured squares
  // and the swirl 404ing its sprite, which is exactly the shape of bug the
  // two lines above already exist to catch.
  if (!existsSync(join(dir, 'particle', 'spell.png'))) return false
  // And again for the moon's phases and the mobs' skins.
  if (!existsSync(join(dir, 'moon_phases.png'))) return false
  if (!existsSync(join(dir, 'entity', 'chicken.png'))) return false
  // Both sources now ship effect icons; a CE build from before they did
  // passes every other test here and leaves production drawing swatches.
  if (!existsSync(join(dir, 'mob_effect', 'speed.png'))) return false
  return readdirSync(dir).filter(f => f.endsWith('.png')).length >= MATERIALS.length
}

if (ensureOnly && looksComplete()) {
  console.log(`textures already built from "${source}" -- leaving them alone`)
  process.exit(0)
}

const TILE = 16

/* ------------------------------------------------------------------ *
 * Pixel Perfection CE is a pack_format 6 (Minecraft 1.16) pack, so it
 * predates Caves & Cliffs, copper, deepslate, mangrove/cherry/pale oak,
 * bamboo wood, sculk and froglights. 95 of the 427 materials have no
 * CE original at all.
 *
 * The alternative was to skip those blocks under CE -- but block ids are
 * world data, so a block that exists under one source and not the other
 * means saved builds decode differently depending on which textures you
 * happen to have. So every block exists under both sources, and the ones
 * CE can't draw get a colour-multiplied derivative of the nearest CE
 * texture instead. It reads as "the right family, wrong pack" rather than
 * as a bug, and derivatives of a CC-BY-SA pack are themselves CC-BY-SA,
 * which is recorded in textures-src/ce/NOTICE.txt.
 *
 * `mul` is a per-channel multiplier expressed as an 8-bit colour, the same
 * operation Minecraft's own biome tinting uses. [255,255,255] is a copy.
 * ------------------------------------------------------------------ */

const DEEPSLATE = [140, 148, 160]
const DEEPSLATE_DARK = [112, 120, 134]
const TUFF = [198, 204, 188]
const COPPER = [255, 150, 110]
const EXPOSED = [215, 165, 135]
const WEATHERED = [150, 200, 165]
const OXIDIZED = [110, 215, 180]

const sub = (from, mul = [255, 255, 255]) => ({ from, mul })

/*
 * Items CE has no art for, same reasoning as the block substitutes: dropping
 * them would make item ids mean different things depending on which texture
 * source you built with, and ids are save data. Colour-shifted from the
 * nearest CE item instead -- "right family, wrong pack" rather than blank.
 */
/*
 * Which item's art each empty armor/offhand slot hint is derived from, for
 * sources that predate gui/sprites/container/slot/ (added in 1.20.2).
 * Vanilla has the real sprites and uses these names directly.
 */
const SLOT_HINT_SOURCE = {
  helmet: 'iron_helmet',
  chestplate: 'iron_chestplate',
  leggings: 'iron_leggings',
  boots: 'iron_boots',
  shield: 'iron_ingot',   // no flat shield sprite exists; vanilla renders it 3D
}

const CE_ITEM_SUBSTITUTES = {
  /*
   * The filled buckets. CE predates them (its `item/` has `bucket.png` and
   * nothing else bucket-shaped), and a multiply is the only honest thing left:
   * it tints the WHOLE bucket rather than just the fluid inside it, so a CE
   * build shows a blue bucket and an orange one instead of a grey bucket with
   * a fluid in it. Readable at 16px, which is the bar -- and the alternative,
   * compositing CE's own water_still over the lower half, is a hand-drawn
   * sprite pretending to be a derived one.
   */
  water_bucket: sub('bucket', [90, 150, 255]),
  lava_bucket: sub('bucket', [255, 130, 40]),
  copper_ingot: sub('gold_ingot', [200, 115, 75]),
  raw_copper: sub('gold_ingot', [190, 110, 80]),
  raw_iron: sub('iron_ingot', [215, 175, 155]),
  raw_gold: sub('gold_ingot', [235, 195, 90]),
  amethyst_shard: sub('diamond', [190, 130, 235]),
}

const CE_SUBSTITUTES = {
  // Caves & Cliffs stone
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

  // Deepslate, which is stone's palette shifted cold and dark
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

  // Soil
  rooted_dirt: sub('dirt', [232, 226, 220]),
  mud: sub('dirt', [150, 150, 165]),
  packed_mud: sub('coarse_dirt', [215, 197, 178]),
  mud_bricks: sub('bricks', [190, 235, 215]),

  // Ores. The deepslate ones are the CE ore with deepslate's shift on top,
  // which keeps the ore speckles reading as the right mineral.
  copper_ore: sub('iron_ore', [255, 190, 150]),
  ...Object.fromEntries(['coal', 'iron', 'gold', 'redstone', 'lapis', 'diamond', 'emerald']
    .map(o => [`deepslate_${o}_ore`, sub(`${o}_ore`, DEEPSLATE)])),
  deepslate_copper_ore: sub('iron_ore', [190, 150, 130]),

  raw_iron_block: sub('iron_block', [235, 215, 195]),
  raw_copper_block: sub('iron_block', [255, 165, 120]),
  raw_gold_block: sub('gold_block', [255, 240, 200]),

  // Copper, all four oxidation stages, off iron's metal texture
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

  // Froglights, off sea lantern, which is already a glowing tile
  ochre_froglight_side: sub('sea_lantern', [255, 205, 110]),
  ochre_froglight_top: sub('sea_lantern', [255, 220, 140]),
  verdant_froglight_side: sub('sea_lantern', [150, 235, 150]),
  verdant_froglight_top: sub('sea_lantern', [175, 240, 175]),
  pearlescent_froglight_side: sub('sea_lantern', [245, 190, 225]),
  pearlescent_froglight_top: sub('sea_lantern', [250, 210, 235]),

  resin_block: sub('honeycomb_block', [255, 150, 110]),
  resin_bricks: sub('bricks', [255, 190, 150]),

  // 1.19+ woods, each off the closest CE wood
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

  /*
   * ...and the bamboo PLANT, which CE does not have either, in a way worth
   * writing down because the pack is a 1.16 pack and bamboo landed in 1.14.
   * It is not a version gap, it is the 89-file subset: CE ships no plant
   * cross-sprites at all here -- no vine, no sapling, no sugar cane -- so
   * there is nothing in the right SHAPE to borrow, only the right colour.
   *
   * The cane borrows the same stripped birch log the bamboo wood set above
   * borrows, pushed further green: a vertical-grained pale wood is the right
   * family for a cane, and it is already the substitution this pack makes for
   * `bamboo_block`, so the plant and the block stay related under CE the way
   * they are under vanilla.
   *
   * THE LEAVES ARE THE ONE THAT DOES NOT COME OUT RIGHT, and it should be
   * said plainly rather than discovered. Vanilla's frond is a sparse spray of
   * leaves on a mostly-transparent sprite; CE's jungle leaf is a dense square
   * with a few holes. Stamped onto the crossed planes, CE bamboo has fat
   * bushy tops instead of thin fronds. Right family, wrong pack -- the rule
   * the substitutions above already follow -- and the alternative is drawing
   * a bamboo frond by hand at 16x16, which is new art pretending to be a
   * derivative and is the thing the torch flame's note refuses.
   *
   * The sapling borrows the leaf too. A sprout is not foliage, but CE has no
   * sprite that is a sprout, and a green shoot in the right place beats a
   * magenta square.
   */
  bamboo_stalk: sub('stripped_birch_log', [115, 210, 25]),
  bamboo_small_leaves: sub('jungle_leaves', [235, 245, 210]),
  bamboo_large_leaves: sub('jungle_leaves', [255, 255, 255]),
  bamboo_stage0: sub('jungle_leaves', [210, 235, 180]),

  // Leaves are greyscale in CE too, so these get biome-tinted downstream
  // exactly like the leaves CE does have.
  mangrove_leaves: sub('oak_leaves'),
  cherry_leaves: sub('oak_leaves'),
  pale_oak_leaves: sub('oak_leaves', [225, 228, 222]),

  chiseled_bookshelf_side: sub('oak_planks'),
  chiseled_bookshelf_top: sub('oak_planks'),
  chiseled_bookshelf_empty: sub('bookshelf'),

  tinted_glass: sub('black_stained_glass', [210, 210, 210]),

  /*
   * CE ships no water or lava texture at all -- it is a 1.16 pack built on top
   * of vanilla for the animated fluids, and animated fluids are the one thing
   * this atlas cannot carry anyway (one still layer per material, no time).
   *
   * Ice stands in for water because it is the only blue-white block texture in
   * the pack, and it is already blue, so the biome tint in blocks.js is skipped
   * by the greyscale test and only the forced alpha applies. Magma stands in
   * for lava unmultiplied: it is the same molten-crust artwork, just cooler.
   */
  // The pane's edge strip. CE draws no glass_pane_top; the glass itself is
  // the closest art (a vanilla build reads the real strip).
  glass_pane_top: sub('glass'),
  ...Object.fromEntries(['white', 'orange', 'magenta', 'light_blue', 'yellow', 'lime', 'pink',
    'gray', 'light_gray', 'cyan', 'purple', 'blue', 'brown', 'green', 'red', 'black']
    .map(c => [`${c}_stained_glass_pane_top`, sub(`${c}_stained_glass`)])),
  // Blocks part 3. CE draws no trapdoors and no rail: a trapdoor falls back to
  // its wood's planks (no holes, so it reads as a solid hatch) and iron's to
  // the iron block; the rail borrows the ladder, which is the closest art with
  // two rails and cross ties (a vanilla build reads the real sprites).
  ...Object.fromEntries(['oak', 'spruce', 'birch', 'jungle', 'acacia', 'dark_oak', 'crimson', 'warped']
    .map(w => [`${w}_trapdoor`, sub(`${w}_planks`)])),
  iron_trapdoor: sub('iron_block'),
  rail: sub('ladder', [190, 190, 190]),
  water_still: sub('ice', [150, 180, 235]),
  lava_still: sub('magma', [255, 255, 255]),
}

/*
 * Blocks part 4. CE draws none of these. Doors fall back to their wood's
 * planks (a woods whose planks are themselves substituted reuses that
 * substitute, so nothing chains); lanterns borrow the iron bars' cutout,
 * warm or cold; the soul torch is the torch turned blue and the lever's
 * handle is the torch's stick in grey (same columns as template_torch);
 * crops and saplings are the short grass and fern sprites tinted per crop
 * and stage. A vanilla build reads the real sprites.
 */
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

/*
 * Blocks part 5. CE has no farmland, rail corner, powered/detector/activator
 * rails or rotated glazed terracotta: farmland is its dirt darkened, the rail
 * kinds are the rail substitute tinted gold/grey/red (lit states brighter).
 * A vanilla build reads the real sprites.
 */
CE_SUBSTITUTES.farmland = sub('dirt', [150, 120, 100])
// Blocks part 6: the rail kinds CE lacks, made the way its rail is (the ladder,
// tinted; a CE curve reads straight). A vanilla build reads the real sprites.
CE_SUBSTITUTES.rail_corner = sub('ladder', [190, 190, 190])
CE_SUBSTITUTES.powered_rail = sub('ladder', [240, 200, 90])
CE_SUBSTITUTES.detector_rail = sub('ladder', [190, 160, 150])
CE_SUBSTITUTES.activator_rail = sub('ladder', [220, 130, 110])

/*
 * Oriented cubes (src/cubeFacing.js). CE has no vertical dispenser/dropper
 * front, no observer back and no third cartography side: the nearest CE art.
 */
CE_SUBSTITUTES.dispenser_front_vertical = sub('dispenser_front')
CE_SUBSTITUTES.dropper_front_vertical = sub('dropper_front')
CE_SUBSTITUTES.observer_back = sub('observer_side', [200, 170, 170])
CE_SUBSTITUTES.cartography_table_side2 = sub('cartography_table_side1')

/*
 * CE files REMOVED on 2026-12-30 because they are edited Mojang art: a
 * luminance correlation against vanilla 1.21.8 of 0.82 to 0.99 on the same
 * name, with matching pixel structure by eye (research sweep 2; noise art
 * drawn independently scores 0.15 to 0.35). They are CE's own 1.14+
 * additions, not XSSheep's originals. The deploy build draws all of them from
 * REFI; a `--source=ce` build gets these clean recolours of clean CE art.
 */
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

/* ------------------------------------------------------------------ *
 * Pixel plumbing
 * ------------------------------------------------------------------ */

/**
 * Decode any source PNG to a 16x16 RGBA raw buffer.
 *
 * Two shapes have to survive this: animation strips (magma, sea lantern,
 * prismarine ship as 16x32 up to 16x512 vertical frame stacks) and packs at
 * a resolution other than 16. Cropping to the first square frame handles
 * both, and is what "still frame of the animation" means -- noa's atlas has
 * one layer per material and no notion of time.
 */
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

/**
 * Decode an animation strip to N separate 16x16 frames.
 *
 * Vanilla ships an animated texture as a vertical stack of square frames, so
 * frame i is the square at y = i * width. `decode()` above deliberately takes
 * only the first one; this takes them all, and is the only reason this build
 * can produce a moving texture at all.
 *
 * If the source is too short -- which is every substituted CE texture, since
 * CE ships no animated fluids -- its frames are looped (a single frame is
 * simply repeated). The layout stays
 * identical either way, which is what lets src/terrainAnimation.js compute
 * layer indices without asking the build what it managed to find.
 */
async function decodeFrames(file, count) {
  const { width, height } = await sharp(file).metadata()
  const available = Math.floor(height / width)
  const out = []
  for (let i = 0; i < count; i++) {
    // Looped rather than clamped: REFI's water is 16 frames where the world
    // plays 32, and holding the last frame for half the cycle reads as a
    // stutter. A one-frame source (every CE substitute) is unchanged.
    const top = (i % available) * width
    out.push(await sharp(file)
      .extract({ left: 0, top, width, height: width })
      .resize(TILE, TILE, { kernel: 'nearest' })
      .ensureAlpha()
      .raw().toBuffer())
  }
  return out
}

/**
 * Check this build's idea of an animation against the pack's own `.mcmeta`.
 *
 * src/terrainAnimation.js carries frame counts and timings as constants
 * because the runtime needs them synchronously, before any fetch. Constants
 * copied out of a jar rot. This is what stops them: every build that has a
 * `.mcmeta` to read compares it field by field and throws on a disagreement,
 * so the numbers are verified rather than trusted.
 */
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

/** Force every non-transparent pixel's alpha, in place. Fully transparent
 *  pixels stay transparent -- a cutout texture must not gain a ghost. */
function setAlpha(buf, a) {
  for (let i = 3; i < buf.length; i += 4) if (buf[i] > 0) buf[i] = a
  return buf
}

/** Multiply RGB by an 8-bit colour, in place. Alpha is untouched. */
function multiply(buf, [r, g, b]) {
  for (let i = 0; i < buf.length; i += 4) {
    buf[i] = (buf[i] * r) / 255
    buf[i + 1] = (buf[i + 1] * g) / 255
    buf[i + 2] = (buf[i + 2] * b) / 255
  }
  return buf
}

/**
 * Mean chroma, 0..1. Used to decide whether a tint is wanted.
 *
 * Minecraft tints grass and leaves at render time and ships them greyscale,
 * but packs aren't consistent about it -- CE draws birch and spruce leaves
 * pre-coloured and cherry leaves are full-colour even in vanilla. Applying a
 * tint to an already-coloured texture turns it to mud, so the tint is applied
 * only when the source really is close to grey.
 */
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

/**
 * Replace each pixel with its luminance, rescaled so the opaque pixels
 * average REGREY_MEAN -- about where vanilla's own greyscale leaf art sits,
 * so the biome tint lands at the brightness it was chosen for. In place.
 */
const REGREY_MEAN = 165
/*
 * REFI's leaves, retuned. Upstream draws them pre-coloured, dark and very
 * saturated (oak averages luminance 39 against vanilla's tinted ~79), and the
 * desaturated set it also ships (mcla_desat_leaves_*, what mapping.json uses)
 * is right in hue once tinted but sits at a mean of 78-117 where vanilla's
 * greyscale leaves sit near REGREY_MEAN. regreyed() levels each to that mean
 * and the recipe's biome tint does the rest -- a colour adjustment only, the
 * same one CE's orange birch already gets. Cherry and pale oak are not
 * biome-tinted in Minecraft and keep REFI's own colours.
 */
const CUTOUT_NAMES = new Set(ATLAS_PAGES.filter(p => p.hasAlpha && !p.blend).flatMap(p => p.names))
const REFI_REGREY = new Set(['oak_leaves', 'spruce_leaves', 'birch_leaves', 'jungle_leaves',
  'acacia_leaves', 'dark_oak_leaves', 'mangrove_leaves',
  /* Water too: REFI draws it pre-coloured purple-blue, vanilla greyscale and
   * tinted per biome. Levelled and tinted the same way, it keeps REFI's
   * 16-frame animation (looped to the world's 32) in vanilla's blue. */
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

/** Alpha-composite `over` onto `base`, in place. */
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

/*
 * The passive mobs' skins (src/mobs.js). ALWAYS from Pixel Perfection CE, for
 * both sources, on purpose: the models in mobs.js are the classic 64x32 UV
 * layouts, and Minecraft 1.21.5 moved cows, pigs and chickens to new 64x64
 * variant sheets with different UVs. A vanilla build would hand the classic
 * models a sheet they cannot read. textures-src/ce/NOTICE.txt covers them.
 */
const MOB_TEXTURES = ['cow', 'pig', 'sheep', 'sheep_fur', 'chicken']
async function emitMobTextures() {
  mkdirSync(join(OUT, 'entity'), { recursive: true })
  for (const n of MOB_TEXTURES) {
    await sharp(join(CE_SRC, 'entity', `${n}.png`)).ensureAlpha().png()
      .toFile(join(OUT, 'entity', `${n}.png`))
  }
}

/*
 * The moon's eight phases, vanilla's 4 x 2 moon_phases sheet, with alpha
 * derived from luminance the same way sun.png and moon.png get it (see the
 * note at alphaFromLuminance in fromVanilla). src/sky.js shows one cell.
 */
async function cutOutBlack(src, out) {
  const { data, info } = await sharp(src).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  for (let i = 0; i < data.length; i += 4) {
    const lum = (data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114)
    data[i + 3] = Math.min(255, Math.round(lum * 1.25))
  }
  await toPng(data, info.width, info.height).toFile(out)
}
const emitMoonPhases = (src) => cutOutBlack(src, join(OUT, 'moon_phases.png'))

/**
 * Run tasks with a bounded number in flight.
 *
 * ~800 PNG encodes serially took most of a minute; sharp releases the event
 * loop during libvips work, so the only thing needed is to keep several in
 * flight. Unbounded Promise.all over all of them is worse, not better -- it
 * queues 800 libvips jobs and spends the time in contention.
 */
async function pooled(items, limit, fn) {
  let next = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) await fn(items[next++])
  })
  await Promise.all(workers)
}

/* ------------------------------------------------------------------ *
 * Sources
 * ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ *
 * DERIVED MATERIALS: art this build composes instead of reading.
 *
 * A recipe with a `base` is not a file. blocks.js declares two of them, both
 * bamboo, and the reason is a constraint in blockMeshes.js rather than
 * anything about textures: a shape mesh gets ONE material, so a bamboo block
 * -- a cane plus two leaf planes, two textures in vanilla -- needs its two
 * source images folded into one. `stripe` copies a column range across.
 *
 * Kept separate from `overlay` above, which is alpha compositing, because
 * these two operations fail at each other's job: compositing an opaque cane
 * over a frond erases the frond, and striping a tinted overlay into a column
 * range is not what a grass fringe wants.
 * ------------------------------------------------------------------ */
const DERIVED = Object.entries(MATERIAL_RECIPES).filter(([, r]) => r.base)

/** The materials a derived recipe reads, which DO have to exist as files. */
const derivedSources = () => DERIVED.flatMap(([, r]) => (r.stripe ? [r.base, r.stripe.from] : [r.base]))

/** Copy columns x0..x1 of `src` into `dst`, full height. Both 16x16 RGBA. */
function stripe(dst, src, x0, x1) {
  for (let y = 0; y < TILE; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * TILE + x) * 4
      src.copy(dst, i, i, i + 4)
    }
  }
}

/*
 * `orient`: a turned or flipped copy for an oriented cube face (src/cubeFacing.js).
 * Two letters say where the source's columns and rows run in the drawn frame:
 * a = along columns, b = against them, c = along rows, d = against rows.
 */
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
  // `alt` (name -> path) is a second pack layered over `dir`: REFI over CE.
  const file = (n) => alt?.get(n) ?? join(dir, `${n}.png`)
  const substituted = new Map()
  const need = new Set(MATERIALS)
  for (const r of Object.values(MATERIAL_RECIPES)) if (r.overlay) need.add(r.overlay)
  // A derived material has no file of its own; what it reads does.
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

/**
 * Decode every material into a Map of name -> 16x16 RGBA buffer, applying
 * substitution, biome tint and overlay compositing along the way.
 */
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
    // REFI leaves: luminance, levelled to vanilla's mean, then the recipe's
    // biome tint below. See REFI_REGREY.
    if (!s && alt?.has(name) && REFI_REGREY.has(name)) regreyed(buf)
    /* REFI anti-aliases some cutout edges with partial alpha. On a cutout
     * page that alpha is thresholded by the shader anyway; snapping it here
     * at the same 50% makes the result explicit and keeps assertAlphaClasses
     * quiet about a pack that is otherwise correct. */
    if (!s && alt?.has(name) && CUTOUT_NAMES.has(name)) {
      for (let i = 3; i < buf.length; i += 4) buf[i] = buf[i] >= 128 ? 255 : 0
    }
    raw.set(name, buf)
  })

  /*
   * Derived materials, built BEFORE the recipe loop below so a derived name
   * can also carry a tint or an alpha one day. Buffer.from copies, so the
   * base art stays untouched for anything else that reads it.
   */
  for (const [name, r] of DERIVED) {
    if (r.orient) continue // after the recipe loop, so the copy carries its base's tint
    const buf = Buffer.from(raw.get(r.base))
    stripe(buf, raw.get(r.stripe.from), r.stripe.x0, r.stripe.x1)
    raw.set(name, buf)
  }

  let tinted = 0
  for (const [name, recipe] of Object.entries(MATERIAL_RECIPES)) {
    const buf = raw.get(name)
    if (!buf) continue
    /* `regrey`: a source the pack drew pre-coloured, where the colour is
     * WRONG for the block -- CE's birch leaves are autumn orange, vanilla's
     * are green -- is reduced to its luminance first and then tinted like
     * any greyscale leaf. See regreyed() below. */
    if (recipe.tint && recipe.regrey && chroma(buf) >= GREY_ENOUGH_TO_TINT) regreyed(buf)
    if (recipe.tint && chroma(buf) < GREY_ENOUGH_TO_TINT) { multiply(buf, recipe.tint); tinted++ }
    // A flat alpha, for a material whose translucency is a property of the
    // BLOCK rather than of the artwork. Vanilla bakes 180 into water_still.png
    // already, so this is a no-op there and the whole reason it exists is the
    // substituted sources, which are opaque.
    if (recipe.alpha !== undefined) setAlpha(buf, recipe.alpha)
    if (recipe.overlay) {
      const over = Buffer.from(raw.get(recipe.overlay))
      if (recipe.overlayTint && chroma(over) < GREY_ENOUGH_TO_TINT) multiply(over, recipe.overlayTint)
      composite(buf, over)
    }
  }
  /*
   * Turned copies for oriented cube faces, made from the FINISHED base: biome
   * tint, forced alpha and overlay are already in it, so a turned grass top
   * or leaf is the same green as the plain one. Derived names have no recipe
   * of their own beyond `orient`, so nothing tints them twice.
   */
  for (const [name, r] of DERIVED) if (r.orient) raw.set(name, orient(raw.get(r.base), r.orient))
  /*
   * Animation frames, stashed on the Map the callers already pass around.
   *
   * A property on `raw` rather than a second return value because both source
   * paths do `decodeAll(...)` -> `writeTextures(raw)` -> `buildHeldAtlases(raw)`
   * and only the middle one wants frames. Changing the shape would have edited
   * four call sites to tell three of them something they do not use.
   */
  const frames = new Map()
  let verified = 0
  for (const [name, anim] of Object.entries(ANIMATIONS)) {
    if (!raw.has(name)) continue
    const s = substituted.get(name)
    const bufs = await decodeFrames(file(s ? s.from : name), anim.frames)
    if (!s && alt?.has(name) && REFI_REGREY.has(name)) bufs.forEach(regreyed)
    if (!s && verifyMcmeta(dir, name, anim)) verified++
    const recipe = MATERIAL_RECIPES[name] || {}
    // The greyscale test has to run on the UNTOUCHED frame: `raw` was tinted
    // in place by the loop above, so asking it whether it is grey enough to
    // tint now answers "no" for exactly the textures that were.
    const tint = recipe.tint && chroma(bufs[0]) < GREY_ENOUGH_TO_TINT
    for (const buf of bufs) {
      if (s) multiply(buf, s.mul)
      if (tint) multiply(buf, recipe.tint)
      if (recipe.alpha !== undefined) setAlpha(buf, recipe.alpha)
    }
    frames.set(name, bufs)
  }

  // Turned copies of animated faces (magma, sea lantern, prismarine tops):
  // every frame turned the way the still copy is.
  for (const [name, r] of DERIVED) {
    if (r.orient && frames.has(r.base)) frames.set(name, frames.get(r.base).map(b => orient(b, r.orient)))
  }

  /*
   * Standalone runs have no material in blocks.js to hang off, so they are
   * decoded by name and their absence is survivable: CE ships no portal
   * texture, and a flat purple tile is a better failure than a crash in a
   * build whose whole point is that both sources produce the same world.
   *
   * A run with `pairedWith` is artwork for a material that already exists --
   * `water_flow` is `water_still` seen sideways -- so it takes that material's
   * recipe (biome tint, forced alpha) and, when the pack has no such file, its
   * FRAMES. That fallback is what CE gets: Pixel Perfection ships no fluid
   * artwork at all, `water_still` is already standing in as tinted ice, and
   * water_flow falls back to those same substituted frames. Directional water
   * under CE therefore looks exactly like today's water rather than like a
   * purple hole, which is the only behaviour worth having in a build nobody
   * can test by eye before it deploys.
   *
   * Reusing the ALREADY-PROCESSED buffers from `frames` rather than re-reading
   * the substitute from disk is deliberate: those have been multiplied and
   * alpha-forced, and a second pass over a raw decode would silently ship flow
   * water at a different colour from still water beside it.
   */
  for (const [name, anim] of Object.entries(STANDALONE)) {
    const recipe = (anim.pairedWith && MATERIAL_RECIPES[anim.pairedWith]) || {}
    if (existsSync(file(name))) {
      const bufs = await decodeFrames(file(name), anim.frames)
      if (alt?.has(name) && REFI_REGREY.has(name)) bufs.forEach(regreyed)
      verifyMcmeta(dir, name, anim)
      // Same order and same greyscale test as the ANIMATIONS loop above, and
      // for the same reason: the test has to see the untouched frame.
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

/* ------------------------------------------------------------------ *
 * Outputs
 * ------------------------------------------------------------------ */

/*
 * The other end of blocks.js's TRANSLUCENT list.
 *
 * blocks.js has to DECLARE which art blends, because a page index is baked
 * into every chunk's vertex buffer and blocks.js runs in a browser that cannot
 * open a PNG. This is where the declaration meets the pixels. It matters in
 * one direction much more than the other: translucent art on the CUTOUT page
 * gets alpha-tested, and a stained glass pane whose 102/255 sits right beside
 * the 0.4 cutoff would flicker between "solid" and "gone". Cutout art on the
 * blend page only costs a blend it did not need.
 *
 * WARNS, DOES NOT THROW, and that is deliberate. The classification is
 * measured from vanilla 1.21.8, and CE draws some of the same blocks with
 * different alpha -- a resource pack disagreeing about whether its glass is
 * translucent should not stop `npm run build:deploy` from producing a game.
 */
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
  // One file per material. Only blockIcon.js reads these -- terrain uses the
  // atlases -- but the inventory icons are plain CSS background-images, and
  // slicing an atlas in CSS would mean hardcoding every material's row.
  // Plus the bases of turned copies: a grass top drawn on terrain is
  // `grass_block_top__obd`, but the inventory icon still asks for the base.
  const bases = DERIVED.filter(([, r]) => r.orient).map(([, r]) => r.base)
  await pooled([...new Set([...MATERIALS, ...bases])], 16, async (name) => {
    await toPng(raw.get(name), TILE, TILE).toFile(join(OUT, `${name}.png`))
  })

  /*
   * Atlas pages. noa's material plugin uploads a vertical strip as a
   * sampler2DArray and infers the layer count from height/width, so a page
   * is literally its tiles' raw buffers concatenated -- 16x16 tiles stacked
   * vertically are already contiguous scanlines in that order, so there is
   * no compositing to do.
   */
  const layout = atlasLayout()
  for (const page of layout) {
    // The page's materials first, at the indices noa meshed them with, then
    // every animation frame appended after them. Nothing static moves, which
    // is why adding frames does not invalidate a save or a chunk.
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
  // Only blocks an item places as a cube get a strip: those are the only
  // ones heldItem.js, perspective.js and itemEntity.js ever ask for. Block
  // states (a lit furnace, an open door, a sign facing east) and `flat`
  // items (torch, ladder, seeds, drawn as sprites) never reach the cube.
  const holdable = new Set(ITEMS.filter(i => i.places && !i.flat).map(i => i.places))
  const held = BLOCK_TYPES.filter(def => holdable.has(def.id) && !def.invisible)
  await pooled(held, 16, async (def) => {
    // One 48x16 strip of [side | top | bottom]; heldItem.js maps the box's
    // six faces onto the right third with Babylon faceUV. Built by copying
    // scanlines rather than with three sharp composites, which was three
    // quarters of the build time.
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

/*
 * Normalised UI sprite set, so the HUD can be written once against fixed
 * names and sizes regardless of which source is active.
 *
 * The two sources are shaped completely differently: classic packs pack
 * everything into a few atlases at fixed offsets, while Minecraft 1.21 ships
 * one file per sprite. Both are reduced to the same output here.
 */
const UI_ATLAS_CROPS = {
  // from widgets.png
  widgets: {
    hotbar: [0, 0, 182, 22],
    hotbar_selection: [0, 22, 24, 24],
    button: [0, 66, 200, 20],
    button_hover: [0, 86, 200, 20],
  },
  // from icons.png
  icons: {
    heart_empty: [16, 0, 9, 9], heart_full: [52, 0, 9, 9], heart_half: [61, 0, 9, 9],
    food_empty: [16, 27, 9, 9], food_full: [52, 27, 9, 9], food_half: [61, 27, 9, 9],
    xp_bg: [0, 64, 182, 5], xp_fill: [0, 69, 182, 5],
    // Verified against the vanilla sprites by luminance.
    armor_empty: [16, 9, 9, 9], armor_half: [25, 9, 9, 9], armor_full: [34, 9, 9, 9],
    /*
     * Air bubbles. There are only TWO of them, not the three every other row
     * here has: the legacy sheet ships a full bubble and a bursting one and no
     * empty container at all, because Minecraft draws nothing where a spent
     * bubble was. 1.21 kept that -- its air_empty.png exists and is 9x9 of
     * pure transparency -- so neither source is sliced for one.
     */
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

/*
 * The damage-flash hearts, for the atlas path only.
 *
 * Legacy icons.png HAS slots for them -- u=25 for the blinking container, 70
 * and 79 for the pale full and half heart, which is where 1.8's
 * `16 + k3 * 9` and `j6 + 54 / + 63` land. CE fills all three with a byte-for-
 * byte copy of the unhighlighted sprite (checked: the 9x9 crops hash equal),
 * so slicing them would build a flash you cannot see. They are derived here
 * instead.
 *
 * One formula for all three: lerp every opaque pixel 60% toward white. That is
 * not a guess -- it reproduces vanilla's blinking heart red exactly
 * (19 -> 161, and 255 stays 255). Where it falls short is the container, whose
 * black outline vanilla replaces with pure white and this lands on grey. A
 * second hand-tuned rule for one sprite in a fallback path was not worth it;
 * grey on black still reads as a flash.
 */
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
    /*
     * The damage flash. Vanilla ships these as real art, not as a tint: the
     * container's outline is white instead of black, and the heart is a washed
     * red (255,19,19 -> 255,161,161). Extracting them is why the flash reads
     * as Minecraft's rather than as a CSS filter's.
     */
    heart_empty_blink: 'gui/sprites/hud/heart/container_blinking',
    heart_full_blink: 'gui/sprites/hud/heart/full_blinking',
    heart_half_blink: 'gui/sprites/hud/heart/half_blinking',
    food_full: 'gui/sprites/hud/food_full', food_half: 'gui/sprites/hud/food_half',
    food_empty: 'gui/sprites/hud/food_empty',
    xp_bg: 'gui/sprites/hud/experience_bar_background',
    xp_fill: 'gui/sprites/hud/experience_bar_progress',
    // See the note in UI_ATLAS_CROPS: no empty bubble, by design in both sources.
    air_full: 'gui/sprites/hud/air', air_bursting: 'gui/sprites/hud/air_bursting',
    button: 'gui/sprites/widget/button', button_hover: 'gui/sprites/widget/button_highlighted',
  }
  execFileSync('unzip', ['-q', '-o', '-j', jar,
    ...Object.values(SPRITES).map(p => `assets/minecraft/textures/${p}.png`),
    'assets/minecraft/textures/gui/container/inventory.png', '-d', tmp])
  for (const [name, path] of Object.entries(SPRITES)) {
    copyFileSync(join(tmp, `${path.split('/').pop()}.png`), ui(name))
  }
  // The container sheet is a 256x256 page; the inventory GUI is its top-left
  // 176x166. Minecraft draws it by blitting exactly that region.
  await sharp(join(tmp, 'inventory.png'))
    .extract({ left: 0, top: 0, width: 176, height: 166 }).png().toFile(ui('inventory'))
  console.log(`  extracted ${Object.keys(SPRITES).length + 1} UI sprites`)
}

/** REFI's mapping.json as two name -> absolute path Maps. */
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

/*
 * `refi` = false: Pixel Perfection CE alone, the pre-2026-12-30 public set.
 * `refi` = true:  REFI's blocks and items layered over CE (see REFI_SRC). GUI,
 * effect icons, crack, sun/moon, mob skins and Steve stay CE either way.
 */
async function fromCE(refi = false) {
  const R = refi ? refiMaps() : null
  const raw = await decodeAll(join(CE_SRC, 'block'), true, R?.blocks)
  await writeTextures(raw)
  await buildHeldAtlases(raw)

  // Non-block art the pack ships pre-derived: the crack strip, sun, moon,
  // clouds and the first-person hand.
  for (const f of readdirSync(CE_SRC)) {
    if (f.endsWith('.png')) copyFileSync(join(CE_SRC, f), join(OUT, f))
  }
  /*
   * The attribution travels with the textures. CC-BY-SA requires it wherever
   * the work is distributed, and public/ is what gets deployed -- the source
   * tree is not. build-sounds.mjs already does this for audio; textures did
   * not, so /textures/NOTICE.txt 404'd for anyone who followed the credit.
   */
  if (R) {
    writeFileSync(join(OUT, 'NOTICE.txt'), readFileSync(join(REFI_SRC, 'NOTICE.txt'), 'utf8')
      + '\n' + '-'.repeat(72) + '\n\n' + readFileSync(join(CE_SRC, 'NOTICE.txt'), 'utf8'))
  } else copyFileSync(join(CE_SRC, 'NOTICE.txt'), join(OUT, 'NOTICE.txt'))
  // Overwrites the verbatim copy the loop above made: the sheet ships on
  // black, and the sky wants it cut out.
  await emitMoonPhases(join(CE_SRC, 'moon_phases.png'))
  /*
   * The CE sun and moon are NOT pre-derived, whatever the comment above the
   * copy loop says: both are opaque, a disc on solid black with alpha 255
   * everywhere. Copied verbatim they drew as a square in the sky, which every
   * CE build (the deploy build among them) has shipped. Cut out here the way
   * the vanilla build always did.
   */
  await cutOutBlack(join(CE_SRC, 'sun.png'), join(OUT, 'sun.png'))
  await cutOutBlack(join(CE_SRC, 'moon.png'), join(OUT, 'moon.png'))
  await emitMobTextures()

  await deriveParticleFromTorch(join(CE_SRC, 'block', 'torch.png'), 'flame')
  await deriveSpellStrip()
  console.log(`  effect icons: ${await emitCeEffectIcons()} of 39`)

  await uiFromAtlases(join(CE_SRC, 'gui'))

  /*
   * Items. CE keeps its own `item/` subset; the five post-1.16 items it
   * predates are colour-shifted from the nearest one it does have, and block
   * items resolve from `block/` since vanilla's own item model for torches
   * and ladders is a flat block texture.
   */
  // Under REFI a plank-derived sprite reads the BUILT plank (REFI's), not CE's.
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
      // A substituted block (blocks part 4: doors, saplings, soul torch,
      // lever) has no CE file, but its derived 16x16 is already built.
      const ce = join(CE_SRC, 'block', `${name}.png`)
      return existsSync(ce) || !existsSync(join(OUT, `${name}.png`)) ? ce : join(OUT, `${name}.png`)
    }
    const direct = join(CE_SRC, 'item', `${name}.png`)
    if (existsSync(direct)) return direct
    // See deriveSignFromPlanks: CE has no sign art anywhere, so the outline
    // is vanilla's and the pixels are CE's own planks.
    // Every wood's sign and hanging sign (blocks part 6): planks or the
    // stripped log, from CE or its already-built substitute.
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
    // Door items: the same derivation in a door's outline, from the
    // material's own (possibly substituted) CE block art.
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
    // Reuse the block substitutes' own multiply, so a CE item derivative is
    // produced exactly the way a CE block derivative is.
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

  // Empty-slot hints, derived from CE's own armor art -- see deriveSlotHint.
  for (const [slot, art] of Object.entries(SLOT_HINT_SOURCE)) {
    const src = join(OUT, 'item', `${art}.png`)
    if (existsSync(src)) await deriveSlotHint(src, join(UI, `slot_${slot}.png`))
  }

  mkdirSync(SKINS, { recursive: true })
  // Normalised to RGBA: skins ship as palette PNGs, and the model's material
  // needs a predictable alpha channel for the hat/jacket overlay layers.
  await sharp(join(CE_SRC, 'entity', 'steve.png')).ensureAlpha().png().toFile(join(SKINS, 'default.png'))
  console.log(R ? 'built from REFI Textures over Pixel Perfection CE' : 'built from Pixel Perfection CE')
}

async function fromVanilla() {
  const versions = join(homedir(), 'Library', 'Application Support', 'minecraft', 'versions')
  if (!existsSync(versions)) throw new Error(`no Minecraft install found at ${versions}`)
  // The fidelity audit is against 1.21.8, so that jar wins when installed
  // (26.x moved the sun/moon art and broke this build); `--mc=<version>`
  // overrides. Otherwise the highest numeric release; snapshots are skipped.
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

  /*
   * Extracting one `block/` path per material means a 450-entry unzip
   * argument list, and unzip fails the whole run if any single pattern
   * matches nothing. Pulling the whole block directory in one pass is
   * faster and makes a missing texture surface later, by name, in
   * resolver() -- which can say which material wanted it.
   */
  execFileSync('unzip', ['-q', '-o', '-j', jar, 'assets/minecraft/textures/block/*', '-d', tmp])
  execFileSync('unzip', ['-q', '-o', '-j', jar,
    'assets/minecraft/textures/environment/sun.png',
    'assets/minecraft/textures/environment/moon_phases.png',
    'assets/minecraft/textures/particle/flame.png',
    'assets/minecraft/textures/particle/effect_*.png',
    'assets/minecraft/textures/colormap/grass.png', '-d', tmp])

  const t = (n) => join(tmp, `${n}.png`)

  /*
   * The plains-biome grass colour, read from the game's own colormap rather
   * than hardcoded. The map is indexed by temperature and downfall; plains
   * is 0.8 / 0.4, which lands at (51, 173).
   *
   * blocks.js also carries a hardcoded plains colour, for the CE build where
   * there's no colormap to read. They agree to within a couple of units.
   */
  const cmap = await sharp(t('grass')).raw().toBuffer({ resolveWithObject: true })
  const px = (51 + 173 * cmap.info.width) * cmap.info.channels
  const tint = [cmap.data[px], cmap.data[px + 1], cmap.data[px + 2]]
  console.log(`  biome tint from colormap: rgb(${tint.join(', ')})`)
  MATERIAL_RECIPES.grass_block_top.tint = tint
  MATERIAL_RECIPES.grass_block_side.overlayTint = tint

  const raw = await decodeAll(tmp, false)
  await writeTextures(raw)
  await buildHeldAtlases(raw)

  // Ten destroy stages stacked into the 16x160 strip crackOverlay.js expects,
  // flattened to black so it acts as a pure alpha mask.
  const frames = await Promise.all(Array.from({ length: 10 }, (_, i) => decode(t(`destroy_stage_${i}`))))
  const strip = Buffer.alloc(TILE * 160 * 4)
  frames.forEach((f, i) => {
    for (let p = 0; p < TILE * TILE; p++) {
      const o = (i * 256 + p) * 4
      strip[o] = 0; strip[o + 1] = 0; strip[o + 2] = 0; strip[o + 3] = f[p * 4 + 3]
    }
  })
  await toPng(strip, TILE, 160).toFile(join(OUT, 'crack.png'))

  /*
   * Sun and moon ship with NO alpha channel -- they are solid squares on
   * black, and Minecraft hides the black with additive blending. Rather than
   * fight Babylon's blend modes, alpha is derived from luminance here: black
   * becomes fully transparent and the disc keeps its soft edge. Same visual
   * result as additive, but plain alpha blending renders it.
   */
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

  // Clouds and the first-person hand have no vanilla equivalent we can use,
  // so they stay on the CC-licensed pack.
  for (const f of ['cloud.png', 'hand.png']) copyFileSync(join(CE_SRC, f), join(OUT, f))

  await uiFromVanilla(jar, tmp)

  /* Items, and the GUI art only crafting and armor need. */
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

  // The default player skin. 64x64 wide (classic 4px arms) -- the model in
  // playerModel.js is UV-mapped for that layout, not the 3px slim variant.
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


/* ------------------------------------------------------------------ *
 * EVAN'S SKIN, and the cape question.
 *
 * Source: skins-src/jollyboys/, committed, with provenance in its
 * SOURCE.txt. Emitted from BOTH sources above rather than from either one,
 * because it has nothing to do with where the block textures came from --
 * it is Evan's own account art, not Mojang's palette.
 *
 * THE CAPE IS SEPARABLE ON PURPOSE. The skin is Evan's appearance; the cape
 * is a Mojang asset granted to an account, and whether it may be SERVED is
 * an open question (docs/DEPLOYMENT.md). So `--no-cape` produces a build
 * with a correct, capeless Evan in it, and build:deploy passes it. Rejected:
 * deciding the question here, and rejected: shipping the cape and relying on
 * .assetsignore -- vite copies public/ into dist/ wholesale, so "gitignored"
 * and "not deployed" are different facts and this repo has confused them
 * twice already.
 */
const wantsCape = !process.argv.includes('--no-cape')
const EVAN_SRC = join(ROOT, 'skins-src', 'jollyboys')

/*
 * LEGACY 64x32 -> 64x64, transcribed from Mojang's own conversion
 * (SkinTextureDownloader.processLegacySkin).
 *
 * A pre-1.8 sheet carries ONE arm and ONE leg; the game drew the other side
 * by mirroring at render time. The 64x64 layout gives every limb its own
 * region, so the mirroring has to happen once, here, in the pixels.
 *
 * Each row is [srcX, srcY, dx, dy, w, h]: copy that rect to (srcX+dx,
 * srcY+dy), flipped horizontally. The offsets look arbitrary and are not --
 * a mirrored limb also SWAPS its left and right side faces, which is why
 * e.g. the right leg's right face (0,20) lands on the left leg's left face
 * (24,52) rather than straight across.
 *
 * Getting this wrong is not subtle once you look: the classic failure is a
 * left arm whose shading runs the wrong way, or a seam down the front.
 * Verified by screenshot from the front, not by reading these numbers.
 */
const LEGACY_LIMB_COPIES = [
  // right leg -> left leg
  [4, 16, 16, 32, 4, 4], [8, 16, 16, 32, 4, 4],
  [0, 20, 24, 32, 4, 12], [4, 20, 16, 32, 4, 12],
  [8, 20, 8, 32, 4, 12], [12, 20, 16, 32, 4, 12],
  // right arm -> left arm
  [44, 16, -8, 32, 4, 4], [48, 16, -8, 32, 4, 4],
  [40, 20, 0, 32, 4, 12], [44, 20, -8, 32, 4, 12],
  [48, 20, -16, 32, 4, 12], [52, 20, -8, 32, 4, 12],
]

/*
 * The base (non-overlay) regions, which vanilla forces opaque after the
 * conversion. Old skin editors left stray alpha-0 pixels in them, and the
 * model has no second layer behind the base, so a transparent pixel there is
 * a HOLE you can see the sky through. JollyBoys' sheet has transparent
 * pixels inside this box; whether any of them land on a sampled face was not
 * worth establishing when vanilla's answer is "force them all opaque".
 */
const BASE_LAYER_REGIONS = [
  [0, 0, 32, 16],   // head
  [0, 16, 64, 16],  // body, right arm, right leg
  [16, 48, 16, 16], // left leg, after conversion
  [32, 48, 16, 16], // left arm, after conversion
]

async function emitEvanSkin() {
  const src = join(EVAN_SRC, 'skin.png')
  const meta = await sharp(src).metadata()
  const legacy = meta.height === 32
  if (meta.width !== 64 || (meta.height !== 32 && meta.height !== 64)) {
    throw new Error(`skins-src/jollyboys/skin.png is ${meta.width}x${meta.height}, not a skin`)
  }

  // Top half in place, bottom half transparent -- exactly what vanilla's
  // `new NativeImage(64, 64)` + copyFrom + fillRect(0,32,64,32,0) leaves.
  const px = Buffer.alloc(64 * 64 * 4)
  const { data } = await sharp(src).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  data.copy(px, 0, 0, Math.min(data.length, 64 * 64 * 4))

  const at = (x, y) => (y * 64 + x) * 4
  if (legacy) {
    for (const [sx, sy, dx, dy, w, h] of LEGACY_LIMB_COPIES) {
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          // flipX: the destination's left edge is the source's right edge.
          px.copy(px, at(sx + dx + x, sy + dy + y),
            at(sx + w - 1 - x, sy + y), at(sx + w - 1 - x, sy + y) + 4)
        }
      }
    }
  }
  for (const [x0, y0, w, h] of BASE_LAYER_REGIONS) {
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) px[at(x, y) + 3] = 255
  }
  /*
   * NOT implemented: vanilla's doNotchTransparencyHack, which blanks the hat
   * layer when a pre-alpha skin filled it with opaque colour. playerModel.js
   * draws no overlay layer at all, so it would be dead code -- and this
   * particular sheet's hat region already has transparency, so the hack
   * would decline to fire anyway.
   */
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

/*
 * Evan last, so it runs whichever source built the blocks. Inside the
 * staging dir like everything else, so a rebuild never leaves public/skins/
 * holding a converted skin and no cape (or the reverse) for a second and a
 * half while a dev server is reading it.
 */
const wasLegacy = await emitEvanSkin()
if (wantsCape) {
  await sharp(join(EVAN_SRC, 'cape.png')).ensureAlpha().png().toFile(join(SKINS, 'evan-cape.png'))
}
console.log(`  evan skin: ${wasLegacy ? '64x32 legacy, converted to 64x64' : '64x64'}`
  + `, cape ${wantsCape ? 'included (LOCAL ONLY -- see docs/DEPLOYMENT.md)' : 'excluded'}`)

// Swap the staged build in. Renames are near-instant, so a dev server sees at
// most a flicker rather than seconds of missing textures.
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
