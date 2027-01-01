import {
  FACINGS, SHAPE_BOXES, SHAPE_ROTATION, PASS_THROUGH_SHAPES, buildShapeMesh,
  createMaterialCache, facingFromNormal, installNonCubeCollision,
  installPlacementOrientation, installThinInstanceUploadFix, SIGN_FACINGS,
  paintingShapeKey, PAINTING_DEPTH,
  SIGN_SEGMENTS, segmentFromHeading, segmentNormal, signShapeKey,
  BAMBOO_VARIANTS, bambooShapeKey, BAMBOO_SAPLING_SHAPE, PLANT_SHAPES,
  installConnections, COLLISION_BOXES, shapeSlots,
  ladderShapeKey, snowShapeKey, BUTTON_STATES, buttonShapeKey,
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
 * One table drives noa registration, inventory names and icons, break times, and
 * the texture list scripts/build-textures.mjs builds. Texture names are vanilla file names.
 * Id 0 is noa's air. Ids 1-17 are load-bearing (island.js, saves): append, never renumber.
 * `hardness` is bare-handed seconds, converted from Minecraft's raw value by T().
 */

// Bare-handed break time is hardness * 1.5, or hardness * 5 when a tool is required.
const T = (hardness, tool = true) => ({ __hardness: true, raw: hardness, tool })

const bareHandSeconds = (raw, tool) => +(raw * (tool ? 5 : 1.5)).toFixed(3)

function normaliseHardness(types) {
  for (const b of types) {
    const h = b.hardness
    if (h && h.__hardness) {
      b.rawHardness = h.raw
      b.requiresTool = h.tool
      b.hardness = bareHandSeconds(h.raw, h.tool)
    } else {
      b.rawHardness = h
      b.requiresTool = false
    }
  }
  return types
}

// Plains biome tints. The build applies them only to greyscale sources, since some packs ship pre-coloured leaves.
const GRASS = [0x91, 0xbd, 0x59]
const FOLIAGE = [0x77, 0xab, 0x2f]
const SPRUCE = [0x61, 0x99, 0x61]
const BIRCH = [0x80, 0xa7, 0x55]
// Cherry leaves are untinted in vanilla; this keeps the CE greyscale fallback from coming out grey.
const CHERRY = [0xe8, 0xa5, 0xc4]

// Core: ids 1-17, frozen.

const CORE = [
  { id: 1, key: 'grass', name: 'Grass Block',
    top: 'grass_block_top', bottom: 'dirt', side: 'grass_block_side',
    hardness: T(0.6, false), drops: 2 },
  { id: 2, key: 'dirt', name: 'Dirt', all: 'dirt', hardness: T(0.5, false) },
  { id: 3, key: 'stone', name: 'Stone', all: 'stone', hardness: T(1.5), drops: 4 },
  { id: 4, key: 'cobblestone', name: 'Cobblestone', all: 'cobblestone', hardness: T(2) },
  { id: 5, key: 'planks', name: 'Oak Planks', all: 'oak_planks', hardness: T(2, false) },

  { id: 6, key: 'bedrock', name: 'Bedrock', all: 'bedrock', hardness: Infinity },

  { id: 7, key: 'gravel', name: 'Gravel', all: 'gravel', hardness: T(0.6, false) },
  { id: 8, key: 'andesite', name: 'Andesite', all: 'andesite', hardness: T(1.5) },
  { id: 9, key: 'diorite', name: 'Diorite', all: 'diorite', hardness: T(1.5) },
  { id: 10, key: 'granite', name: 'Granite', all: 'granite', hardness: T(1.5) },

  { id: 11, key: 'coal_ore', name: 'Coal Ore', all: 'coal_ore', hardness: T(3) },
  { id: 12, key: 'iron_ore', name: 'Iron Ore', all: 'iron_ore', hardness: T(3) },
  { id: 13, key: 'gold_ore', name: 'Gold Ore', all: 'gold_ore', hardness: T(3) },
  { id: 14, key: 'redstone_ore', name: 'Redstone Ore', all: 'redstone_ore', hardness: T(3) },
  { id: 15, key: 'lapis_ore', name: 'Lapis Lazuli Ore', all: 'lapis_ore', hardness: T(3) },
  { id: 16, key: 'diamond_ore', name: 'Diamond Ore', all: 'diamond_ore', hardness: T(3) },
  { id: 17, key: 'emerald_ore', name: 'Emerald Ore', all: 'emerald_ore', hardness: T(3) },
]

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
  // The vanilla file is `magma`, and it is an animation strip.
  { id: 30, key: 'magma_block', name: 'Magma Block', all: 'magma', hardness: T(0.5) },

  // Pixel Perfection CE (1.16) has none of these; see CE_SUBSTITUTES in build-textures.mjs.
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

const sandstoneSet = (from, prefix, label) => {
  const top = `${prefix}_top`, bottom = `${prefix}_bottom`
  return [
    { id: from, key: prefix, name: label, top, bottom, side: prefix },
    // chiseled_/cut_sandstone.json are cube_column: top texture on both ends.
    { id: from + 1, key: `chiseled_${prefix}`, name: `Chiseled ${label}`,
      top, bottom: top, side: `chiseled_${prefix}` },
    { id: from + 2, key: `cut_${prefix}`, name: `Cut ${label}`,
      top, bottom: top, side: `cut_${prefix}` },
    // There is no smooth_sandstone.png; smooth sandstone is the top on all faces.
    { id: from + 3, key: `smooth_${prefix}`, name: `Smooth ${label}`, all: top },
  ].map(b => ({ hardness: T(0.8), ...b }))
}

const SANDSTONE = [
  ...sandstoneSet(50, 'sandstone', 'Sandstone'),
  ...sandstoneSet(54, 'red_sandstone', 'Red Sandstone'),
]

const GROUND = [
  { id: 58, key: 'coarse_dirt', name: 'Coarse Dirt', all: 'coarse_dirt', hardness: T(0.5, false) },
  { id: 59, key: 'rooted_dirt', name: 'Rooted Dirt', all: 'rooted_dirt', hardness: T(0.5, false) },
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
  { id: 68, key: 'snow_block', name: 'Snow Block', all: 'snow', hardness: T(0.2) },
]

// `friction` is Block.getFriction, a slipperiness (higher slides more). physics.js owns the arithmetic.

const ICE = [
  { id: 69, key: 'ice', name: 'Ice', all: 'ice', hardness: T(0.5, false), alpha: true, friction: 0.98 },
  { id: 70, key: 'packed_ice', name: 'Packed Ice', all: 'packed_ice', hardness: T(0.5, false), friction: 0.98 },
  { id: 71, key: 'blue_ice', name: 'Blue Ice', all: 'blue_ice', hardness: T(2.8, false), friction: 0.989 },
]

const ORES = [
  { id: 72, key: 'copper_ore', name: 'Copper Ore', all: 'copper_ore', hardness: T(3) },
  { id: 73, key: 'nether_gold_ore', name: 'Nether Gold Ore', all: 'nether_gold_ore', hardness: T(3) },
  { id: 74, key: 'nether_quartz_ore', name: 'Nether Quartz Ore', all: 'nether_quartz_ore', hardness: T(3) },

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

// Waxed copper is omitted: pixel-identical to unwaxed.

const OXIDATION = [['', ''], ['exposed_', 'Exposed '], ['weathered_', 'Weathered '], ['oxidized_', 'Oxidized ']]

const copperSet = (from, suffix, label) => OXIDATION.map(([p, P], i) => ({
  id: from + i, key: `${p}${suffix}`, name: `${P}${label}`,
  all: `${p}${suffix}`, hardness: T(3),
}))

const COPPER = [
  { id: 95, key: 'copper_block', name: 'Block of Copper', all: 'copper_block', hardness: T(3) },
  ...OXIDATION.slice(1).map(([p, P], i) => ({
    id: 96 + i, key: `${p}copper`, name: `${P}Copper`, all: `${p}copper`, hardness: T(3),
  })),
  ...copperSet(99, 'cut_copper', 'Cut Copper'),
  ...copperSet(103, 'chiseled_copper', 'Chiseled Copper'),
  { id: 107, key: 'copper_bulb', name: 'Copper Bulb', all: 'copper_bulb', hardness: T(3) },
  { id: 108, key: 'copper_grate', name: 'Copper Grate', all: 'copper_grate', hardness: T(3), alpha: true },
]

const QUARTZ_END = [
  { id: 109, key: 'quartz_block', name: 'Block of Quartz',
    top: 'quartz_block_top', bottom: 'quartz_block_top', side: 'quartz_block_side', hardness: T(0.8) },
  { id: 110, key: 'chiseled_quartz_block', name: 'Chiseled Quartz Block',
    top: 'chiseled_quartz_block_top', bottom: 'chiseled_quartz_block_top',
    side: 'chiseled_quartz_block', hardness: T(0.8) },
  { id: 111, key: 'quartz_pillar', name: 'Quartz Pillar',
    top: 'quartz_pillar_top', bottom: 'quartz_pillar_top', side: 'quartz_pillar', hardness: T(0.8) },
  // Smooth quartz is the plain block's bottom texture.
  { id: 112, key: 'smooth_quartz', name: 'Smooth Quartz', all: 'quartz_block_bottom', hardness: T(0.8) },
  { id: 113, key: 'quartz_bricks', name: 'Quartz Bricks', all: 'quartz_bricks', hardness: T(0.8) },
  { id: 114, key: 'purpur_block', name: 'Purpur Block', all: 'purpur_block', hardness: T(1.5) },
  { id: 115, key: 'purpur_pillar', name: 'Purpur Pillar',
    top: 'purpur_pillar_top', bottom: 'purpur_pillar_top', side: 'purpur_pillar', hardness: T(1.5) },
  { id: 116, key: 'end_stone', name: 'End Stone', all: 'end_stone', hardness: T(3) },
  { id: 117, key: 'end_stone_bricks', name: 'End Stone Bricks', all: 'end_stone_bricks', hardness: T(3) },
]

// Prismarine textures are animation strips; the build takes the first frame.

const PRISMARINE = [
  { id: 118, key: 'prismarine', name: 'Prismarine', all: 'prismarine', hardness: T(1.5) },
  { id: 119, key: 'prismarine_bricks', name: 'Prismarine Bricks', all: 'prismarine_bricks', hardness: T(1.5) },
  { id: 120, key: 'dark_prismarine', name: 'Dark Prismarine', all: 'dark_prismarine', hardness: T(1.5) },
  { id: 121, key: 'sea_lantern', name: 'Sea Lantern', all: 'sea_lantern', hardness: T(0.3, false) },
]

const NETHER = [
  { id: 122, key: 'netherrack', name: 'Netherrack', all: 'netherrack', hardness: T(0.4) },
  { id: 123, key: 'nether_bricks', name: 'Nether Bricks', all: 'nether_bricks', hardness: T(2) },
  { id: 124, key: 'cracked_nether_bricks', name: 'Cracked Nether Bricks', all: 'cracked_nether_bricks', hardness: T(2) },
  { id: 125, key: 'chiseled_nether_bricks', name: 'Chiseled Nether Bricks', all: 'chiseled_nether_bricks', hardness: T(2) },
  { id: 126, key: 'red_nether_bricks', name: 'Red Nether Bricks', all: 'red_nether_bricks', hardness: T(2) },
  // `speedFactor` is Block.getSpeedFactor, a flat horizontal velocity multiplier, separate from friction.
  { id: 127, key: 'soul_sand', name: 'Soul Sand', all: 'soul_sand', hardness: T(0.5, false), speedFactor: 0.4 },
  { id: 128, key: 'soul_soil', name: 'Soul Soil', all: 'soul_soil', hardness: T(0.5, false) },
  { id: 129, key: 'glowstone', name: 'Glowstone', all: 'glowstone', hardness: T(0.3, false) },
  { id: 130, key: 'shroomlight', name: 'Shroomlight', all: 'shroomlight', hardness: T(1, false) },
  { id: 131, key: 'nether_wart_block', name: 'Nether Wart Block', all: 'nether_wart_block', hardness: T(1, false) },
  { id: 132, key: 'warped_wart_block', name: 'Warped Wart Block', all: 'warped_wart_block', hardness: T(1, false) },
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
  { id: 146, key: 'respawn_anchor', name: 'Respawn Anchor',
    top: 'respawn_anchor_top_off', bottom: 'respawn_anchor_bottom',
    side: 'respawn_anchor_side0', hardness: T(50) },
]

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

// `from` is written at each call site so ids stay stable; a running counter would renumber saves.

const woodSet = (from, wood, label, o = {}) => {
  const log = o.log ?? `${wood}_log`
  const logWord = o.logWord ?? 'Log'
  const woodWord = o.woodWord ?? 'wood'
  const woodLabel = o.woodLabel ?? 'Wood'

  const rows = []
  // Oak planks are id 5 (core), so the oak set skips them.
  if (!o.skipPlanks) {
    rows.push({ key: `${wood}_planks`, name: `${label} Planks`, all: `${wood}_planks` })
  }
  rows.push(
    { key: log, name: `${label} ${logWord}`, top: `${log}_top`, bottom: `${log}_top`, side: log },
    { key: `stripped_${log}`, name: `Stripped ${label} ${logWord}`,
      top: `stripped_${log}_top`, bottom: `stripped_${log}_top`, side: `stripped_${log}` },
    { key: `${wood}_${woodWord}`, name: `${label} ${woodLabel}`, all: log },
    { key: `stripped_${wood}_${woodWord}`, name: `Stripped ${label} ${woodLabel}`, all: `stripped_${log}` },
  )
  if (o.leaves !== false) {
    // Pale oak leaves ship pre-coloured, so `leafTint` is separate from having leaves.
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

  ...woodSet(207, 'crimson', 'Crimson', { log: 'crimson_stem', logWord: 'Stem', woodWord: 'hyphae', woodLabel: 'Hyphae', leaves: false }),
  ...woodSet(212, 'warped', 'Warped', { log: 'warped_stem', logWord: 'Stem', woodWord: 'hyphae', woodLabel: 'Hyphae', leaves: false }),

  { id: 217, key: 'bamboo_planks', name: 'Bamboo Planks', all: 'bamboo_planks', hardness: T(2, false) },
  { id: 218, key: 'bamboo_mosaic', name: 'Bamboo Mosaic', all: 'bamboo_mosaic', hardness: T(2, false) },
  { id: 219, key: 'bamboo_block', name: 'Block of Bamboo',
    top: 'bamboo_block_top', bottom: 'bamboo_block_top', side: 'bamboo_block', hardness: T(2, false) },
  { id: 220, key: 'stripped_bamboo_block', name: 'Block of Stripped Bamboo',
    top: 'stripped_bamboo_block_top', bottom: 'stripped_bamboo_block_top',
    side: 'stripped_bamboo_block', hardness: T(2, false) },
]

const DYES = [
  ['white', 'White'], ['orange', 'Orange'], ['magenta', 'Magenta'], ['light_blue', 'Light Blue'],
  ['yellow', 'Yellow'], ['lime', 'Lime'], ['pink', 'Pink'], ['gray', 'Gray'],
  ['light_gray', 'Light Gray'], ['cyan', 'Cyan'], ['purple', 'Purple'], ['blue', 'Blue'],
  ['brown', 'Brown'], ['green', 'Green'], ['red', 'Red'], ['black', 'Black'],
]

/** Ids run `from`..`from+15` in Minecraft's dye order. Never reorder. */
const dyed = (from, suffix, label, props) => DYES.map(([c, C], i) => ({
  id: from + i, key: `${c}_${suffix}`, name: `${C} ${label}`, all: `${c}_${suffix}`, ...props,
}))

const WOOL = dyed(221, 'wool', 'Wool', { hardness: T(0.8, false) })
const CONCRETE = dyed(237, 'concrete', 'Concrete', { hardness: T(1.8) })
const CONCRETE_POWDER = dyed(253, 'concrete_powder', 'Concrete Powder', { hardness: T(0.5, false) })

const TERRACOTTA = [
  { id: 269, key: 'terracotta', name: 'Terracotta', all: 'terracotta', hardness: T(1.25) },
  ...dyed(270, 'terracotta', 'Terracotta', { hardness: T(1.25) }),
  // Glazed terracotta rotation is handled by the oriented-cube states below.
  ...dyed(286, 'glazed_terracotta', 'Glazed Terracotta', { hardness: T(1.4) }),
]

const GLASS = [
  { id: 302, key: 'glass', name: 'Glass', all: 'glass', hardness: T(0.3, false), alpha: true },
  { id: 303, key: 'tinted_glass', name: 'Tinted Glass', all: 'tinted_glass', hardness: T(0.3, false), alpha: true },
  ...dyed(304, 'stained_glass', 'Stained Glass', { hardness: T(0.3, false), alpha: true }),
]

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
  // Slime bounce (getJumpFactor) is not reproduced.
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

  // Mushroom caps depend on per-face state noa cannot express, so all faces are pores.
  { id: 353, key: 'brown_mushroom_block', name: 'Brown Mushroom Block', all: 'brown_mushroom_block', hardness: T(0.2, false) },
  { id: 354, key: 'red_mushroom_block', name: 'Red Mushroom Block', all: 'red_mushroom_block', hardness: T(0.2, false) },
  { id: 355, key: 'mushroom_stem', name: 'Mushroom Stem', all: 'mushroom_stem', hardness: T(0.2, false) },
]

/*
 * Slabs and stairs are custom blockMeshes (blockMeshes.js). noa has no block metadata, so
 * orientation is the id: ten ids per family, all dropping the canonical id.
 * Sources must use one texture per face slot.
 */

// The eight stair states in id order. Index 0 is canonical. Never reorder.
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

function nonCubeSet(from, prefix, source, label, faces = null) {
  if (!source) throw new Error(`non-cube family "${prefix}" has no source block`)
  // `faces` overrides where the stair model differs from the cube (quartz stairs use quartz_block_top underneath).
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

const CUBES = [
  ...CORE, ...STONE, ...SANDSTONE, ...GROUND, ...ICE, ...ORES, ...COPPER,
  ...QUARTZ_END, ...PRISMARINE, ...NETHER, ...MODERN, ...WOOD,
  ...WOOL, ...CONCRETE, ...CONCRETE_POWDER, ...TERRACOTTA, ...GLASS, ...UTILITY,
]
const CUBE_BY_KEY = new Map(CUBES.map(b => [b.key, b]))

/*
 * Oriented cubes (cubeFacing.js has the frame maths). One id per vanilla blockstate turn,
 * from FACING_FIRST_ID. The base id is vanilla's default state; variants carry `baseKey` and drop the base.
 */
const FACING_FIRST_ID = 6000
const FACING_CUBES = []
const CUBE_STATE = new Map()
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

for (const key of ['furnace', 'blast_furnace', 'smoker', 'carved_pumpkin', 'jack_o_lantern',
  'loom', 'beehive', 'bee_nest']) {
  const b = CUBE_BY_KEY.get(key)
  orientedFamily(key, () => MODELS.orientable(b), HORIZONTAL_TURNS, 'north', awayFromPlayer)
}
// Chiseled bookshelf blockstate sets uvlock.
{
  const b = CUBE_BY_KEY.get('chiseled_bookshelf')
  orientedFamily('chiseled_bookshelf', (state) => {
    const m = { up: b.top, down: b.bottom, north: b.side, south: b.side, east: b.side, west: b.side }
    m[state] = b.front
    return m
  }, { north: {}, east: {}, south: {}, west: {} }, 'north', awayFromPlayer)
}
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
// Observer faces away from the player; default state is south.
{
  const b = CUBE_BY_KEY.get('observer')
  orientedFamily('observer', () => MODELS.observer({ ...b, back: 'observer_back' }), SIX_TURNS, 'south',
    (_f, _n, heading, pitch) => nearestLookingDirection(heading, pitch))
}
orientedFamily('barrel', () => MODELS.column(CUBE_BY_KEY.get('barrel')), BARREL_TURNS, 'up', lookOpposite)
for (const [c] of DYES) {
  const key = `${c}_glazed_terracotta`
  orientedFamily(key, () => MODELS.glazed({ pattern: key }), GLAZED_TURNS, 'north', awayFromPlayer)
}
// RotatedPillarBlock. Logs, pillars, froglights and hay use the `_horizontal` model for x/z (1.21.8 blockstates).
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
// noa's up frame is vanilla's turned 180, so every other cube gets a turned top copy (build-textures.mjs).
for (const b of CUBES) {
  if (b.faces || b.invisible) continue
  const [west, east, up, down, south, north] = faceMaterials(b)
  if (!up) continue
  b.faces = orientCube({ west, east, up, down, south, north })
}

// Ids written out, not accumulated: these are save data.
const NON_CUBE_FAMILIES = [
  [356, 'oak', 'planks', 'Oak'],
  [366, 'spruce', 'spruce_planks', 'Spruce'],
  [376, 'birch', 'birch_planks', 'Birch'],
  [386, 'jungle', 'jungle_planks', 'Jungle'],
  [396, 'acacia', 'acacia_planks', 'Acacia'],
  [406, 'dark_oak', 'dark_oak_planks', 'Dark Oak'],
  [416, 'mangrove', 'mangrove_planks', 'Mangrove'],
  [426, 'cherry', 'cherry_planks', 'Cherry'],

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

  [536, 'cobbled_deepslate', 'cobbled_deepslate', 'Cobbled Deepslate'],
  [546, 'deepslate_brick', 'deepslate_bricks', 'Deepslate Brick'],
  [556, 'polished_blackstone_brick', 'polished_blackstone_bricks', 'Polished Blackstone Brick'],
  [566, 'nether_brick', 'nether_bricks', 'Nether Brick'],
  [576, 'end_stone_brick', 'end_stone_bricks', 'End Stone Brick'],

  [586, 'purpur', 'purpur_block', 'Purpur'],
  [596, 'prismarine_brick', 'prismarine_bricks', 'Prismarine Brick'],
  [606, 'dark_prismarine', 'dark_prismarine', 'Dark Prismarine'],
  [616, 'smooth_quartz', 'smooth_quartz', 'Smooth Quartz'],
  [626, 'smooth_sandstone', 'smooth_sandstone', 'Smooth Sandstone'],
]

const NON_CUBE = NON_CUBE_FAMILIES.flatMap(
  ([from, prefix, sourceKey, label]) => nonCubeSet(from, prefix, CUBE_BY_KEY.get(sourceKey), label))

/*
 * Fluids: ids are the terrain importer's contract. Non-solid, so the raycast skips them; hardness Infinity.
 * fluidDensity and viscosity are dead in noa 0.33, which uses the engine global fluidDensity and global fluidDrag.
 */

// Vanilla tints greyscale water by biome water_color (0x3F76E4 default). underwater.js reuses it as fog colour, as vanilla does.
export const WATER_TINT = [0x3f, 0x76, 0xe4]

const FLUIDS = [
  {
    id: 636, key: 'water', name: 'Water', all: 'water_still',
    hardness: Infinity, fluid: true, alpha: true, tint: WATER_TINT,
    // Restated so a source that ships opaque water still comes out translucent.
    alphaLevel: 180,
    fluidDensity: 1.0,
    viscosity: 0.8,
  },
  {
    id: 637, key: 'lava', name: 'Lava', all: 'lava_still',
    hardness: Infinity, fluid: true,
    // Lava keeps 0.5 velocity per tick against water's 0.8.
    fluidDensity: 1.0,
    viscosity: 0.5,
  },
]

/*
 * Barrier: solid, unbreakable, invisible world edge. `invisible` is this file's flag.
 * opaque:false is required: opaque:true would cull the terrain's outward faces along the perimeter.
 */
const BARRIER = [
  {
    id: 638, key: 'barrier', name: 'Barrier', invisible: true,
    hardness: Infinity,
  },
]


/*
 * Flowing fluids. noa has no metadata, so each flow level is an id: levels 1-7 plus falling.
 * Sources keep 636/637. Eight levels because Nether lava decays by one.
 * Registered against the still material; fluidGeometry.js picks flow layers per cell.
 * `drops` links to the canonical source id (creative.js). Full-height cubes on purpose:
 * a `shape` would lose fluid buoyancy and become minable.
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
  // Vanilla draws the falling column full height and treats it as decay 0.
  rows.push({ ...shared, id: from + 7, key: `${source.key}_falling`, name: `Falling ${label}` })
  return rows
}

// `level` is vanilla's (0 = source); `falling` is vanilla's bit 8.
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

// Torches: cutout, pass-through, flat item (blockMeshes.js). Hardness 0. Appended last because ids are save data.
const TORCH_ID = 655
// Wall torch facings in id order, never reorder. `facing` is the direction the torch points.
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
    // `drops` makes these variants: items.js and creative.js treat them as Torch.
    drops: TORCH_ID,
  })),
]

// blockLight.js keys emission by key, so wall torches need their own emission entries.
for (const facing of WALL_TORCH_FACINGS) {
  EMISSION[`wall_torch_${facing}`] = EMISSION.torch
}

// A ceiling click places a floor torch that the attachment rule immediately drops.
/**
 * Block id -> neighbour offset that must be solid, or the block drops. A wall torch needs the block behind it.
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

// Signs: 16 standing rotations plus 4 wall facings, oak. Pass-through, not cutout (the text is signText.js). Ids are save data.
const SIGN_ID = 660

// Wall signs moved from 664..667 to 676..679. Safe because nothing persists voxels by id (docs/TERRAIN.md).

/** segment 0..15 -> block id. Addition, but named so the seam is findable. */
const STANDING_SIGN = (segment) => SIGN_ID + segment
const WALL_SIGN = new Map(SIGN_FACINGS.map((f, i) => [f, SIGN_ID + SIGN_SEGMENTS + i]))

// The north standing sign is canonical and keeps the bare key `oak_sign`.
const SIGNS = [
  ...Array.from({ length: SIGN_SEGMENTS }, (_, s) => ({
    id: STANDING_SIGN(s), key: s === 0 ? 'oak_sign' : `oak_sign_r${s}`,
    name: 'Oak Sign', all: 'oak_planks', shape: signShapeKey(s),
    hardness: T(1, false),
    // Only segment 0 (vanilla's default ROTATION=0) is an item; the others drop it.
    ...(s === 0 ? { flatItem: true, flatFrom: 'item' } : { drops: SIGN_ID }),
  })),
  ...SIGN_FACINGS.map((facing) => ({
    id: WALL_SIGN.get(facing), key: `oak_wall_sign_${facing}`,
    name: 'Oak Sign', all: 'oak_planks', shape: `sign_wall_${facing}`,
    hardness: T(1, false), drops: SIGN_ID,
  })),
]

// Side click places a wall sign; otherwise the standing sign faces back at the player (opposite of heading).
NON_CUBE_VARIANTS.set(SIGN_ID, (_facing, _half, normal, heading) => {
  const wall = facingFromNormal(normal)
  if (wall) return WALL_SIGN.get(wall)
  // Use the raw heading, not the rounded facing; segmentFromHeading applies vanilla's +180.
  return STANDING_SIGN(segmentFromHeading(heading))
})

for (let s = 0; s < SIGN_SEGMENTS; s++) BLOCK_SUPPORT.set(STANDING_SIGN(s), [0, -1, 0])
for (const facing of SIGN_FACINGS) {
  BLOCK_SUPPORT.set(WALL_SIGN.get(facing), FACINGS[facing].map(v => (v ? -v : 0)))
}

export const isSignId = (id) => SIGN_OF.has(id)
// A unit vector, since twelve of the sixteen rotations have no compass name.
export const signNormal = (id) => {
  const sg = SIGN_OF.get(id)
  if (!sg) return null
  return sg.segment !== undefined ? segmentNormal(sg.segment) : FACINGS[sg.facing]
}
export const isWallSign = (id) => SIGN_OF.get(id)?.kind === 'wall'
export const isHangingSign = (id) => /hanging$/.test(SIGN_OF.get(id)?.kind ?? '')

// Paintings: four wall facings (vanilla rejects vertical faces). Why a block is in src/paintingArt.js. Ids are save data.
const PAINTING_ID = 680

export const PAINTING_WALL = new Map(
  SIGN_FACINGS.map((f, i) => [f, PAINTING_ID + i]))

const PAINTING_BLOCKS = SIGN_FACINGS.map((facing, i) => ({
  id: PAINTING_ID + i,
  key: i === 0 ? 'painting' : `painting_wall_${facing}`,
  name: 'Painting',
  // Vanilla frames sample painting/back.png, which is not an atlas material here; oak_planks matches it.
  all: 'oak_planks',
  shape: paintingShapeKey(facing),
  // Vanilla paintings have health, not mining time. 0.2 stands in for one hit without being instabreak.
  hardness: T(0.2, false),
  ...(i === 0
    ? { flatItem: true, flatFrom: 'item' }
    : { drops: PAINTING_ID }),
}))

// Floor and ceiling clicks yield null; installAttachment then removes the painting.
NON_CUBE_VARIANTS.set(PAINTING_ID, (_facing, _half, normal) => {
  const wall = facingFromNormal(normal)
  return wall ? PAINTING_WALL.get(wall) : PAINTING_ID
})

// Every cell needs support behind it (vanilla HangingEntity.survives).
for (const facing of SIGN_FACINGS) {
  BLOCK_SUPPORT.set(PAINTING_WALL.get(facing), FACINGS[facing].map(v => (v ? -v : 0)))
}

// The canonical north variant keeps the bare key `painting`, so callers must not build keys by concatenation.
export const PAINTING_KEYS = new Map(
  SIGN_FACINGS.map((facing, i) => [facing, PAINTING_BLOCKS[i].key]))

export const isPaintingId = (id) => id >= PAINTING_ID && id < PAINTING_ID + 4

export const paintingNormal = (id) =>
  isPaintingId(id) ? FACINGS[SIGN_FACINGS[id - PAINTING_ID]] : null

export { PAINTING_DEPTH }


/*
 * Bamboo plant (BambooStalkBlock), distinct from the bamboo wood set at 217-220.
 * Three leaf states times four XZ offsets (blockMeshes.js). A stalk is bare canes, one small, one large at top,
 * all with the same offset suffix. Age and growth are not modelled. Hardness 1, no tool.
 */
const BAMBOO_ID = 684

// The three leaf states in id order. Never reorder.
const BAMBOO_LEAVES = ['none', 'small', 'large']

const bambooKey = (variant, leaves) =>
  `bamboo${leaves === 'none' ? '' : `_leaves_${leaves}`}${variant ? `_${variant}` : ''}`

// A shape takes one material, so build-textures.mjs stamps the cane's columns into the leaf art.

const bambooTexture = (leaves) =>
  leaves === 'none' ? 'bamboo_stalk' : `bamboo_stalk_${leaves}_leaves`

const BAMBOO = []
for (let v = 0; v < BAMBOO_VARIANTS; v++) {
  for (const leaves of BAMBOO_LEAVES) {
    const id = BAMBOO_ID + v * BAMBOO_LEAVES.length + BAMBOO_LEAVES.indexOf(leaves)
    BAMBOO.push({
      id, key: bambooKey(v, leaves), name: 'Bamboo',
      all: bambooTexture(leaves), shape: bambooShapeKey(v, leaves),
      // Bare canes sit on the opaque page: their uvs read only the stalk's side and caps, which every set fills.
      ...(leaves === 'none' ? {} : { alpha: true, cutout: true }),
      hardness: T(1, false),
      // Every cane drops the canonical id so items.js reuses the existing bamboo item.
      drops: BAMBOO_ID,
    })
  }
}
BAMBOO.push({
  id: BAMBOO_ID + BAMBOO_VARIANTS * BAMBOO_LEAVES.length,
  key: 'bamboo_sapling', name: 'Bamboo', all: 'bamboo_stage0',
  shape: BAMBOO_SAPLING_SHAPE, alpha: true, cutout: true,
  hardness: T(0, false),
  drops: BAMBOO_ID,
})

export const BAMBOO_BLOCK_ID = BAMBOO_ID

/*
 * Ground plants (vanilla cross / tinted_cross, see PLANT_SHAPES in blockMeshes.js). Textures from Pixel
 * Perfection CE (short_grass.png renamed from grass.png). Grass and ferns take the grass tint, lily pad 0x208030.
 * Double plants are two ids with `_top` dropping the lower. Hardness 0.
 */
const LILY_PAD_TINT = [0x20, 0x80, 0x30]
// Id 700 is reserved for src/portals.js. 998..1999 is the item range (items.js ITEM_BASE = 1000); blocks skip it.
const ITEM_RANGE = [998, 1999]
const RESERVED_IDS = new Set([700,
  ...Array.from({ length: ITEM_RANGE[1] - ITEM_RANGE[0] + 1 }, (_, i) => ITEM_RANGE[0] + i)])
const PLANT_ID = BAMBOO_ID + BAMBOO_VARIANTS * BAMBOO_LEAVES.length + 1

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

// Connected blocks: 16 ids per material, one per N/S/E/W mask (blockMeshes.js). Mask 0 is canonical. Hardness from vanilla.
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

const CONNECT_OF = new Map()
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

// Bamboo fence uses the standard fence model (docs/fidelity/CHECKLIST.md). Stained panes are blended, not cutout.
const CONNECTED_FAMILIES_2 = [
  [2050, 'pale_oak_fence', 'Pale Oak Fence', 'pale_oak_planks', T(2, false), 'wood_fence', ['wood_fence']],
  [2066, 'crimson_fence', 'Crimson Fence', 'crimson_planks', T(2, false), 'wood_fence', ['wood_fence']],
  [2082, 'warped_fence', 'Warped Fence', 'warped_planks', T(2, false), 'wood_fence', ['wood_fence']],
  [2098, 'bamboo_fence', 'Bamboo Fence', 'bamboo_planks', T(2, false), 'wood_fence', ['wood_fence']],
  ...DYES.map(([c, C], i) => [2114 + 16 * i, `${c}_stained_glass_pane`, `${C} Stained Glass Pane`,
    `${c}_stained_glass`, T(0.3, false), 'pane', ['pane', 'wall'],
    { translucent: true, tex: { edge: `${c}_stained_glass_pane_top` } }]),
]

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

// Walls: 64 ids per material (wallState mask + 16*tall + 32*post). State 32 is canonical. Walls join walls, panes, bars and full cubes.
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

const CARPETS = DYES.map(([c, C], i) => ({
  id: 902 + i, key: `${c}_carpet`, name: `${C} Carpet`, all: `${c}_wool`,
  shape: 'carpet', hardness: T(0.1, false),
}))

// Part 3 blocks; geometry in blockMeshes.js, hardness from Blocks.java.
const PART3_FIRST_ID = WALL_FIRST_ID + WALL_SOURCES.length * 64
const OPPOSITE_FACING = { north: 'south', south: 'north', east: 'west', west: 'east' }
const supportOf = (facing) => FACINGS[facing].map(v => (v ? -v : 0))
const PART3 = []
const PART3_SUPPORT = []
let part3Next = PART3_FIRST_ID
const part3Take = (n) => { const at = part3Next; part3Next += n; return at }

// Ladders: four facings, all dropping LADDER_ID. The Ladder item keeps its item id and `places` this.
export const LADDER_ID = part3Take(4)
SIGN_FACINGS.forEach((f, i) => {
  PART3.push({
    id: LADDER_ID + i, key: `ladder_${f}`, name: 'Ladder', all: 'ladder', alpha: true,
    cutout: true, shape: ladderShapeKey(f), hardness: T(0.4, false), climbable: true,
    drops: LADDER_ID,
  })
  PART3_SUPPORT.push([LADDER_ID + i, supportOf(f)])
})
NON_CUBE_VARIANTS.set(LADDER_ID, (facing, _half, normal) => {
  // Floor or ceiling clicks hang it on the wall the player looks at (LadderBlock).
  const f = facingFromNormal(normal) ?? OPPOSITE_FACING[facing]
  return LADDER_ID + SIGN_FACINGS.indexOf(f)
})

const SNOW_LAYER_ID = part3Take(8)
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

const PRESSURE_PLATE_ID = part3Take(PLATE_SOURCES.length + 2)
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

const BUTTON_CANONICAL = BUTTON_STATES.findIndex(([a, b]) => a === 'floor' && b === 'south')
const BUTTON_ID = part3Take(PLATE_SOURCES.length * BUTTON_STATES.length)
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

const GATE_STATES = SIGN_FACINGS.flatMap(f => [[f, false], [f, true]])
const GATE_CANONICAL = GATE_STATES.findIndex(([f, o]) => f === 'south' && !o)
const FENCE_GATE_ID = part3Take(PLANK_WOODS.length * GATE_STATES.length)
const OPENABLE = new Map()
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
  NON_CUBE_VARIANTS.set(base + GATE_CANONICAL, (facing) =>
    base + GATE_STATES.findIndex(([f, o]) => f === facing && !o))
})
const gateId = (base, facing, open) => base + GATE_STATES.findIndex(([f, o]) => f === facing && o === open)

// Trapdoors: 16 states, north bottom closed is the item. Iron does not open by hand.
const TRAPDOOR_WOODS = [
  ['oak', 'Oak'], ['spruce', 'Spruce'], ['birch', 'Birch'], ['jungle', 'Jungle'], ['acacia', 'Acacia'],
  ['dark_oak', 'Dark Oak'], ['crimson', 'Crimson'], ['warped', 'Warped'], ['iron', 'Iron'],
]
const TRAPDOOR_ID = part3Take(TRAPDOOR_WOODS.length * TRAPDOOR_STATES.length)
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
  // TrapDoorBlock: a side click faces the clicked face and splits on hit height.
  NON_CUBE_VARIANTS.set(base, (facing, half, normal) => {
    const f = facingFromNormal(normal) ?? OPPOSITE_FACING[facing]
    return base + TRAPDOOR_STATES.findIndex(([a, h, o]) => a === f && h === half && !o)
  })
})
const trapdoorId = (base, facing, half, open) =>
  base + TRAPDOOR_STATES.findIndex(([a, h, o]) => a === facing && h === half && o === open)

