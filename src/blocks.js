import {
  FACINGS, SHAPE_BOXES, SHAPE_ROTATION, PASS_THROUGH_SHAPES, buildShapeMesh,
  createMaterialCache, facingFromNormal, installNonCubeCollision,
  installPlacementOrientation, installThinInstanceUploadFix, SIGN_FACINGS,
  PAINTING_FACINGS, paintingShapeKey, PAINTING_DEPTH,
  SIGN_SEGMENTS, segmentFromHeading, segmentNormal, signShapeKey,
  BAMBOO_VARIANTS, bambooShapeKey, BAMBOO_SAPLING_SHAPE, PLANT_SHAPES,
  installConnections, COLLISION_BOXES, shapeSlots,
  LADDER_FACINGS, ladderShapeKey, snowShapeKey, BUTTON_STATES, buttonShapeKey,
  gateShapeKey, TRAPDOOR_STATES, trapdoorShapeKey,
  doorShapeKey, LEVER_POSITIONS, leverShapeKey, CROP_SHAPE,
  hangingSignShapeKey, attachedHangingSignShapeKey, bannerShapeKey, wallBannerShapeKey, BED_PARTS, bedShapeKey,
  CHEST_LID_DEGREES, CHEST_KINDS, chestShapeKey, RAIL_SHAPES,
} from './blockMeshes.js'
import { EMISSION } from './blockLight.js'
import {
  orientCube, MODELS, ORIENTED_TEXTURES, HORIZONTAL_TURNS, GLAZED_TURNS, SIX_TURNS,
  DISPENSER_VERTICAL_TURNS, BARREL_TURNS, AXIS_TURNS, nearestLookingDirection, OPPOSITE,
  axisFromNormal,
} from './cubeFacing.js'

/*
 * Block definitions.
 *
 * One table drives everything: noa's material/block registration, the
 * inventory's names and icons, how long a block takes to break, and -- via
 * scripts/build-textures.mjs importing this file -- which texture files the
 * build pipeline has to produce. That import is the point: a block can't
 * reference a texture the pipeline doesn't know about, because there is only
 * one list. The old arrangement kept a parallel copy of the names in the build
 * script, which drifts the moment anyone adds a block.
 *
 * Texture names here are VANILLA Minecraft texture file names
 * (`assets/minecraft/textures/block/<name>.png`). Both sources are keyed the
 * same way -- Pixel Perfection CE is a real Minecraft resource pack, so it
 * uses the same names -- which is what lets one table serve both. The old
 * short names (`cobble`, `planks`) were renamed to match; nothing outside this
 * file and the build script ever saw them.
 *
 * Block id 0 is hardcoded by noa as "air". Never register over it.
 *
 * Ids 1-17 are load-bearing: island.js generates terrain from them and any
 * world data saved before this table assumes them. Append, never renumber.
 * BLOCK_TYPES is asserted to be contiguous from 1 at the bottom of this file,
 * because a gap makes noa silently register untextured filler blocks.
 *
 * `hardness` is BARE-HANDED SECONDS, not Minecraft's raw hardness value.
 * Minecraft computes break time as hardness * 1.5 for blocks a tool isn't
 * required for, and hardness * 5 when the correct tool is required and you
 * don't have it. There are no tools here, so the seconds are baked in -- see
 * `T()` below, which does that conversion so the raw Minecraft number stays
 * visible in the table.
 */

/**
 * Minecraft hardness -> bare-handed seconds.
 * `tool` is whether the block requires the correct tool to drop anything,
 * which is also what decides the 5x vs 1.5x multiplier.
 */
/*
 * Break time, from Minecraft's raw hardness.
 *
 * Bare-handed, a block that wants no particular tool takes hardness * 1.5
 * seconds; one that REQUIRES a tool you don't have takes hardness * 5.
 *
 * This used to return only the multiplied seconds, which threw away both the
 * raw hardness and which multiplier applied -- and those are exactly what the
 * tool formula needs (time = hardness * 1.5 / toolSpeed). It now returns both
 * and `normaliseHardness` below splits them out, so every consumer of
 * `def.hardness` keeps reading plain seconds and nothing had to change.
 */
const T = (hardness, tool = true) => ({ __hardness: true, raw: hardness, tool })

const bareHandSeconds = (raw, tool) => +(raw * (tool ? 5 : 1.5)).toFixed(3)

/**
 * Rewrites each entry's `hardness` to bare-handed seconds and records
 * `rawHardness` / `requiresTool` alongside it.
 */
function normaliseHardness(types) {
  for (const b of types) {
    const h = b.hardness
    if (h && h.__hardness) {
      b.rawHardness = h.raw
      b.requiresTool = h.tool
      b.hardness = bareHandSeconds(h.raw, h.tool)
    } else {
      // Bedrock, which is Infinity and requires nothing because nothing works.
      b.rawHardness = h
      b.requiresTool = false
    }
  }
  return types
}

/*
 * Biome tints. Minecraft ships grass and most leaves GREYSCALE and multiplies
 * them by a per-biome colour at render time; a pack that does the same gives
 * you a white lawn if you just copy the file out. These are the plains-biome
 * colours, and the build applies them only when the source texture actually
 * looks greyscale -- some packs (including CE, for birch and spruce) ship
 * pre-coloured leaves, and tinting those twice turns them to mud.
 */
const GRASS = [0x91, 0xbd, 0x59]
const FOLIAGE = [0x77, 0xab, 0x2f]
const SPRUCE = [0x61, 0x99, 0x61]
const BIRCH = [0x80, 0xa7, 0x55]
// Cherry leaves aren't biome-tinted at all in Minecraft; this only exists so
// the CE fallback (derived from a greyscale leaf) doesn't come out grey.
const CHERRY = [0xe8, 0xa5, 0xc4]

/* ------------------------------------------------------------------ *
 * Core -- ids 1-17, frozen. island.js builds the world out of these.
 * ------------------------------------------------------------------ */

const CORE = [
  { id: 1, key: 'grass', name: 'Grass Block',
    top: 'grass_block_top', bottom: 'dirt', side: 'grass_block_side',
    hardness: T(0.6, false), drops: 2 },
  { id: 2, key: 'dirt', name: 'Dirt', all: 'dirt', hardness: T(0.5, false) },
  // Stone drops cobblestone unless mined with Silk Touch.
  { id: 3, key: 'stone', name: 'Stone', all: 'stone', hardness: T(1.5), drops: 4 },
  { id: 4, key: 'cobblestone', name: 'Cobblestone', all: 'cobblestone', hardness: T(2) },
  { id: 5, key: 'planks', name: 'Oak Planks', all: 'oak_planks', hardness: T(2, false) },

  // Unbreakable, like the real thing. interact.js checks for this.
  { id: 6, key: 'bedrock', name: 'Bedrock', all: 'bedrock', hardness: Infinity },

  { id: 7, key: 'gravel', name: 'Gravel', all: 'gravel', hardness: T(0.6, false) },
  { id: 8, key: 'andesite', name: 'Andesite', all: 'andesite', hardness: T(1.5) },
  { id: 9, key: 'diorite', name: 'Diorite', all: 'diorite', hardness: T(1.5) },
  { id: 10, key: 'granite', name: 'Granite', all: 'granite', hardness: T(1.5) },

  // All ores are hardness 3.0 in Minecraft and require a pickaxe, so bare
  // handed they take 15 seconds each.
  { id: 11, key: 'coal_ore', name: 'Coal Ore', all: 'coal_ore', hardness: T(3) },
  { id: 12, key: 'iron_ore', name: 'Iron Ore', all: 'iron_ore', hardness: T(3) },
  { id: 13, key: 'gold_ore', name: 'Gold Ore', all: 'gold_ore', hardness: T(3) },
  { id: 14, key: 'redstone_ore', name: 'Redstone Ore', all: 'redstone_ore', hardness: T(3) },
  { id: 15, key: 'lapis_ore', name: 'Lapis Lazuli Ore', all: 'lapis_ore', hardness: T(3) },
  { id: 16, key: 'diamond_ore', name: 'Diamond Ore', all: 'diamond_ore', hardness: T(3) },
  { id: 17, key: 'emerald_ore', name: 'Emerald Ore', all: 'emerald_ore', hardness: T(3) },
]

/* ------------------------------------------------------------------ *
 * Stone and rock. Everything a pickaxe is nominally required for and
 * that isn't an ore, a brick with a colour, or from the Nether.
 * ------------------------------------------------------------------ */

const STONE = [
  { id: 18, key: 'smooth_stone', name: 'Smooth Stone', all: 'smooth_stone', hardness: T(2) },
  { id: 19, key: 'stone_bricks', name: 'Stone Bricks', all: 'stone_bricks', hardness: T(1.5) },
  { id: 20, key: 'mossy_stone_bricks', name: 'Mossy Stone Bricks', all: 'mossy_stone_bricks', hardness: T(1.5) },
  { id: 21, key: 'cracked_stone_bricks', name: 'Cracked Stone Bricks', all: 'cracked_stone_bricks', hardness: T(1.5) },
  { id: 22, key: 'chiseled_stone_bricks', name: 'Chiseled Stone Bricks', all: 'chiseled_stone_bricks', hardness: T(1.5) },
  { id: 23, key: 'mossy_cobblestone', name: 'Mossy Cobblestone', all: 'mossy_cobblestone', hardness: T(2) },
  { id: 24, key: 'polished_andesite', name: 'Polished Andesite', all: 'polished_andesite', hardness: T(1.5) },
  { id: 25, key: 'polished_diorite', name: 'Polished Diorite', all: 'polished_diorite', hardness: T(1.5) },
  { id: 26, key: 'polished_granite', name: 'Polished Granite', all: 'polished_granite', hardness: T(1.5) },
  { id: 27, key: 'bricks', name: 'Bricks', all: 'bricks', hardness: T(2) },
  { id: 28, key: 'obsidian', name: 'Obsidian', all: 'obsidian', hardness: T(50) },
  { id: 29, key: 'crying_obsidian', name: 'Crying Obsidian', all: 'crying_obsidian', hardness: T(50) },
  // The vanilla file is `magma`, not `magma_block`, and it's an animation strip.
  { id: 30, key: 'magma_block', name: 'Magma Block', all: 'magma', hardness: T(0.5) },

  // Caves & Cliffs stone. Pixel Perfection CE is a 1.16 pack and has none of
  // this -- see CE_SUBSTITUTES in build-textures.mjs for what it draws instead.
  { id: 31, key: 'tuff', name: 'Tuff', all: 'tuff', hardness: T(1.5) },
  { id: 32, key: 'polished_tuff', name: 'Polished Tuff', all: 'polished_tuff', hardness: T(1.5) },
  { id: 33, key: 'tuff_bricks', name: 'Tuff Bricks', all: 'tuff_bricks', hardness: T(1.5) },
  { id: 34, key: 'chiseled_tuff', name: 'Chiseled Tuff',
    top: 'chiseled_tuff_top', bottom: 'chiseled_tuff_top', side: 'chiseled_tuff', hardness: T(1.5) },
  { id: 35, key: 'chiseled_tuff_bricks', name: 'Chiseled Tuff Bricks',
    top: 'chiseled_tuff_bricks_top', bottom: 'chiseled_tuff_bricks_top', side: 'chiseled_tuff_bricks', hardness: T(1.5) },
  { id: 36, key: 'calcite', name: 'Calcite', all: 'calcite', hardness: T(0.75) },
  { id: 37, key: 'dripstone_block', name: 'Dripstone Block', all: 'dripstone_block', hardness: T(1.5) },
  { id: 38, key: 'amethyst_block', name: 'Block of Amethyst', all: 'amethyst_block', hardness: T(1.5) },
  { id: 39, key: 'budding_amethyst', name: 'Budding Amethyst', all: 'budding_amethyst', hardness: T(1.5) },
  { id: 40, key: 'moss_block', name: 'Moss Block', all: 'moss_block', hardness: T(0.1, false) },

  // Deepslate drops cobbled deepslate, the same way stone drops cobblestone.
  { id: 41, key: 'deepslate', name: 'Deepslate',
    top: 'deepslate_top', bottom: 'deepslate_top', side: 'deepslate', hardness: T(3), drops: 42 },
  { id: 42, key: 'cobbled_deepslate', name: 'Cobbled Deepslate', all: 'cobbled_deepslate', hardness: T(3.5) },
  { id: 43, key: 'polished_deepslate', name: 'Polished Deepslate', all: 'polished_deepslate', hardness: T(3.5) },
  { id: 44, key: 'deepslate_bricks', name: 'Deepslate Bricks', all: 'deepslate_bricks', hardness: T(3.5) },
  { id: 45, key: 'cracked_deepslate_bricks', name: 'Cracked Deepslate Bricks', all: 'cracked_deepslate_bricks', hardness: T(3.5) },
  { id: 46, key: 'deepslate_tiles', name: 'Deepslate Tiles', all: 'deepslate_tiles', hardness: T(3.5) },
  { id: 47, key: 'cracked_deepslate_tiles', name: 'Cracked Deepslate Tiles', all: 'cracked_deepslate_tiles', hardness: T(3.5) },
  { id: 48, key: 'chiseled_deepslate', name: 'Chiseled Deepslate', all: 'chiseled_deepslate', hardness: T(3.5) },
  { id: 49, key: 'reinforced_deepslate', name: 'Reinforced Deepslate',
    top: 'reinforced_deepslate_top', bottom: 'reinforced_deepslate_bottom',
    side: 'reinforced_deepslate_side', hardness: Infinity },
]

/* ------------------------------------------------------------------ *
 * Sandstone. Both colours follow the same shape: the plain block is a
 * pillar (distinct top and bottom), and the three variants reuse the
 * plain top and bottom with a different side.
 * ------------------------------------------------------------------ */

const sandstoneSet = (from, prefix, label) => {
  const top = `${prefix}_top`, bottom = `${prefix}_bottom`
  return [
    { id: from, key: prefix, name: label, top, bottom, side: prefix },
    // chiseled_/cut_sandstone.json are cube_column: the top on both ends
    // (only plain sandstone has a separate bottom; face audit, part 5).
    { id: from + 1, key: `chiseled_${prefix}`, name: `Chiseled ${label}`,
      top, bottom: top, side: `chiseled_${prefix}` },
    { id: from + 2, key: `cut_${prefix}`, name: `Cut ${label}`,
      top, bottom: top, side: `cut_${prefix}` },
    // Smooth sandstone is the top texture on all six faces -- there is no
    // `smooth_sandstone.png` in the game at all.
    { id: from + 3, key: `smooth_${prefix}`, name: `Smooth ${label}`, all: top },
  ].map(b => ({ hardness: T(0.8), ...b }))
}

const SANDSTONE = [
  ...sandstoneSet(50, 'sandstone', 'Sandstone'),
  ...sandstoneSet(54, 'red_sandstone', 'Red Sandstone'),
]

/* ------------------------------------------------------------------ *
 * Ground: dirt variants, the loose blocks, and mud.
 * ------------------------------------------------------------------ */

const GROUND = [
  { id: 58, key: 'coarse_dirt', name: 'Coarse Dirt', all: 'coarse_dirt', hardness: T(0.5, false) },
  { id: 59, key: 'rooted_dirt', name: 'Rooted Dirt', all: 'rooted_dirt', hardness: T(0.5, false) },
  // Grass-likes drop plain dirt, same rule as the grass block.
  { id: 60, key: 'podzol', name: 'Podzol',
    top: 'podzol_top', bottom: 'dirt', side: 'podzol_side', hardness: T(0.5, false), drops: 2 },
  { id: 61, key: 'mycelium', name: 'Mycelium',
    top: 'mycelium_top', bottom: 'dirt', side: 'mycelium_side', hardness: T(0.5, false), drops: 2 },
  { id: 62, key: 'clay', name: 'Clay', all: 'clay', hardness: T(0.6, false) },
  { id: 63, key: 'sand', name: 'Sand', all: 'sand', hardness: T(0.5, false) },
  { id: 64, key: 'red_sand', name: 'Red Sand', all: 'red_sand', hardness: T(0.5, false) },
  { id: 65, key: 'mud', name: 'Mud', all: 'mud', hardness: T(0.5, false) },
  { id: 66, key: 'packed_mud', name: 'Packed Mud', all: 'packed_mud', hardness: T(1, false) },
  { id: 67, key: 'mud_bricks', name: 'Mud Bricks', all: 'mud_bricks', hardness: T(1.5) },
  // Snow is one of the few blocks that genuinely requires a shovel.
  { id: 68, key: 'snow_block', name: 'Snow Block', all: 'snow', hardness: T(0.2) },
]

/* ------------------------------------------------------------------ *
 * Ice. Translucent, so `alpha` -- which puts them on the atlas page
 * that gets alpha blending, and tells noa not to cull their neighbours.
 *
 * `friction` is Minecraft's Block.getFriction, and the three values here are
 * the only reason anyone builds an ice road: 0.98 for ice and packed ice,
 * 0.989 for blue ice, against 0.6 for every ordinary block. It is a
 * SLIPPERINESS, not a friction -- higher means MORE slide -- and it does two
 * things at once, which is the part worth knowing: it sets how much speed you
 * keep each tick AND, through 0.1 * (0.6/friction)^3, how hard you may push.
 * That is why ice is slow to get going and slow to stop rather than simply
 * fast. physics.js owns the arithmetic; this table owns the numbers.
 * ------------------------------------------------------------------ */

const ICE = [
  { id: 69, key: 'ice', name: 'Ice', all: 'ice', hardness: T(0.5, false), alpha: true, friction: 0.98 },
  { id: 70, key: 'packed_ice', name: 'Packed Ice', all: 'packed_ice', hardness: T(0.5, false), friction: 0.98 },
  { id: 71, key: 'blue_ice', name: 'Blue Ice', all: 'blue_ice', hardness: T(2.8, false), friction: 0.989 },
]

/* ------------------------------------------------------------------ *
 * Ores and the blocks you smelt them into.
 * ------------------------------------------------------------------ */

const ORES = [
  { id: 72, key: 'copper_ore', name: 'Copper Ore', all: 'copper_ore', hardness: T(3) },
  { id: 73, key: 'nether_gold_ore', name: 'Nether Gold Ore', all: 'nether_gold_ore', hardness: T(3) },
  { id: 74, key: 'nether_quartz_ore', name: 'Nether Quartz Ore', all: 'nether_quartz_ore', hardness: T(3) },

  // Deepslate ores are hardness 4.5 rather than 3.0 -- 50% slower than the
  // stone versions, which is the whole reason mining deep feels different.
  ...['coal', 'iron', 'copper', 'gold', 'redstone', 'lapis', 'diamond', 'emerald']
    .map((ore, i) => ({
      id: 75 + i, key: `deepslate_${ore}_ore`,
      name: `Deepslate ${ore[0].toUpperCase()}${ore.slice(1)} Ore`,
      all: `deepslate_${ore}_ore`, hardness: T(4.5),
    })),

  { id: 83, key: 'ancient_debris', name: 'Ancient Debris',
    top: 'ancient_debris_top', bottom: 'ancient_debris_top', side: 'ancient_debris_side', hardness: T(30) },

  { id: 84, key: 'coal_block', name: 'Block of Coal', all: 'coal_block', hardness: T(5) },
  { id: 85, key: 'iron_block', name: 'Block of Iron', all: 'iron_block', hardness: T(5) },
  { id: 86, key: 'gold_block', name: 'Block of Gold', all: 'gold_block', hardness: T(3) },
  { id: 87, key: 'diamond_block', name: 'Block of Diamond', all: 'diamond_block', hardness: T(5) },
  { id: 88, key: 'emerald_block', name: 'Block of Emerald', all: 'emerald_block', hardness: T(5) },
  { id: 89, key: 'lapis_block', name: 'Block of Lapis Lazuli', all: 'lapis_block', hardness: T(3) },
  { id: 90, key: 'redstone_block', name: 'Block of Redstone', all: 'redstone_block', hardness: T(5) },
  { id: 91, key: 'netherite_block', name: 'Block of Netherite', all: 'netherite_block', hardness: T(50) },
  { id: 92, key: 'raw_iron_block', name: 'Block of Raw Iron', all: 'raw_iron_block', hardness: T(5) },
  { id: 93, key: 'raw_copper_block', name: 'Block of Raw Copper', all: 'raw_copper_block', hardness: T(5) },
  { id: 94, key: 'raw_gold_block', name: 'Block of Raw Gold', all: 'raw_gold_block', hardness: T(5) },
]

/* ------------------------------------------------------------------ *
 * Copper, in all four oxidation stages. The waxed variants are omitted
 * deliberately: they are pixel-identical to the unwaxed ones, so they'd
 * cost 16 more block ids and 0 new pixels.
 * ------------------------------------------------------------------ */

const OXIDATION = [['', ''], ['exposed_', 'Exposed '], ['weathered_', 'Weathered '], ['oxidized_', 'Oxidized ']]

const copperSet = (from, suffix, label) => OXIDATION.map(([p, P], i) => ({
  id: from + i, key: `${p}${suffix}`, name: `${P}${label}`,
  all: `${p}${suffix}`, hardness: T(3),
}))

const COPPER = [
  // The plain block is the one irregular name in the family: `copper_block`
  // fresh, then just `exposed_copper` / `weathered_copper` / `oxidized_copper`.
  { id: 95, key: 'copper_block', name: 'Block of Copper', all: 'copper_block', hardness: T(3) },
  ...OXIDATION.slice(1).map(([p, P], i) => ({
    id: 96 + i, key: `${p}copper`, name: `${P}Copper`, all: `${p}copper`, hardness: T(3),
  })),
  ...copperSet(99, 'cut_copper', 'Cut Copper'),
  ...copperSet(103, 'chiseled_copper', 'Chiseled Copper'),
  { id: 107, key: 'copper_bulb', name: 'Copper Bulb', all: 'copper_bulb', hardness: T(3) },
  { id: 108, key: 'copper_grate', name: 'Copper Grate', all: 'copper_grate', hardness: T(3), alpha: true },
]

/* ------------------------------------------------------------------ *
 * Quartz, purpur, end stone.
 * ------------------------------------------------------------------ */

const QUARTZ_END = [
  { id: 109, key: 'quartz_block', name: 'Block of Quartz',
    // quartz_block.json is cube_column (end = quartz_block_top on both ends).
    top: 'quartz_block_top', bottom: 'quartz_block_top', side: 'quartz_block_side', hardness: T(0.8) },
  { id: 110, key: 'chiseled_quartz_block', name: 'Chiseled Quartz Block',
    top: 'chiseled_quartz_block_top', bottom: 'chiseled_quartz_block_top',
    side: 'chiseled_quartz_block', hardness: T(0.8) },
  { id: 111, key: 'quartz_pillar', name: 'Quartz Pillar',
    top: 'quartz_pillar_top', bottom: 'quartz_pillar_top', side: 'quartz_pillar', hardness: T(0.8) },
  // Smooth quartz has no texture of its own; it's the plain block's bottom.
  { id: 112, key: 'smooth_quartz', name: 'Smooth Quartz', all: 'quartz_block_bottom', hardness: T(0.8) },
  { id: 113, key: 'quartz_bricks', name: 'Quartz Bricks', all: 'quartz_bricks', hardness: T(0.8) },
  { id: 114, key: 'purpur_block', name: 'Purpur Block', all: 'purpur_block', hardness: T(1.5) },
  { id: 115, key: 'purpur_pillar', name: 'Purpur Pillar',
    top: 'purpur_pillar_top', bottom: 'purpur_pillar_top', side: 'purpur_pillar', hardness: T(1.5) },
  { id: 116, key: 'end_stone', name: 'End Stone', all: 'end_stone', hardness: T(3) },
  { id: 117, key: 'end_stone_bricks', name: 'End Stone Bricks', all: 'end_stone_bricks', hardness: T(3) },
]

/* ------------------------------------------------------------------ *
 * Prismarine. All four are animation strips in vanilla; the build takes
 * the first frame, since noa's atlas is one still layer per material.
 * ------------------------------------------------------------------ */

const PRISMARINE = [
  { id: 118, key: 'prismarine', name: 'Prismarine', all: 'prismarine', hardness: T(1.5) },
  { id: 119, key: 'prismarine_bricks', name: 'Prismarine Bricks', all: 'prismarine_bricks', hardness: T(1.5) },
  { id: 120, key: 'dark_prismarine', name: 'Dark Prismarine', all: 'dark_prismarine', hardness: T(1.5) },
  { id: 121, key: 'sea_lantern', name: 'Sea Lantern', all: 'sea_lantern', hardness: T(0.3, false) },
]

/* ------------------------------------------------------------------ *
 * The Nether.
 * ------------------------------------------------------------------ */