const RAIL_ID = part3Take(2)
PART3.push(
  { id: RAIL_ID, key: 'rail', name: 'Rail', all: 'rail', alpha: true, cutout: true, flatItem: true,
    shape: 'rail_north_south', hardness: T(0.7, false) },
  { id: RAIL_ID + 1, key: 'rail_east_west', name: 'Rail', all: 'rail', alpha: true, cutout: true,
    shape: 'rail_east_west', hardness: T(0.7, false), drops: RAIL_ID },
)
PART3_SUPPORT.push([RAIL_ID, [0, -1, 0]], [RAIL_ID + 1, [0, -1, 0]])
NON_CUBE_VARIANTS.set(RAIL_ID, (facing) => (facing === 'north' || facing === 'south' ? RAIL_ID : RAIL_ID + 1))

// Part 4 blocks; geometry in blockMeshes.js, hardness from Blocks.java.

// Doors: 32 states (facing x hinge x open x half). installPart4 places and removes the upper half.
const DOOR_WOODS = [...PLANK_WOODS, ['iron', 'Iron']]
const DOOR_STATES = SIGN_FACINGS.flatMap(f => ['left', 'right'].flatMap(h =>
  [false, true].flatMap(o => ['lower', 'upper'].map(half => [f, h, o, half]))))
const DOOR_ID = part3Take(DOOR_WOODS.length * DOOR_STATES.length)
export const DOOR_OF = new Map()
const doorId = (base, facing, hinge, open, half) =>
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
      ...(s === 0 ? { flatItem: true, flatFrom: 'item' } : { drops: base }),
    })
    if (half === 'lower') PART3_SUPPORT.push([base + s, [0, -1, 0]])
  })
  NON_CUBE_VARIANTS.set(base, (facing) => doorId(base, facing, 'left', false, 'lower'))
})

const TRAPDOOR_WOODS_2 = [['mangrove', 'Mangrove'], ['cherry', 'Cherry'], ['pale_oak', 'Pale Oak'], ['bamboo', 'Bamboo']]
const TRAPDOOR_ID_2 = part3Take(TRAPDOOR_WOODS_2.length * TRAPDOOR_STATES.length)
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

// Lanterns hang when placed against a block's underside. Light 15, soul 10.
const LANTERN_ID = part3Take(4)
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

const SOUL_TORCH_ID = part3Take(5)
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

const LEVER_STATES = LEVER_POSITIONS.flatMap(([face, f]) => [[face, f, false], [face, f, true]])
const LEVER_CANONICAL = LEVER_STATES.findIndex(([a, b, on]) => a === 'floor' && b === 'north' && !on)
const LEVER_ID = part3Take(LEVER_STATES.length)
const leverId = (face, facing, on) =>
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
NON_CUBE_VARIANTS.set(LEVER_ID + LEVER_CANONICAL, (facing, _h, normal) => {
  const wall = facingFromNormal(normal)
  return wall ? leverId('wall', wall, false) : leverId(normal[1] < 0 ? 'ceiling' : 'floor', facing, false)
})