const NETHER = [
  { id: 122, key: 'netherrack', name: 'Netherrack', all: 'netherrack', hardness: T(0.4) },
  { id: 123, key: 'nether_bricks', name: 'Nether Bricks', all: 'nether_bricks', hardness: T(2) },
  { id: 124, key: 'cracked_nether_bricks', name: 'Cracked Nether Bricks', all: 'cracked_nether_bricks', hardness: T(2) },
  { id: 125, key: 'chiseled_nether_bricks', name: 'Chiseled Nether Bricks', all: 'chiseled_nether_bricks', hardness: T(2) },
  { id: 126, key: 'red_nether_bricks', name: 'Red Nether Bricks', all: 'red_nether_bricks', hardness: T(2) },
  /*
   * `speedFactor` is Block.getSpeedFactor and is a DIFFERENT mechanism from
   * `friction` above, which is the thing everyone conflates. Friction changes
   * how you accelerate and how you keep speed; the speed factor is a flat
   * multiplier Entity.move applies to horizontal velocity every tick you are
   * on the block. Soul sand is 0.4 -- shared with honey, which this world has
   * no block for yet -- and 1.0 everywhere else.
   */
  { id: 127, key: 'soul_sand', name: 'Soul Sand', all: 'soul_sand', hardness: T(0.5, false), speedFactor: 0.4 },
  { id: 128, key: 'soul_soil', name: 'Soul Soil', all: 'soul_soil', hardness: T(0.5, false) },
  { id: 129, key: 'glowstone', name: 'Glowstone', all: 'glowstone', hardness: T(0.3, false) },
  { id: 130, key: 'shroomlight', name: 'Shroomlight', all: 'shroomlight', hardness: T(1, false) },
  { id: 131, key: 'nether_wart_block', name: 'Nether Wart Block', all: 'nether_wart_block', hardness: T(1, false) },
  { id: 132, key: 'warped_wart_block', name: 'Warped Wart Block', all: 'warped_wart_block', hardness: T(1, false) },
  // Nylium is a grass-like: mining it gives plain netherrack.
  { id: 133, key: 'crimson_nylium', name: 'Crimson Nylium',
    top: 'crimson_nylium', bottom: 'netherrack', side: 'crimson_nylium_side', hardness: T(0.4), drops: 122 },
  { id: 134, key: 'warped_nylium', name: 'Warped Nylium',
    top: 'warped_nylium', bottom: 'netherrack', side: 'warped_nylium_side', hardness: T(0.4), drops: 122 },
  { id: 135, key: 'basalt', name: 'Basalt',
    top: 'basalt_top', bottom: 'basalt_top', side: 'basalt_side', hardness: T(1.25) },
  { id: 136, key: 'polished_basalt', name: 'Polished Basalt',
    top: 'polished_basalt_top', bottom: 'polished_basalt_top', side: 'polished_basalt_side', hardness: T(1.25) },
  { id: 137, key: 'smooth_basalt', name: 'Smooth Basalt', all: 'smooth_basalt', hardness: T(1.25) },
  { id: 138, key: 'blackstone', name: 'Blackstone',
    top: 'blackstone_top', bottom: 'blackstone_top', side: 'blackstone', hardness: T(1.5) },
  { id: 139, key: 'polished_blackstone', name: 'Polished Blackstone', all: 'polished_blackstone', hardness: T(2) },
  { id: 140, key: 'polished_blackstone_bricks', name: 'Polished Blackstone Bricks', all: 'polished_blackstone_bricks', hardness: T(1.5) },
  { id: 141, key: 'cracked_polished_blackstone_bricks', name: 'Cracked Polished Blackstone Bricks', all: 'cracked_polished_blackstone_bricks', hardness: T(1.5) },
  { id: 142, key: 'chiseled_polished_blackstone', name: 'Chiseled Polished Blackstone', all: 'chiseled_polished_blackstone', hardness: T(1.5) },
  { id: 143, key: 'gilded_blackstone', name: 'Gilded Blackstone', all: 'gilded_blackstone', hardness: T(1.5) },
  { id: 144, key: 'bone_block', name: 'Bone Block',
    top: 'bone_block_top', bottom: 'bone_block_top', side: 'bone_block_side', hardness: T(2) },
  { id: 145, key: 'lodestone', name: 'Lodestone',
    top: 'lodestone_top', bottom: 'lodestone_top', side: 'lodestone_side', hardness: T(3.5) },
  // The anchor has five charge states; this is the uncharged one.
  { id: 146, key: 'respawn_anchor', name: 'Respawn Anchor',
    top: 'respawn_anchor_top_off', bottom: 'respawn_anchor_bottom',
    side: 'respawn_anchor_side0', hardness: T(50) },
]

/* ------------------------------------------------------------------ *
 * Post-1.16 oddments that don't belong to any of the sets above.
 * ------------------------------------------------------------------ */

const MODERN = [
  { id: 147, key: 'sculk', name: 'Sculk', all: 'sculk', hardness: T(0.2, false) },
  { id: 148, key: 'sculk_catalyst', name: 'Sculk Catalyst',
    top: 'sculk_catalyst_top', bottom: 'sculk_catalyst_bottom',
    side: 'sculk_catalyst_side', hardness: T(3, false) },
  ...['ochre', 'verdant', 'pearlescent'].map((c, i) => ({
    id: 149 + i, key: `${c}_froglight`, name: `${c[0].toUpperCase()}${c.slice(1)} Froglight`,
    top: `${c}_froglight_top`, bottom: `${c}_froglight_top`, side: `${c}_froglight_side`,
    hardness: T(0.3, false),
  })),
  { id: 152, key: 'resin_block', name: 'Block of Resin', all: 'resin_block', hardness: T(1, false) },
  { id: 153, key: 'resin_bricks', name: 'Resin Bricks', all: 'resin_bricks', hardness: T(1.5) },
]

/* ------------------------------------------------------------------ *
 * Wood. Every set is the same five or six blocks, so it's generated
 * rather than typed out 12 times: planks, log, wood (the all-bark
 * block), the two stripped versions, and leaves.
 *
 * `from` is written out at each call site so the ids stay greppable --
 * a running counter would be shorter and would silently renumber
 * everything downstream the first time someone inserts a wood type.
 * ------------------------------------------------------------------ */

const woodSet = (from, wood, label, o = {}) => {
  const log = o.log ?? `${wood}_log`           // crimson/warped are "stems"
  const logWord = o.logWord ?? 'Log'
  const woodWord = o.woodWord ?? 'wood'        // crimson/warped are "hyphae"
  const woodLabel = o.woodLabel ?? 'Wood'

  const rows = []
  // Oak planks are id 5, from before this table existed, so the oak set
  // starts at its log instead.
  if (!o.skipPlanks) {
    rows.push({ key: `${wood}_planks`, name: `${label} Planks`, all: `${wood}_planks` })
  }
  rows.push(
    { key: log, name: `${label} ${logWord}`, top: `${log}_top`, bottom: `${log}_top`, side: log },
    { key: `stripped_${log}`, name: `Stripped ${label} ${logWord}`,
      top: `stripped_${log}_top`, bottom: `stripped_${log}_top`, side: `stripped_${log}` },
    // "Wood" / "hyphae" is bark on all six faces -- no texture of its own.
    { key: `${wood}_${woodWord}`, name: `${label} ${woodLabel}`, all: log },
    { key: `stripped_${wood}_${woodWord}`, name: `Stripped ${label} ${woodLabel}`, all: `stripped_${log}` },
  )
  if (o.leaves !== false) {
    // `leafTint` is separate from having leaves at all: vanilla ships most
    // leaves greyscale and tints them per biome, but pale oak's are already
    // the colour they should be, so tinting them would be wrong.
    rows.push({ key: `${wood}_leaves`, name: `${label} Leaves`, all: `${wood}_leaves`,
      hardness: T(0.2, false), alpha: true, tint: o.leafTint })
  }
  return rows.map((r, i) => ({ id: from + i, hardness: T(2, false), ...r }))
}

const WOOD = [
  ...woodSet(154, 'oak', 'Oak', { skipPlanks: true, leafTint: FOLIAGE }),
  ...woodSet(159, 'spruce', 'Spruce', { leafTint: SPRUCE }),
  ...woodSet(165, 'birch', 'Birch', { leafTint: BIRCH }),
  ...woodSet(171, 'jungle', 'Jungle', { leafTint: FOLIAGE }),
  ...woodSet(177, 'acacia', 'Acacia', { leafTint: FOLIAGE }),
  ...woodSet(183, 'dark_oak', 'Dark Oak', { leafTint: FOLIAGE }),
  ...woodSet(189, 'mangrove', 'Mangrove', { leafTint: FOLIAGE }),
  ...woodSet(195, 'cherry', 'Cherry', { leafTint: CHERRY }),
  ...woodSet(201, 'pale_oak', 'Pale Oak'),

  // Nether "wood" has no leaves and uses stem/hyphae naming.
  ...woodSet(207, 'crimson', 'Crimson', { log: 'crimson_stem', logWord: 'Stem', woodWord: 'hyphae', woodLabel: 'Hyphae', leaves: false }),
  ...woodSet(212, 'warped', 'Warped', { log: 'warped_stem', logWord: 'Stem', woodWord: 'hyphae', woodLabel: 'Hyphae', leaves: false }),

  // Bamboo breaks the pattern completely: no leaves, no "wood" block, and an
  // extra plank variant, so it's written out.
  { id: 217, key: 'bamboo_planks', name: 'Bamboo Planks', all: 'bamboo_planks', hardness: T(2, false) },
  { id: 218, key: 'bamboo_mosaic', name: 'Bamboo Mosaic', all: 'bamboo_mosaic', hardness: T(2, false) },
  { id: 219, key: 'bamboo_block', name: 'Block of Bamboo',
    top: 'bamboo_block_top', bottom: 'bamboo_block_top', side: 'bamboo_block', hardness: T(2, false) },
  { id: 220, key: 'stripped_bamboo_block', name: 'Block of Stripped Bamboo',
    top: 'stripped_bamboo_block_top', bottom: 'stripped_bamboo_block_top',
    side: 'stripped_bamboo_block', hardness: T(2, false) },
]

/* ------------------------------------------------------------------ *
 * The 16-colour families: wool, concrete, concrete powder, terracotta,
 * glazed terracotta, stained glass. All follow `<colour>_<suffix>`.
 * ------------------------------------------------------------------ */

const DYES = [
  ['white', 'White'], ['orange', 'Orange'], ['magenta', 'Magenta'], ['light_blue', 'Light Blue'],
  ['yellow', 'Yellow'], ['lime', 'Lime'], ['pink', 'Pink'], ['gray', 'Gray'],
  ['light_gray', 'Light Gray'], ['cyan', 'Cyan'], ['purple', 'Purple'], ['blue', 'Blue'],
  ['brown', 'Brown'], ['green', 'Green'], ['red', 'Red'], ['black', 'Black'],
]

/** Ids run `from`..`from+15` in Minecraft's canonical dye order. Never reorder. */
const dyed = (from, suffix, label, props) => DYES.map(([c, C], i) => ({
  id: from + i, key: `${c}_${suffix}`, name: `${C} ${label}`, all: `${c}_${suffix}`, ...props,
}))

const WOOL = dyed(221, 'wool', 'Wool', { hardness: T(0.8, false) })
const CONCRETE = dyed(237, 'concrete', 'Concrete', { hardness: T(1.8) })
const CONCRETE_POWDER = dyed(253, 'concrete_powder', 'Concrete Powder', { hardness: T(0.5, false) })

const TERRACOTTA = [
  { id: 269, key: 'terracotta', name: 'Terracotta', all: 'terracotta', hardness: T(1.25) },
  ...dyed(270, 'terracotta', 'Terracotta', { hardness: T(1.25) }),
  // Glazed terracotta is directional in Minecraft (the pattern rotates per
  // face). noa has no per-face rotation, so all six faces get the same tile.
  ...dyed(286, 'glazed_terracotta', 'Glazed Terracotta', { hardness: T(1.4) }),
]

const GLASS = [
  { id: 302, key: 'glass', name: 'Glass', all: 'glass', hardness: T(0.3, false), alpha: true },
  { id: 303, key: 'tinted_glass', name: 'Tinted Glass', all: 'tinted_glass', hardness: T(0.3, false), alpha: true },
  ...dyed(304, 'stained_glass', 'Stained Glass', { hardness: T(0.3, false), alpha: true }),
]

/* ------------------------------------------------------------------ *
 * Utility blocks -- the ones with a distinct front face, plus the
 * plants-that-are-cubes and the odds and ends.
 * ------------------------------------------------------------------ */

const UTILITY = [
  // `front` makes this a six-face block; registerBlocks() expands it.
  { id: 320, key: 'crafting_table', name: 'Crafting Table',
    top: 'crafting_table_top', bottom: 'oak_planks',
    side: 'crafting_table_side', front: 'crafting_table_front', hardness: T(2.5, false) },
  { id: 321, key: 'furnace', name: 'Furnace',
    top: 'furnace_top', bottom: 'furnace_top', side: 'furnace_side', front: 'furnace_front', hardness: T(3.5) },
  { id: 322, key: 'blast_furnace', name: 'Blast Furnace',
    top: 'blast_furnace_top', bottom: 'blast_furnace_top',
    side: 'blast_furnace_side', front: 'blast_furnace_front', hardness: T(3.5) },
  { id: 323, key: 'smoker', name: 'Smoker',
    top: 'smoker_top', bottom: 'smoker_bottom', side: 'smoker_side', front: 'smoker_front', hardness: T(3.5) },
  { id: 324, key: 'bookshelf', name: 'Bookshelf',
    top: 'oak_planks', bottom: 'oak_planks', side: 'bookshelf', hardness: T(1.5, false) },
  { id: 325, key: 'chiseled_bookshelf', name: 'Chiseled Bookshelf',
    top: 'chiseled_bookshelf_top', bottom: 'chiseled_bookshelf_top',
    side: 'chiseled_bookshelf_side', front: 'chiseled_bookshelf_empty', hardness: T(1.5, false) },

  { id: 326, key: 'tnt', name: 'TNT',
    top: 'tnt_top', bottom: 'tnt_bottom', side: 'tnt_side', hardness: 0 },
  { id: 327, key: 'melon', name: 'Melon',
    top: 'melon_top', bottom: 'melon_top', side: 'melon_side', hardness: T(1, false) },
  { id: 328, key: 'pumpkin', name: 'Pumpkin',
    top: 'pumpkin_top', bottom: 'pumpkin_top', side: 'pumpkin_side', hardness: T(1, false) },
  { id: 329, key: 'carved_pumpkin', name: 'Carved Pumpkin',
    top: 'pumpkin_top', bottom: 'pumpkin_top', side: 'pumpkin_side', front: 'carved_pumpkin', hardness: T(1, false) },
  { id: 330, key: 'jack_o_lantern', name: 'Jack o\'Lantern',
    top: 'pumpkin_top', bottom: 'pumpkin_top', side: 'pumpkin_side', front: 'jack_o_lantern', hardness: T(1, false) },
  { id: 331, key: 'hay_block', name: 'Hay Bale',
    top: 'hay_block_top', bottom: 'hay_block_top', side: 'hay_block_side', hardness: T(0.5, false) },
  { id: 332, key: 'dried_kelp_block', name: 'Dried Kelp Block',
    top: 'dried_kelp_top', bottom: 'dried_kelp_bottom', side: 'dried_kelp_side', hardness: T(0.5, false) },
  { id: 333, key: 'honeycomb_block', name: 'Honeycomb Block', all: 'honeycomb_block', hardness: T(0.6, false) },
  // Slime is 0.8 slippery: not ice, but enough that you overshoot on it. Its
  // bounce is a separate mechanic (Block.getJumpFactor and the landing
  // bounce-back) and is not reproduced -- see physics.js.
  { id: 334, key: 'slime_block', name: 'Slime Block', all: 'slime_block', hardness: 0, alpha: true, friction: 0.8 },
  { id: 335, key: 'sponge', name: 'Sponge', all: 'sponge', hardness: T(0.6, false) },
  { id: 336, key: 'wet_sponge', name: 'Wet Sponge', all: 'wet_sponge', hardness: T(0.6, false) },

  { id: 337, key: 'note_block', name: 'Note Block', all: 'note_block', hardness: T(0.8, false) },
  { id: 338, key: 'jukebox', name: 'Jukebox',
    top: 'jukebox_top', bottom: 'jukebox_side', side: 'jukebox_side', hardness: T(2, false) },
  { id: 339, key: 'redstone_lamp', name: 'Redstone Lamp', all: 'redstone_lamp', hardness: T(0.3, false) },
  { id: 340, key: 'target', name: 'Target',
    top: 'target_top', bottom: 'target_top', side: 'target_side', hardness: T(0.5, false) },
  { id: 341, key: 'observer', name: 'Observer',
    top: 'observer_top', bottom: 'observer_top', side: 'observer_side', front: 'observer_front', hardness: T(3) },
  { id: 342, key: 'piston', name: 'Piston',
    top: 'piston_top', bottom: 'piston_bottom', side: 'piston_side', hardness: T(1.5) },
  { id: 343, key: 'sticky_piston', name: 'Sticky Piston',
    top: 'piston_top_sticky', bottom: 'piston_bottom', side: 'piston_side', hardness: T(1.5) },
  { id: 344, key: 'dispenser', name: 'Dispenser',
    top: 'furnace_top', bottom: 'furnace_top', side: 'furnace_side', front: 'dispenser_front', hardness: T(3.5) },
  { id: 345, key: 'dropper', name: 'Dropper',
    top: 'furnace_top', bottom: 'furnace_top', side: 'furnace_side', front: 'dropper_front', hardness: T(3.5) },

  { id: 346, key: 'barrel', name: 'Barrel',
    top: 'barrel_top', bottom: 'barrel_bottom', side: 'barrel_side', hardness: T(2.5, false) },
  { id: 347, key: 'loom', name: 'Loom',
    top: 'loom_top', bottom: 'loom_bottom', side: 'loom_side', front: 'loom_front', hardness: T(2.5, false) },
  { id: 348, key: 'cartography_table', name: 'Cartography Table',
    top: 'cartography_table_top', bottom: 'dark_oak_planks',
    side: 'cartography_table_side1', front: 'cartography_table_side3', hardness: T(2.5, false) },
  { id: 349, key: 'fletching_table', name: 'Fletching Table',
    top: 'fletching_table_top', bottom: 'birch_planks',
    side: 'fletching_table_side', front: 'fletching_table_front', hardness: T(2.5, false) },
  { id: 350, key: 'smithing_table', name: 'Smithing Table',
    top: 'smithing_table_top', bottom: 'smithing_table_bottom',
    side: 'smithing_table_side', front: 'smithing_table_front', hardness: T(2.5, false) },
  { id: 351, key: 'beehive', name: 'Beehive',
    top: 'beehive_end', bottom: 'beehive_end', side: 'beehive_side', front: 'beehive_front', hardness: T(0.6, false) },
  { id: 352, key: 'bee_nest', name: 'Bee Nest',
    top: 'bee_nest_top', bottom: 'bee_nest_bottom', side: 'bee_nest_side', front: 'bee_nest_front', hardness: T(0.3, false) },

  // Mushroom blocks are all-pores in the inventory; the caps only appear on
  // faces exposed to air, which is per-face state noa can't express.
  { id: 353, key: 'brown_mushroom_block', name: 'Brown Mushroom Block', all: 'brown_mushroom_block', hardness: T(0.2, false) },
  { id: 354, key: 'red_mushroom_block', name: 'Red Mushroom Block', all: 'red_mushroom_block', hardness: T(0.2, false) },
  { id: 355, key: 'mushroom_stem', name: 'Mushroom Stem', all: 'mushroom_stem', hardness: T(0.2, false) },
]

/* ------------------------------------------------------------------ *
 * Non-cube blocks: slabs and stairs.
 *
 * Everything above this line is a full cube drawn by noa's terrain mesher.
 * Everything below is a custom `blockMesh` -- see blockMeshes.js, which owns
 * the geometry and the sub-voxel collision noa does not provide.
 *
 * A family is TEN ids: two slabs (bottom, top) and eight stairs (four facings
 * times upright/upside-down). The variants exist as ids because a block id is
 * the only per-voxel state noa has -- there is no metadata or blockstate --
 * so orientation has to BE the id.
 *
 * They are ids, but they are not ten items. Every variant drops the family's
 * canonical id, so breaking any of the eight oak stairs gives you one "Oak
 * Stairs", and placing it picks the variant back out from where you're looking
 * (blockMeshes.js's installPlacementOrientation). The inventory never sees the
 * other nine.
 *
 * Families are restricted to source blocks with a SINGLE texture on all six
 * faces. A cuboid mesh can only carry one Babylon material without splitting
 * into submeshes, and Minecraft's three-texture families are mostly ones whose
 * stair/slab form uses one texture anyway -- Smooth Sandstone is sandstone_top
 * on every face, Smooth Quartz is quartz_block_bottom. So this costs the
 * plain-sandstone and plain-quartz stairs and nothing else.
 * ------------------------------------------------------------------ */

/**
 * The eight stair states, in id order. INDEX 0 IS CANONICAL: it is the one
 * with the plain `<family>_stairs` key, the one the item places, and the one
 * every other variant drops. Never reorder -- these are ids.
 */
const STAIR_STATES = [
  ['north', 'bottom'], ['south', 'bottom'], ['east', 'bottom'], ['west', 'bottom'],
  ['north', 'top'], ['south', 'top'], ['east', 'top'], ['west', 'top'],
]

/**
 * Canonical block id -> (facing, half) -> the id to actually place.
 * Filled in by nonCubeSet below; read by installPlacementOrientation.
 * @type {Map<number, (facing: string, half: string) => number>}
 */
const NON_CUBE_VARIANTS = new Map()

/**
 * Ten blocks derived from one cube. `source` supplies the texture and the
 * hardness, so a stone brick stair takes exactly as long to break as a stone
 * brick -- which is Minecraft's rule and also means there is only one place to
 * change it.
 */
function nonCubeSet(from, prefix, source, label, faces = null) {
  if (!source) throw new Error(`non-cube family "${prefix}" has no source block`)
  // Multi-texture sources (sandstone, quartz, blackstone) carry top/bottom/
  // side through to every variant; blockMeshes.js's face slots put each on
  // the faces vanilla's block/slab.json and block/stairs.json name. `faces`
  // overrides them where the stair model differs from the cube (quartz
  // stairs use quartz_block_top underneath, not quartz_block_bottom).
  const tex = faces ?? (source.all ? { all: source.all }
    : { top: source.top, bottom: source.bottom, side: source.side })
  const stairFrom = from + 2

  NON_CUBE_VARIANTS.set(from, (_facing, half) => (half === 'top' ? from + 1 : from))
  NON_CUBE_VARIANTS.set(stairFrom, (facing, half) =>
    stairFrom + STAIR_STATES.findIndex(([f, h]) => f === facing && h === half))

  const rows = [
    { id: from, key: `${prefix}_slab`, name: `${label} Slab`, shape: 'slab_bottom' },
    { id: from + 1, key: `${prefix}_slab_top`, name: `${label} Slab`, shape: 'slab_top', drops: from },
    ...STAIR_STATES.map(([facing, half], i) => ({
      id: stairFrom + i,
      key: i === 0 ? `${prefix}_stairs` : `${prefix}_stairs_${facing}_${half}`,
      name: `${label} Stairs`,
      shape: `stairs_${facing}_${half}`,
      ...(i === 0 ? {} : { drops: stairFrom }),
    })),
  ]
  return rows.map(r => ({ ...tex, hardness: source.hardness, ...r }))
}

/* Every cube, so a family can look its source up by key. */
const CUBES = [
  ...CORE, ...STONE, ...SANDSTONE, ...GROUND, ...ICE, ...ORES, ...COPPER,
  ...QUARTZ_END, ...PRISMARINE, ...NETHER, ...MODERN, ...WOOD,
  ...WOOL, ...CONCRETE, ...CONCRETE_POWDER, ...TERRACOTTA, ...GLASS, ...UTILITY,
]
const CUBE_BY_KEY = new Map(CUBES.map(b => [b.key, b]))

/* ------------------------------------------------------------------ *
 * FACING AND AXIS CUBES (cubeFacing.js has the frame maths).
 *
 * Every full cube whose vanilla blockstate turns its model gets one id per
 * state: furnace-like fronts on 4 facings, pistons/observers/dispensers/
 * barrels on 6, glazed terracotta on 4, logs and pillars on 3 axes. The base
 * id keeps its key and is vanilla's DEFAULT state (facing=north, observer
 * south, barrel up, axis y); the rest are `<key>_<facing>` / `<key>_<axis>`
 * from FACING_FIRST_ID, `drops` the base and carry `baseKey`, which is what
 * items.js, sounds.js, blockLight.js and furnace.js read in place of `key`.
 *
 * Each state's six faces are vanilla's model turned by vanilla's x/y, with
 * the textures turned along (no uvlock), as `def.faces`. The multi-front
 * tables have no facing and just get their model's six faces.
 *
 * Ids from 6000: blocks part 6 runs from 5119 concurrently, and the contiguity
 * check below lets the range up to here stand empty.
 * ------------------------------------------------------------------ */
export const FACING_FIRST_ID = 6000
const FACING_CUBES = []
/** variant (or base) id -> { base, state } for every oriented cube. */
export const CUBE_STATE = new Map()
let facingNext = FACING_FIRST_ID

/** placement(heading-facing, normal, heading, pitch) -> state name */
function orientedFamily(key, model, turns, defaultState, place) {
  const base = CUBE_BY_KEY.get(key)
  if (!base) throw new Error(`oriented cube "${key}" is not a cube`)
  const idOf = {}
  for (const [state, turn] of Object.entries(turns)) {
    const faces = orientCube(model(state), turn)
    if (state === defaultState) {
      base.faces = faces
      idOf[state] = base.id
    } else {
      const { id: _id, key: _key, ...rest } = base
      const def = { ...rest, id: facingNext++, key: `${key}_${state}`, faces, drops: base.id, baseKey: key }
      FACING_CUBES.push(def)
      idOf[state] = def.id
    }
    CUBE_STATE.set(idOf[state], { base: key, state })
  }
  NON_CUBE_VARIANTS.set(base.id, (facing, _half, normal, heading, pitch) =>
    idOf[place(facing, normal, heading, pitch)] ?? base.id)
}

const awayFromPlayer = (facing) => OPPOSITE[facing]
const lookOpposite = (_f, _n, heading, pitch) => OPPOSITE[nearestLookingDirection(heading, pitch)]

/* AbstractFurnaceBlock, CarvedPumpkinBlock, LoomBlock, BeehiveBlock:
 * facing = the player's horizontal direction, opposite. */
for (const key of ['furnace', 'blast_furnace', 'smoker', 'carved_pumpkin', 'jack_o_lantern',
  'loom', 'beehive', 'bee_nest']) {
  const b = CUBE_BY_KEY.get(key)
  orientedFamily(key, () => MODELS.orientable(b), HORIZONTAL_TURNS, 'north', awayFromPlayer)
}
/* ChiseledBookShelfBlock: same placement, but its blockstate sets uvlock. */
{
  const b = CUBE_BY_KEY.get('chiseled_bookshelf')
  orientedFamily('chiseled_bookshelf', (state) => {
    const m = { up: b.top, down: b.bottom, north: b.side, south: b.side, east: b.side, west: b.side }
    m[state] = b.front
    return m
  }, { north: {}, east: {}, south: {}, west: {} }, 'north', awayFromPlayer)
}
/* PistonBaseBlock and DispenserBlock: facing = nearest looking direction, opposite. */
for (const [key, platform] of [['piston', 'piston_top'], ['sticky_piston', 'piston_top_sticky']]) {
  orientedFamily(key, () => MODELS.piston({ platform, bottom: 'piston_bottom', side: 'piston_side' }),
    SIX_TURNS, 'north', lookOpposite)
}
for (const key of ['dispenser', 'dropper']) {
  const b = CUBE_BY_KEY.get(key)
  orientedFamily(key, (state) => (state === 'up' || state === 'down'
    ? MODELS.vertical({ side: 'furnace_top', front: `${key}_front_vertical` })
    : MODELS.orientable(b)),
  { ...HORIZONTAL_TURNS, ...DISPENSER_VERTICAL_TURNS }, 'north', lookOpposite)
}
/* ObserverBlock: facing = nearest looking direction (its face looks away from
 * the player); the default state is south. */
{
  const b = CUBE_BY_KEY.get('observer')
  orientedFamily('observer', () => MODELS.observer({ ...b, back: 'observer_back' }), SIX_TURNS, 'south',
    (_f, _n, heading, pitch) => nearestLookingDirection(heading, pitch))
}
/* BarrelBlock: facing = nearest looking direction, opposite; default up. */
orientedFamily('barrel', () => MODELS.column(CUBE_BY_KEY.get('barrel')), BARREL_TURNS, 'up', lookOpposite)
/* GlazedTerracottaBlock: horizontal direction, opposite. */
for (const [c] of DYES) {
  const key = `${c}_glazed_terracotta`
  orientedFamily(key, () => MODELS.glazed({ pattern: key }), GLAZED_TURNS, 'north', awayFromPlayer)
}
/*
 * RotatedPillarBlock: axis of the clicked face. The *_log, quartz/purpur
 * pillar, froglight and hay blockstates use the `_horizontal` model for x/z
 * (end turned 180 on top); wood, stems, basalt, bone and deepslate turn the
 * plain column (the list is the 1.21.8 blockstates with an axis=x variant).
 */