// Crops: one id per sprite. Seeds and produce items place stage 0. Need farmland (SUPPORT_RULES).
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

const SAPLINGS = ['oak', 'spruce', 'birch', 'jungle', 'acacia', 'dark_oak', 'cherry', 'pale_oak']
const SAPLING_ID = part3Take(SAPLINGS.length)
SAPLINGS.forEach((w, i) => {
  PART3.push({
    id: SAPLING_ID + i, key: `${w}_sapling`, name: `${titleOf(w)} Sapling`, all: `${w}_sapling`,
    alpha: true, cutout: true, shape: PLANT_SHAPES.grass, flatItem: true, hardness: T(0, false),
  })
  PART3_SUPPORT.push([SAPLING_ID + i, [0, -1, 0]])
})

// Sugar cane drops itself so the existing items.js item places it. Support per SugarCaneBlock.canSurvive.
export const SUGAR_CANE_ID = part3Take(1)
PART3.push({
  id: SUGAR_CANE_ID, key: 'sugar_cane_block', name: 'Sugar Cane', all: 'sugar_cane', alpha: true,
  cutout: true, shape: PLANT_SHAPES.tall, tint: GRASS, hardness: T(0, false), drops: SUGAR_CANE_ID,
})

// Farmland is a 15 px box. Hoe tills per HoeItem.TILLABLES. Moisture and trampling are not modelled.
const FARMLAND_ID = part3Take(1)
PART3.push({
  id: FARMLAND_ID, key: 'farmland', name: 'Farmland', top: 'farmland', side: 'dirt', bottom: 'dirt',
  shape: 'farmland', hardness: T(0.6, false),
})

// Support rules beyond a solid neighbour: CropBlock.mayPlaceOn and SugarCaneBlock.canSurvive.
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
function sugarCaneSupported(get, x, y, z) {
  const below = get(x, y - 1, z)
  if (below === SUGAR_CANE_ID) return true
  if (!CANE_SOIL.has(keyOfId(below))) return false
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    if (isWaterKey(keyOfId(get(x + dx, y - 1, z + dz)))) return true
  }
  return false
}
SUPPORT_RULES.set(SUGAR_CANE_ID, sugarCaneSupported)

const TILLS = { grass: 'farmland', dirt: 'farmland', dirt_path: 'farmland', coarse_dirt: 'dirt', rooted_dirt: 'dirt' }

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

// Pressed ids. Buttons spring back after 30 ticks (wood) or 20 (stone). Plates release 20 ticks after leaving, 10 when weighted.
const PRESSED_OF = new Map()
const UNPRESSED_OF = new Map()
const PRESSED_BUTTON_ID = part3Take(PLATE_SOURCES.length * BUTTON_STATES.length)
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
const PRESSED_PLATE_ID = part3Take(PLATE_ALL.length)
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

// In-wall gate twins sit 3 px lower, same state order so the toggle works.
const GATE_IN_WALL_ID = part3Take(PLANK_WOODS.length * GATE_STATES.length)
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