const AXIS_WOODS = 'oak|spruce|birch|jungle|acacia|dark_oak|mangrove|cherry|pale_oak'
const AXIS_KEYS = new RegExp(`^(deepslate|quartz_pillar|purpur_pillar|basalt|polished_basalt|bone_block|hay_block|\\w+_froglight|(stripped_)?bamboo_block|(stripped_)?(${AXIS_WOODS})_(log|wood)|(stripped_)?(crimson|warped)_(stem|hyphae))$`)
const AXIS_HORIZONTAL = /^(quartz_pillar|purpur_pillar|hay_block|\w+_froglight|(stripped_)?(oak|spruce|birch|jungle|acacia|dark_oak|mangrove|pale_oak)_log)$/
const AXIS_UV_LOCKED = /^(stripped_)?(cherry_log|bamboo_block)$/
for (const b of CUBES.filter(c => AXIS_KEYS.test(c.key))) {
  const tex = b.all ? { top: b.all, side: b.all } : b
  if (AXIS_UV_LOCKED.test(b.key)) {
    orientedFamily(b.key, (axis) => MODELS.columnUvLocked(tex, axis), { y: {}, x: {}, z: {} }, 'y',
      (_f, normal) => axisFromNormal(normal))
    continue
  }
  orientedFamily(b.key, (axis) => (axis !== 'y' && AXIS_HORIZONTAL.test(b.key)
    ? MODELS.columnHorizontal(tex) : MODELS.column(tex)),
  AXIS_TURNS, 'y', (_f, normal) => axisFromNormal(normal))
}
/* Multi-front tables, from their block models (no facing in vanilla). */
const TABLE_FACES = {
  crafting_table: { north: 'crafting_table_front', west: 'crafting_table_front', south: 'crafting_table_side', east: 'crafting_table_side' },
  cartography_table: { north: 'cartography_table_side3', east: 'cartography_table_side3', south: 'cartography_table_side1', west: 'cartography_table_side2' },
  fletching_table: { north: 'fletching_table_front', south: 'fletching_table_front', east: 'fletching_table_side', west: 'fletching_table_side' },
  smithing_table: { north: 'smithing_table_front', south: 'smithing_table_front', east: 'smithing_table_side', west: 'smithing_table_side' },
}
for (const [key, sides] of Object.entries(TABLE_FACES)) {
  const b = CUBE_BY_KEY.get(key)
  b.faces = orientCube({ up: b.top, down: b.bottom, ...sides })
}
/*
 * Every other full cube (stone, wool, planks, grass, leaves, magma...): no
 * blockstate turn, but noa's up frame is vanilla's turned 180, so the top is
 * a copy turned back too. The build makes the copy from the finished base
 * texture, so biome tint and animation frames come along (build-textures.mjs).
 */
for (const b of CUBES) {
  if (b.faces || b.invisible) continue
  const [west, east, up, down, south, north] = faceMaterials(b)
  if (!up) continue
  b.faces = orientCube({ west, east, up, down, south, north })
}

/*
 * `[firstId, keyPrefix, sourceBlockKey, label]`. The stride is ten and the
 * ids are written out rather than accumulated, same reasoning as woodSet
 * above: a running counter silently renumbers everything downstream the first
 * time a family is inserted, and these are save data.
 */
const NON_CUBE_FAMILIES = [
  // Wood
  [356, 'oak', 'planks', 'Oak'],
  [366, 'spruce', 'spruce_planks', 'Spruce'],
  [376, 'birch', 'birch_planks', 'Birch'],
  [386, 'jungle', 'jungle_planks', 'Jungle'],
  [396, 'acacia', 'acacia_planks', 'Acacia'],
  [406, 'dark_oak', 'dark_oak_planks', 'Dark Oak'],
  [416, 'mangrove', 'mangrove_planks', 'Mangrove'],
  [426, 'cherry', 'cherry_planks', 'Cherry'],

  // Stone
  [436, 'stone', 'stone', 'Stone'],
  [446, 'smooth_stone', 'smooth_stone', 'Smooth Stone'],
  [456, 'cobblestone', 'cobblestone', 'Cobblestone'],
  [466, 'mossy_cobblestone', 'mossy_cobblestone', 'Mossy Cobblestone'],
  [476, 'stone_brick', 'stone_bricks', 'Stone Brick'],
  [486, 'mossy_stone_brick', 'mossy_stone_bricks', 'Mossy Stone Brick'],
  [496, 'brick', 'bricks', 'Brick'],
  [506, 'polished_andesite', 'polished_andesite', 'Polished Andesite'],
  [516, 'polished_diorite', 'polished_diorite', 'Polished Diorite'],
  [526, 'polished_granite', 'polished_granite', 'Polished Granite'],

  // Deep and dark
  [536, 'cobbled_deepslate', 'cobbled_deepslate', 'Cobbled Deepslate'],
  [546, 'deepslate_brick', 'deepslate_bricks', 'Deepslate Brick'],
  [556, 'polished_blackstone_brick', 'polished_blackstone_bricks', 'Polished Blackstone Brick'],
  [566, 'nether_brick', 'nether_bricks', 'Nether Brick'],
  [576, 'end_stone_brick', 'end_stone_bricks', 'End Stone Brick'],

  // Decorative
  [586, 'purpur', 'purpur_block', 'Purpur'],
  [596, 'prismarine_brick', 'prismarine_bricks', 'Prismarine Brick'],
  [606, 'dark_prismarine', 'dark_prismarine', 'Dark Prismarine'],
  [616, 'smooth_quartz', 'smooth_quartz', 'Smooth Quartz'],
  [626, 'smooth_sandstone', 'smooth_sandstone', 'Smooth Sandstone'],
]

const NON_CUBE = NON_CUBE_FAMILIES.flatMap(
  ([from, prefix, sourceKey, label]) => nonCubeSet(from, prefix, CUBE_BY_KEY.get(sourceKey), label))

/* ------------------------------------------------------------------ *
 * Fluids.
 *
 * Last in the table on purpose. These two ids are the contract the terrain
 * importer generates against, so they have to be stable, and appending is the
 * only way to add an id without renumbering someone's save data.
 *
 * A fluid is NOT a block you can interact with, and that falls out of flags
 * rather than out of special cases:
 *   - `fluid: true` makes noa register it non-solid, so you walk into it.
 *   - non-solid means `noa.blockTargetIdCheck` (bottom of this file) skips it,
 *     so the crosshair raycast passes straight through and neither mining nor
 *     placement ever names a fluid.
 *   - `hardness: Infinity` is the belt to that braces: interact.js's
 *     `breakable()` tests exactly this, so even a raycast that somehow landed
 *     on water could not start a break.
 *   - items.js drops fluids from its block-item list, so /give water and a
 *     creative-inventory water bucket-that-isn't don't exist. Vanilla has no
 *     water ITEM either -- it has a bucket, which is a different thing.
 *
 * Rejected: registering them as normal non-opaque blocks and doing the
 * swimming in physics.js by sampling block ids per tick. noa already carries
 * a fluid flag all the way down into voxel-physics-engine's buoyancy pass,
 * and reimplementing that on top would mean two disagreeing notions of "am I
 * in water" -- one for rendering and one for movement.
 *
 * `fluidDensity` and `viscosity` are passed and are, in noa 0.33, DEAD. The
 * registry stores them in blockProps and nothing ever reads them back:
 * voxel-physics-engine's applyFluidForces uses the engine-global
 * `self.fluidDensity`, and the drag term uses the global `self.fluidDrag`.
 * They are spelled out anyway because they are the right values and because
 * the day noa starts honouring them is the day lava should get thicker on its
 * own. fluids.js is where the per-fluid difference actually happens today.
 */

/*
 * Minecraft ships `water_still.png` GREYSCALE with alpha 180/255 baked in and
 * multiplies it by a per-biome `water_color` at render time -- the same
 * arrangement as grass and leaves above. 0x3F76E4 is the default, used by
 * plains, ocean and most of the overworld; swamps and mangrove swamps have
 * their own and are not reproduced, because nothing here knows about biomes.
 *
 * Lava is the opposite: `lava_still.png` is fully coloured and fully opaque in
 * the file, so it gets no tint and no alpha, and it stays on the opaque atlas
 * page. That difference is why water is `alpha: true` and lava is not.
 */
/* Exported because underwater.js reuses it as the FOG colour -- which is
 * exactly what vanilla does, it reuses the biome water tint for water fog.
 * Two copies of a hex triple is how they stop agreeing. */
export const WATER_TINT = [0x3f, 0x76, 0xe4]

const FLUIDS = [
  {
    id: 636, key: 'water', name: 'Water', all: 'water_still',
    hardness: Infinity, fluid: true, alpha: true, tint: WATER_TINT,
    // The alpha vanilla bakes into the PNG. Restated here so a source that
    // ships opaque water (Pixel Perfection CE has no water texture at all and
    // is substituted from ice) comes out translucent too.
    alphaLevel: 180,
    /*
     * Minecraft's water density is 1.0 relative to the player, and the game
     * gives a swimming player near-neutral buoyancy: you sink, but at about a
     * fortieth of free-fall. See fluids.js for how that is actually produced.
     */
    fluidDensity: 1.0,
    viscosity: 0.8,
  },
  {
    id: 637, key: 'lava', name: 'Lava', all: 'lava_still',
    hardness: Infinity, fluid: true,
    // Lava's per-tick velocity retention is 0.5 against water's 0.8 -- it is
    // roughly four times as thick to move through.
    fluidDensity: 1.0,
    viscosity: 0.5,
  },
]

/*
 * The world edge.
 *
 * Minecraft's barrier: solid, unbreakable, and drawn as absolutely nothing.
 * island.js stands a column of these outside the imported 128x128 patch so
 * you cannot walk off the world.
 *
 * `invisible: true` is this file's flag, not noa's, and three things read it:
 * the atlas builder skips it (it has no texture to put in a page), items.js
 * skips it (there is no barrier item to hold or place), and registerBlocks
 * below registers it with no material at all.
 *
 * WHY opaque: false ON AN INVISIBLE BLOCK -- and this is the part worth
 * checking rather than assuming, because the wrong answer is subtle.
 * noa's greedy mesher decides each face between two voxels like this:
 *   - both opaque            -> draw nothing
 *   - same face material     -> draw nothing
 *   - otherwise draw whichever side is opaque / has a material
 * With opaque:true, every face between the barrier wall and the terrain hits
 * the first rule and is CULLED -- the outermost blocks of the world lose their
 * outward faces and you can see straight into the ground along the entire
 * perimeter. With opaque:false and no material, barrier-vs-air hits the second
 * rule (both material 0, nothing drawn, which is what "invisible" means) and
 * barrier-vs-terrain falls through to the third and draws the TERRAIN's face.
 * Which is exactly right: the world keeps its skin and the wall has none.
 */
const BARRIER = [
  {
    id: 638, key: 'barrier', name: 'Barrier', invisible: true,
    hardness: Infinity,
  },
]

/* ------------------------------------------------------------------ *
 * Flowing fluids: one block id per flow level.
 *
 * Minecraft holds flow in BLOCK METADATA -- `level` 0 for a source, 1-7 for
 * the decaying flow, and bit 8 set for a falling column
 * (BlockDynamicLiquid.updateTick: `this.tryFlowInto(worldIn, pos.down(),
 * iblockstate, i + 8)`). THIS ENGINE HAS NO METADATA. That is the same
 * constraint that produced 280 slab and stair ids one section up: noa draws a
 * custom block mesh as a thin instance, and every voxel of an id shares one
 * geometry and one material, so anything a voxel needs to remember has to BE
 * its id.
 *
 * So eight ids per fluid: levels 1-7 and one falling. The source keeps the id
 * it always had (636 / 637), which is the whole reason these are appended at
 * the very end after the barrier rather than slotted in next to FLUIDS --
 * 636 and 637 are what the terrain importer writes into the asset and what
 * every existing save holds. Nothing renumbers.
 *
 * WHY EIGHT AND NOT SIXTEEN. Overworld lava decays TWO levels per block, so
 * it only ever occupies levels 2, 4 and 6 and three of its seven ids are dead
 * weight here. They are generated anyway, because the Nether decays lava by
 * one (BlockDynamicLiquid: `int j = 1;` becomes 2 only for lava in a
 * non-vaporizing dimension) and this world has a Nether -- the same ids carry
 * both, which is exactly what metadata does in vanilla.
 *
 * WHAT COMES FOR FREE, and both were checked rather than assumed:
 *   - `all: 'water_still'` / `'lava_still'` is not laziness about the FLOW
 *     texture. terrainAnimation.js keys its layer-remap uniform on MATERIAL
 *     NAME, so a flow level registered against the still material is animated
 *     by the table that already exists, with no new atlas frames, no second
 *     animation entry and no change to that module at all.
 *
 *     THE DIRECTIONAL HALF WAS REJECTED HERE AND HAS NOW SHIPPED, AND THE
 *     COST THIS COMMENT QUOTED WAS WRONG. It said vanilla's `water_flow`
 *     "would need a per-level rotated UV and a material per direction -- four
 *     more ids again". The second half does not follow from the first, and
 *     the reason is one fact about the mesher: the atlas layer a quad samples
 *     is `texAtlasIndices`, a per-VERTEX attribute in the chunk's vertex
 *     buffer. It is not a property of the block id. An id picks the layer only
 *     because noa's mesher happens to copy it from the id's material at mesh
 *     time -- and src/fluidGeometry.js is already reading that buffer back and
 *     rewriting it, to split merged fluid quads into per-cell ones.
 *
 *     So the direction is decided per CELL, in that same pass, from the flow
 *     vector that already slopes the surface and shoves the player: one more
 *     number written into an array that was being written anyway, plus four
 *     rotated UVs. `water_flow` and `lava_flow` live in the atlas as
 *     STANDALONE frame runs (terrainAnimation.js), which are blocks of layers
 *     with no owning material -- exactly what a per-quad choice needs.
 *
 *     ZERO new block ids. These sixteen are still the whole of it, they are
 *     still all registered against the still material, and nothing in this
 *     file changed to make the water directional. What was actually true is
 *     that "a material per direction" was never the only way to name a layer.
 *   - `fluid: true` is what items.js filters on (`!b.fluid`), so none of
 *     these sixteen becomes an item, appears in /give, or lands in the
 *     creative picker. That is the same exclusion water and lava already had;
 *     it was not extended, it was inherited.
 *
 * `drops` points at the source id. Nothing ever breaks one of these -- the
 * crosshair raycast skips a fluid and hardness is Infinity -- so it is not a
 * loot table. It is the CANONICAL-ID link, the same field nonCubeSet uses to
 * say "this is a variant of that", and creative.js's blocksWithoutEntry reads
 * it to report `water` once instead of reporting `water_1` through
 * `water_falling` as sixteen blocks nobody has categorised.
 *
 * FULL-HEIGHT CUBES, deliberately, for now. A partial-height flow block means
 * a `shape` and a blockMesh, and in this file a `shape` takes the block off
 * noa's terrain mesher entirely (see registerBlocks) -- which costs it the
 * `fluid` flag's buoyancy, puts it back into blockTargetIdCheck as something
 * minable, and hands it to installNonCubeCollision as something solid. Three
 * regressions in the hard-won part of fluids.js to buy a cosmetic slope. The
 * spread is the feature; the profile is the follow-up.
 */
function flowSet(from, source, label) {
  const shared = {
    all: source.all,
    hardness: source.hardness,
    fluid: true,
    alpha: source.alpha,
    alphaLevel: source.alphaLevel,
    tint: source.tint,
    fluidDensity: source.fluidDensity,
    viscosity: source.viscosity,
    drops: source.id,
  }
  const rows = []
  for (let level = 1; level <= 7; level++) {
    rows.push({ ...shared, id: from + level - 1, key: `${source.key}_${level}`, name: `Flowing ${label}` })
  }
  // The falling column. Vanilla draws it as a FULL block regardless of the
  // level it carries, and treats it as decay 0 when the block below it asks
  // what is feeding it -- which is why water poured off a cliff spreads the
  // full seven blocks again from where it lands.
  rows.push({ ...shared, id: from + 7, key: `${source.key}_falling`, name: `Falling ${label}` })
  return rows
}

/**
 * key -> what that key MEANS to the flow simulation. Exported because
 * fluids.js needs it and must not need the block table: it is handed ids by
 * main.js and reads the shape of a level out of here.
 *
 * `level` is vanilla's, so 0 is a source and 7 is the last block before the
 * flow stops. `falling` is vanilla's bit 8.
 */
export const FLUID_FLOW = [
  { key: 'water', fluid: 'water', level: 0, falling: false },
  { key: 'lava', fluid: 'lava', level: 0, falling: false },
]
for (const fluid of ['water', 'lava']) {
  for (let level = 1; level <= 7; level++) {
    FLUID_FLOW.push({ key: `${fluid}_${level}`, fluid, level, falling: false })
  }
  FLUID_FLOW.push({ key: `${fluid}_falling`, fluid, level: 0, falling: true })
}

const FLUID_BY_KEY = new Map(FLUIDS.map(b => [b.key, b]))
const FLUID_FLOW_BLOCKS = [
  ...flowSet(639, FLUID_BY_KEY.get('water'), 'Water'),
  ...flowSet(647, FLUID_BY_KEY.get('lava'), 'Lava'),
]

/* ------------------------------------------------------------------ *
 * Torches.
 *
 * The third kind of non-cube, and the first that is not a solid lump of a
 * cube's texture. Three things about it are new to this table and each of
 * them is a general capability rather than a torch's special case -- see
 * blockMeshes.js, which owns all three:
 *
 *   - `cutout`, because a torch's texture is mostly nothing and an opaque
 *     material draws the nothing as a black box.
 *   - a PASS_THROUGH shape, because you walk through a torch.
 *   - `flatItem`, because vanilla's item model for a torch is
 *     `item/generated` -- a flat sprite, not a little cube. items.js has the
 *     long version.
 *
 * `alpha: true` here does exactly one thing and it is not rendering: a shape
 * block passes no material to noa (see registerBlocks), so the flag only
 * decides which atlas PAGE the name `torch` is filed on. It buys the layer
 * nothing, and it is set anyway because the texture really does have alpha
 * and a transparent PNG on the opaque page is a lie waiting to be believed by
 * whatever reads the page flags next.
 *
 * Hardness 0, requiring no tool: vanilla's, and it is why a torch breaks the
 * instant you touch it.
 *
 * APPENDED LAST, after the sixteen flow ids, for the reason every other
 * comment in this file about ids gives: they are save data and the only safe
 * place to add one is the end.
 * ------------------------------------------------------------------ */
const TORCH_ID = 655
/*
 * The four wall facings, in id order. Same rule as STAIR_STATES above: never
 * reorder, these are ids. `facing` is the direction the torch POINTS, away
 * from the wall holding it -- vanilla's convention, and blockMeshes.js's
 * wall-torch note says where that was confirmed.
 */
const WALL_TORCH_FACINGS = ['north', 'south', 'east', 'west']

const TORCHES = [
  {
    id: TORCH_ID, key: 'torch', name: 'Torch', all: 'torch', alpha: true,
    shape: 'torch', cutout: true, flatItem: true, hardness: T(0, false),
  },
  ...WALL_TORCH_FACINGS.map((facing, i) => ({
    id: TORCH_ID + 1 + i, key: `wall_torch_${facing}`, name: 'Torch',
    all: 'torch', alpha: true, shape: `torch_wall_${facing}`, cutout: true,
    hardness: T(0, false),
    // `drops` is what makes these four VARIANTS rather than blocks: items.js
    // reads shape-plus-drops as "not an item of its own" and gives you a
    // Torch, and creative.js reads it as "reachable through the torch entry".
    // Exactly the arrangement the eight stair states already have.
    drops: TORCH_ID,
  })),
]

/*
 * A torch on a wall is the same torch, and emits the same 14.
 *
 * blockLight.js keys emission by BLOCK KEY and has one family rule, for lava,
 * so `wall_torch_north` would have been dark while `torch` glowed -- four
 * unlit torches on the four walls of the room the light engine was built for.
 * Registered from here rather than by adding four rows to that table because
 * this is a fact about the block table (a variant is the same block wearing
 * an orientation) rather than about lighting, and because the day a fifth
 * facing or a soul torch arrives, the loop is already correct.
 */
for (const facing of WALL_TORCH_FACINGS) {
  EMISSION[`wall_torch_${facing}`] = EMISSION.torch
}

/*
 * Which of the five you get, from the face you clicked.
 *
 * A stair reads the player's HEADING; a torch reads the NORMAL, because the
 * face you clicked is the wall it hangs on. Click the top of a block and you
 * get the floor torch; click a side and you get the wall torch pointing out
 * of that side, which is what `facingFromNormal` answers.
 *
 * CLICKING A CEILING gives the floor torch, and it does not stay. Vanilla
 * simply refuses the placement, and refusing is not expressible at this seam
 * -- `noa.setBlock` is a write, not a request, and by the time it is reached
 * interact.js has already been told yes. So the floor torch is written and
 * the attachment rule takes it straight back off the ceiling and drops it at
 * your feet, which costs a frame and no torches. One rule doing the work of
 * two is the reason this is acceptable rather than a shrug: "a torch needs
 * something under it or behind it" is the same sentence whether the support
 * was never there or was mined away.
 */
/**
 * Block id -> the neighbour offset that has to be solid, or the block falls.
 *
 * Exported rather than installed in registerBlocks below, because taking a
 * block off the world so that it DROPS is the authority's job and the
 * authority is main.js's to hand out. This file knows which blocks need
 * holding up; it does not know how to break one politely.
 *
 * A floor torch needs the block under it. A wall torch needs the one BEHIND
 * it, which is the opposite of the direction it points -- see the facing
 * convention above.
 * @type {Map<number, number[]>}
 */
export const BLOCK_SUPPORT = new Map([
  [TORCH_ID, [0, -1, 0]],
  ...WALL_TORCH_FACINGS.map((facing, i) =>
    [TORCH_ID + 1 + i, FACINGS[facing].map(v => (v ? -v : 0))]),
])

NON_CUBE_VARIANTS.set(TORCH_ID, (_facing, _half, normal) => {
  const facing = facingFromNormal(normal)
  if (!facing) return TORCH_ID
  return TORCH_ID + 1 + WALL_TORCH_FACINGS.indexOf(facing)
})

/* ------------------------------------------------------------------ *
 * Signs, which are the first blocks in this world that can SAY something.
 *
 * Twenty ids: sixteen standing rotations and four wall facings, all oak. The
 * geometry and its vanilla provenance are in blockMeshes.js; what belongs
 * here is which of the torch's three new capabilities a sign reuses, and the
 * answer turned out to be two of three rather than three of three:
 *
 *   - PASS_THROUGH, yes. Vanilla registers both sign blocks `.noCollission()`
 *     and you walk through one.
 *   - `cutout`, NO, and this is worth writing down because the torch's report
 *     predicted otherwise. A cutout material exists for a texture that is
 *     mostly nothing; a sign's board is a SOLID CUBOID of oak planks with no
 *     transparent texel anywhere on it. The transparency a sign needs is in
 *     its TEXT, which is not this mesh at all (see signText.js -- noa gives
 *     every voxel of an id one shared set of vertices, and every sign says
 *     something different). So the flag is left off, which also keeps the
 *     board on the cheaper opaque path with backface culling ON.
 *   - `flatItem`, YES, now that the art exists. This entry used to read NO,
 *     and the reason was never about signs: vanilla's sign item really is an
 *     `item/generated` sprite, but its art is `item/oak_sign.png` and the
 *     texture pipeline had never extracted it, so the flag would have got a
 *     missing sprite in three renderers. Evan's first two reports on signs
 *     were both that gap seen from the outside -- "wood block texture in
 *     hand" and "clipped texture in inventory" are one bug, the fallback to
 *     `oak_planks` being drawn as a cube and then cropped to a slot.
 *     scripts/build-textures.mjs extracts the sprite now, so the flag goes
 *     on and the divergence closes.
 *
 *     `flatFrom: 'item'` is the one new word. A torch's flat sprite comes out
 *     of `block/` because that is where vanilla's own item model points; a
 *     sign's comes out of `item/`, which is the ordinary place and the reason
 *     the default could stay `block`.
 *
 * TEXTURE: `oak_planks`, which is not a substitute for a sign texture so much
 * as an honest reading of one. Vanilla's `entity/signs/oak.png` is a 64x32
 * atlas of one plank board, and the board this world draws is cut from the
 * plank texture by the same slice rule every slab and stair already uses. It
 * costs the atlas nothing: shape blocks pass no material to noa.
 *
 * SIXTEEN ROTATIONS, which this section said was four until Evan reported
 * "only bidrection, should face based on the angle I place them at".
 * blockMeshes.js has the argument and the reason the old one dissolved; what
 * belongs here is that the sixteen are ids, and ids are what a segment index
 * turns into. Segment s is SIGN_ID + s, so the arithmetic that was a Map
 * lookup by compass name is now addition.
 *
 * APPENDED LAST, after the torches. Ids are save data.
 * ------------------------------------------------------------------ */
const SIGN_ID = 660

/*
 * THE IDS MOVED, and the note above says ids are save data, so this is the
 * one thing here that needs defending rather than explaining.
 *
 * Nothing in this world persists a voxel by id. Terrain ships as a patch with
 * a NAME-keyed palette (docs/TERRAIN.md), builds stamp by block key, and no
 * placed block survives a reload -- there is no save file to invalidate. The
 * rule the note states is still the right rule for the day one exists; what
 * it is protecting does not exist yet, and the alternative was twelve new
 * rotations appended at 668 with the four originals stranded at 660..663 in a
 * different order from the other twelve. That is a permanent lie about what a
 * segment index means, traded for a compatibility nobody can spend.
 *
 * Wall signs therefore move from 664..667 to 676..679. test/76-signs.spec.js
 * hardcodes both and is meant to fail loudly when they change, which it did.
 */

/** segment 0..15 -> block id. Addition, but named so the seam is findable. */
const STANDING_SIGN = (segment) => SIGN_ID + segment
/** facing -> block id, for the four wall variants that sit after them. */
const WALL_SIGN = new Map(SIGN_FACINGS.map((f, i) => [f, SIGN_ID + SIGN_SEGMENTS + i]))