function pressButton(noa, id, pos) {
  const pressed = PRESSED_OF.get(id)
  if (pressed && UNPRESSED_OF.get(pressed).kind === 'button') {
    noa.setBlock(pressed, ...pos)
    return true
  }
  return UNPRESSED_OF.get(id)?.kind === 'button'
}

// Counted in 50 ms vanilla ticks from the tick's dt, so a throttled page does not release early.
const pressedAt = new Map() // "x,y,z" -> { ticksLeft }
function installPressing(noa) {
  const PLATE_IDS = new Set([...PRESSED_OF.entries()].filter(([, p]) => UNPRESSED_OF.get(p).kind === 'plate').map(([u]) => u))
  noa.on('tick', (dt = 1000 / 30) => {
    const vt = dt / 50
    // TOUCH_AABB is x/z 1..15 px, y 0..4 px.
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
  const inner = noa.setBlock.bind(noa)
  noa.setBlock = (id, x, y, z) => {
    const r = inner(id, x, y, z)
    const u = UNPRESSED_OF.get(id)
    if (u && u.kind === 'button') pressedAt.set(`${x},${y},${z}`, { ticksLeft: u.ticks })
    return r
  }
}

for (const [id, off] of PART3_SUPPORT) BLOCK_SUPPORT.set(id, off)

// A gate opened from its far side swings away from the player (FenceGateBlock).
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

function useDoor(noa, id, pos) {
  const d = DOOR_OF.get(id)
  if (!d || d.iron) return false
  noa.setBlock(doorId(d.base, d.facing, d.hinge, !d.open, d.half), ...pos)
  return true
}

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

const LEFT_OF = { south: 'east', east: 'north', north: 'west', west: 'south' }
const RIGHT_OF = { south: 'west', west: 'north', north: 'east', east: 'south' }

// DoorBlock.getHinge. `click` is the hit point's [x, z] inside the cell, or null for a command.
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
  // Vanilla uses +x east; this world's +x is west, so the x step and offset flip.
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

// Part 6 ids are 5119..5999 (asserted below).
const PART6_LIMIT = 5999

const SIGN_OF = new Map()
for (let s = 0; s < SIGN_SEGMENTS; s++) SIGN_OF.set(STANDING_SIGN(s), { wood: 'oak', kind: 'standing', segment: s })
for (const f of SIGN_FACINGS) SIGN_OF.set(WALL_SIGN.get(f), { wood: 'oak', kind: 'wall', facing: f })

const SIGN_BASE = { oak: SIGN_ID }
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
 * Hanging signs: 8 ids per wood (4 ceiling, 4 wall). The 16 attached ceiling rotations live at
 * ATTACHED_HANGING_BASE at the end of the id space. Placement transcribes vanilla 1.21.8
 * HangingSignItem, WallHangingSignBlock and CeilingHangingSignBlock.
 */
const STRIPPED = (w) => (w === 'crimson' || w === 'warped' ? `stripped_${w}_stem`
  : w === 'bamboo' ? 'stripped_bamboo_block' : `stripped_${w}_log`)
export const HANGING_SIGN_BASE = {}
export const ATTACHED_HANGING_BASE = {}
const HANGING_WOODS = PLANK_WOODS
const axisOf = (f) => (FACINGS[f][0] ? 'x' : 'z')
const hangingDirection = (sg) => (sg.segment === undefined ? sg.facing
  : sg.segment % 4 === 0 ? SIGN_FACINGS.find(f => {
    const n = segmentNormal(sg.segment)
    return FACINGS[f][0] === n[0] && FACINGS[f][2] === n[2]
  }) : null)
function nearestLooking(heading, pitch) {
  const cp = Math.cos(pitch ?? 0)
  const v = [Math.sin(heading ?? 0) * cp, -Math.sin(pitch ?? 0), Math.cos(heading ?? 0) * cp]
  const dirs = [['up', [0, 1, 0]], ['down', [0, -1, 0]], ...SIGN_FACINGS.map(f => [f, FACINGS[f]])]
  return dirs.map(([d, u]) => [d, u[0] * v[0] + u[1] * v[1] + u[2] * v[2]])
    .sort((a, b) => b[1] - a[1]).map(([d]) => d)
}
const fullFace = (ctx, x, y, z) => {
  const id = ctx.get(x, y, z)
  return !CONNECT_OF.has(id) && ctx.solid(id)
}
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
const hangingCeilingSupported = (get, x, y, z, solidAt) => {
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
      const dir = facing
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
    // Nothing can hold it, so installAttachment pops it as an item.
    return ceilingState()
  })
}