/*
 * The canonical is the NORTH standing sign, and it keeps the bare key
 * `oak_sign` -- exactly the arrangement the torch has, where `torch` is a
 * real placeable shape AND the thing every variant drops. The alternative was
 * a ninth id that is only ever an item, which would have made `oak_sign` a
 * block that cannot be placed and `oak_sign_north` the thing recipes name.
 */
const SIGNS = [
  ...Array.from({ length: SIGN_SEGMENTS }, (_, s) => ({
    id: STANDING_SIGN(s), key: s === 0 ? 'oak_sign' : `oak_sign_r${s}`,
    name: 'Oak Sign', all: 'oak_planks', shape: signShapeKey(s),
    // Vanilla's strength(1.0), and axe-preferred like every other wood.
    hardness: T(1, false),
    // Only the canonical is ever an ITEM -- the other fifteen drop it -- so
    // the sprite flags go on the one entry that reaches items.js's
    // BLOCK_ITEMS. Segment 0 is canonical because vanilla's default state is
    // ROTATION=0; it is the board facing south, which is this world's +z.
    ...(s === 0 ? { flatItem: true, flatFrom: 'item' } : { drops: SIGN_ID }),
  })),
  ...SIGN_FACINGS.map((facing) => ({
    id: WALL_SIGN.get(facing), key: `oak_wall_sign_${facing}`,
    name: 'Oak Sign', all: 'oak_planks', shape: `sign_wall_${facing}`,
    hardness: T(1, false), drops: SIGN_ID,
  })),
]

/*
 * Which of the eight you get.
 *
 * A sign reads BOTH of the things installPlacementOrientation offers, which
 * no other family here does: the clicked face's normal decides whether it is
 * a wall sign at all, and if it is not, the player's heading decides which
 * way the board turns. That is vanilla -- `SignItem` places a wall sign when
 * you click a side and a standing sign otherwise, and the standing one takes
 * its rotation from the player.
 *
 * AND THE STANDING ONE IS THE OPPOSITE OF THE HEADING, which is the one line
 * in this file most likely to be "corrected" back into a bug. `facing` here
 * names the direction the board FACES, and a sign you have just planted faces
 * BACK at you: you are looking south, so it is looking north. A stair takes
 * the heading unchanged because a stair's facing is the way you are walking.
 * Both are read off FACINGS by negating the vector, so the east/west flip in
 * this world is applied once rather than remembered twice.
 */
NON_CUBE_VARIANTS.set(SIGN_ID, (_facing, _half, normal, heading) => {
  const wall = facingFromNormal(normal)
  if (wall) return WALL_SIGN.get(wall)
  /*
   * `heading` rather than `facing`, and that is Evan's fourth report in one
   * argument. `facing` has already been rounded to a compass name, so a sign
   * planted while looking north-east would square up to north whatever this
   * line did with it. The half turn that used to be the OPPOSITE map lives
   * inside segmentFromHeading now, which is also where vanilla puts it
   * (`convertToSegment(getRotation() + 180)`).
   *
   * A placement with no heading at all -- /setblock, /fill -- still reaches
   * here, because installPlacementOrientation passes the camera's heading
   * whether or not there was a click. Sixteen-way /fill is as odd as
   * four-way /fill was and no odder; the note on that seam covers it.
   */
  return STANDING_SIGN(segmentFromHeading(heading))
})

/*
 * A standing sign needs the block under it; a wall sign needs the one behind
 * it. Identical in shape to the torch's rule, which is why installAttachment
 * took a sign without a line changing: one neighbour, at a fixed offset.
 */
for (let s = 0; s < SIGN_SEGMENTS; s++) BLOCK_SUPPORT.set(STANDING_SIGN(s), [0, -1, 0])
for (const facing of SIGN_FACINGS) {
  BLOCK_SUPPORT.set(WALL_SIGN.get(facing), FACINGS[facing].map(v => (v ? -v : 0)))
}

/**
 * Is this id a sign? Exported for signText.js, which has to know when a
 * coordinate has stopped being one so it can take the text off it.
 */
export const isSignId = (id) => SIGN_OF.has(id)
/**
 * The UNIT VECTOR the board faces, for the text renderer.
 *
 * A vector rather than a compass name, which is the change sixteen rotations
 * forces on every reader: twelve of the sixteen have no name. signText.js
 * only ever used the name to look the vector up, so this is the same fact
 * handed over one step later -- and its mirror derivation (`right = (-n.z, 0,
 * n.x)`) was already written against a vector rather than a name, which is
 * why that file needed no new reasoning to take twelve more angles.
 */
export const signNormal = (id) => {
  const sg = SIGN_OF.get(id)
  if (!sg) return null
  return sg.segment !== undefined ? segmentNormal(sg.segment) : FACINGS[sg.facing]
}
/** A wall sign hangs its board off the wall; a standing one is centred. */
export const isWallSign = (id) => SIGN_OF.get(id)?.kind === 'wall'
/** A hanging sign (ceiling or wall): text sits on its 14x10 board. */
export const isHangingSign = (id) => /hanging$/.test(SIGN_OF.get(id)?.kind ?? '')

/* ------------------------------------------------------------------ *
 * Paintings, which are the first blocks in this world that are ONE OBJECT
 * SPREAD OVER SEVERAL CELLS.
 *
 * Four ids, one per wall facing. There is no standing variant and there is no
 * ceiling variant, because vanilla's `HangingEntityItem.useOn` rejects a
 * vertical face outright (`!direction.getAxis().isVertical()`) -- a painting
 * hangs on a wall or it does not hang.
 *
 * WHY A BLOCK AND NOT AN ENTITY is argued at length at the top of
 * src/paintingArt.js, which is also where the picture is drawn. The one-line
 * version: five of the six things a painting needs are already built in this
 * repo and all five are keyed on block ids.
 *
 * THE CANONICAL IS NORTH and keeps the bare key `painting`, the same
 * arrangement the torch and the sign both have -- a real placeable variant
 * that is ALSO the thing every other variant drops, rather than a fifth id
 * that only ever exists as an item.
 *
 * APPENDED LAST, after the signs. Ids are save data; see the note on
 * SIGN_ID for what that rule is currently protecting and what it is not.
 * ------------------------------------------------------------------ */
const PAINTING_ID = 680

/** facing -> block id. North is 680 and is the canonical `painting`. */
export const PAINTING_WALL = new Map(
  PAINTING_FACINGS.map((f, i) => [f, PAINTING_ID + i]))

const PAINTING_BLOCKS = PAINTING_FACINGS.map((facing, i) => ({
  id: PAINTING_ID + i,
  key: i === 0 ? 'painting' : `painting_wall_${facing}`,
  name: 'Painting',
  /*
   * OAK PLANKS FOR THE FRAME, and this is a substitution worth naming.
   * Vanilla's frame edge samples `painting/back.png`, a 16x16 that ships in
   * the painting directory rather than in `block/` -- so it is not an atlas
   * material here and cannot be one without teaching build-textures.mjs
   * about a second texture directory, which is another agent's file today.
   * back.png is a plain oak-coloured plank weave; oak_planks is the same
   * wood at the same resolution, and it is the edge of a one-pixel-deep
   * frame, which is the least-looked-at surface in the world.
   */
  all: 'oak_planks',
  shape: paintingShapeKey(facing),
  /*
   * NO VANILLA NUMBER EXISTS TO COPY, which is the one place this family has
   * to invent rather than transcribe. A painting is an entity there: it has
   * HEALTH, not a mining time, and one hit takes it off the wall.
   *
   * 0.2 is the block translation of "one hit" -- fast enough that a painting
   * comes away the moment you decide to move it, slow enough that it is not
   * in the instant-break class alongside a torch and a flower, which would
   * mean brushing a wall with a swing took the picture down. Not tool-gated,
   * because there is no tool a painting is meant to be removed with.
   */
  hardness: T(0.2, false),
  ...(i === 0
    // Only the canonical is ever an ITEM. `item/painting.png` is a real
    // sprite in the jar, so `flatFrom: 'item'` -- the sign's case, not the
    // torch's.
    ? { flatItem: true, flatFrom: 'item' }
    : { drops: PAINTING_ID }),
}))

/*
 * Which of the four you get: the face you clicked, exactly as a wall torch
 * resolves. There is no heading branch and there must not be one -- a sign
 * reads the heading because a STANDING sign can face sixteen ways, and a
 * painting has no standing form to disambiguate.
 *
 * A click on a floor or a ceiling has no wall facing, and `facingFromNormal`
 * answers null. Returning the canonical anyway would plant a north-facing
 * painting flat on the ground; returning PAINTING_ID and letting
 * installAttachment's sweep take it straight back off is what actually
 * happens, because the block north of it is air. That is the same "one rule,
 * both directions" the attachment note describes, and it is why this line
 * does not need a rejection of its own.
 */
NON_CUBE_VARIANTS.set(PAINTING_ID, (_facing, _half, normal) => {
  const wall = facingFromNormal(normal)
  return wall ? PAINTING_WALL.get(wall) : PAINTING_ID
})

/*
 * Every cell of a painting needs the block behind IT, not behind the painting
 * -- which is vanilla's rule stated per cell. `HangingEntity.survives` walks
 * `calculateSupportBox()` and requires `allMatch(isSolid)` over the whole
 * rectangle, so a 3x2 painting with one block missing behind it falls down in
 * vanilla too. Here that falls out of installAttachment for free, one cell at
 * a time, and paintingArt.js turns the first cell to pop into the whole
 * painting coming off the wall.
 */
for (const facing of PAINTING_FACINGS) {
  BLOCK_SUPPORT.set(PAINTING_WALL.get(facing), FACINGS[facing].map(v => (v ? -v : 0)))
}

/**
 * facing -> the BLOCK KEY a stamper writes, which is not `painting_wall_north`
 * for north and that is the point of the map existing.
 *
 * The canonical variant keeps the bare key `painting` (the torch's and the
 * sign's arrangement), so a caller building the key by string concatenation
 * gets three facings right and throws on the fourth. `hangPainting` used to do
 * exactly that. Derived from PAINTING_BLOCKS rather than retyped, so the two
 * cannot disagree.
 */
export const PAINTING_KEYS = new Map(
  PAINTING_FACINGS.map((facing, i) => [facing, PAINTING_BLOCKS[i].key]))

/** Is this id a painting? Exported for paintingArt.js. */
export const isPaintingId = (id) => id >= PAINTING_ID && id < PAINTING_ID + 4

/**
 * The UNIT VECTOR the picture faces. A vector rather than a compass name for
 * signNormal's reason: the mirror derivation in paintingArt.js is written as
 * a rotation of a vector, and handing it a name would mean looking the vector
 * back up at the other end.
 */
export const paintingNormal = (id) =>
  isPaintingId(id) ? FACINGS[PAINTING_FACINGS[id - PAINTING_ID]] : null

export { PAINTING_DEPTH }


/* ------------------------------------------------------------------ *
 * Bamboo, the plant. Thirteen ids, and the first plant in this world.
 *
 * WHAT WAS WRONG. The report was "bamboo texture is wrong" and the texture
 * was fine. Ids 217-220 above are the 1.20 BAMBOO WOOD SET -- planks, mosaic,
 * and `bamboo_block`, which is a solid cube of bundled canes in the same
 * sense a hay bale is a cube of wheat. A column of seven of those is a
 * bamboo-coloured pillar, which is what he was looking at, and it is not
 * wrong art for the block it is. The bamboo PLANT is `minecraft:bamboo`,
 * class `BambooStalkBlock` (not `BambooBlock` -- that name belongs to the
 * wood-set cube), and it had never been registered here at all.
 *
 * THREE LEAF STATES, FOUR OFFSETS. `blockstates/bamboo.json` is a multipart
 * that draws a cane plus, optionally, a leaf model; `LEAVES` is
 * `BlockStateProperties.BAMBOO_LEAVES`, an enum of NONE / SMALL / LARGE
 * (`state/properties/BambooLeaves.java`). The four offsets are this world's
 * answer to vanilla's per-position XZ jitter -- blockMeshes.js has the
 * derivation and the reason it has to become block ids.
 *
 * WHICH LEAF GOES WHERE, from `BambooStalkBlock.growBamboo`, because a
 * generator needs it and it is not guessable: the TOP block of a stalk is
 * LARGE, the one below it is SMALL, and everything under that is NONE. Each
 * growth step promotes the new top to LARGE, demotes the old top to SMALL and
 * clears the one below to NONE. So a believable stalk is
 *
 *     bamboo[_N]                 xN     the bare cane, from the ground up
 *     bamboo_leaves_small[_N]    x1
 *     bamboo_leaves_large[_N]    x1     the top
 *
 * all sharing ONE variant suffix, because vanilla hashes the offset from x
 * and z only and a stalk whose segments disagree would zigzag.
 *
 * AGE IS NOT MODELLED, and it is the biggest thing left out. `AGE` is
 * `AGE_1` -- 0 or 1 -- and it is stalk THICKNESS, not a growth timer: age 0
 * is the 2-pixel cane `bamboo1_age0.json`, age 1 the 3-pixel
 * `bamboo1_age1.json`. Vanilla thickens everything above the bottom two
 * segments, so a mature stalk is almost all age 1, and age 1 is what is built
 * here. The cost is that the foot of a stalk is a third too thick. The fix is
 * three numbers in blockMeshes.js and twelve more ids, and it doubles the
 * table to correct half a pixel per side on one block in ten.
 *
 * NEITHER IS GROWTH. No random ticks, no STAGE property, no bonemeal. A stalk
 * here is placed at its full height by whatever puts it there, which is what
 * a landscape needs; a stalk that grows while you watch is a simulation
 * nobody asked for.
 *
 * HARDNESS 1 AND NO TOOL. `Blocks.java` chains `.instabreak().strength(1.0F)`
 * on BAMBOO and the later call wins, so destroyTime is 1.0 -- the sign's
 * number, not the torch's.
 * ------------------------------------------------------------------ */
const BAMBOO_ID = 684

/** The three leaf states, in id order. Never reorder: these are ids. */
const BAMBOO_LEAVES = ['none', 'small', 'large']

/**
 * Key for one cane. Variant 0 keeps the bare name `bamboo` -- the same
 * arrangement the torch, the sign and the painting all have, where the
 * canonical variant is the one a person would type.
 */
const bambooKey = (variant, leaves) =>
  `bamboo${leaves === 'none' ? '' : `_leaves_${leaves}`}${variant ? `_${variant}` : ''}`

/*
 * ONE TEXTURE PER MESH IS THE CONSTRAINT THAT SHAPES THIS.
 *
 * buildShapeMesh takes a single material, so every box of a shape is cut from
 * one 16x16 image. Vanilla's bamboo needs two: `bamboo_stalk` on the cane and
 * `bamboo_large_leaves` on the fronds. Babylon submeshes and a MultiMaterial
 * would express it and were rejected -- noa dedupes its instance managers by
 * `mesh.geometry` identity and every non-cube in this world goes through that
 * path, so a second material per mesh is a change to the shared meshing
 * contract for one block.
 *
 * What is done instead is arithmetic, in scripts/build-textures.mjs: the leaf
 * art with the cane's own columns stamped into it. It works because the two
 * do not overlap in texture space. The mesher cuts UVs from box coordinates,
 * the cane spans 6.5..9.5, so the cane takes columns 6..9 and the fronds
 * (0.8..15.2) take everything either side; and the middle four columns of a
 * frond are the part that runs THROUGH the cane and is hidden by it, in
 * vanilla too. No pixel is asked to be two things.
 *
 * The two derived names are registered against MATERIAL_RECIPES further down
 * this file, where that table is declared.
 */

/** The texture a leaf state draws from. */
const bambooTexture = (leaves) =>
  leaves === 'none' ? 'bamboo_stalk' : `bamboo_stalk_${leaves}_leaves`

const BAMBOO = []
for (let v = 0; v < BAMBOO_VARIANTS; v++) {
  for (const leaves of BAMBOO_LEAVES) {
    const id = BAMBOO_ID + v * BAMBOO_LEAVES.length + BAMBOO_LEAVES.indexOf(leaves)
    BAMBOO.push({
      id, key: bambooKey(v, leaves), name: 'Bamboo',
      all: bambooTexture(leaves), shape: bambooShapeKey(v, leaves),
      /*
       * CUTOUT ONLY WHERE THERE IS SOMETHING TO CUT OUT, which is the whole
       * argument for the flag being per-call. A bare cane is a 16x16 image
       * with no transparent pixel in it (checked: `bamboo_stalk.png` is
       * 4-bit indexed with no tRNS chunk), so it goes on the opaque page and
       * pays nothing. The two leafy textures are fronds and are mostly
       * nothing, so they take the torch's material.
       */
      ...(leaves === 'none' ? {} : { alpha: true, cutout: true }),
      hardness: T(1, false),
      /*
       * `drops` points every cane at the canonical id, including the
       * canonical id itself, and that self-reference is doing real work:
       * items.js reads shape-plus-drops as "not an item of its own", and the
       * bamboo ITEM already exists (items.js MATERIALS, since the crafting
       * recipes for bamboo planks needed it before there was a block). A
       * thirteenth entry keyed `bamboo` would be a second item with the same
       * name placing a different thing. So the block does not mint one; the
       * item that is already there learns to place it instead.
       */
      drops: BAMBOO_ID,
    })
  }
}
BAMBOO.push({
  id: BAMBOO_ID + BAMBOO_VARIANTS * BAMBOO_LEAVES.length,
  key: 'bamboo_sapling', name: 'Bamboo', all: 'bamboo_stage0',
  shape: BAMBOO_SAPLING_SHAPE, alpha: true, cutout: true,
  // `.instabreak()` with no strength after it, unlike the stalk.
  hardness: T(0, false),
  // Vanilla's loot table gives a bamboo item, same as the stalk, so it is a
  // variant of the same thing for every purpose this table has.
  drops: BAMBOO_ID,
})

/** The canonical bamboo block, for the item that places it. */
export const BAMBOO_BLOCK_ID = BAMBOO_ID

/**
 * Every bamboo plant id, for the generator and for the specs. Exported as a
 * lookup by (variant, leaves) rather than a flat list, because the one thing
 * a caller always needs is "the same variant, one leaf state up".
 */
export const bambooId = (variant, leaves = 'none') =>
  BAMBOO_ID + variant * BAMBOO_LEAVES.length + BAMBOO_LEAVES.indexOf(leaves)
export const BAMBOO_SAPLING_ID = BAMBOO_ID + BAMBOO_VARIANTS * BAMBOO_LEAVES.length
export const isBambooId = (id) => id >= BAMBOO_ID && id <= BAMBOO_SAPLING_ID

/* ------------------------------------------------------------------ *
 * Ground plants, for the landscape: grass, ferns, flowers, mushrooms,
 * the double-tall plants and the lily pad. Appended after bamboo, so
 * every id above is untouched.
 *
 * THE SHAPES are vanilla's `block/cross` and `block/tinted_cross`, at 45
 * degrees with rescale -- see PLANT_SHAPES in blockMeshes.js, which also
 * carries each plant's outline from its vanilla block class.
 *
 * THE TEXTURES are Pixel Perfection CE's, from the same pack as everything
 * else in textures-src/ce (NOTICE.txt). CE predates 1.20.3, so its short
 * grass is `grass.png`; it is committed as `short_grass.png`, the name a
 * vanilla install uses, so either source builds the same material.
 *
 * TINTS are vanilla's: grass and ferns are greyscale and multiplied by the
 * grass colour (`tintindex` in tinted_cross.json; BlockColors registers
 * GRASS, FERN, TALL_GRASS and LARGE_FERN against the biome grass colour), the
 * lily pad by the fixed 0x208030 BlockColors gives it, and flowers not at all.
 *
 * DOUBLE PLANTS are two ids, `_top` over the plain key, exactly as slabs carry
 * their half in the key: noa has no block state. The top half `drops` to the
 * lower one so it is a variant rather than an item of its own, and the item
 * shows the TOP art, which is what vanilla's item models for all five use.
 *
 * Hardness 0 for all of them: `.instabreak()` in Blocks.java.
 * ------------------------------------------------------------------ */
const LILY_PAD_TINT = [0x20, 0x80, 0x30]
/*
 * ID 700 IS SKIPPED, and the gap is the Nether portal's. src/portals.js
 * registers block id 700 itself, outside this table, until blocks.js grows
 * the walk-through full-cube flag it needs (see NETHER_PORTAL_ID there). The
 * first version of this table started the plants at 697 and the dandelion
 * landed on 700, where the portal's registration replaced it with a purple
 * cube in every meadow. RESERVED_IDS below records the gap so the contiguity
 * check knows it is meant.
 */
/*
 * 998..1999 is the ITEM range (items.js ITEM_BASE = 1000, ids ITEM_BASE +
 * index for items with no block). Blocks part 2 first ran straight through
 * it and gave seventeen items a block's id (stick = granite stairs). Blocks
 * skip the range; noa fills it with unused filler ids.
 */
const ITEM_RANGE = [998, 1999]
const RESERVED_IDS = new Set([700,
  ...Array.from({ length: ITEM_RANGE[1] - ITEM_RANGE[0] + 1 }, (_, i) => ITEM_RANGE[0] + i)])
const PLANT_ID = BAMBOO_ID + BAMBOO_VARIANTS * BAMBOO_LEAVES.length + 1

/** [key, name, shape, tint] for every single-block plant, in id order. */
const SINGLE_PLANTS = [
  ['short_grass', 'Short Grass', PLANT_SHAPES.grass, GRASS],
  ['fern', 'Fern', PLANT_SHAPES.grass, GRASS],
  ['dead_bush', 'Dead Bush', PLANT_SHAPES.grass],
  ['dandelion', 'Dandelion', PLANT_SHAPES.flower],
  ['poppy', 'Poppy', PLANT_SHAPES.flower],
  ['blue_orchid', 'Blue Orchid', PLANT_SHAPES.flower],
  ['allium', 'Allium', PLANT_SHAPES.flower],
  ['azure_bluet', 'Azure Bluet', PLANT_SHAPES.flower],
  ['red_tulip', 'Red Tulip', PLANT_SHAPES.flower],
  ['orange_tulip', 'Orange Tulip', PLANT_SHAPES.flower],
  ['white_tulip', 'White Tulip', PLANT_SHAPES.flower],
  ['pink_tulip', 'Pink Tulip', PLANT_SHAPES.flower],
  ['oxeye_daisy', 'Oxeye Daisy', PLANT_SHAPES.flower],
  ['cornflower', 'Cornflower', PLANT_SHAPES.flower],
  ['lily_of_the_valley', 'Lily of the Valley', PLANT_SHAPES.flower],
  ['brown_mushroom', 'Brown Mushroom', PLANT_SHAPES.mushroom],
  ['red_mushroom', 'Red Mushroom', PLANT_SHAPES.mushroom],
  ['lily_pad', 'Lily Pad', PLANT_SHAPES.lilyPad, LILY_PAD_TINT],
]

/** [key, name, tint] for every double plant. Each takes two ids. */
const DOUBLE_PLANTS = [
  ['tall_grass', 'Tall Grass', GRASS],
  ['large_fern', 'Large Fern', GRASS],
  ['lilac', 'Lilac'],
  ['rose_bush', 'Rose Bush'],
  ['peony', 'Peony'],
]

const PLANTS = []
{
  let next = PLANT_ID
  const take = () => { while (RESERVED_IDS.has(next)) next++; return next++ }
  for (const [key, name, shape, tint] of SINGLE_PLANTS) {
    PLANTS.push({
      id: take(), key, name, all: key, shape, alpha: true, cutout: true,
      flatItem: true, hardness: T(0, false), ...(tint ? { tint } : {}),
    })
  }
  for (const [key, name, tint] of DOUBLE_PLANTS) {
    const lower = take()
    PLANTS.push({
      id: lower, key, name, all: `${key}_bottom`, shape: PLANT_SHAPES.tall,
      alpha: true, cutout: true, flatItem: true, flatTexture: `${key}_top`,
      hardness: T(0, false), ...(tint ? { tint } : {}),
    })
    PLANTS.push({
      id: take(), key: `${key}_top`, name, all: `${key}_top`, shape: PLANT_SHAPES.tall,
      alpha: true, cutout: true, hardness: T(0, false), drops: lower,
      ...(tint ? { tint } : {}),
    })
  }
}

/** Every plant key, for the generator and the specs. */
export const PLANT_KEYS = PLANTS.map(p => p.key)

/* ------------------------------------------------------------------ *
 * Connected blocks: fences, glass panes, iron bars. 16 ids per material,
 * one per north/south/east/west mask (blockMeshes.js CONNECT_DIRS). Mask 0
 * is canonical: the plain key, the item, and what every other mask drops.
 * blockMeshes.js installConnections rewrites the mask when a neighbour
 * changes. Appended after the plants; ids written out, never renumbered.
 *
 * Hardness and tool from vanilla: wooden fences 2.0 (axe, not required),
 * nether brick fence 2.0 (pickaxe required), glass pane 0.3, iron bars 5.0
 * (pickaxe required).
 * ------------------------------------------------------------------ */
const CONNECTED_FAMILIES = [
  // [firstId, key, name, texture, hardness, class, accepts]
  [726, 'oak_fence', 'Oak Fence', 'oak_planks', T(2, false), 'wood_fence', ['wood_fence']],
  [742, 'spruce_fence', 'Spruce Fence', 'spruce_planks', T(2, false), 'wood_fence', ['wood_fence']],
  [758, 'birch_fence', 'Birch Fence', 'birch_planks', T(2, false), 'wood_fence', ['wood_fence']],
  [774, 'jungle_fence', 'Jungle Fence', 'jungle_planks', T(2, false), 'wood_fence', ['wood_fence']],
  [790, 'acacia_fence', 'Acacia Fence', 'acacia_planks', T(2, false), 'wood_fence', ['wood_fence']],
  [806, 'dark_oak_fence', 'Dark Oak Fence', 'dark_oak_planks', T(2, false), 'wood_fence', ['wood_fence']],
  [822, 'mangrove_fence', 'Mangrove Fence', 'mangrove_planks', T(2, false), 'wood_fence', ['wood_fence']],
  [838, 'cherry_fence', 'Cherry Fence', 'cherry_planks', T(2, false), 'wood_fence', ['wood_fence']],
  [854, 'nether_brick_fence', 'Nether Brick Fence', 'nether_bricks', T(2), 'nether_fence', ['nether_fence']],
  [870, 'glass_pane', 'Glass Pane', 'glass', T(0.3, false), 'pane', ['pane', 'wall'],
    { cutout: true, tex: { edge: 'glass_pane_top' } }],
  [886, 'iron_bars', 'Iron Bars', 'iron_bars', T(5), 'pane', ['pane', 'wall'], { cutout: true }],
]

/** id -> { cls, base, accepts }, read by installConnections. */
export const CONNECT_OF = new Map()
const connectedSet = ([from, key, name, all, hardness, cls, accepts, extra]) => {
  const info = { cls, base: from, accepts: new Set(accepts) }
  const shape = cls === 'pane' ? 'pane' : 'fence'
  return Array.from({ length: 16 }, (_, mask) => {
    CONNECT_OF.set(from + mask, info)
    return {
      id: from + mask, key: mask === 0 ? key : `${key}_${mask}`, name, all, hardness,
      shape: `${shape}_${mask}`, ...(extra ?? {}), ...(mask === 0 ? {} : { drops: from }),
    }
  })
}
const CONNECTED = CONNECTED_FAMILIES.flatMap(connectedSet)

/*
 * Part 2: the four woods the first batch lacked, and the sixteen stained
 * glass panes. Every wooden fence is in vanilla's #wooden_fences tag, so
 * they all join each other. Bamboo's fence has its own bamboo_fence model and
 * textures in vanilla; here it is the standard fence in bamboo planks
 * (recorded in docs/fidelity/CHECKLIST.md). Stained panes are translucent
 * like stained glass (blended, not cutout), and join every pane and bar.
 */
const CONNECTED_FAMILIES_2 = [
  [2050, 'pale_oak_fence', 'Pale Oak Fence', 'pale_oak_planks', T(2, false), 'wood_fence', ['wood_fence']],
  [2066, 'crimson_fence', 'Crimson Fence', 'crimson_planks', T(2, false), 'wood_fence', ['wood_fence']],
  [2082, 'warped_fence', 'Warped Fence', 'warped_planks', T(2, false), 'wood_fence', ['wood_fence']],
  [2098, 'bamboo_fence', 'Bamboo Fence', 'bamboo_planks', T(2, false), 'wood_fence', ['wood_fence']],
  ...DYES.map(([c, C], i) => [2114 + 16 * i, `${c}_stained_glass_pane`, `${C} Stained Glass Pane`,
    `${c}_stained_glass`, T(0.3, false), 'pane', ['pane', 'wall'],
    { translucent: true, tex: { edge: `${c}_stained_glass_pane_top` } }]),
]

/*
 * The second batch of slab/stair families (fidelity audit part 2): the woods
 * the first batch lacked and the multi-texture sources. Ids 918..1047.
 */
const NON_CUBE_FAMILIES_2 = [
  [918, 'pale_oak', 'pale_oak_planks', 'Pale Oak'],
  [928, 'crimson', 'crimson_planks', 'Crimson'],
  [938, 'warped', 'warped_planks', 'Warped'],
  [948, 'bamboo', 'bamboo_planks', 'Bamboo'],
  [958, 'bamboo_mosaic', 'bamboo_mosaic', 'Bamboo Mosaic'],
  [968, 'sandstone', 'sandstone', 'Sandstone'],
  [978, 'red_sandstone', 'red_sandstone', 'Red Sandstone'],
  [988, 'quartz', 'quartz_block', 'Quartz',
    { top: 'quartz_block_top', bottom: 'quartz_block_top', side: 'quartz_block_side' }],
  [2000, 'granite', 'granite', 'Granite'],
  [2010, 'diorite', 'diorite', 'Diorite'],
  [2020, 'andesite', 'andesite', 'Andesite'],
  [2030, 'tuff', 'tuff', 'Tuff'],
  [2040, 'blackstone', 'blackstone', 'Blackstone'],
]

/*
 * Walls: 64 ids per material (blockMeshes.js wallState: mask + 16 * tall +
 * 32 * post). State 32 (post, no sides, low) is canonical: the plain key, the
 * item, and what every other state drops. Walls join walls, panes and bars,
 * and full cubes (WallBlock.connectsTo); not fences. Hardness is the source
 * block's. The wall texture is vanilla's `#wall`, which for sandstone walls
 * is the plain side texture. Ids from 1368.
 */
const WALL_CANONICAL = 32
const WALL_SOURCES = [
  ['cobblestone', 'cobblestone'], ['mossy_cobblestone', 'mossy_cobblestone'],
  ['stone_brick', 'stone_bricks'], ['mossy_stone_brick', 'mossy_stone_bricks'],
  ['brick', 'bricks'], ['andesite', 'andesite'], ['granite', 'granite'], ['diorite', 'diorite'],
  ['sandstone', 'sandstone'], ['red_sandstone', 'red_sandstone'],
  ['cobbled_deepslate', 'cobbled_deepslate'], ['polished_deepslate', 'polished_deepslate'],
  ['deepslate_brick', 'deepslate_bricks'], ['deepslate_tile', 'deepslate_tiles'],
  ['nether_brick', 'nether_bricks'], ['red_nether_brick', 'red_nether_bricks'],
  ['blackstone', 'blackstone'], ['polished_blackstone', 'polished_blackstone'],
  ['polished_blackstone_brick', 'polished_blackstone_bricks'], ['end_stone_brick', 'end_stone_bricks'],
  ['prismarine', 'prismarine'], ['mud_brick', 'mud_bricks'],
  ['tuff', 'tuff'], ['polished_tuff', 'polished_tuff'], ['tuff_brick', 'tuff_bricks'],
]
const WALL_FIRST_ID = 2370
const WALLS = WALL_SOURCES.flatMap(([prefix, sourceKey], i) => {
  const source = CUBE_BY_KEY.get(sourceKey)
  if (!source) throw new Error(`wall "${prefix}" has no source block "${sourceKey}"`)
  const base = WALL_FIRST_ID + i * 64
  const info = { cls: 'wall', base, accepts: new Set(['wall', 'pane']) }
  const label = source.name.replace(/^Block of /, '').replace(/s$/, '')
  return Array.from({ length: 64 }, (_, st) => {
    CONNECT_OF.set(base + st, info)
    return {
      id: base + st, key: st === WALL_CANONICAL ? `${prefix}_wall` : `${prefix}_wall_${st}`,
      name: `${label} Wall`, all: source.side ?? source.all, hardness: source.hardness,
      shape: `wall_${st}`, ...(st === WALL_CANONICAL ? {} : { drops: base + WALL_CANONICAL }),
    }
  })
})

const NON_CUBE_2 = NON_CUBE_FAMILIES_2.flatMap(([from, prefix, sourceKey, label, faces]) =>
  nonCubeSet(from, prefix, CUBE_BY_KEY.get(sourceKey), label, faces))

/** Carpets: block/carpet.json, the wool texture, hardness 0.1, 902..917. */
const CARPETS = DYES.map(([c, C], i) => ({
  id: 902 + i, key: `${c}_carpet`, name: `${C} Carpet`, all: `${c}_wool`,
  shape: 'carpet', hardness: T(0.1, false),
}))

/* ------------------------------------------------------------------ *
 * Blocks part 3: ladders, snow layers, pressure plates, buttons, fence
 * gates, trapdoors and rails. Geometry in blockMeshes.js (the part 3 note);
 * hardness from vanilla's Blocks.java. Ids from 3970, after the walls.
 * ------------------------------------------------------------------ */
const PART3_FIRST_ID = WALL_FIRST_ID + WALL_SOURCES.length * 64
const OPPOSITE_FACING = { north: 'south', south: 'north', east: 'west', west: 'east' }
const supportOf = (facing) => FACINGS[facing].map(v => (v ? -v : 0))
const PART3 = []
const PART3_SUPPORT = []
let part3Next = PART3_FIRST_ID
const part3Take = (n) => { const at = part3Next; part3Next += n; return at }

/*
 * LADDERS. Four facings, and NONE of them is a block item: the Ladder item
 * already exists at its item id (items.js keeps it where it was, so no item
 * renumbers) and now `places` LADDER_ID. Every facing `drops` LADDER_ID so
 * items.js reads all four as orientation variants. `climbable` is the flag
 * physics.js reads for ladder movement (owned there).
 */
export const LADDER_ID = part3Take(4)
LADDER_FACINGS.forEach((f, i) => {
  PART3.push({
    id: LADDER_ID + i, key: `ladder_${f}`, name: 'Ladder', all: 'ladder', alpha: true,
    cutout: true, shape: ladderShapeKey(f), hardness: T(0.4, false), climbable: true,
    drops: LADDER_ID,
  })
  PART3_SUPPORT.push([LADDER_ID + i, supportOf(f)])
})
NON_CUBE_VARIANTS.set(LADDER_ID, (facing, _half, normal) => {
  // A wall face hangs it there; a floor or ceiling click hangs it on the wall
  // the player is looking at (LadderBlock tries the nearest looking direction).
  const f = facingFromNormal(normal) ?? OPPOSITE_FACING[facing]
  return LADDER_ID + LADDER_FACINGS.indexOf(f)
})

/* SNOW LAYERS: 1..8. `snow` is one layer and the item; clicking the top of a
 * snow layer with snow adds a layer (installPart3Behaviour). */
export const SNOW_LAYER_ID = part3Take(8)
for (let n = 1; n <= 8; n++) {
  PART3.push({
    id: SNOW_LAYER_ID + n - 1, key: n === 1 ? 'snow' : `snow_${n}`, name: 'Snow', all: 'snow',
    shape: snowShapeKey(n), hardness: T(0.1), ...(n === 1 ? {} : { drops: SNOW_LAYER_ID }),
  })
  PART3_SUPPORT.push([SNOW_LAYER_ID + n - 1, [0, -1, 0]])
}

const PLANK_WOODS = [
  ['oak', 'Oak'], ['spruce', 'Spruce'], ['birch', 'Birch'], ['jungle', 'Jungle'],
  ['acacia', 'Acacia'], ['dark_oak', 'Dark Oak'], ['mangrove', 'Mangrove'], ['cherry', 'Cherry'],
  ['pale_oak', 'Pale Oak'], ['crimson', 'Crimson'], ['warped', 'Warped'], ['bamboo', 'Bamboo'],
]
const PLATE_SOURCES = [
  ...PLANK_WOODS.map(([w, W]) => [w, W, `${w}_planks`, T(0.5, false)]),
  ['stone', 'Stone', 'stone', T(0.5)], ['polished_blackstone', 'Polished Blackstone', 'polished_blackstone', T(0.5)],
]

/* PRESSURE PLATES: one id each, no powered state (no redstone here). */
export const PRESSURE_PLATE_ID = part3Take(PLATE_SOURCES.length + 2)
;[...PLATE_SOURCES,
  ['light_weighted', 'Light Weighted', 'gold_block', T(0.5)],
  ['heavy_weighted', 'Heavy Weighted', 'iron_block', T(0.5)],
].forEach(([m, M, tex, hardness], i) => {
  PART3.push({
    id: PRESSURE_PLATE_ID + i, key: `${m}_pressure_plate`, name: `${M} Pressure Plate`,
    all: tex, shape: 'pressure_plate', hardness,
  })
  PART3_SUPPORT.push([PRESSURE_PLATE_ID + i, [0, -1, 0]])
})

/* BUTTONS: 8 states (4 walls, floor x2, ceiling x2); floor south is the item. */
const BUTTON_CANONICAL = BUTTON_STATES.findIndex(([a, b]) => a === 'floor' && b === 'south')
export const BUTTON_ID = part3Take(PLATE_SOURCES.length * BUTTON_STATES.length)
PLATE_SOURCES.forEach(([m, M, tex, hardness], i) => {
  const base = BUTTON_ID + i * BUTTON_STATES.length
  BUTTON_STATES.forEach(([face, f], s) => {
    PART3.push({
      id: base + s, key: s === BUTTON_CANONICAL ? `${m}_button` : `${m}_button_${face}_${f}`,
      name: `${M} Button`, all: tex, shape: buttonShapeKey(face, f), hardness,
      ...(s === BUTTON_CANONICAL ? {} : { drops: base + BUTTON_CANONICAL }),
    })
    PART3_SUPPORT.push([base + s, face === 'floor' ? [0, -1, 0] : face === 'ceiling' ? [0, 1, 0] : supportOf(f)])
  })
  NON_CUBE_VARIANTS.set(base + BUTTON_CANONICAL, (facing, _half, normal) => {
    const axis = facing === 'north' || facing === 'south' ? 'south' : 'east'
    const wall = facingFromNormal(normal)
    const [face, f] = wall ? ['wall', wall] : normal[1] < 0 ? ['ceiling', axis] : ['floor', axis]
    return base + BUTTON_STATES.findIndex(([a, b]) => a === face && b === f)
  })
})

/* FENCE GATES: 4 facings x closed/open; south closed is the item. */
const GATE_STATES = SIGN_FACINGS.flatMap(f => [[f, false], [f, true]])
const GATE_CANONICAL = GATE_STATES.findIndex(([f, o]) => f === 'south' && !o)
export const FENCE_GATE_ID = part3Take(PLANK_WOODS.length * GATE_STATES.length)
/** id -> { base, facing, open } for fence gates and trapdoors, read by the toggle. */
export const OPENABLE = new Map()
PLANK_WOODS.forEach(([w, W], i) => {
  const base = FENCE_GATE_ID + i * GATE_STATES.length
  GATE_STATES.forEach(([f, open], s) => {
    OPENABLE.set(base + s, { kind: 'gate', base, facing: f, open })
    PART3.push({
      id: base + s, key: s === GATE_CANONICAL ? `${w}_fence_gate` : `${w}_fence_gate_${f}_${open ? 'open' : 'closed'}`,
      name: `${W} Fence Gate`, all: `${w}_planks`, shape: gateShapeKey(f, open), hardness: T(2, false),
      ...(s === GATE_CANONICAL ? {} : { drops: base + GATE_CANONICAL }),
    })
  })
  // FenceGateBlock.getStateForPlacement: facing is the player's horizontal direction.
  NON_CUBE_VARIANTS.set(base + GATE_CANONICAL, (facing) =>
    base + GATE_STATES.findIndex(([f, o]) => f === facing && !o))
})
export const gateId = (base, facing, open) => base + GATE_STATES.findIndex(([f, o]) => f === facing && o === open)

/*
 * TRAPDOORS: 16 states (facing x half x open); north bottom closed is the
 * item. The textures are vanilla's `<wood>_trapdoor`; the CE build has none
 * and substitutes the planks (scripts/build-textures.mjs). Iron does not
 * open by hand (redstone only, IronTrapDoor `type.canOpenByHand() == false`).
 */
const TRAPDOOR_WOODS = [
  ['oak', 'Oak'], ['spruce', 'Spruce'], ['birch', 'Birch'], ['jungle', 'Jungle'], ['acacia', 'Acacia'],
  ['dark_oak', 'Dark Oak'], ['crimson', 'Crimson'], ['warped', 'Warped'], ['iron', 'Iron'],
]
export const TRAPDOOR_ID = part3Take(TRAPDOOR_WOODS.length * TRAPDOOR_STATES.length)
TRAPDOOR_WOODS.forEach(([w, W], i) => {
  const base = TRAPDOOR_ID + i * TRAPDOOR_STATES.length
  TRAPDOOR_STATES.forEach(([f, half, open], s) => {
    if (w !== 'iron') OPENABLE.set(base + s, { kind: 'trapdoor', base, facing: f, half, open })
    PART3.push({
      id: base + s, key: s === 0 ? `${w}_trapdoor` : `${w}_trapdoor_${f}_${half}${open ? '_open' : ''}`,
      name: `${W} Trapdoor`, all: `${w}_trapdoor`, alpha: true, cutout: true,
      shape: trapdoorShapeKey(f, half, open), hardness: w === 'iron' ? T(5) : T(3, false),
      ...(s === 0 ? {} : { drops: base }),
    })
  })
  // TrapDoorBlock.getStateForPlacement: a side click faces the clicked face
  // and splits on hit height; a top or bottom click faces away from the player.
  NON_CUBE_VARIANTS.set(base, (facing, half, normal) => {
    const f = facingFromNormal(normal) ?? OPPOSITE_FACING[facing]
    return base + TRAPDOOR_STATES.findIndex(([a, h, o]) => a === f && h === half && !o)
  })
})
export const trapdoorId = (base, facing, half, open) =>
  base + TRAPDOOR_STATES.findIndex(([a, h, o]) => a === facing && h === half && o === open)

/* RAILS: flat north_south and east_west only. */
export const RAIL_ID = part3Take(2)
PART3.push(
  { id: RAIL_ID, key: 'rail', name: 'Rail', all: 'rail', alpha: true, cutout: true, flatItem: true,
    shape: 'rail_north_south', hardness: T(0.7, false) },
  { id: RAIL_ID + 1, key: 'rail_east_west', name: 'Rail', all: 'rail', alpha: true, cutout: true,
    shape: 'rail_east_west', hardness: T(0.7, false), drops: RAIL_ID },
)
PART3_SUPPORT.push([RAIL_ID, [0, -1, 0]], [RAIL_ID + 1, [0, -1, 0]])
NON_CUBE_VARIANTS.set(RAIL_ID, (facing) => (facing === 'north' || facing === 'south' ? RAIL_ID : RAIL_ID + 1))

/* ------------------------------------------------------------------ *
 * Blocks part 4: doors, the four missing trapdoor woods, lanterns, soul
 * torches, levers, crops, saplings and sugar cane. Geometry in
 * blockMeshes.js (the part 4 note); hardness from vanilla's Blocks.java.
 * Ids continue straight on from the rails.
 * ------------------------------------------------------------------ */

/*
 * DOORS: 32 states per door, facing x hinge x open x half. North, left,
 * closed, lower is the item. The upper half is placed and removed with the
 * lower one by installPart4 below (DoorBlock.setPlacedBy / playerWillDestroy),
 * which is also what refuses a door with no room above it. Iron does not
 * open by hand. Textures `<wood>_door_bottom` / `_top`; the CE build has
 * none and substitutes the planks (scripts/build-textures.mjs).
 */
const DOOR_WOODS = [...PLANK_WOODS, ['iron', 'Iron']]
export const DOOR_STATES = SIGN_FACINGS.flatMap(f => ['left', 'right'].flatMap(h =>
  [false, true].flatMap(o => ['lower', 'upper'].map(half => [f, h, o, half]))))
export const DOOR_ID = part3Take(DOOR_WOODS.length * DOOR_STATES.length)
/** id -> { base, facing, hinge, open, half, iron } for every door state. */
export const DOOR_OF = new Map()
export const doorId = (base, facing, hinge, open, half) =>
  base + DOOR_STATES.findIndex(([f, h, o, hf]) => f === facing && h === hinge && o === open && hf === half)
DOOR_WOODS.forEach(([w, W], i) => {
  const base = DOOR_ID + i * DOOR_STATES.length
  DOOR_STATES.forEach(([f, hinge, open, half], s) => {
    DOOR_OF.set(base + s, { base, facing: f, hinge, open, half, iron: w === 'iron' })
    PART3.push({
      id: base + s, key: s === 0 ? `${w}_door` : `${w}_door_${f}_${hinge}${open ? '_open' : ''}_${half}`,
      name: `${W} Door`, all: `${w}_door_${half === 'lower' ? 'bottom' : 'top'}`, alpha: true, cutout: true,
      shape: doorShapeKey(f, open ? `open_${hinge}` : 'closed'),
      hardness: w === 'iron' ? T(5) : T(3, false),
      // The item is vanilla's item/<wood>_door sprite, not a block face.
      ...(s === 0 ? { flatItem: true, flatFrom: 'item' } : { drops: base }),
    })
    if (half === 'lower') PART3_SUPPORT.push([base + s, [0, -1, 0]])
  })
  // DoorBlock.getStateForPlacement: facing is the player's direction, lower half.
  NON_CUBE_VARIANTS.set(base, (facing) => doorId(base, facing, 'left', false, 'lower'))
})

/* The four trapdoor woods part 3 left out, same 16 states. */
const TRAPDOOR_WOODS_2 = [['mangrove', 'Mangrove'], ['cherry', 'Cherry'], ['pale_oak', 'Pale Oak'], ['bamboo', 'Bamboo']]
export const TRAPDOOR_ID_2 = part3Take(TRAPDOOR_WOODS_2.length * TRAPDOOR_STATES.length)
TRAPDOOR_WOODS_2.forEach(([w, W], i) => {
  const base = TRAPDOOR_ID_2 + i * TRAPDOOR_STATES.length
  TRAPDOOR_STATES.forEach(([f, half, open], s) => {
    OPENABLE.set(base + s, { kind: 'trapdoor', base, facing: f, half, open })
    PART3.push({
      id: base + s, key: s === 0 ? `${w}_trapdoor` : `${w}_trapdoor_${f}_${half}${open ? '_open' : ''}`,
      name: `${W} Trapdoor`, all: `${w}_trapdoor`, alpha: true, cutout: true,
      shape: trapdoorShapeKey(f, half, open), hardness: T(3, false),
      ...(s === 0 ? {} : { drops: base }),
    })
  })
  NON_CUBE_VARIANTS.set(base, (facing, half, normal) => {
    const f = facingFromNormal(normal) ?? OPPOSITE_FACING[facing]
    return base + TRAPDOOR_STATES.findIndex(([a, h, o]) => a === f && h === half && !o)
  })
})

/*
 * LANTERNS: standing and hanging (LanternBlock: hanging when placed against
 * the underside of a block). Light 15, soul 10. Hardness 3.5, pickaxe.
 */
export const LANTERN_ID = part3Take(4)
;[['lantern', 'Lantern', 15], ['soul_lantern', 'Soul Lantern', 10]].forEach(([k, K, light], i) => {
  const id = LANTERN_ID + i * 2
  PART3.push(
    { id, key: k, name: K, all: k, alpha: true, cutout: true, shape: 'lantern', hardness: T(3.5),
      flatItem: true, flatFrom: 'item' },
    { id: id + 1, key: `${k}_hanging`, name: K, all: k, alpha: true, cutout: true, shape: 'lantern_hanging',
      hardness: T(3.5), drops: id },
  )
  EMISSION[k] = light
  EMISSION[`${k}_hanging`] = light
  PART3_SUPPORT.push([id, [0, -1, 0]], [id + 1, [0, 1, 0]])
  NON_CUBE_VARIANTS.set(id, (_f, _h, normal) => (normal[1] < 0 ? id + 1 : id))
})

/* SOUL TORCH: the torch's five shapes with soul_torch art, light 10. */
export const SOUL_TORCH_ID = part3Take(5)
PART3.push({
  id: SOUL_TORCH_ID, key: 'soul_torch', name: 'Soul Torch', all: 'soul_torch', alpha: true,
  shape: 'torch', cutout: true, flatItem: true, hardness: T(0, false),
})
EMISSION.soul_torch = 10
PART3_SUPPORT.push([SOUL_TORCH_ID, [0, -1, 0]])
WALL_TORCH_FACINGS.forEach((f, i) => {
  PART3.push({
    id: SOUL_TORCH_ID + 1 + i, key: `soul_wall_torch_${f}`, name: 'Soul Torch', all: 'soul_torch',
    alpha: true, shape: `torch_wall_${f}`, cutout: true, hardness: T(0, false), drops: SOUL_TORCH_ID,
  })
  EMISSION[`soul_wall_torch_${f}`] = 10
  PART3_SUPPORT.push([SOUL_TORCH_ID + 1 + i, FACINGS[f].map(v => (v ? -v : 0))])
})
NON_CUBE_VARIANTS.set(SOUL_TORCH_ID, (_f, _h, normal) => {
  const f = facingFromNormal(normal)
  return f ? SOUL_TORCH_ID + 1 + WALL_TORCH_FACINGS.indexOf(f) : SOUL_TORCH_ID
})

/*
 * LEVERS: 12 positions (4 walls, floor x4, ceiling x4) x off/on. Floor
 * north off is the item. Right-click toggles (LeverBlock.pull). No redstone.
 */
export const LEVER_STATES = LEVER_POSITIONS.flatMap(([face, f]) => [[face, f, false], [face, f, true]])
const LEVER_CANONICAL = LEVER_STATES.findIndex(([a, b, on]) => a === 'floor' && b === 'north' && !on)
export const LEVER_ID = part3Take(LEVER_STATES.length)
export const leverId = (face, facing, on) =>
  LEVER_ID + LEVER_STATES.findIndex(([a, b, o]) => a === face && b === facing && o === on)
LEVER_STATES.forEach(([face, f, on], s) => {
  OPENABLE.set(LEVER_ID + s, { kind: 'lever', face, facing: f, open: on })
  PART3.push({
    id: LEVER_ID + s, key: s === LEVER_CANONICAL ? 'lever' : `lever_${face}_${f}${on ? '_on' : ''}`,
    name: 'Lever', top: 'cobblestone', bottom: 'cobblestone', side: 'cobblestone', tex: { lever: 'lever' },
    alpha: true, cutout: true, shape: leverShapeKey(face, f, on), hardness: T(0.5, false),
    ...(s === LEVER_CANONICAL ? { flatItem: true } : { drops: LEVER_ID + LEVER_CANONICAL }),
  })
  PART3_SUPPORT.push([LEVER_ID + s, face === 'floor' ? [0, -1, 0] : face === 'ceiling' ? [0, 1, 0] : supportOf(f)])
})
// LeverBlock (FaceAttachedHorizontalDirectionalBlock): a wall click hangs it
// on that wall; floor and ceiling take the player's direction.
NON_CUBE_VARIANTS.set(LEVER_ID + LEVER_CANONICAL, (facing, _h, normal) => {
  const wall = facingFromNormal(normal)
  return wall ? leverId('wall', wall, false) : leverId(normal[1] < 0 ? 'ceiling' : 'floor', facing, false)
})

/*
 * CROPS. crop.json planes with `<crop>_stage<n>` art. Wheat draws all 8
 * ages; carrots and potatoes have 8 ages over 4 sprites and beetroots 4,
 * so one id per SPRITE (the ages that share a model are not told apart:
 * nothing here grows them). None is an item: wheat_seeds, carrot, potato
 * and beetroot_seeds place stage 0 (items.js), the vanilla arrangement.
 * Instabreak; they need farmland below (SUPPORT_RULES, part 5).
 */
const CROPS = [['wheat', 8], ['carrots', 4], ['potatoes', 4], ['beetroots', 4]]
export const CROP_ID = {}
for (const [crop, stages] of CROPS) {
  CROP_ID[crop] = part3Take(stages)
  for (let n = 0; n < stages; n++) {
    PART3.push({
      id: CROP_ID[crop] + n, key: `${crop}_stage${n}`, name: crop === 'wheat' ? 'Wheat Crops' : titleOf(crop),
      all: `${crop}_stage${n}`, alpha: true, cutout: true, shape: CROP_SHAPE, hardness: T(0, false),
      drops: CROP_ID[crop],
    })
    PART3_SUPPORT.push([CROP_ID[crop] + n, [0, -1, 0]])
  }
}
function titleOf(k) { return k.replace(/(^|_)(\w)/g, (_, sp, c) => (sp ? ' ' : '') + c.toUpperCase()) }