// Banners use the dye colour's wool for the flag. Placement is the sign's.
const BANNER_BASE = {}
const BANNER_OF = new Map()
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

// Beds: foot where clicked, head one block ahead. Breaking either half drops one bed. Sleeping is not modelled.
const BED_OF = new Map()
const BED_BASE = {}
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

// Chests: 4 facings x single/pos/neg x 4 lid stages. Adjacent singles with the same facing join.
const CHEST_STAGES = CHEST_LID_DEGREES.length
const CHEST_ID = part3Take(SIGN_FACINGS.length * CHEST_KINDS.length * CHEST_STAGES)
const CHEST_OF = new Map()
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
const CHEST_SIDE = { south: [1, 0, 0], north: [-1, 0, 0], west: [0, 0, -1], east: [0, 0, 1] }

// Rails: no redstone, so powered, detector and activator use the unpowered textures.
const RAIL_TYPES = [['rail', 'Rail'], ['powered_rail', 'Powered Rail'],
  ['detector_rail', 'Detector Rail'], ['activator_rail', 'Activator Rail']]
const RAIL_OF = new Map()
const RAIL_BASE = { rail: RAIL_ID }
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
const railId = (type, shape) => RAIL_ID_OF.get(`${type}:${shape}`) ?? null
// Connection rule transcribed from vanilla RailState. Removing a rail reshapes nothing.
const RAIL_CONNS = {
  north_south: [['north', 0], ['south', 0]], east_west: [['east', 0], ['west', 0]],
  ascending_north: [['north', 1], ['south', 0]], ascending_south: [['south', 1], ['north', 0]],
  ascending_east: [['east', 1], ['west', 0]], ascending_west: [['west', 1], ['east', 0]],
  south_east: [['south', 0], ['east', 0]], south_west: [['south', 0], ['west', 0]],
  north_west: [['north', 0], ['west', 0]], north_east: [['north', 0], ['east', 0]],
}
const isRailAt = (get, x, y, z) => RAIL_OF.has(get(x, y, z))
function railNear(get, x, y, z) {
  for (const dy of [0, 1, -1]) if (isRailAt(get, x, y + dy, z)) return [x, y + dy, z]
  return null
}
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
function railCanJoin(get, nb, x, z) {
  const conns = railConnections(get, ...nb)
  return conns.length !== 2 || conns.some(([dir]) => {
    const [dx, , dz] = FACINGS[dir]
    return nb[0] + dx === x && nb[2] + dz === z
  })
}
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
function railShapeAt(get, x, y, z) {
  const r = RAIL_OF.get(get(x, y, z))
  if (!r) return null
  const join = (dir) => {
    const [dx, , dz] = FACINGS[dir]
    const nb = railNear(get, x + dx, y, z + dz)
    return !!nb && railCanJoin(get, nb, x, z)
  }
  return railShapeFor(get, x, y, z, r.type, join('north'), join('south'), join('west'), join('east'), true) ?? r.shape
}
function railShapeJoined(get, nb, x, z) {
  const r = RAIL_OF.get(get(...nb))
  const dirs = new Set(railConnections(get, ...nb).map(([d]) => d))
  for (const d of SIGN_FACINGS) {
    const [dx, , dz] = FACINGS[d]
    if (nb[0] + dx === x && nb[2] + dz === z) dirs.add(d)
  }
  return railShapeFor(get, ...nb, r.type, dirs.has('north'), dirs.has('south'), dirs.has('west'), dirs.has('east'), false) ?? r.shape
}

let part6Sounds = null
export const setPart6Sounds = (s) => { part6Sounds = s }
const chestAnim = new Map() // "x,y,z" -> +1 opening / -1 closing

// Ordered as the screen shows them: the 'pos' half (vanilla's right) on top.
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

export function setChestLid(noa, cells, open) {
  for (const p of cells) if (CHEST_OF.has(noa.getBlock(...p))) chestAnim.set(p.join(','), open ? 1 : -1)
  const at = cells[0]
  if (at) part6Sounds?.play(open ? 'chestOpen' : 'chestClose', null, [at[0] + 0.5, at[1] + 0.5, at[2] + 0.5])
}

export const isChestId = (id) => CHEST_OF.has(id)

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
  // ChestLidController moves openness 0.1 a tick.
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

export const placementVariant = (base, facing, normal = null, heading = 0, pitch = 0, ctx = null) =>
  NON_CUBE_VARIANTS.get(base)?.(facing, 'bottom', normal, heading, pitch, ctx) ?? base

// No beacon texture ships, so it uses diamond_block. src/beam.js draws the beam.
export const BEACON_ID = part3Take(1)
const BEACON_FACE = 'diamond_block'
PART3.push({
  id: BEACON_ID, key: 'beacon', name: 'Beacon', all: BEACON_FACE, hardness: T(3, false),
  faces: orientCube({ west: BEACON_FACE, east: BEACON_FACE, up: BEACON_FACE, down: BEACON_FACE, south: BEACON_FACE, north: BEACON_FACE }),
})

// Vanilla's invisible `light` block, level 15 (blockLight.js EMISSION).
export const LIGHT_ID = part3Take(1)
PART3.push({ id: LIGHT_ID, key: 'light', name: 'Light', invisible: true, passable: true, hardness: Infinity })

for (const [id, off] of PART3_SUPPORT) BLOCK_SUPPORT.set(id, off)
if (part3Next - 1 > PART6_LIMIT) throw new Error(`blocks part 6 ran past ${PART6_LIMIT}: ${part3Next - 1}`)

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

// Block.isExceptionForConnection: fences and panes do not join these.
const CONNECT_EXCLUDE = new Set(BLOCK_TYPES
  .filter(b => /_leaves$|^(barrier|pumpkin|carved_pumpkin|jack_o_lantern|melon)$/.test(b.baseKey ?? b.key))
  .map(b => b.id))

// noa fills id gaps with untextured filler blocks, so ids must be contiguous from 1.
{
  let want = 1
  for (const def of BLOCK_TYPES) {
    while (RESERVED_IDS.has(want)) want++
    if (def.id === FACING_FIRST_ID && want < FACING_FIRST_ID) want = FACING_FIRST_ID
    if (def.id !== want) throw new Error(`block id gap at "${def.key}": expected ${want}, got ${def.id}`)
    want++
  }
}

export const BLOCK_BY_ID = new Map(BLOCK_TYPES.map(b => [b.id, b]))

export const CLIMBABLE = new Set(BLOCK_TYPES.filter(b => b.climbable).map(b => b.id))

// Only blocks with non-default friction or speed factor. A miss means ordinary ground (0.6 / 1.0).
export const SURFACE_PHYSICS = new Map(
  BLOCK_TYPES
    .filter(b => b.friction !== undefined || b.speedFactor !== undefined)
    .map(b => [b.id, { friction: b.friction ?? 0.6, speedFactor: b.speedFactor ?? 1 }]))