/* SAPLINGS: cross models, flat items, need a block below. */
const SAPLINGS = ['oak', 'spruce', 'birch', 'jungle', 'acacia', 'dark_oak', 'cherry', 'pale_oak']
export const SAPLING_ID = part3Take(SAPLINGS.length)
SAPLINGS.forEach((w, i) => {
  PART3.push({
    id: SAPLING_ID + i, key: `${w}_sapling`, name: `${titleOf(w)} Sapling`, all: `${w}_sapling`,
    alpha: true, cutout: true, shape: PLANT_SHAPES.grass, flatItem: true, hardness: T(0, false),
  })
  PART3_SUPPORT.push([SAPLING_ID + i, [0, -1, 0]])
})

/*
 * SUGAR CANE: tinted_cross in the grass colour. The Sugar Cane ITEM already
 * exists (items.js MATERIALS) and learns to place this, the bamboo
 * arrangement: the block points `drops` at itself so it mints no second
 * item. Held up by SUPPORT_RULES (part 5): cane below, or soil below with
 * water beside the soil, SugarCaneBlock.canSurvive.
 */
export const SUGAR_CANE_ID = part3Take(1)
PART3.push({
  id: SUGAR_CANE_ID, key: 'sugar_cane_block', name: 'Sugar Cane', all: 'sugar_cane', alpha: true,
  cutout: true, shape: PLANT_SHAPES.tall, tint: GRASS, hardness: T(0, false), drops: SUGAR_CANE_ID,
})

/* ------------------------------------------------------------------ *
 * Blocks part 5. Ids continue from sugar cane (4894 on).
 * ------------------------------------------------------------------ */

/*
 * FARMLAND. farmland.json: [0,0,0]..[16,15,16], `farmland` on top and dirt
 * on the sides and bottom; FarmBlock's shape (collision and outline) is the
 * same 15 px box. A hoe tills grass, dirt and dirt paths into it (HoeItem
 * TILLABLES; coarse and rooted dirt become dirt) when the block above is
 * air and the click is not on the underside. Drops dirt. Moisture and
 * trampling are not modelled (nothing grows crops here).
 */
export const FARMLAND_ID = part3Take(1)
PART3.push({
  id: FARMLAND_ID, key: 'farmland', name: 'Farmland', top: 'farmland', side: 'dirt', bottom: 'dirt',
  shape: 'farmland', hardness: T(0.6, false),
})

/*
 * SUPPORT RULES, for the blocks whose "is it held up" is not "the block at
 * this offset is solid" (installAttachment reads these first).
 *  - CropBlock.mayPlaceOn: farmland below, or the crop pops (seeds drop).
 *  - SugarCaneBlock.canSurvive: cane below, or a dirt/sand-family block
 *    below with water (or frosted ice) beside THAT block on one of its four
 *    sides. A column pops from the first failing cane upward.
 */
export const SUPPORT_RULES = new Map()
const CANE_SOIL = new Set(['grass', 'dirt', 'coarse_dirt', 'podzol', 'mycelium', 'rooted_dirt', 'mud',
  'moss_block', 'sand', 'red_sand', 'suspicious_sand', 'farmland'])
const keyOfId = (id) => BLOCK_BY_ID.get(id)?.key
const isWaterKey = (k) => k === 'water' || /^water_(\d|falling)$/.test(k ?? '') || k === 'frosted_ice'
for (const crop of Object.keys(CROP_ID)) {
  const stages = CROPS.find(([c]) => c === crop)[1]
  for (let n = 0; n < stages; n++) {
    SUPPORT_RULES.set(CROP_ID[crop] + n, (get, x, y, z) => get(x, y - 1, z) === FARMLAND_ID)
  }
}
export function sugarCaneSupported(get, x, y, z) {
  const below = get(x, y - 1, z)
  if (below === SUGAR_CANE_ID) return true
  if (!CANE_SOIL.has(keyOfId(below))) return false
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    if (isWaterKey(keyOfId(get(x + dx, y - 1, z + dz)))) return true
  }
  return false
}
SUPPORT_RULES.set(SUGAR_CANE_ID, sugarCaneSupported)

/** HoeItem.TILLABLES: what each tillable block becomes. */
const TILLS = { grass: 'farmland', dirt: 'farmland', dirt_path: 'farmland', coarse_dirt: 'dirt', rooted_dirt: 'dirt' }

/**
 * Right-click with a hoe. Returns true when it tilled. Vanilla also refuses
 * a click on the underside and anything with a block above it.
 */
export function useHoe(noa, id, pos, heldKey, normal = null) {
  if (!heldKey || !heldKey.endsWith('_hoe')) return false
  const into = TILLS[keyOfId(id)]
  if (!into) return false
  if (normal && normal[1] < 0) return false
  const [x, y, z] = pos
  if (noa.getBlock(x, y + 1, z) !== 0 && into === 'farmland') return false
  const want = BLOCK_TYPES.find(b => b.key === into)
  noa.setBlock(want.id, x, y, z)
  return true
}

/*
 * PRESSED BUTTONS AND PLATES. One pressed id per button state and per
 * plate (button_pressed.json 1 px deep, pressure_plate_down.json 0.5 px).
 * ButtonBlock: right-click presses, and it springs back after
 * ticksToStayPressed, 30 ticks for wooden buttons and 20 for stone and
 * polished blackstone (Blocks.woodenButton / stoneButton). Plates press
 * while the player stands on one (BasePressurePlateBlock.TOUCH_AABB, the
 * plate's inner 14 px up to 4 px high) and release 20 ticks after the
 * player leaves (getPressedTime), 10 for the weighted ones. No redstone.
 */
export const PRESSED_OF = new Map()
export const UNPRESSED_OF = new Map()
export const PRESSED_BUTTON_ID = part3Take(PLATE_SOURCES.length * BUTTON_STATES.length)
PLATE_SOURCES.forEach(([m, M, tex, hardness], i) => {
  const base = BUTTON_ID + i * BUTTON_STATES.length
  BUTTON_STATES.forEach(([face, f], s) => {
    const id = PRESSED_BUTTON_ID + i * BUTTON_STATES.length + s
    PRESSED_OF.set(base + s, id)
    UNPRESSED_OF.set(id, { id: base + s, ticks: i < PLANK_WOODS.length ? 30 : 20, kind: 'button' })
    PART3.push({
      id, key: `${m}_button_${face}_${f}_pressed`, name: `${M} Button`, all: tex,
      shape: `${buttonShapeKey(face, f)}_pressed`, hardness, drops: base + BUTTON_CANONICAL,
    })
    PART3_SUPPORT.push([id, face === 'floor' ? [0, -1, 0] : face === 'ceiling' ? [0, 1, 0] : supportOf(f)])
  })
})
const PLATE_ALL = [...PLATE_SOURCES.map(([m, M, tex, h]) => [m, M, tex, h]),
  ['light_weighted', 'Light Weighted', 'gold_block', T(0.5)],
  ['heavy_weighted', 'Heavy Weighted', 'iron_block', T(0.5)]]
export const PRESSED_PLATE_ID = part3Take(PLATE_ALL.length)
PLATE_ALL.forEach(([m, M, tex, hardness], i) => {
  const id = PRESSED_PLATE_ID + i
  PRESSED_OF.set(PRESSURE_PLATE_ID + i, id)
  UNPRESSED_OF.set(id, { id: PRESSURE_PLATE_ID + i, ticks: m.endsWith('_weighted') ? 10 : 20, kind: 'plate' })
  PART3.push({
    id, key: `${m}_pressure_plate_pressed`, name: `${M} Pressure Plate`, all: tex,
    shape: 'pressure_plate_down', hardness, drops: PRESSURE_PLATE_ID + i,
  })
  PART3_SUPPORT.push([id, [0, -1, 0]])
})

/*
 * FENCE GATES IN WALLS. The in_wall twin of every gate state (the model
 * 3 px lower, template_fence_gate_wall*), same state order, so the open
 * toggle works unchanged. installConnections picks the twin from the side
 * neighbours and lets fences and walls join a gate square to them; the
 * CONNECT_OF entries below are what it reads.
 */
export const GATE_IN_WALL_ID = part3Take(PLANK_WOODS.length * GATE_STATES.length)
PLANK_WOODS.forEach(([w, W], i) => {
  const normalBase = FENCE_GATE_ID + i * GATE_STATES.length
  const wallBase = GATE_IN_WALL_ID + i * GATE_STATES.length
  GATE_STATES.forEach(([f, open], s) => {
    OPENABLE.set(wallBase + s, { kind: 'gate', base: wallBase, facing: f, open })
    const info = { cls: 'gate', facing: f, normalBase, wallBase, s, accepts: new Set() }
    CONNECT_OF.set(normalBase + s, info)
    CONNECT_OF.set(wallBase + s, info)
    PART3.push({
      id: wallBase + s, key: `${w}_fence_gate_${f}_${open ? 'open' : 'closed'}_in_wall`,
      name: `${W} Fence Gate`, all: `${w}_planks`, shape: `${gateShapeKey(f, open)}_wall`, hardness: T(2, false),
      drops: normalBase + GATE_CANONICAL,
    })
  })
})

/** Press a button (right-click). True when `id` is a button, pressed or not. */
function pressButton(noa, id, pos) {
  const pressed = PRESSED_OF.get(id)
  if (pressed && UNPRESSED_OF.get(pressed).kind === 'button') {
    noa.setBlock(pressed, ...pos)
    return true
  }
  return UNPRESSED_OF.get(id)?.kind === 'button'
}

/*
 * The spring-back clock and the plate sensor, run off noa's tick. Time is
 * counted in vanilla ticks (50 ms) from the tick's own dt, so a paused or
 * throttled page does not release a button early.
 */
const pressedAt = new Map() // "x,y,z" -> { ticksLeft }
function installPressing(noa) {
  const PLATE_IDS = new Set([...PRESSED_OF.entries()].filter(([, p]) => UNPRESSED_OF.get(p).kind === 'plate').map(([u]) => u))
  noa.on('tick', (dt = 1000 / 30) => {
    const vt = dt / 50
    // Plates under the player: TOUCH_AABB is x/z 1..15 px, y 0..4 px.
    const ent = noa.playerEntity
    const pd = ent != null && noa.ents.getPositionData(ent)
    if (pd) {
      const [px0, py0, pz0] = pd.position
      const hw = (pd.width ?? 0.6) / 2
      const by = Math.floor(py0 + 0.01)
      for (let bx = Math.floor(px0 - hw); bx <= Math.floor(px0 + hw); bx++) {
        for (let bz = Math.floor(pz0 - hw); bz <= Math.floor(pz0 + hw); bz++) {
          const id = noa.getBlock(bx, by, bz)
          const isPlate = PLATE_IDS.has(id) || UNPRESSED_OF.get(id)?.kind === 'plate'
          if (!isPlate) continue
          const inside = px0 + hw > bx + 1 / 16 && px0 - hw < bx + 15 / 16 &&
            pz0 + hw > bz + 1 / 16 && pz0 - hw < bz + 15 / 16 && py0 - by < 0.25
          if (!inside) continue
          if (PLATE_IDS.has(id)) noa.setBlock(PRESSED_OF.get(id), bx, by, bz)
          const u = UNPRESSED_OF.get(noa.getBlock(bx, by, bz))
          if (u) pressedAt.set(`${bx},${by},${bz}`, { ticksLeft: u.ticks })
        }
      }
    }
    for (const [k, rec] of pressedAt) {
      rec.ticksLeft -= vt
      if (rec.ticksLeft > 0) continue
      pressedAt.delete(k)
      const [x, y, z] = k.split(',').map(Number)
      const u = UNPRESSED_OF.get(noa.getBlock(x, y, z))
      if (u) noa.setBlock(u.id, x, y, z)
    }
  })
  // A button pressed by any route starts its clock (the plate sensor sets its own).
  const inner = noa.setBlock.bind(noa)
  noa.setBlock = (id, x, y, z) => {
    const r = inner(id, x, y, z)
    const u = UNPRESSED_OF.get(id)
    if (u && u.kind === 'button') pressedAt.set(`${x},${y},${z}`, { ticksLeft: u.ticks })
    return r
  }
}

for (const [id, off] of PART3_SUPPORT) BLOCK_SUPPORT.set(id, off)

/*
 * Right-click behaviour for part 3, called from main.js's useBlock seam:
 * fence gates and wooden trapdoors open and close. A gate opened from its
 * far side swings away from the player (FenceGateBlock.useWithoutItem turns
 * it to face the player's direction first). Returns true when it handled it.
 */
export function usePart3Block(noa, id, pos) {
  if (DOOR_OF.has(id)) return useDoor(noa, id, pos)
  if (pressButton(noa, id, pos)) return true
  const o = OPENABLE.get(id)
  if (!o) return false
  const [x, y, z] = pos
  let next
  if (o.kind === 'gate') {
    let facing = o.facing
    if (!o.open) {
      const h = ((noa.camera.heading % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)
      const looking = ['south', 'west', 'north', 'east'][Math.round(h / (Math.PI / 2)) % 4]
      if (looking === OPPOSITE_FACING[facing]) facing = looking
    }
    next = gateId(o.base, facing, !o.open)
  } else if (o.kind === 'lever') {
    next = leverId(o.face, o.facing, !o.open)
  } else {
    next = trapdoorId(o.base, o.facing, o.half, !o.open)
  }
  noa.setBlock(next, x, y, z)
  return true
}

/**
 * Doors open from either half (installPart4 keeps the other half in step);
 * iron ones do not open by hand (BlockSetType.IRON canOpenByHand false).
 */
export function useDoor(noa, id, pos) {
  const d = DOOR_OF.get(id)
  if (!d || d.iron) return false
  noa.setBlock(doorId(d.base, d.facing, d.hinge, !d.open, d.half), ...pos)
  return true
}

/** Snow on snow: placing a snow layer onto the top of one adds a layer. */
function installSnowStacking(noa) {
  const originalSetBlock = noa.setBlock.bind(noa)
  noa.setBlock = (id, x, y, z) => {
    const t = noa.targetedBlock
    if (id === SNOW_LAYER_ID && t && t.normal[1] > 0) {
      const [tx, ty, tz] = t.position
      const under = noa.getBlock(tx, ty, tz)
      if (ty === y - 1 && tx === x && tz === z && under >= SNOW_LAYER_ID && under < SNOW_LAYER_ID + 7) {
        return originalSetBlock(under + 1, tx, ty, tz)
      }
    }
    return originalSetBlock(id, x, y, z)
  }
}

/*
 * Two-block doors. After any write: a lower door keeps an upper half of the
 * same state above it (placed into air, or refused when the space is
 * taken), an upper half keeps the lower in step, and a door half replaced
 * by anything else takes its partner with it. A new door picks its hinge
 * by doorHinge (DoorBlock.getHinge in full).
 */
const LEFT_OF = { south: 'east', east: 'north', north: 'west', west: 'south' }
const RIGHT_OF = { south: 'west', west: 'north', north: 'east', east: 'south' }

/*
 * DoorBlock.getHinge, whole: full-collision cubes on the left (beside the
 * door and above that) pull the hinge left, on the right push it right;
 * a lower half of the same door on one side only hinges away from it
 * (a double door); a tie goes to where the click landed on the block below,
 * left unless the click was on the right-hand half. `click` is the hit
 * point's [x, z] inside the cell (vanilla's d0/d1), or null for a command.
 */
export function doorHinge(noa, door, x, y, z, click) {
  const full = (id) => id !== 0 && noa.registry.getBlockSolidity(id)
  const [lx, , lz] = FACINGS[LEFT_OF[door.facing]]
  const [rx, , rz] = FACINGS[RIGHT_OF[door.facing]]
  const left = noa.getBlock(x + lx, y, z + lz)
  const right = noa.getBlock(x + rx, y, z + rz)
  const i = (full(left) ? -1 : 0) + (full(noa.getBlock(x + lx, y + 1, z + lz)) ? -1 : 0)
    + (full(right) ? 1 : 0) + (full(noa.getBlock(x + rx, y + 1, z + rz)) ? 1 : 0)
  const sameLower = (id) => { const d = DOOR_OF.get(id); return !!d && d.base === door.base && d.half === 'lower' }
  const leftDoor = sameLower(left)
  const rightDoor = sameLower(right)
  if (!((!leftDoor || rightDoor) && i <= 0)) return 'right'
  if (!((!rightDoor || leftDoor) && i >= 0)) return 'left'
  if (!click) return 'left'
  // Vanilla's step and click are in Mojang axes (+x east); this world's +x
  // is west, so the x step flips sign and the x offset is mirrored in the cell.
  const [sx, , sz] = FACINGS[door.facing]
  const j = -sx
  const k = sz
  const d0 = 1 - click[0]
  const d1 = click[1]
  return (j >= 0 || !(d1 < 0.5)) && (j <= 0 || !(d1 > 0.5)) && (k >= 0 || !(d0 > 0.5)) && (k <= 0 || !(d0 < 0.5))
    ? 'left' : 'right'
}
function installPart4(noa) {
  const inner = noa.setBlock.bind(noa)
  let busy = false
  noa.setBlock = (id, x, y, z) => {
    if (busy) return inner(id, x, y, z)
    const before = noa.getBlock(x, y, z)
    const result = inner(id, x, y, z)
    busy = true
    try {
      const was = DOOR_OF.get(before)
      let now = DOOR_OF.get(noa.getBlock(x, y, z))
      if (now && now.half === 'lower' && !(was && was.base === now.base)) {
        // A fresh door: no room above means no door.
        if (noa.getBlock(x, y + 1, z) !== 0) { inner(before, x, y, z); return result }
        const hit = noa.targetedBlock && noa._pickResult?.position
        if (doorHinge(noa, now, x, y, z, hit ? [hit[0] - x, hit[2] - z] : null) === 'right') {
          inner(doorId(now.base, now.facing, 'right', now.open, 'lower'), x, y, z)
          now = DOOR_OF.get(noa.getBlock(x, y, z))
        }
      }
      if (now) {
        const dy = now.half === 'lower' ? 1 : -1
        const other = DOOR_OF.get(noa.getBlock(x, y + dy, z))
        const want = doorId(now.base, now.facing, now.hinge, now.open, now.half === 'lower' ? 'upper' : 'lower')
        if (now.half === 'lower' || (other && other.base === now.base)) inner(want, x, y + dy, z)
      } else if (was) {
        const dy = was.half === 'lower' ? 1 : -1
        const other = DOOR_OF.get(noa.getBlock(x, y + dy, z))
        if (other && other.base === was.base && other.half !== was.half) inner(0, x, y + dy, z)
      }
    } finally {
      busy = false
    }
    return result
  }
}

/* ------------------------------------------------------------------ *
 * Blocks part 6: signs in every wood, hanging signs, banners, beds, chests
 * and the rest of the rails. Ids 5119..5999 (part3Take straight on from
 * part 5; asserted below). Geometry in blockMeshes.js (the part 6 note).
 * ------------------------------------------------------------------ */
const PART6_LIMIT = 5999

/*
 * SIGN_OF: every sign id -> { wood, kind, segment | facing }. kind is
 * 'standing' | 'wall' | 'hanging' | 'wall_hanging'. signText.js and
 * signScreen.js read signs through isSignId / signNormal / isWallSign /
 * isHangingSign, which all answer from this map, so text works on every wood.
 */
export const SIGN_OF = new Map()
for (let s = 0; s < SIGN_SEGMENTS; s++) SIGN_OF.set(STANDING_SIGN(s), { wood: 'oak', kind: 'standing', segment: s })
for (const f of SIGN_FACINGS) SIGN_OF.set(WALL_SIGN.get(f), { wood: 'oak', kind: 'wall', facing: f })

/* Standing and wall signs for the eleven woods after oak, 20 ids each. */
export const SIGN_BASE = { oak: SIGN_ID }
for (const [w, W] of PLANK_WOODS.filter(([w]) => w !== 'oak')) {
  const base = part3Take(SIGN_SEGMENTS + 4)
  SIGN_BASE[w] = base
  for (let s = 0; s < SIGN_SEGMENTS; s++) {
    SIGN_OF.set(base + s, { wood: w, kind: 'standing', segment: s })
    PART3.push({
      id: base + s, key: s === 0 ? `${w}_sign` : `${w}_sign_r${s}`, name: `${W} Sign`,
      all: `${w}_planks`, shape: signShapeKey(s), hardness: T(1, false),
      ...(s === 0 ? { flatItem: true, flatFrom: 'item' } : { drops: base }),
    })
    PART3_SUPPORT.push([base + s, [0, -1, 0]])
  }
  SIGN_FACINGS.forEach((f, i) => {
    const id = base + SIGN_SEGMENTS + i
    SIGN_OF.set(id, { wood: w, kind: 'wall', facing: f })
    PART3.push({
      id, key: `${w}_wall_sign_${f}`, name: `${W} Sign`, all: `${w}_planks`,
      shape: `sign_wall_${f}`, hardness: T(1, false), drops: base,
    })
    PART3_SUPPORT.push([id, supportOf(f)])
  })
  NON_CUBE_VARIANTS.set(base, (_facing, _half, normal, heading) => {
    const wall = facingFromNormal(normal)
    if (wall) return base + SIGN_SEGMENTS + SIGN_FACINGS.indexOf(wall)
    return base + segmentFromHeading(heading)
  })
}

/*
 * HANGING SIGNS, every wood, 8 ids each here: four ceiling facings (vanilla's
 * non-attached CeilingHangingSignBlock, whose ROTATION is one of the four
 * compass segments) then four wall facings. The `attached` ceiling state,
 * sixteen rotations, takes 16 more ids per wood at the END of the id space
 * (ATTACHED_HANGING_BASE, allocated after the oriented cubes) because the
 * part 6 range has no room left and moving the ids after these would
 * renumber every saved banner, bed and chest. Textures are the stripped log,
 * as vanilla's hanging sign entity texture is drawn from it; the chain is
 * iron.
 *
 * PLACEMENT is vanilla 1.21.8, transcribed:
 *  - HangingSignItem is a StandingAndWallBlockItem with attachment UP. It
 *    walks the player's nearest looking directions, skips DOWN, takes the
 *    ceiling state on UP and the wall state on a horizontal one, and keeps
 *    the first that can be placed.
 *  - WallHangingSignBlock.getStateForPlacement: for each nearest horizontal
 *    looking direction NOT on the clicked face's axis, facing = its
 *    opposite, kept if canPlace: the block on either side (facing turned
 *    clockwise or anticlockwise) is a wall hanging sign on the same axis, or
 *    has a FULL sturdy face toward us. canSurvive is Block's default, so once
 *    placed a wall hanging sign stays when that side goes (vanilla does too).
 *  - CeilingHangingSignBlock.getStateForPlacement: attached = the block
 *    above has no full bottom face, OR the player is sneaking; a hanging sign
 *    above, without sneaking, whose own direction is on the player's axis
 *    clears it again. Attached takes the sixteenth of (yaw + 180) like a
 *    standing sign; not attached takes the player's facing, reversed.
 *    canSurvive: the block above is sturdy at its bottom CENTRE, which full
 *    cubes, fence/wall/pane posts and other hanging signs all are.
 */
const STRIPPED = (w) => (w === 'crimson' || w === 'warped' ? `stripped_${w}_stem`
  : w === 'bamboo' ? 'stripped_bamboo_block' : `stripped_${w}_log`)
export const HANGING_SIGN_BASE = {}
/** wood -> first id of its 16 attached ceiling rotations (filled near the end of this file). */
export const ATTACHED_HANGING_BASE = {}
const HANGING_WOODS = PLANK_WOODS
const axisOf = (f) => (FACINGS[f][0] ? 'x' : 'z')
/** The compass direction a hanging sign's ROTATION names, or null off the compass. */
const hangingDirection = (sg) => (sg.segment === undefined ? sg.facing
  : sg.segment % 4 === 0 ? SIGN_FACINGS.find(f => {
    const n = segmentNormal(sg.segment)
    return FACINGS[f][0] === n[0] && FACINGS[f][2] === n[2]
  }) : null)
/** Vanilla getNearestLookingDirections: the six, most-looked-along first. */
function nearestLooking(heading, pitch) {
  const cp = Math.cos(pitch ?? 0)
  const v = [Math.sin(heading ?? 0) * cp, -Math.sin(pitch ?? 0), Math.cos(heading ?? 0) * cp]
  const dirs = [['up', [0, 1, 0]], ['down', [0, -1, 0]], ...SIGN_FACINGS.map(f => [f, FACINGS[f]])]
  return dirs.map(([d, u]) => [d, u[0] * v[0] + u[1] * v[1] + u[2] * v[2]])
    .sort((a, b) => b[1] - a[1]).map(([d]) => d)
}
/** Full sturdy face for a wall hanging sign: a whole solid cube, not a post. */
const fullFace = (ctx, x, y, z) => {
  const id = ctx.get(x, y, z)
  return !CONNECT_OF.has(id) && ctx.solid(id)
}
/** WallHangingSignBlock.canPlace for a sign at ctx facing `f`. */
function wallHangingCanPlace(ctx, f) {
  const sides = axisOf(f) === 'x' ? ['north', 'south'] : ['east', 'west']
  return sides.some(side => {
    const [dx, , dz] = FACINGS[side]
    const n = ctx.get(ctx.x + dx, ctx.y, ctx.z + dz)
    const sg = SIGN_OF.get(n)
    if (sg?.kind === 'wall_hanging') return axisOf(sg.facing) === axisOf(f)
    return fullFace(ctx, ctx.x + dx, ctx.y, ctx.z + dz)
  })
}
/** CeilingHangingSignBlock.canSurvive: the block above is sturdy at its bottom centre. */
export const hangingCeilingSupported = (get, x, y, z, solidAt) => {
  const above = get(x, y + 1, z)
  return CONNECT_OF.has(above) || isHangingSign(above) || !!solidAt?.(x, y + 1, z)
}
for (const [w, W] of HANGING_WOODS) {
  const base = part3Take(8)
  HANGING_SIGN_BASE[w] = base
  for (const wall of [false, true]) {
    SIGN_FACINGS.forEach((f, i) => {
      const id = base + i + (wall ? 4 : 0)
      SIGN_OF.set(id, { wood: w, kind: wall ? 'wall_hanging' : 'hanging', facing: f })
      PART3.push({
        id, key: id === base ? `${w}_hanging_sign` : `${w}_${wall ? 'wall_' : ''}hanging_sign_${f}`,
        name: `${W} Hanging Sign`, all: STRIPPED(w), tex: { chain: 'iron_block' },
        shape: hangingSignShapeKey(f, wall), hardness: T(1, false),
        ...(id === base ? { flatItem: true, flatFrom: 'item' } : { drops: base }),
      })
      if (!wall) SUPPORT_RULES.set(id, hangingCeilingSupported)
    })
  }
  NON_CUBE_VARIANTS.set(base, (facing, _half, normal, heading, pitch, ctx) => {
    /* No world to look at (placementVariant from a spec, with no ctx): the
     * clicked face decides, a side face giving the wall kind. */
    if (!ctx) {
      const side = facingFromNormal(normal)
      if (side) {
        const alongX = FACINGS[side][0] === 0
        const fwd = [Math.sin(heading ?? 0), Math.cos(heading ?? 0)]
        const looking = alongX ? (fwd[0] > 0 ? 'west' : 'east') : (fwd[1] > 0 ? 'south' : 'north')
        return base + 4 + SIGN_FACINGS.indexOf(OPPOSITE_FACING[looking])
      }
      return base + SIGN_FACINGS.indexOf(OPPOSITE_FACING[facing])
    }
    const clickedAxis = normal && normal[1] === 0 ? (normal[0] ? 'x' : 'z') : 'y'
    const wallState = () => {
      for (const d of nearestLooking(heading, pitch)) {
        if (d === 'up' || d === 'down' || axisOf(d) === clickedAxis) continue
        const f = OPPOSITE_FACING[d]
        if (wallHangingCanPlace(ctx, f)) return base + 4 + SIGN_FACINGS.indexOf(f)
      }
      return null
    }
    const ceilingState = () => {
      const dir = facing   // Direction.fromYRot(yaw): where the player looks
      let attached = ctx.sneaking
      {
        const above = ctx.get(ctx.x, ctx.y + 1, ctx.z)
        if (!ctx.solid(above) || CONNECT_OF.has(above)) attached = true
        const sg = SIGN_OF.get(above)
        if (sg && /hanging$/.test(sg.kind) && !ctx.sneaking) {
          const d = hangingDirection(sg)
          if (d && axisOf(d) === axisOf(dir)) attached = false
        }
      }
      return attached ? ATTACHED_HANGING_BASE[w] + segmentFromHeading(heading ?? 0)
        : base + SIGN_FACINGS.indexOf(OPPOSITE_FACING[dir])
    }
    let wallTried = false, wall = null
    for (const d of nearestLooking(heading, pitch)) {
      if (d === 'down') continue
      if (d === 'up') {
        const id = ceilingState()
        if (hangingCeilingSupported(ctx.get, ctx.x, ctx.y, ctx.z, ctx.solidAt)) return id
        continue
      }
      if (!wallTried) { wallTried = true; wall = wallState() }
      if (wall !== null) return wall
    }
    // Nothing can hold it. The ceiling state goes in and installAttachment's
    // sweep pops it straight back off as an item, the torch's arrangement.
    return ceilingState()
  })
}

/*
 * BANNERS: 16 colours x (16 standing rotations + 4 wall facings). The flag
 * is the colour's wool (vanilla tints entity/banner_base by the dye colour;
 * wool is the same dye colour on a block texture), pole and bar oak planks.
 * Placement is the sign's (BannerItem is a StandingAndWallBlockItem).
 */
export const BANNER_BASE = {}
export const BANNER_OF = new Map()
DYES.forEach(([c, C]) => {
  const base = part3Take(SIGN_SEGMENTS + 4)
  BANNER_BASE[c] = base
  for (let s = 0; s < SIGN_SEGMENTS; s++) {
    BANNER_OF.set(base + s, { colour: c, segment: s })
    PART3.push({
      id: base + s, key: s === 0 ? `${c}_banner` : `${c}_banner_r${s}`, name: `${C} Banner`,
      all: `${c}_wool`, tex: { pole: 'oak_planks' }, shape: bannerShapeKey(s), hardness: T(1, false),
      ...(s === 0 ? {} : { drops: base }),
    })
    PART3_SUPPORT.push([base + s, [0, -1, 0]])
  }
  SIGN_FACINGS.forEach((f, i) => {
    const id = base + SIGN_SEGMENTS + i
    BANNER_OF.set(id, { colour: c, facing: f })
    PART3.push({
      id, key: `${c}_wall_banner_${f}`, name: `${C} Banner`, all: `${c}_wool`, tex: { pole: 'oak_planks' },
      shape: wallBannerShapeKey(f), hardness: T(1, false), drops: base,
    })
    PART3_SUPPORT.push([id, supportOf(f)])
  })
  NON_CUBE_VARIANTS.set(base, (_facing, _half, normal, heading) => {
    const wall = facingFromNormal(normal)
    if (wall) return base + SIGN_SEGMENTS + SIGN_FACINGS.indexOf(wall)
    return base + segmentFromHeading(heading)
  })
})

/*
 * BEDS: 16 colours x 4 facings x foot/head. The foot goes where you click
 * and the head one block further in the direction you face
 * (BedItem / BedBlock.getStateForPlacement); refused if that cell is taken.
 * Breaking either half takes the other (BedBlock.playerWillDestroy), and
 * only the half you broke drops, so a bed always gives back one bed.
 * Sleeping is not modelled.
 */
export const BED_OF = new Map()
export const BED_BASE = {}
DYES.forEach(([c, C]) => {
  const base = part3Take(8)
  BED_BASE[c] = base
  SIGN_FACINGS.forEach((f, i) => {
    BED_PARTS.forEach((part, j) => {
      const id = base + i * 2 + j
      BED_OF.set(id, { base, colour: c, facing: f, part })
      PART3.push({
        id, key: id === base ? `${c}_bed` : `${c}_bed_${f}_${part}`, name: `${C} Bed`,
        all: `${c}_wool`, tex: { legs: 'oak_planks', pillow: 'white_wool' },
        shape: bedShapeKey(f, part), hardness: T(0.2, false),
        ...(id === base ? {} : { drops: base }),
      })
    })
  })
  NON_CUBE_VARIANTS.set(base, (facing) => base + SIGN_FACINGS.indexOf(facing) * 2)
})
export const bedId = (base, facing, part) => base + SIGN_FACINGS.indexOf(facing) * 2 + BED_PARTS.indexOf(part)

/*
 * CHESTS: 4 facings x single/pos/neg x 4 lid stages. The front faces the
 * player (ChestBlock.getStateForPlacement: facing = player direction
 * opposite). Placed beside a single chest with the same facing, square to
 * it, the two join into a double chest (ChestBlock's candidate-partner
 * rule); breaking one half leaves the other single. Right-click opens the
 * lid (block.chest.open) and right-click again closes it (block.chest.close);
 * there is no chest inventory in this world, so the open state is the
 * toggle a container screen would hold. The body is oak planks with an iron
 * latch, the nearest block textures to entity/chest/normal.png.
 */
const CHEST_STAGES = CHEST_LID_DEGREES.length
export const CHEST_ID = part3Take(SIGN_FACINGS.length * CHEST_KINDS.length * CHEST_STAGES)
export const CHEST_OF = new Map()
export const chestId = (facing, kind, stage = 0) =>
  CHEST_ID + (SIGN_FACINGS.indexOf(facing) * CHEST_KINDS.length + CHEST_KINDS.indexOf(kind)) * CHEST_STAGES + stage
SIGN_FACINGS.forEach((f) => CHEST_KINDS.forEach((kind) => {
  for (let stage = 0; stage < CHEST_STAGES; stage++) {
    const id = chestId(f, kind, stage)
    CHEST_OF.set(id, { facing: f, kind, stage })
    PART3.push({
      id, key: id === CHEST_ID ? 'chest' : `chest_${f}_${kind}_${stage}`, name: 'Chest',
      all: 'oak_planks', tex: { lock: 'iron_block' }, shape: chestShapeKey(f, kind, stage),
      hardness: T(2.5, false), ...(id === CHEST_ID ? {} : { drops: CHEST_ID }),
    })
  }
}))
NON_CUBE_VARIANTS.set(CHEST_ID, (facing) => chestId(OPPOSITE_FACING[facing], 'single', 0))
/** The south frame's +x, turned to a facing: the side a 'pos' half's partner is on. */
const CHEST_SIDE = { south: [1, 0, 0], north: [-1, 0, 0], west: [0, 0, -1], east: [0, 0, 1] }

/*
 * RAILS: the eight shapes a plain rail adds (four slopes, four curves) and
 * the powered, detector and activator rails (six shapes each: no curves,
 * as in vanilla). Powered/detector/activator are the unpowered textures;
 * there is no redstone. Shape on placement and on a neighbour change is
 * BaseRailBlock's connection rule, simplified to: join the rails beside
 * you (one up makes a slope), curving only for a plain rail, and leave a
 * rail alone if both ends of its current shape are already joined.
 */
const RAIL_TYPES = [['rail', 'Rail'], ['powered_rail', 'Powered Rail'],
  ['detector_rail', 'Detector Rail'], ['activator_rail', 'Activator Rail']]
export const RAIL_OF = new Map()
export const RAIL_BASE = { rail: RAIL_ID }
RAIL_OF.set(RAIL_ID, { type: 'rail', shape: 'north_south' })
RAIL_OF.set(RAIL_ID + 1, { type: 'rail', shape: 'east_west' })
const RAIL_ID_OF = new Map([['rail:north_south', RAIL_ID], ['rail:east_west', RAIL_ID + 1]])
for (const [type, label] of RAIL_TYPES) {
  const shapes = type === 'rail' ? RAIL_SHAPES.slice(2) : RAIL_SHAPES.slice(0, 6)
  const base = part3Take(shapes.length)
  if (type !== 'rail') RAIL_BASE[type] = base
  shapes.forEach((shape, i) => {
    const id = base + i
    const canonical = type !== 'rail' && i === 0
    RAIL_OF.set(id, { type, shape })
    RAIL_ID_OF.set(`${type}:${shape}`, id)
    PART3.push({
      id, key: canonical ? type : `${type}_${shape}`, name: label, all: type, alpha: true, cutout: true,
      shape: `rail_${shape}`, hardness: T(0.7, false),
      ...(canonical ? { flatItem: true } : { drops: RAIL_BASE[type] }),
    })
    PART3_SUPPORT.push([id, [0, -1, 0]])
  })
  if (type !== 'rail') {
    NON_CUBE_VARIANTS.set(base, (facing) => railId(type, facing === 'north' || facing === 'south' ? 'north_south' : 'east_west'))
  }
}
export const railId = (type, shape) => RAIL_ID_OF.get(`${type}:${shape}`) ?? null
const RAIL_ENDS = {
  north_south: ['north', 'south'], east_west: ['east', 'west'],
  ascending_north: ['north', 'south'], ascending_south: ['south', 'north'],
  ascending_east: ['east', 'west'], ascending_west: ['west', 'east'],
  south_east: ['south', 'east'], south_west: ['south', 'west'],
  north_west: ['north', 'west'], north_east: ['north', 'east'],
}
/*
 * THE CONNECTION RULE, vanilla's RailState transcribed.
 *
 * A rail's CONNECTIONS are the two ends of its shape (an ascending end is one
 * block up) that actually have a rail there -- getRail looks at the cell, the
 * one above and the one below -- which is removeSoftConnections. A neighbour
 * can be joined only if it already points at you or has fewer than two
 * connections (canConnectTo), which is what stops a finished track bending
 * toward every rail laid beside it.
 *
 * place() shapes a rail as it goes down; connectTo() then bends each joinable
 * neighbour toward it. Nothing reshapes when a rail is removed, and a rail is
 * never reshaped by a neighbour that cannot join it -- both vanilla. Powered
 * rails take the unpowered branch, as there is no redstone here.
 */
const RAIL_CONNS = {
  north_south: [['north', 0], ['south', 0]], east_west: [['east', 0], ['west', 0]],
  ascending_north: [['north', 1], ['south', 0]], ascending_south: [['south', 1], ['north', 0]],
  ascending_east: [['east', 1], ['west', 0]], ascending_west: [['west', 1], ['east', 0]],
  south_east: [['south', 0], ['east', 0]], south_west: [['south', 0], ['west', 0]],
  north_west: [['north', 0], ['west', 0]], north_east: [['north', 0], ['east', 0]],
}
const isRailAt = (get, x, y, z) => RAIL_OF.has(get(x, y, z))
/** getRail: the rail at this cell, else one above, else one below, as [x, y, z]. */
function railNear(get, x, y, z) {
  for (const dy of [0, 1, -1]) if (isRailAt(get, x, y + dy, z)) return [x, y + dy, z]
  return null
}
/** A rail's live connections: [dir, [x, y, z] of the rail at that end]. */
function railConnections(get, x, y, z) {
  const r = RAIL_OF.get(get(x, y, z))
  if (!r) return []
  const out = []
  for (const [dir, dy] of RAIL_CONNS[r.shape]) {
    const [dx, , dz] = FACINGS[dir]
    const at = railNear(get, x + dx, y + dy, z + dz)
    if (at) out.push([dir, at])
  }
  return out
}
/** canConnectTo: the rail at nb already points at (x, z), or has a free end. */
function railCanJoin(get, nb, x, z) {
  const conns = railConnections(get, ...nb)
  return conns.length !== 2 || conns.some(([dir]) => {
    const [dx, , dz] = FACINGS[dir]
    return nb[0] + dx === x && nb[2] + dz === z
  })
}
/** The shape a set of joined directions asks for, then the slope check (both RailState.place and connectTo). */
function railShapeFor(get, x, y, z, type, n, s, w, e, place) {
  let shape = null
  if (place) {
    if ((n || s) && !w && !e) shape = 'north_south'
    if ((w || e) && !n && !s) shape = 'east_west'
  } else {
    if (n || s) shape = 'north_south'
    if (w || e) shape = 'east_west'
  }
  const curves = type === 'rail'
  if (curves) {
    if (s && e && !n && !w) shape = 'south_east'
    if (s && w && !n && !e) shape = 'south_west'
    if (n && w && !s && !e) shape = 'north_west'
    if (n && e && !s && !w) shape = 'north_east'
  }
  if (place && shape === null) {
    // Three or four joinable neighbours: vanilla's fallback order, unpowered branch.
    if (n || s) shape = 'north_south'
    if (w || e) shape = 'east_west'
    if (curves) {
      if (n && w) shape = 'north_west'
      if (e && n) shape = 'north_east'
      if (w && s) shape = 'south_west'
      if (s && e) shape = 'south_east'
    }
  }
  const up = (dir) => { const [dx, , dz] = FACINGS[dir]; return isRailAt(get, x + dx, y + 1, z + dz) }
  if (shape === 'north_south') {
    if (up('north')) shape = 'ascending_north'
    if (up('south')) shape = 'ascending_south'
  }
  if (shape === 'east_west') {
    if (up('east')) shape = 'ascending_east'
    if (up('west')) shape = 'ascending_west'
  }
  return shape
}
/** RailState.place: the shape a rail takes as it is laid. */
export function railShapeAt(get, x, y, z) {
  const r = RAIL_OF.get(get(x, y, z))
  if (!r) return null
  const join = (dir) => {
    const [dx, , dz] = FACINGS[dir]
    const nb = railNear(get, x + dx, y, z + dz)
    return !!nb && railCanJoin(get, nb, x, z)
  }
  return railShapeFor(get, x, y, z, r.type, join('north'), join('south'), join('west'), join('east'), true) ?? r.shape
}
/** RailState.connectTo: the shape the rail at nb takes once joined to (x, z). */
function railShapeJoined(get, nb, x, z) {
  const r = RAIL_OF.get(get(...nb))
  const dirs = new Set(railConnections(get, ...nb).map(([d]) => d))
  for (const d of SIGN_FACINGS) {
    const [dx, , dz] = FACINGS[d]
    if (nb[0] + dx === x && nb[2] + dz === z) dirs.add(d)
  }
  return railShapeFor(get, ...nb, r.type, dirs.has('north'), dirs.has('south'), dirs.has('west'), dirs.has('east'), false) ?? r.shape
}

/* ---- part 6 behaviour: beds, chests, rails ---- */
let part6Sounds = null
/** main.js hands the sound player over once sounds.js is up. */
export const setPart6Sounds = (s) => { part6Sounds = s }
const chestAnim = new Map() // "x,y,z" -> +1 opening / -1 closing

/**
 * The chest at pos and its double-chest partner, ordered as the screen shows
 * them: the 'pos' half (vanilla's RIGHT, the combiner's FIRST) on top.
 * Returns null when pos is not a chest.
 */
export function chestCells(noa, pos) {
  const c = CHEST_OF.get(noa.getBlock(...pos))
  if (!c) return null
  if (c.kind === 'single') return [pos]
  const s = CHEST_SIDE[c.facing].map(v => (c.kind === 'pos' ? v : -v))
  const other = [pos[0] + s[0], pos[1], pos[2] + s[2]]
  const o = CHEST_OF.get(noa.getBlock(...other))
  if (!o || o.facing !== c.facing || o.kind === 'single') return [pos]
  return c.kind === 'pos' ? [pos, other] : [other, pos]
}

/** Swing the lid(s) of these chest cells open or shut, with vanilla's sounds. */
export function setChestLid(noa, cells, open) {
  for (const p of cells) if (CHEST_OF.has(noa.getBlock(...p))) chestAnim.set(p.join(','), open ? 1 : -1)
  const at = cells[0]
  if (at) part6Sounds?.play(open ? 'chestOpen' : 'chestClose', null, [at[0] + 0.5, at[1] + 0.5, at[2] + 0.5])
}

/** Whether an id is any chest state (for the contents' drop hook). */
export const isChestId = (id) => CHEST_OF.has(id)

/*
 * Right-click on a chest: a lid toggle on its own, kept for callers without
 * a chest screen. main.js now opens the 27/54-slot screen instead, which
 * opens the lid and shuts it again when the screen closes.
 */
export function useChest(noa, id, pos) {
  if (!CHEST_OF.has(id)) return false
  const k = pos.join(',')
  const c = CHEST_OF.get(id)
  const opening = chestAnim.has(k) ? chestAnim.get(k) === -1 : c.stage === 0
  setChestLid(noa, chestCells(noa, pos) ?? [pos], opening)
  return true
}

function installPart6(noa) {
  const inner = noa.setBlock.bind(noa)
  const get = (x, y, z) => noa.getBlock(x, y, z)
  let busy = false
  const shapeRail = (x, y, z, shape) => {
    const r = RAIL_OF.get(get(x, y, z))
    const want = r && railId(r.type, shape)
    if (want != null && want !== get(x, y, z)) inner(want, x, y, z)
  }
  noa.setBlock = (id, x, y, z) => {
    if (busy) return inner(id, x, y, z)
    const before = get(x, y, z)
    const result = inner(id, x, y, z)
    busy = true
    try {
      const now = get(x, y, z)
      // Beds: place the head with the foot; take the other half away.
      const bed = BED_OF.get(now), was = BED_OF.get(before)
      if (bed && bed.part === 'foot' && !(was && was.base === bed.base)) {
        const [dx, , dz] = FACINGS[bed.facing]
        if (get(x + dx, y, z + dz) !== 0) inner(before, x, y, z)
        else inner(bedId(bed.base, bed.facing, 'head'), x + dx, y, z + dz)
      } else if (was && !bed) {
        const d = FACINGS[was.facing].map(v => (was.part === 'foot' ? v : -v))
        const o = BED_OF.get(get(x + d[0], y, z + d[2]))
        if (o && o.base === was.base && o.part !== was.part) inner(0, x + d[0], y, z + d[2])
      }
      // Chests: join a fresh single to a single neighbour; split on removal.
      const ch = CHEST_OF.get(now), wasCh = CHEST_OF.get(before)
      if (ch && !wasCh && ch.kind === 'single') {
        const side = CHEST_SIDE[ch.facing]
        for (const [sgn, mine, theirs] of [[1, 'pos', 'neg'], [-1, 'neg', 'pos']]) {
          const p = [x + sgn * side[0], y, z + sgn * side[2]]
          const o = CHEST_OF.get(get(...p))
          if (o && o.kind === 'single' && o.facing === ch.facing) {
            inner(chestId(ch.facing, mine, 0), x, y, z)
            inner(chestId(o.facing, theirs, o.stage), ...p)
            break
          }
        }
      } else if (wasCh && !ch) {
        chestAnim.delete(`${x},${y},${z}`)
        if (wasCh.kind !== 'single') {
          const s = CHEST_SIDE[wasCh.facing].map(v => (wasCh.kind === 'pos' ? v : -v))
          const p = [x + s[0], y, z + s[2]]
          const o = CHEST_OF.get(get(...p))
          if (o && o.kind !== 'single' && o.facing === wasCh.facing) inner(chestId(o.facing, 'single', o.stage), ...p)
        }
      }
      // Rails: a rail laid takes RailState.place's shape, then every neighbour
      // that can join it bends toward it (connectTo). Removal reshapes nothing.
      if (RAIL_OF.has(now) && RAIL_OF.get(now)?.type !== RAIL_OF.get(before)?.type) {
        shapeRail(x, y, z, railShapeAt(get, x, y, z))
        for (const [, nb] of railConnections(get, x, y, z)) {
          if (railCanJoin(get, nb, x, z)) shapeRail(...nb, railShapeJoined(get, nb, x, z))
        }
      }
    } finally {
      busy = false
    }
    return result
  }
  // The lid: ChestLidController moves openness 0.1 a tick, so 0 -> 1 in 10 ticks.
  let acc = 0
  noa.on('tick', (dt = 1000 / 30) => {
    if (chestAnim.size === 0) { acc = 0; return }
    acc += dt
    const step = 500 / (CHEST_STAGES - 1)
    while (acc >= step) {
      acc -= step
      for (const [k, dir] of chestAnim) {
        const [x, y, z] = k.split(',').map(Number)
        const c = CHEST_OF.get(get(x, y, z))
        if (!c) { chestAnim.delete(k); continue }
        const stage = c.stage + dir
        if (stage < 0 || stage >= CHEST_STAGES) { chestAnim.delete(k); continue }
        inner(chestId(c.facing, c.kind, stage), x, y, z)
        if (stage === 0 || stage === CHEST_STAGES - 1) chestAnim.delete(k)
      }
    }
  })
}

/** The variant a canonical places as, for specs (installPlacementOrientation's lookup). */
export const placementVariant = (base, facing, normal = null, heading = 0, pitch = 0, ctx = null) =>
  NON_CUBE_VARIANTS.get(base)?.(facing, 'bottom', normal, heading, pitch, ctx) ?? base

// The part 3 loop that copies PART3_SUPPORT ran above this section; part 6's rows too.
for (const [id, off] of PART3_SUPPORT) BLOCK_SUPPORT.set(id, off)
if (part3Next - 1 > PART6_LIMIT) throw new Error(`blocks part 6 ran past ${PART6_LIMIT}: ${part3Next - 1}`)

/*
 * The `attached` ceiling hanging signs (see HANGING SIGNS above), sixteen
 * rotations per wood, straight on from the oriented cubes so no existing id
 * moves. Drop and pick the wood's hanging sign.
 */
const LATE_BLOCKS = []
{
  let next = FACING_FIRST_ID + FACING_CUBES.length
  for (const [w, W] of HANGING_WOODS) {
    ATTACHED_HANGING_BASE[w] = next
    for (let s = 0; s < SIGN_SEGMENTS; s++) {
      const id = next++
      SIGN_OF.set(id, { wood: w, kind: 'hanging', attached: true, segment: s })
      LATE_BLOCKS.push({
        id, key: `${w}_hanging_sign_r${s}`, name: `${W} Hanging Sign`, all: STRIPPED(w),
        tex: { chain: 'iron_block' }, shape: attachedHangingSignShapeKey(s), hardness: T(1, false),
        drops: HANGING_SIGN_BASE[w],
      })
      SUPPORT_RULES.set(id, hangingCeilingSupported)
    }
  }
}

export const BLOCK_TYPES = normaliseHardness(
  [...CUBES, ...NON_CUBE, ...FLUIDS, ...BARRIER, ...FLUID_FLOW_BLOCKS, ...TORCHES,
    ...SIGNS,
    ...PAINTING_BLOCKS, ...BAMBOO, ...PLANTS, ...CONNECTED, ...CARPETS,
    ...NON_CUBE_2, ...CONNECTED_FAMILIES_2.flatMap(connectedSet), ...WALLS, ...PART3,
    ...FACING_CUBES, ...LATE_BLOCKS])

/*
 * Full cubes a fence or pane will NOT join, from vanilla's
 * `Block.isExceptionForConnection`: leaves, barrier, pumpkins, melon.
 */
export const CONNECT_EXCLUDE = new Set(BLOCK_TYPES
  .filter(b => /_leaves$|^(barrier|pumpkin|carved_pumpkin|jack_o_lantern|melon)$/.test(b.baseKey ?? b.key))
  .map(b => b.id))

// Ids must be contiguous from 1. noa fills any gap with a silently-registered
// filler block that has no material, which renders as untextured white and is
// a nightmare to trace back to a typo'd id three hundred rows up.
{
  let want = 1
  for (const def of BLOCK_TYPES) {
    while (RESERVED_IDS.has(want)) want++
    // The oriented cubes start at FACING_FIRST_ID; the ids below it are free.
    if (def.id === FACING_FIRST_ID && want < FACING_FIRST_ID) want = FACING_FIRST_ID
    if (def.id !== want) throw new Error(`block id gap at "${def.key}": expected ${want}, got ${def.id}`)
    want++
  }
}

// id -> definition, for the O(1) lookups mining and the inventory do per frame.
export const BLOCK_BY_ID = new Map(BLOCK_TYPES.map(b => [b.id, b]))

/** Ids with `climbable: true` (the four ladder facings). physics.js owns what climbing does. */
export const CLIMBABLE = new Set(BLOCK_TYPES.filter(b => b.climbable).map(b => b.id))

/*
 * id -> the two numbers that change how a block is to WALK ON, for the blocks
 * where either is not the default. physics.js reads this every tick.
 *
 * ONLY THE EXCEPTIONS ARE IN IT, and that is deliberate rather than an
 * optimisation: a miss means "ordinary ground", which is the branch physics.js
 * must be able to take without touching a single calibrated constant. A map
 * containing all 638 blocks with 0.6/1.0 in most of them would still work, but
 * it would hide the fact that this is a rule with four exceptions.
 */
export const SURFACE_PHYSICS = new Map(
  BLOCK_TYPES
    .filter(b => b.friction !== undefined || b.speedFactor !== undefined)
    .map(b => [b.id, { friction: b.friction ?? 0.6, speedFactor: b.speedFactor ?? 1 }]))

/**
 * The six face materials for a block, in noa's order.
 *
 * noa reads a 3-element array as [top, bottom, sides] and a 6-element one as
 * per-face. Slot 4 is +z, which is SOUTH here (the old note said -z, and the
 * single `front` field therefore drew every furnace facing south while its
 * id claimed vanilla's default, north). Oriented cubes now carry `faces`
 * (FACING AND AXIS CUBES above); `front` remains only as the field the
 * models read.
 */
export function faceMaterials(def) {
  // noa's slots are [+x, -x, +y, -y, +z, -z], and this world's +x is west.
  const f = def.faces
  if (f) return [f.west, f.east, f.up, f.down, f.south, f.north]
  if (def.all) return [def.all, def.all, def.all, def.all, def.all, def.all]
  const { top, bottom, side, front } = def
  if (!front) return [side, side, top, bottom, side, side]
  return [side, side, top, bottom, front, side]
}

/**
 * Every texture a block draws: its six cube faces plus any extra model slots
 * (`def.tex`, e.g. a pane's `edge`), for the texture build's material list.
 */
export function textureNames(def) {
  const out = faceMaterials(def).filter(Boolean)
  for (const n of Object.values(def.tex ?? {})) out.push(n)
  return out
}

/**
 * Resolve a non-cube shape's texture slots against a block definition: the
 * distinct texture names in column order, and slot -> column for the mesher.
 * A slot is looked up in `def.tex`, then as a plain field (`top`, `side`),
 * then falls back to `def.all`, then to `def.side`.
 */
export function shapeTextures(def, boxes) {
  const names = []
  const index = {}
  for (const slot of shapeSlots(boxes)) {
    const name = def.tex?.[slot] ?? def[slot] ?? def.all ?? def.side
    let i = names.indexOf(name)
    if (i < 0) { i = names.length; names.push(name) }
    index[slot] = i
  }
  return { names, columns: names.length > 1 ? { index, count: names.length } : null }
}

/** The texture names to draw on an inventory icon's three visible faces. */
export function iconFaces(def) {
  return { top: def.all || def.top, side: def.all || def.side }
}

/* ------------------------------------------------------------------ *
 * Materials and the texture atlas.
 *
 * noa can either give every material its own Babylon material and its own
 * PNG, or it can take one vertical strip PNG and an `atlasIndex` per
 * material, upload it once as a sampler2DArray, and draw every block in the
 * chunk with a single material. At 18 materials the difference didn't
 * matter. At ~450 it decides whether this works at all: the per-material
 * path is 450 HTTP requests, 450 Babylon materials, and one sub-mesh per
 * material per chunk.
 *
 * The atlas is paged because WebGL2 only guarantees
 * GL_MAX_ARRAY_TEXTURE_LAYERS >= 256. Real desktop GPUs report 2048, but
 * "works on my machine" is exactly the failure this project can't debug
 * remotely, so pages are capped well under the floor. The cost of a page is
 * one extra sub-mesh per chunk that contains blocks from it, which is
 * nothing next to the risk.
 * ------------------------------------------------------------------ */

const ATLAS_PAGE_SIZE = 128

/*
 * TRANSLUCENT ART -- the materials whose alpha is something OTHER than 0 or
 * 255 somewhere in the sprite, so the only honest way to draw them is to
 * blend.
 *
 * WHY A HAND-WRITTEN LIST and not a measurement. The page a material lands on
 * is a number baked into every chunk's vertex buffer, and blocks.js runs in
 * the browser where it cannot open a PNG. So the classification has to be a
 * DECLARATION, and scripts/build-textures.mjs checks the declaration against
 * the pixels it just decoded (see assertAlphaClasses there) rather than the
 * other way round.
 *
 * Measured off the vanilla 1.21.8 sprites: ice is a flat a=190, slime a=180,
 * water a=180 (baked by the recipe above), tinted glass 110/200, and every
 * stained glass pane mixes 102, 155 and 163. Everything else that needs alpha
 * at all -- all nine leaves, plain glass, the copper grate, the torch -- is
 * 0 or 255 and nothing in between, which is a CUTOUT.
 *
 * `ice` and not `packed_ice`/`blue_ice`: those two are opaque blocks that
 * merely look cold.
 */
const TRANSLUCENT = new Set([
  'water_still', 'ice', 'slime_block', 'tinted_glass',
  ...['white', 'orange', 'magenta', 'light_blue', 'yellow', 'lime', 'pink',
    'gray', 'light_gray', 'cyan', 'purple', 'blue', 'brown', 'green', 'red',
    'black'].map(c => `${c}_stained_glass`),
])

/*
 * Three classes of page, not two, and the third one is the bug fix.
 *
 * Alpha materials were already segregated from opaque ones: noa turns alpha
 * on for a whole atlas texture if ANY material in it needs it, and putting
 * opaque terrain into the transparent render pass costs sorting artifacts for
 * no reason.
 *
 * The split that was MISSING is inside the alpha half. A material is one
 * material per PAGE, so `useAlphaFromDiffuseTexture` -- set for water, whose
 * alpha is 180 -- was set for the leaves as well, and Babylon reads that flag
 * as "this whole page blends":
 *
 *   - `Material._shouldTurnAlphaTestOn` is `!needAlphaBlending && needAlphaTesting`
 *     (materials/material.js), so turning blending on turned the ALPHATEST
 *     define OFF. The leaves stopped being a cutout.
 *   - `ThinEngine.setAlphaMode` does `depthCullingState.depthMask = mode === 0`
 *     (Engines/Extensions/engine.alpha.js), so a blended mesh does not write
 *     depth. Leaves stopped occluding anything -- each other's far faces, the
 *     far side of a canopy, a nametag behind a tree.
 *
 * Reported from play as "texture for cherry blossom leaves is incorrect I can
 * see through it". Cherry is where it shows because cherry is the DENSEST
 * leaf in the set -- 216 of 256 texels opaque, against oak's 172 and birch's
 * 144 -- so a cherry canopy is the one the eye expects to be a solid mass.
 * Every leaf had the fault; only cherry made it obvious.
 *
 * Vanilla agrees with the split rather than with the old page. 1.21.8's
 * `RenderPipelines.CUTOUT_MIPPED` (what `RenderType.cutoutMipped()`, the leaf
 * layer, is built from) is `builder(TERRAIN_SNIPPET).withShaderDefine(
 * "ALPHA_CUTOUT", 0.5f)` -- no `withBlend`, no `withCull(false)`, no
 * `withDepthWrite(false)`, and `RenderPipeline.Builder` defaults cull to
 * `orElse(true)`. `RenderPipelines.TRANSLUCENT`, which is where water and
 * stained glass go, is the same snippet plus `withBlend(TRANSLUCENT)`.
 */
const opaqueNames = [], cutoutNames = [], blendNames = []
{
  const seen = new Set()
  const needsAlpha = new Set()
  for (const def of BLOCK_TYPES) {
    if (def.invisible || !def.alpha) continue
    for (const m of textureNames(def)) needsAlpha.add(m)
  }
  for (const def of BLOCK_TYPES) {
    // An invisible block has no texture names at all, and faceMaterials would
    // hand back six `undefined`s -- which would land in the atlas as a page
    // slot named "undefined" and send the build off looking for the file.
    if (def.invisible) continue
    for (const m of textureNames(def)) {
      if (seen.has(m)) continue
      seen.add(m)
      const bucket = !needsAlpha.has(m) ? opaqueNames
        : TRANSLUCENT.has(m.replace(/__o[a-d]{2}$/, '')) ? blendNames : cutoutNames
      bucket.push(m)
    }
  }
}

const page = (names, kind, out) => {
  for (let i = 0; i < names.length; i += ATLAS_PAGE_SIZE) {
    out.push({ file: `atlas${out.length}.png`, names: names.slice(i, i + ATLAS_PAGE_SIZE), ...kind })
  }
  return out
}

/**
 * `hasAlpha` means "the artwork has an alpha channel", which is what noa
 * forwards to `diffuseTexture.hasAlpha` and is what buys the cutout. `blend`
 * is the narrower claim that the alpha is fractional and has to go through
 * the transparent pass.
 *
 * @type {{ file: string, names: string[], hasAlpha: boolean, blend: boolean }[]}
 */
export const ATLAS_PAGES =
  page(blendNames, { hasAlpha: true, blend: true },
    page(cutoutNames, { hasAlpha: true, blend: false },
      page(opaqueNames, { hasAlpha: false, blend: false }, [])))

/** Every texture name the build has to produce, in atlas order. */
export const MATERIALS = ATLAS_PAGES.flatMap(p => p.names)

/*
 * Materials that are more than "copy the source PNG".
 *
 * Kept as a map keyed by material rather than a flag on the block, because
 * tinting is a property of one face: a grass block's top is greyscale and
 * needs the biome colour, its side is not, and its bottom is shared with
 * plain dirt, which must not be tinted at all.
 */
export const MATERIAL_RECIPES = {
  grass_block_top: { tint: GRASS },
  // Minecraft draws the green fringe as a separate tinted overlay composited
  // over the dirt side. Flattening it here means the block face can stay
  // opaque, which keeps grass out of the alpha atlas.
  grass_block_side: { overlay: 'grass_block_side_overlay', overlayTint: GRASS },
}

/*
 * The two bamboo textures this build COMPOSES rather than reads, which is a
 * third kind of recipe after tint and overlay: `base` names the art to start
 * from and `stripe` a column range to stamp in from a second material. See
 * the bamboo section above for why one mesh needing two textures turns into
 * one texture holding both, and why the columns it stamps over are the ones
 * the cane hides anyway.
 *
 * Road not taken: `overlay`, which is already here and does compositing. It
 * cannot do this -- it alpha-composites the whole overlay over the whole
 * base, and `bamboo_stalk.png` has no transparent pixel in it, so the cane
 * would cover the fronds entirely.
 */
for (const leaves of ['small', 'large']) {
  MATERIAL_RECIPES[`bamboo_stalk_${leaves}_leaves`] = {
    base: `bamboo_${leaves}_leaves`,
    stripe: { from: 'bamboo_stalk', x0: 6, x1: 10 },
  }
}
for (const def of BLOCK_TYPES) {
  if (def.tint) MATERIAL_RECIPES[def.all] = { tint: def.tint }
  // Merged rather than assigned: water wants both a biome tint and a fixed
  // alpha, and writing a fresh object here would silently drop the tint the
  // line above just set.
  if (def.alphaLevel) (MATERIAL_RECIPES[def.all] ??= {}).alpha = def.alphaLevel
}

/*
 * BIRCH LEAVES ARE GREEN. Pixel Perfection CE draws them pre-coloured in
 * autumn orange, which the build's greyscale test (rightly) refuses to tint
 * twice -- so every birch wood in the landscape came out orange. `regrey`
 * tells scripts/build-textures.mjs to take such a source back to its
 * luminance first and then tint it with vanilla's birch colour. A vanilla
 * source is already greyscale and is untouched by the flag.
 */
MATERIAL_RECIPES.birch_leaves.regrey = true

/* Turned copies for oriented cube faces (cubeFacing.js): `orient` is the
 * pixel remap scripts/build-textures.mjs applies to `base`. */
for (const [name, r] of ORIENTED_TEXTURES) MATERIAL_RECIPES[name] = { base: r.base, orient: r.orient }

/*
 * The water surface, seen from underneath.
 *
 * noa's greedy mesher draws the top face of a water block once, single-sided,
 * facing up. Swim under it and there is nothing over your head -- which is the
 * other half of "go six blocks under the ocean, look up, and see clouds".
 *
 * The fix is one flag, and the interesting part is where it can be set.
 *
 * WHERE. There is no water material to reach at registration time. noa builds
 * terrain materials LAZILY, one per texture URL, the first time a chunk
 * containing that page is meshed -- and it calls `mat.freeze()` immediately
 * after building each one. So this hooks Babylon's "a material joined the
 * scene" observable and flips the flag as each one appears, which is before
 * the freeze because `makeStandardMaterial` adds to the scene in its
 * constructor.
 *
 * (`freeze()` would not actually have stopped this -- backface culling is
 * engine STATE applied in `_preBind` every draw, not a shader define. But it
 * costs nothing to be on the right side of the freeze, and the next flag
 * someone reaches for here might not be so forgiving.)
 *
 * WHAT IT COSTS, and this is the part that was wrong for a week. Materials are
 * one per atlas PAGE, not one per block, so when water, glass and every leaf
 * shared one alpha page these two flags were a decision about all of them --
 * and the note that used to stand here claimed the alpha cutoff still ran and
 * that double-sided leaves were "what vanilla's fancy leaves look like". Both
 * halves were false; see the atlas page comment above for the two lines of
 * Babylon and the two lines of Mojang that say so.
 *
 * TAKEN -- the option that note REJECTED: a page of its own for the art that
 * genuinely blends. It cost one atlas page, one more sub-mesh per chunk that
 * holds both classes, and about twenty lines here and in the build script. The
 * two reasons it was passed over -- "it costs a new page" and "build-textures
 * .mjs is another agent's file this pass" -- were a budget and a calendar, and
 * neither survived contact with a rendering bug the owner could see from
 * across a valley. The page budget is in scripts/build-textures.mjs; the cap
 * is 192 layers and the new pages sit at 12 and ~120.
 *
 * REJECTED -- `mat.forceAlphaTest = true` on the shared page, which does put
 * the ALPHATEST define back (`PrepareDefinesForMisc(..., _shouldTurnAlphaTestOn
 * || _forceAlphaTest, ...)` in standardMaterial.js). It buys back the cutout
 * and NOT the depth write, which is the half you can actually see, and it
 * would alpha-test water and stained glass at a 0.4 cutoff their 0.4-ish
 * texels sit right on top of.
 *
 * REJECTED -- a `blockMesh` for water, the way blockMeshes.js does slabs. It
 * takes water off the terrain mesher entirely: a per-block Babylon mesh for
 * every voxel of a 27-block-deep ocean, to solve a problem one boolean solves.
 */
function installAlphaPageMaterials(noa) {
  /*
   * TWO LISTS, because the two flags are no longer one decision.
   *
   * Double-sided is for every page with holes in it. Single-sided is what
   * vanilla does, and vanilla can afford it because vanilla MESHES THE INSIDE
   * OF A TREE: leaves are non-opaque in Fancy graphics, so every leaf-to-leaf
   * boundary is a drawn quad and a canopy is nine layers of them. noa's greedy
   * mesher opens with `if (id0 === id1) continue` (terrainMesher.js, the mask
   * loop) and never draws a face between two voxels of the same id, so a
   * canopy here is a HOLLOW SHELL one quad thick. Cull its back faces and the
   * 40-of-256 holes in cherry's sprite look straight through the tree to the
   * sky -- which is the owner's "I can see through it", and it survives at
   * every distance because there is no second layer to catch it.
   *
   * So the far side of the shell stands in for the interior layers noa
   * declines to build. It costs one extra quad per visible face, and with the
   * alpha test back on it is a CRISP stand-in: a hole discards, writes no
   * depth, and the far face behind it draws. That is the whole difference
   * between this and what it replaced, which blended the two into a smear.
   *
   * Alpha-from-diffuse is `blend` ONLY. On the cutout page it would cost the
   * ALPHATEST define and the depth write -- see the page comment above.
   */
  const doubleSided = ATLAS_PAGES.filter(p => p.hasAlpha).map(p => p.file)
  const alphaFiles = ATLAS_PAGES.filter(p => p.blend).map(p => p.file)
  const scene = noa.rendering.getScene()

  /*
   * Materials waiting for the alpha flag. See below for why it cannot be set
   * where the culling flag is.
   */
  const waiting = new Set()

  scene.onNewMaterialAddedObservable.add((mat) => {
    // `terrain-textured-<blockMatID>`, from noa's terrainMaterials.js. The id
    // is what turns the name back into a texture URL; nothing else in the
    // scene uses that prefix.
    if (!mat.name.startsWith('terrain-textured-')) return
    const url = noa.registry.getMaterialData(+mat.name.split('-')[2])?.texture
    if (!url) return
    if (doubleSided.some(f => url.endsWith(f))) mat.backFaceCulling = false
    if (alphaFiles.some(f => url.endsWith(f))) waiting.add(mat)
  })

  /*
   * ...AND THE ALPHA ITSELF, which is the half that was missing.
   *
   * Reported from play: "the water texture is opaque which is not correct".
   * Every other link in the chain was already right and that is what made it
   * hard to see -- the block says `alpha: true`, the recipe bakes 180 into
   * `water_still` in the atlas (checked: those pixels come off the blend page
   * at a = 180), the page is `hasAlpha`, and noa duly sets
   * `diffuseTexture.hasAlpha = true`.
   *
   * What noa does NOT set is `useAlphaFromDiffuseTexture`, and Babylon's
   * StandardMaterial defaults it to FALSE. With it off, `hasAlpha` buys alpha
   * TESTING and nothing else: the shader compiles ALPHATEST, discards any
   * texel under `alphaCutOff` (0.4), and draws everything that survives at
   * full opacity. 180/255 is 0.71, comfortably over the cutoff, so every
   * water pixel survived the test and then rendered solid.
   *
   * WHY IT SURVIVED THIS LONG. Alpha testing is the CORRECT treatment for a
   * cutout -- leaves, plain glass, the copper grate, the torch. Their alpha is
   * 0 or 255 and a cutoff reproduces them exactly, with no sorting cost. Water
   * is not a cutout, so it is the one the missing flag damaged.
   * AND STILL WATER WAS BROKEN TOO, not just the new flow ids: they all
   * resolve to the same material as `water_still`. This was never about
   * flowing water, and checking still water first is what said so.
   *
   * Turning the flag on makes `needAlphaBlending()` true, which sends the page
   * through the transparent pass and lets the world behind the water through.
   *
   * IT IS NOT FREE, and the first version of this comment said it was. Blending
   * is not additive to alpha testing, it REPLACES it: `_shouldTurnAlphaTestOn`
   * is `!needAlphaBlending && needAlphaTesting`, so the ALPHATEST define goes
   * away, and `setAlphaMode` clears `depthMask`, so the mesh stops writing
   * depth. Both are fine for water. Neither is fine for a leaf, which is why
   * the cutout art now lives on a page this function never touches.
   *
   * REJECTED -- `mat.alpha = 180/255` on the material. It is one number for
   * the whole page, so it would fade the leaves and the glass frame with it.
   * The per-texel alpha is already in the atlas; the material only had to
   * agree to read it.
   *
   * WHY NOT NEXT TO backFaceCulling, which is the obvious place and is where
   * this was written first -- it silently did nothing.
   * `onNewMaterialAddedObservable` fires from `scene.addMaterial()`, which
   * Babylon calls in the base `Material` constructor. StandardMaterial's own
   * field initialisers run AFTER that, and one of them is
   * `_useAlphaFromDiffuseTexture = false`. So the flag was set and then
   * overwritten a few microseconds later, by the subclass constructor, with
   * no error and no warning. `backFaceCulling` is safe there only because it
   * lives on the base class, whose fields are already initialised.
   *
   * So it is applied on the next `onBeforeRender` instead, which Babylon
   * notifies at the top of `scene.render()` -- after the constructor has
   * finished and before anything asks a mesh whether it is ready to draw.
   *
   * `freeze()` does not get in the way. It sets `checkReadyOnlyOnce`, and the
   * shortcut that reads is `subMesh.effect && this.isFrozen` -- a sub-mesh
   * that has never drawn has no effect, so the first readiness check still
   * runs `prepareDefines` in full and picks ALPHAFROMDIFFUSE up. Getting in
   * before the first DRAW is what matters, not before the freeze.
   */
  scene.onBeforeRenderObservable.add(() => {
    if (waiting.size === 0) return
    for (const mat of waiting) mat.useAlphaFromDiffuseTexture = true
    waiting.clear()
  })

}

/** Stands in for a shaped block's mesh until registerBlocks' accessor builds it. */
const LAZY_MESH = Object.freeze({ lazy: true })

export function registerBlocks(noa) {
  const slot = new Map()
  ATLAS_PAGES.forEach((p, pageIndex) => {
    p.names.forEach((name, i) => slot.set(name, [pageIndex, i]))
  })

  for (const [name, [pageIndex, index]] of slot) {
    noa.registry.registerMaterial(name, {
      textureURL: ATLAS_PAGES[pageIndex].file,
      atlasIndex: index,
      texHasAlpha: ATLAS_PAGES[pageIndex].hasAlpha,
    })
  }

  /*
   * Non-cube blocks need a Babylon mesh per id, so the scene and a material
   * cache are built once here rather than per block.
   *
   * `shapeById` is a sparse id -> boxes array. It is the ONE piece of state
   * both the renderer and the collision resolver read, which is what stops a
   * stair from being drawn one shape and collided as another.
   */
  const scene = noa.rendering.getScene()
  const materialFor = createMaterialCache(noa)
  const shapeById = []
  /*
   * ...and the ids whose shape is drawn but never collided. Filled from
   * blockMeshes.js's PASS_THROUGH_SHAPES in the same loop that fills
   * shapeById, so the two cannot name different blocks. See the opt-out note
   * there: a shape either collides as exactly what it looks like, or it does
   * not collide at all.
   */
  const passThrough = new Set()
  const collisionOverride = []

  const ids = {}
  for (const def of BLOCK_TYPES) {
    if (def.shape) {
      const boxes = SHAPE_BOXES[def.shape]
      if (!boxes) throw new Error(`block "${def.key}" wants unknown shape "${def.shape}"`)
      shapeById[def.id] = boxes
      if (PASS_THROUGH_SHAPES.has(def.shape)) passThrough.add(def.id)
      /*
       * The invariant, checked where the two halves are wired together. A
       * rotated mesh is built from boxes that are NOT rotated, so a rotated
       * shape that also collided would collide as a shape it does not look
       * like -- the exact drift blockMeshes.js exists to prevent. Throwing at
       * registration is the cheap version of finding out.
       */
      if (SHAPE_ROTATION[def.shape] && !passThrough.has(def.id)) {
        throw new Error(`rotated shape "${def.shape}" must be pass-through, or its collision is a lie`)
      }
      const { names, columns } = shapeTextures(def, boxes)
      if (COLLISION_BOXES[def.shape]) collisionOverride[def.id] = COLLISION_BOXES[def.shape]
      ids[def.key] = noa.registry.registerBlock(def.id, {
        /*
         * NO `material`, and this is not an oversight. noa's greedy mesher
         * never consults the object-block lookup: it draws a terrain face for
         * any block that HAS a face material, `blockMesh` or not. Passing one
         * here gets you a full cube drawn over the top of the custom mesh, and
         * the symptom is a slab that looks exactly like a normal block while
         * colliding correctly as half a one -- which took a close-up
         * side-by-side against a real cube to notice at all.
         *
         * The texture still reaches the mesh, via `materialFor(def.all)`; it
         * just doesn't go through noa's terrain path.
         */
        // solid:false hands collision entirely to blockMeshes.js -- noa's
        // sweep only understands whole cubes, and a half-height cube is worse
        // than no cube. opaque:false so the terrain next door still draws the
        // faces a slab doesn't actually cover.
        solid: false,
        opaque: false,
        // `cutout` is opt-in per block and the cache keys on it, so asking for
        // one here cannot turn the 280 slab and stair materials transparent.
        // A placeholder; the real mesh is built on first use, see below.
        blockMesh: LAZY_MESH,
      })
      /*
       * BUILT LAZILY, ON FIRST USE, and this is what boots WebKit.
       *
       * Each template mesh owns five GL buffers (positions, normals, uvs,
       * indices, plus Babylon's own), and part 6 took the shaped ids into the
       * thousands. Building every one at registration created ~18,000 GL
       * buffers before the first chunk, and WebKit's GPU process loses the
       * context at about that count -- after which every canvas readback
       * fails too (the getImageData error in signText.js was the symptom,
       * not the cause). Chromium tolerates it, so only webkit failed.
       *
       * noa reads `_blockMeshLookup[id]` in exactly one place,
       * objectMesher's getManager, the first time a chunk holds that id. So
       * an accessor on that slot builds the mesh the first time it is asked
       * for and then replaces itself with the plain value. A world only ever
       * shows a few hundred of the shaped ids, so most are never built.
       *
       * Road not taken: sharing one mesh between ids with the same shape and
       * material. It helps less (most variants differ in geometry) and noa
       * already dedupes managers by geometry, not by building.
       */
      const lookup = noa.registry._blockMeshLookup
      const id = def.id
      const build = () => buildShapeMesh(
        scene, def.key, boxes,
        materialFor(names, { cutout: def.cutout === true, translucent: def.translucent === true }),
        SHAPE_ROTATION[def.shape] ?? null, columns)
      Object.defineProperty(lookup, id, {
        configurable: true, enumerable: true,
        get() {
          const mesh = build()
          Object.defineProperty(lookup, id, { value: mesh, writable: true, configurable: true, enumerable: true })
          return mesh
        },
      })
      continue
    }
    if (def.invisible) {
      // Solid so it stops you; not opaque so it does not cull the faces of the
      // terrain it stands against; no material so it draws nothing. See the
      // BARRIER note above for why the middle one is load-bearing.
      ids[def.key] = noa.registry.registerBlock(def.id, { solid: true, opaque: false })
      continue
    }
    ids[def.key] = noa.registry.registerBlock(def.id, {
      material: faceMaterials(def),
      // A non-opaque block must not have its neighbours' faces culled, or you
      // see straight through the world from inside a glass box.
      opaque: !def.alpha,
      /*
       * noa's BlockOptions constructor takes `fluid` and derives solid:false
       * and opaque:false from it, so passing the flag alone would be enough
       * for water. Lava is passed opaque:true deliberately and that is NOT an
       * oversight: vanilla lava is on the solid render layer and hides
       * whatever is behind it, so leaving it non-opaque draws the terrain
       * inside a lava lake through the surface.
       */
      fluid: def.fluid === true,
      fluidDensity: def.fluidDensity,
      viscosity: def.viscosity,
    })
  }

  /*
   * noa's crosshair raycast picks "any solid voxel" by default, and non-cube
   * blocks are deliberately not solid -- without this you would look straight
   * through a staircase and be unable to mine one. The pick stays voxel-
   * granular either way: aiming at the empty half of a slab's cell still
   * targets the slab, because fast-voxel-raycast has no notion of a shape.
   */
  const solidity = noa.registry.getBlockSolidity
  /*
   * ...and an invisible block must NOT be targetable, or the crosshair stops
   * on thin air at the world edge and draws a selection box around nothing.
   * Minecraft does the same: a barrier is only pickable while you are holding
   * one, and nobody here can hold one.
   */
  const invisible = new Set(BLOCK_TYPES.filter(b => b.invisible).map(b => b.id))
  noa.blockTargetIdCheck = (id) =>
    !invisible.has(id) && (solidity(id) || shapeById[id] !== undefined)

  installAlphaPageMaterials(noa)
  installThinInstanceUploadFix(noa)
  installNonCubeCollision(noa, shapeById, passThrough, collisionOverride)
  installPlacementOrientation(noa, NON_CUBE_VARIANTS)
  installSnowStacking(noa)
  installPart4(noa)
  installPart6(noa)
  installPressing(noa)
  installConnections(noa, CONNECT_OF, CONNECT_EXCLUDE)

  return ids
}