// noa reads 3 entries as [top, bottom, sides] and 6 as per-face.
export function faceMaterials(def) {
  // noa's slots are [+x, -x, +y, -y, +z, -z], and this world's +x is west.
  const f = def.faces
  if (f) return [f.west, f.east, f.up, f.down, f.south, f.north]
  if (def.all) return [def.all, def.all, def.all, def.all, def.all, def.all]
  const { top, bottom, side, front } = def
  if (!front) return [side, side, top, bottom, side, side]
  return [side, side, top, bottom, front, side]
}

function textureNames(def) {
  const out = faceMaterials(def).filter(Boolean)
  for (const n of Object.values(def.tex ?? {})) out.push(n)
  return out
}

// Slot lookup order: `def.tex`, a plain field, `def.all`, then `def.side`.
function shapeTextures(def, boxes) {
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

export function iconFaces(def) {
  return { top: def.all || def.top, side: def.all || def.side }
}

// One paged atlas (sampler2DArray) instead of ~450 materials. Pages are capped well under WebGL2's guaranteed 256 layers.

const ATLAS_PAGE_SIZE = 128

// Materials with fractional alpha, which must blend. A declaration because the browser cannot read PNGs; build-textures.mjs asserts it (assertAlphaClasses).
const TRANSLUCENT = new Set([
  'water_still', 'ice', 'slime_block', 'tinted_glass',
  ...['white', 'orange', 'magenta', 'light_blue', 'yellow', 'lime', 'pink',
    'gray', 'light_gray', 'cyan', 'purple', 'blue', 'brown', 'green', 'red',
    'black'].map(c => `${c}_stained_glass`),
])

/*
 * Three page classes: opaque, cutout, blend. Blending in Babylon turns off ALPHATEST and depth write
 * (Material._shouldTurnAlphaTestOn, setAlphaMode), so cutout leaves must not share a page with water.
 * Matches vanilla 1.21.8 CUTOUT_MIPPED vs TRANSLUCENT pipelines.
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
    // Invisible blocks have no textures; faceMaterials would yield undefined names.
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
 * `hasAlpha` means the art has an alpha channel (buys the cutout); `blend` means it goes through the transparent pass.
 * @type {{ file: string, names: string[], hasAlpha: boolean, blend: boolean }[]}
 */
export const ATLAS_PAGES =
  page(blendNames, { hasAlpha: true, blend: true },
    page(cutoutNames, { hasAlpha: true, blend: false },
      page(opaqueNames, { hasAlpha: false, blend: false }, [])))

export const MATERIALS = ATLAS_PAGES.flatMap(p => p.names)

// Keyed by material, not block, because tinting is per face.
export const MATERIAL_RECIPES = {
  grass_block_top: { tint: GRASS },
  // Vanilla composites the tinted fringe as an overlay; flattening it keeps grass opaque.
  grass_block_side: { overlay: 'grass_block_side_overlay', overlayTint: GRASS },
}

// Bamboo textures composed from a base plus a stamped column stripe (see the bamboo section).
for (const leaves of ['small', 'large']) {
  MATERIAL_RECIPES[`bamboo_stalk_${leaves}_leaves`] = {
    base: `bamboo_${leaves}_leaves`,
    // The stalk's side (columns 0..3, vanilla layout) lands on columns 6..9, where the leafy cane's uvs read it.
    stripe: { from: 'bamboo_stalk', from0: 0, x0: 6, x1: 9 },
  }
}
for (const def of BLOCK_TYPES) {
  if (def.tint) MATERIAL_RECIPES[def.all] = { tint: def.tint }
  // Merged, not assigned, so water keeps its tint.
  if (def.alphaLevel) (MATERIAL_RECIPES[def.all] ??= {}).alpha = def.alphaLevel
}

// CE ships orange birch leaves; `regrey` takes them back to luminance before vanilla's birch tint.
MATERIAL_RECIPES.birch_leaves.regrey = true

for (const [name, r] of ORIENTED_TEXTURES) MATERIAL_RECIPES[name] = { base: r.base, orient: r.orient }

/*
 * noa builds terrain materials lazily per atlas page, so flags are set from the scene's new-material observable.
 * Pages with holes are double-sided; only the blend page reads alpha from the diffuse texture.
 */
function installAlphaPageMaterials(noa) {
  // noa's mesher skips faces between same-id voxels, so a canopy is a hollow shell; double-siding stands in for the interior.
  const doubleSided = ATLAS_PAGES.filter(p => p.hasAlpha).map(p => p.file)
  const alphaFiles = ATLAS_PAGES.filter(p => p.blend).map(p => p.file)
  const scene = noa.rendering.getScene()

  const waiting = new Set()

  scene.onNewMaterialAddedObservable.add((mat) => {
    // `terrain-textured-<blockMatID>` from noa's terrainMaterials.js.
    if (!mat.name.startsWith('terrain-textured-')) return
    const url = noa.registry.getMaterialData(+mat.name.split('-')[2])?.texture
    if (!url) return
    if (doubleSided.some(f => url.endsWith(f))) mat.backFaceCulling = false
    if (alphaFiles.some(f => url.endsWith(f))) waiting.add(mat)
  })

  /*
   * noa never sets useAlphaFromDiffuseTexture (StandardMaterial defaults it false), so water rendered opaque.
   * Set on the next render, not in the observable: StandardMaterial's field initialisers run after
   * scene.addMaterial and would overwrite it. freeze() does not block the first prepareDefines.
   */
  scene.onBeforeRenderObservable.add(() => {
    if (waiting.size === 0) return
    for (const mat of waiting) mat.useAlphaFromDiffuseTexture = true
    waiting.clear()
  })

}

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

  // `shapeById` is the one state both renderer and collision read, so they cannot disagree.
  const scene = noa.rendering.getScene()
  const materialFor = createMaterialCache(noa)
  const shapeById = []
  // Ids drawn but never collided, from blockMeshes.js PASS_THROUGH_SHAPES.
  const passThrough = new Set()
  const collisionOverride = []

  const ids = {}
  for (const def of BLOCK_TYPES) {
    if (def.shape) {
      const boxes = SHAPE_BOXES[def.shape]
      if (!boxes) throw new Error(`block "${def.key}" wants unknown shape "${def.shape}"`)
      shapeById[def.id] = boxes
      if (PASS_THROUGH_SHAPES.has(def.shape)) passThrough.add(def.id)
      // Rotated meshes come from unrotated boxes, so a rotated shape must not collide.
      if (SHAPE_ROTATION[def.shape] && !passThrough.has(def.id)) {
        throw new Error(`rotated shape "${def.shape}" must be pass-through, or its collision is a lie`)
      }
      const { names, columns } = shapeTextures(def, boxes)
      if (COLLISION_BOXES[def.shape]) collisionOverride[def.id] = COLLISION_BOXES[def.shape]
      ids[def.key] = noa.registry.registerBlock(def.id, {
        // No `material`: noa's mesher would draw a full cube over the custom mesh.
        // solid:false hands collision to blockMeshes.js; opaque:false keeps neighbour faces drawn.
        solid: false,
        opaque: false,
        // `cutout` is opt-in per block and keyed in the cache.
        // A placeholder; the real mesh is built on first use, see below.
        blockMesh: LAZY_MESH,
      })
      // Built lazily: building every shaped mesh up front created ~18,000 GL buffers and WebKit lost the context.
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
      // Solid, not opaque (so terrain faces stay drawn), no material. See BARRIER.
      ids[def.key] = noa.registry.registerBlock(def.id, { solid: !def.passable, opaque: false })
      continue
    }
    ids[def.key] = noa.registry.registerBlock(def.id, {
      material: faceMaterials(def),
      opaque: !def.alpha,
      // Lava is opaque on purpose: vanilla draws it on the solid layer.
      fluid: def.fluid === true,
      fluidDensity: def.fluidDensity,
      viscosity: def.viscosity,
    })
  }

  // Non-cube blocks are not solid, so the target check has to include them.
  const solidity = noa.registry.getBlockSolidity
  // Invisible blocks must not be targetable.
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
