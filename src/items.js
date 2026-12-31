import { BLOCK_TYPES, BLOCK_BY_ID, BAMBOO_BLOCK_ID, LADDER_ID, CROP_ID, SUGAR_CANE_ID } from './blocks.js'
import { MC } from './physics.js'

// Item registry. `stack.id` is an item id; a block's item shares the block's id (pre-flattening style) and
// non-block items start at ITEM_BASE. Item ids are world data: append, never renumber.

/** Non-block item ids start here, clear of a growing block table. */
const ITEM_BASE = 1000

/** Minecraft's default stack size. Tools and armor override it to 1. */
const DEFAULT_STACK = 64

// Tool tiers (Tiers): `speed` is the mining multiplier, `level` the harvest tier. `attack` and `uses` are kept
// for wiki parity and read by nothing; toolOf returns only level and speed.
const TIERS = {
  wood: { level: 0, speed: 2, attack: 3, uses: 59 },
  stone: { level: 1, speed: 4, attack: 4, uses: 131 },
  iron: { level: 2, speed: 6, attack: 5, uses: 250 },
  gold: { level: 0, speed: 12, attack: 3, uses: 32 },
  diamond: { level: 3, speed: 8, attack: 6, uses: 1561 },
  netherite: { level: 4, speed: 9, attack: 7, uses: 2031 },
}

// Armor materials: defense points per piece and toughness (armor.js). Chainmail and netherite have no recipe.
const ARMOR_MATERIALS = {
  leather: { helmet: 1, chestplate: 3, leggings: 2, boots: 1, toughness: 0 },
  chainmail: { helmet: 2, chestplate: 5, leggings: 4, boots: 1, toughness: 0 },
  iron: { helmet: 2, chestplate: 6, leggings: 5, boots: 2, toughness: 0 },
  gold: { helmet: 2, chestplate: 5, leggings: 3, boots: 1, toughness: 0 },
  diamond: { helmet: 3, chestplate: 8, leggings: 6, boots: 3, toughness: 2 },
  netherite: { helmet: 3, chestplate: 8, leggings: 6, boots: 3, toughness: 3 },
}

/** The four armor slots, in the order the inventory sprite draws them. */
export const ARMOR_SLOTS = ['helmet', 'chestplate', 'leggings', 'boots']

// Vanilla keys are irregular (golden_, leather armor), and the key is the texture file name.
const TOOL_PREFIX = { wood: 'wooden', stone: 'stone', iron: 'iron', gold: 'golden', diamond: 'diamond', netherite: 'netherite' }

// Non-block items. `texture` is textures/item/<name>.png and defaults to the key.

const MATERIALS = [
  'stick', 'coal', 'charcoal', 'iron_ingot', 'gold_ingot', 'copper_ingot',
  'netherite_ingot', 'netherite_scrap', 'iron_nugget', 'gold_nugget',
  'diamond', 'emerald', 'lapis_lazuli', 'redstone', 'quartz', 'amethyst_shard',
  'raw_iron', 'raw_gold', 'raw_copper', 'flint', 'clay_ball', 'brick',
  'nether_brick', 'leather', 'string', 'feather', 'gunpowder', 'paper',
  'book', 'wheat', 'sugar_cane', 'bamboo', 'slime_ball',
].map(key => ({ key, name: titleCase(key) }))

// bamboo places the plant block. Joined here rather than via BLOCK_ITEMS so there is one Bamboo item and no
// ids renumber. `flat` because the vanilla model is item/generated.
Object.assign(MATERIALS.find(m => m.key === 'bamboo'),
  { places: BAMBOO_BLOCK_ID, flat: true })
Object.assign(MATERIALS.find(m => m.key === 'sugar_cane'),
  { places: SUGAR_CANE_ID, flat: true })

// Items with no placeable block. The torch moved out to a real block item, a deliberate one-time renumber.
const UNPLACEABLE = [
  // Art lives in block/ (models/item/ladder.json layer0 is block/ladder). Placeable now; stays here so ids hold.
  { key: 'ladder', name: 'Ladder', from: 'block', places: LADDER_ID, flat: true },
]

// No chest or shield: neither has a flat sprite in Minecraft (entity models).

// `model` is the vanilla item model parent; it sets the third-person display transform (DISPLAY in itemModel.js).
// Absent means item/generated.
const TOOLS = []
for (const [tier, prefix] of Object.entries(TOOL_PREFIX)) {
  for (const tool of ['pickaxe', 'axe', 'shovel', 'hoe', 'sword']) {
    TOOLS.push({ key: `${prefix}_${tool}`, name: `${titleCase(prefix)} ${titleCase(tool)}`, tier, tool, stack: 1, model: 'handheld' })
  }
}

const ARMOR = []
for (const [material, points] of Object.entries(ARMOR_MATERIALS)) {
  const prefix = material === 'gold' ? 'golden' : material
  for (const slot of ARMOR_SLOTS) {
    ARMOR.push({
      key: `${prefix}_${slot}`, name: `${titleCase(prefix)} ${titleCase(slot)}`,
      stack: 1,
      armor: { slot, material, points: points[slot], toughness: points.toughness },
    })
  }
}

const GEAR = [
  // Copied per item from vanilla; shears are handheld, bucket and bow are not.
  { key: 'shears', name: 'Shears', stack: 1, model: 'handheld' },
  { key: 'flint_and_steel', name: 'Flint and Steel', stack: 1, model: 'handheld' },
  { key: 'bucket', name: 'Bucket', stack: 16 },
  // Filled buckets stack to 1 (BucketItem); empties stack to 16. Vanilla has no fluid item.
  { key: 'water_bucket', name: 'Water Bucket', stack: 1 },
  { key: 'lava_bucket', name: 'Lava Bucket', stack: 1 },
  { key: 'bowl', name: 'Bowl' },
  // Vanilla's bow thirdperson override is not reproduced.
  { key: 'bow', name: 'Bow', stack: 1 },
  { key: 'arrow', name: 'Arrow' },
  // handheld_rod is handheld mirrored in Y and pushed 2 units out.
  { key: 'fishing_rod', name: 'Fishing Rod', stack: 1, model: 'handheld_rod' },
]

function titleCase(key) {
  return key.split('_').map(w => w[0].toUpperCase() + w.slice(1)).join(' ')
}

// Every block as an item, except fluids (vanilla has none), invisible blocks, and orientation variants: placement
// picks the variant (installPlacementOrientation), so a family exposes only its canonical slab and stair.
// A variant is a non-cube whose `drops` points elsewhere.
const isOrientationVariant = (b) => (b.shape !== undefined || b.baseKey !== undefined) && b.drops !== undefined

// Flat block items (torch, ladder, sign) are drawn as sprites, as vanilla's item/generated models do.
// Art resolves from block/ by default; `flatFrom: 'item'` when the item has its own texture.
const BLOCK_ITEMS = BLOCK_TYPES
  .filter(b => !b.fluid && !b.invisible && !isOrientationVariant(b))
  .map(b => ({
    id: b.id, key: b.key, name: b.name, places: b.id, block: b,
    ...(b.flatItem ? { flat: true, texture: b.flatTexture ?? b.key, from: b.flatFrom ?? 'block' } : {}),
  }))

// Food, vanilla 1.21 FoodProperties (nutrition, saturation). Appended last so no item renumbers.
const FOOD = [
  { key: 'beef', name: 'Raw Beef', food: { nutrition: 3, saturation: 1.8 } },
  { key: 'cooked_beef', name: 'Steak', food: { nutrition: 8, saturation: 12.8 } },
  { key: 'porkchop', name: 'Raw Porkchop', food: { nutrition: 3, saturation: 1.8 } },
  { key: 'cooked_porkchop', name: 'Cooked Porkchop', food: { nutrition: 8, saturation: 12.8 } },
  { key: 'mutton', name: 'Raw Mutton', food: { nutrition: 2, saturation: 1.2 } },
  { key: 'cooked_mutton', name: 'Cooked Mutton', food: { nutrition: 6, saturation: 9.6 } },
  { key: 'chicken', name: 'Raw Chicken',
    food: { nutrition: 2, saturation: 1.2 } },
  { key: 'cooked_chicken', name: 'Cooked Chicken', food: { nutrition: 6, saturation: 7.2 } },
  { key: 'egg', name: 'Egg', stack: 16 },
]

// Seeds place crop stage 0. Appended last so no item renumbers.
const SEEDS = [
  { key: 'wheat_seeds', name: 'Wheat Seeds', places: CROP_ID.wheat, flat: true },
  { key: 'carrot', name: 'Carrot', places: CROP_ID.carrots, flat: true, food: { nutrition: 3, saturation: 3.6 } },
  { key: 'potato', name: 'Potato', places: CROP_ID.potatoes, flat: true, food: { nutrition: 1, saturation: 0.6 } },
  { key: 'beetroot_seeds', name: 'Beetroot Seeds', places: CROP_ID.beetroots, flat: true },
  { key: 'beetroot', name: 'Beetroot', food: { nutrition: 1, saturation: 1.2 } },
]

const NON_BLOCK = [...MATERIALS, ...UNPLACEABLE, ...TOOLS, ...ARMOR, ...GEAR, ...FOOD, ...SEEDS]
  .map((def, i) => ({
    id: ITEM_BASE + i,
    places: 0,
    texture: def.texture ?? def.key,
    from: 'item',
    stack: DEFAULT_STACK,
    ...def,
  }))

export const ITEMS = [...BLOCK_ITEMS, ...NON_BLOCK]

const ITEM_BY_ID = new Map(ITEMS.map(i => [i.id, i]))
export const ITEM_BY_KEY = new Map(ITEMS.map(i => [i.key, i]))

// A duplicate key would make two items share a lookup slot.
if (ITEM_BY_KEY.size !== ITEMS.length) {
  const seen = new Set()
  const dupe = ITEMS.find(i => seen.has(i.key) || (seen.add(i.key), false))
  throw new Error(`duplicate item key "${dupe?.key}"`)
}

export const item = (id) => ITEM_BY_ID.get(id)

/** key -> id. Throws so a typo in a hardcoded recipe fails at load. */
export function itemId(key) {
  const def = ITEM_BY_KEY.get(key)
  if (!def) throw new Error(`no such item: "${key}"`)
  return def.id
}

export const itemPlaces = (id) => ITEM_BY_ID.get(id)?.places ?? 0

export const isBlockItem = (id) => itemPlaces(id) !== 0

// Falls back to the block name; F3 names targeted blocks that have no item (stair variants).
export const itemName = (id) =>
  ITEM_BY_ID.get(id)?.name ?? BLOCK_BY_ID.get(id)?.name ?? String(id)

export const stackMax = (id) => ITEM_BY_ID.get(id)?.stack ?? DEFAULT_STACK
export const foodOf = (id) => ITEM_BY_ID.get(id)?.food ?? null

function toolOf(id) {
  const def = ITEM_BY_ID.get(id)
  if (!def?.tool) return null
  const { level, speed } = TIERS[def.tier]
  return { tool: def.tool, tier: def.tier, level, speed }
}

export const armorOf = (id) => ITEM_BY_ID.get(id)?.armor ?? null

/** Item textures the build must produce, as { name, from }. Cube block items are absent; flat ones need a sprite. */
export const ITEM_TEXTURES = ITEMS
  .filter(i => i.texture)
  .map(({ texture, from, layers }) => ({ name: texture, from, layers }))

for (const i of BLOCK_ITEMS) {
  if (!BLOCK_BY_ID.has(i.places)) throw new Error(`item "${i.key}" places unknown block ${i.places}`)
}

// Mining, Player.getDestroySpeed and BlockState.getDestroyProgress:
// speed = tier speed if the tool suits the block (tier not checked), else 1
// ticks = ceil(rawHardness * (canHarvest ? 30 : 100) / speed), whole ticks
// Matches the wiki's stone row exactly. No enchantments, haste, underwater or mid-air penalty.

// Vanilla uses mineable/* tags, not shipped here, so derive from the key. Order matters: shovel and material
// rules before the requiresTool-means-pickaxe fallback.
const SHOVEL_KEYS = new Set([
  'grass', 'dirt', 'coarse_dirt', 'rooted_dirt', 'podzol', 'mycelium', 'mud',
  'gravel', 'sand', 'red_sand', 'clay', 'soul_sand', 'soul_soil', 'snow_block', 'farmland',
])
const AXE_KEYS = new Set([
  'planks', 'crafting_table', 'bookshelf', 'chiseled_bookshelf', 'barrel',
  'loom', 'cartography_table', 'fletching_table', 'smithing_table', 'jukebox',
  'note_block', 'beehive', 'bee_nest', 'melon', 'pumpkin', 'carved_pumpkin',
  'jack_o_lantern', 'brown_mushroom_block', 'red_mushroom_block',
  'mushroom_stem', 'bamboo_block', 'stripped_bamboo_block', 'bamboo_mosaic',
])
const HOE_KEYS = new Set([
  'hay_block', 'dried_kelp_block', 'sponge', 'wet_sponge', 'moss_block',
  'nether_wart_block', 'warped_wart_block', 'shroomlight', 'sculk',
  'sculk_catalyst', 'target',
])
const PICKAXE_KEYS = new Set(['ice', 'packed_ice', 'blue_ice'])

const endsWithAny = (key, parts) => parts.some(p => key.endsWith(p))

function toolForBlock(id) {
  const def = BLOCK_BY_ID.get(id)
  if (!def) return null
  const key = def.baseKey ?? def.key
  if (SHOVEL_KEYS.has(key) || key.endsWith('_concrete_powder')) return 'shovel'
  if (AXE_KEYS.has(key) || endsWithAny(key, ['_planks', '_log', '_wood', '_stem', '_hyphae'])) return 'axe'
  if (HOE_KEYS.has(key) || key.endsWith('_leaves')) return 'hoe'
  if (key.endsWith('_wool')) return 'shears'
  if (def.requiresTool || PICKAXE_KEYS.has(key)) return 'pickaxe'
  return null
}

// Harvest level from needs_stone/iron/diamond_tool tags; absent means level 0.
const NEEDS_STONE = new Set([
  'iron_ore', 'deepslate_iron_ore', 'iron_block', 'raw_iron_block',
  'lapis_ore', 'deepslate_lapis_ore', 'lapis_block',
])
const NEEDS_IRON = new Set([
  'gold_ore', 'deepslate_gold_ore', 'nether_gold_ore', 'gold_block', 'raw_gold_block',
  'redstone_ore', 'deepslate_redstone_ore',
  'diamond_ore', 'deepslate_diamond_ore', 'diamond_block',
  'emerald_ore', 'deepslate_emerald_ore', 'emerald_block',
])
const NEEDS_DIAMOND = new Set([
  'obsidian', 'crying_obsidian', 'netherite_block', 'ancient_debris', 'respawn_anchor',
])

function harvestLevel(id) {
  const def = BLOCK_BY_ID.get(id)
  const key = def?.baseKey ?? def?.key
  if (!key) return 0
  if (NEEDS_DIAMOND.has(key)) return 3
  if (NEEDS_IRON.has(key)) return 2
  if (NEEDS_STONE.has(key) || key.includes('copper')) return 1
  return 0
}

/** DiggerItem.getDestroySpeed. Swords read 1 here (vanilla's 1.5 and cobweb 15 do not apply). */
function destroySpeed(blockId, heldItemId) {
  const tool = toolOf(heldItemId)
  if (!tool) return 1
  return tool.tool === toolForBlock(blockId) ? tool.speed : 1
}

function canHarvest(blockId, heldItemId = 0) {
  const def = BLOCK_BY_ID.get(blockId)
  if (!def) return false
  if (!def.requiresTool) return true
  const tool = toolOf(heldItemId)
  if (!tool || tool.tool !== toolForBlock(blockId)) return false
  return tool.level >= harvestLevel(blockId)
}

/** Seconds to break; Infinity for bedrock. */
export function miningSeconds(blockId, heldItemId = 0) {
  const def = BLOCK_BY_ID.get(blockId)
  if (!def || !Number.isFinite(def.rawHardness)) return Infinity
  const ticks = def.rawHardness * (canHarvest(blockId, heldItemId) ? 30 : 100) /
    destroySpeed(blockId, heldItemId)
  // A hardness of 0 is one tick, not a division by zero.
  return Math.max(1, Math.ceil(ticks)) / MC.TICKS_PER_SECOND
}

// Drops. dropFor returns a loot table: pools (independent, each yields at most one stack) of alternatives
// { id, min, max, chance }, first passing alternative wins. Pure so tests can assert it; rollDrops does the
// randomness. Rules have no catch-all; unmatched blocks fail test/13-drops.spec.js. No enchantments here.

/** One alternative: `chance` of between `min` and `max` of the item `key`. */
const one = (key, min = 1, max = min, chance = 1) => ({ id: itemId(key), min, max, chance })

/** The block itself, honouring blocks.js's `drops`. */
const self = (def) => [[{ id: def.drops ?? def.id, min: 1, max: 1, chance: 1 }]]

const NOTHING = []

// Ore drops from the wiki. Deepslate variants share the row. Ancient debris drops itself (below).
const ORE_DROPS = {
  coal_ore: [one('coal')],
  iron_ore: [one('raw_iron')],
  copper_ore: [one('raw_copper', 2, 5)],
  gold_ore: [one('raw_gold')],
  redstone_ore: [one('redstone', 4, 5)],
  lapis_ore: [one('lapis_lazuli', 4, 9)],
  diamond_ore: [one('diamond')],
  emerald_ore: [one('emerald')],
  nether_gold_ore: [one('gold_nugget', 2, 6)],
  nether_quartz_ore: [one('quartz')],
}

// Built from the table keys so an unlisted ore is reported, not self-dropped.
const ORE_PATTERN = new RegExp(`^(deepslate_)?(${Object.keys(ORE_DROPS).join('|')})$`)

// Vanilla leaves roll sapling, apple and sticks; only sticks (2%) exist here.
const LEAF_DROPS = [[one('stick', 1, 2, 0.02)]]

const isShears = (heldItemId) => ITEM_BY_ID.get(heldItemId)?.key === 'shears'

// [pattern, drops, why]; drops is a loot table or (def, heldId) => table.
const DROP_RULES = [
  // Includes the fluid flow levels.
  [/^(water|lava)(_[1-7]|_falling)?$|^(barrier|bedrock|light)$/, NOTHING,
    'a fluid has no item (see BLOCK_ITEMS above), and neither the barrier, bedrock nor the invisible light is ever broken -- miningSeconds answers Infinity for bedrock'],

  [ORE_PATTERN, (def) => [ORE_DROPS[def.key.replace(/^deepslate_/, '')]],
    'an ore drops its mineral, not the ore block'],

  // Before the leaves rule. loot_table/blocks/bamboo.json: one bamboo per segment.
  [/^bamboo(_leaves_(small|large))?(_[1-3])?$|^bamboo_sapling$/, [[one('bamboo')]],
    'loot_table/blocks/bamboo.json: one bamboo item per segment, from the stalk and the sapling alike'],

  [/_leaves$/, (def, held) => (isShears(held) ? self(def) : LEAF_DROPS),
    'shears take the leaf block; a hand or an axe gets 2% sticks'],

  [/^(short_grass|fern|tall_grass|large_fern)(_top)?$|^dead_bush$/, NOTHING,
    'grass and ferns drop seeds (or nothing), and a dead bush sticks, in vanilla; there is no seed item here'],
  [/^(dandelion|poppy|blue_orchid|allium|azure_bluet|(red|orange|white|pink)_tulip|oxeye_daisy|cornflower|lily_of_the_valley|brown_mushroom|red_mushroom|lily_pad)$|^(lilac|rose_bush|peony)(_top)?$/, self,
    'a flower, a mushroom or a lily pad drops itself; a tall flower drops one, from either half'],

  [/^gravel$/, [[one('flint', 1, 1, 0.1), one('gravel')]],
    '10% flint, OTHERWISE the gravel back -- one roll, two outcomes'],
  [/^clay$/, [[one('clay_ball', 4)]], 'four clay balls'],
  [/^bookshelf$/, [[one('book', 3)]], 'three books; the six planks are lost'],

  [/^(glass|\w+_stained_glass)$/, NOTHING, 'glass shatters -- tinted glass is the exception, below'],
  [/^(ice|packed_ice|blue_ice)$/, NOTHING, 'ice melts to water without silk touch, and this world has no flowing source to leave'],
  [/^(sculk|sculk_catalyst)$/, NOTHING, 'sculk drops experience, not a block'],
  [/^bee_nest$/, NOTHING, 'the nest is destroyed and the bees come out angry'],
  [/^(brown|red)_mushroom_block$/, NOTHING,
    '0-2 mushrooms in vanilla (78% of the time zero), and there is no mushroom item here'],
  [/^mushroom_stem$/, NOTHING, 'the stem drops nothing even in vanilla'],

  [/^snow_block$/, NOTHING, 'four snowballs in vanilla; no snowball item in this palette'],
  [/^glowstone$/, NOTHING, '2-4 glowstone dust in vanilla; no dust item'],
  [/^sea_lantern$/, NOTHING, '2-3 prismarine crystals in vanilla; no crystal item'],
  [/^melon$/, NOTHING, '3-7 melon slices in vanilla; no slice item'],
  [/^beacon$/, self, 'loot_table/blocks/beacon.json: the beacon drops itself, to any tool or a hand'],

  [/^budding_amethyst$/, NOTHING, 'vanilla destroys it rather than let you move it'],
  [/^reinforced_deepslate$/, NOTHING, 'creative only in vanilla; it drops nothing to anything'],

  // Self-drops are enumerated by family, no catch-all, so unclaimed blocks show in unmappedDrops().
  [/_(slab|slab_top|stairs)$|_stairs_(north|south|east|west)_(top|bottom)$/, self,
    'every non-cube variant drops the family block blocks.js already points it at'],
  [/_fence(_\d+)?$|^iron_bars(_\d+)?$/, self,
    'a fence or iron bars drop the mask-0 item blocks.js points every connection mask at'],
  [/^(\w+_stained_)?glass_pane(_\d+)?$/, NOTHING, 'a glass pane, clear or stained, shatters like glass without silk touch'],
  [/_carpet$/, self, 'a carpet drops itself'],
  [/^ladder_(north|south|east|west)$/, [[one('ladder')]], 'a ladder drops the Ladder item from any facing'],
  [/^snow(_[2-8])?$/, NOTHING, 'snow layers drop snowballs in vanilla (with a shovel); no snowball item here'],
  [/_pressure_plate(_pressed)?$|_button(_\w+)?$|_fence_gate(_\w+)?$|_trapdoor(_\w+)?$|^rail(_east_west)?$/, self,
    'plates, buttons, gates, trapdoors and rails drop the canonical item blocks.js points every state at'],
  [/_door(_\w+)?$/, self, 'a door drops one door item from either half; the other half goes with it'],
  [/^(soul_)?lantern(_hanging)?$|^soul_torch$|^soul_wall_torch_(north|south|east|west)$|^lever(_\w+)?$/, self,
    'lanterns, soul torches and levers drop the canonical item from every state'],
  [/_sapling$/, self, 'a sapling drops itself'],
  [/^farmland$/, [[one('dirt')]], 'loot_table/blocks/farmland.json: dirt'],
  [/^sugar_cane_block$/, [[one('sugar_cane')]], 'loot_table/blocks/sugar_cane.json: one Sugar Cane'],
  [/^wheat_stage7$/, [[one('wheat')], [one('wheat_seeds', 0, 3)]], 'loot_table/blocks/wheat.json at age 7: wheat plus 0-3 seeds (fortune-free mean)'],
  [/^wheat_stage[0-6]$/, [[one('wheat_seeds')]], 'loot_table/blocks/wheat.json: an unripe crop gives its seed back'],
  [/^carrots_stage3$/, [[one('carrot', 1, 4)]], 'loot_table/blocks/carrots.json at age 7: 1-4 carrots'],
  [/^carrots_stage[0-2]$/, [[one('carrot')]], 'loot_table/blocks/carrots.json: one carrot before age 7'],
  [/^potatoes_stage3$/, [[one('potato', 1, 4)]], 'loot_table/blocks/potatoes.json at age 7: 1-4 potatoes (poisonous potato not modelled)'],
  [/^potatoes_stage[0-2]$/, [[one('potato')]], 'loot_table/blocks/potatoes.json: one potato before age 7'],
  [/^beetroots_stage3$/, [[one('beetroot')], [one('beetroot_seeds', 1, 3)]], 'loot_table/blocks/beetroots.json at age 3: a beetroot and seeds'],
  [/^beetroots_stage[0-2]$/, [[one('beetroot_seeds')]], 'loot_table/blocks/beetroots.json: the seed back before age 3'],
  [/_wall(_\d+)?$/, self, 'a wall drops the canonical wall item blocks.js points every state at'],
  [/^tinted_glass$/, self, 'the one glass that survives being broken -- vanilla exception, not an oversight'],
  // Wall variants' `drops` point at the floor torch.
  [/^torch$|^wall_torch_(north|south|east|west)$/, self,
    'a torch drops itself, from the floor or off a wall'],
  // Variants' `drops` point at oak_sign. The text is discarded, like vanilla.
  [/_(wall_)?(hanging_)?sign(_r\d+|_(north|south|east|west))?$|_(wall_)?banner(_r\d+|_(north|south|east|west))?$|_bed(_\w+)?$|^chest(_\w+)?$|_rail(_\w+)?$|^rail_\w+$/, self,
    'blocks part 6: every sign, hanging sign, banner, bed, chest and rail state drops its canonical item'],
  [/^oak_sign(_r\d+)?$|^oak_wall_sign_(north|south|east|west)$/, self,
    'a sign drops itself from the ground or off a wall, and forgets what it said'],
  // Variants drop `painting`. Painting.dropItem drops a bare item, so the picture is forgotten, like vanilla.
  [/^painting$|^painting_wall_(north|south|east|west)$/, self,
    'a painting drops itself off a wall, and forgets which picture it was'],
  [/^planks$|_planks$|_log$|_wood$|_stem$|_hyphae$|^bamboo_(planks|mosaic|block)$|^stripped_bamboo_block$/, self,
    'every wood: logs, planks, stems, hyphae and the bamboo set'],
  [/_wool$|_concrete$|_concrete_powder$|terracotta$/, self,
    'the dyed families -- wool, concrete, concrete powder, terracotta and glazed'],
  [/^(grass|dirt|coarse_dirt|rooted_dirt|podzol|mycelium|mud|sand|red_sand|soul_sand|soul_soil)$/, self,
    'soil and sediment -- grass, podzol and mycelium give dirt through their own `drops`'],
  [/stone|cobble|deepslate|^bricks$|_bricks?$|sandstone|andesite|diorite|granite|tuff|calcite|dripstone|basalt|netherrack|obsidian|magma_block|quartz|purpur|prismarine|_nylium$|bone_block|resin_block|packed_mud|amethyst_block|_froglight$/,
    self, 'the stone families: broken with a pickaxe, dropped whole'],
  [/^(coal|iron|gold|diamond|emerald|lapis|redstone|netherite)_block$|^raw_(iron|copper|gold)_block$|copper/,
    self, 'the mineral blocks, including all eleven copper states -- storage, so they drop whole'],
  [/^(moss_block|hay_block|dried_kelp_block|honeycomb_block|slime_block|sponge|wet_sponge|shroomlight|nether_wart_block|warped_wart_block|pumpkin|carved_pumpkin|jack_o_lantern|beehive)$/,
    self, 'the organic blocks -- a crafted beehive drops, unlike the wild nest above'],
  [/^(crafting_table|furnace|blast_furnace|smoker|chiseled_bookshelf|tnt|note_block|jukebox|redstone_lamp|target|observer|piston|sticky_piston|dispenser|dropper|barrel|loom|cartography_table|fletching_table|smithing_table|lodestone|respawn_anchor)$/,
    self, 'the crafted utility blocks -- you made it, you get it back'],
  // Ancient debris by name, not /_ore$/, so an unlisted ore still gets reported.
  [/^ancient_debris$/, self, 'ancient debris is smelted, not refined by mining'],
]

function dropRuleFor(key) {
  for (const [pattern, drops, why] of DROP_RULES) {
    if (pattern.test(key)) return { drops, why }
  }
  return null
}

const DROP_RULE_BY_KEY = new Map(BLOCK_TYPES.map(b => [b.key, dropRuleFor(b.baseKey ?? b.key)]))

export const dropRuleForKey = (key) => DROP_RULE_BY_KEY.get(key) ?? null

/** Every registered block no drop rule claims. */
export const unmappedDrops = () =>
  BLOCK_TYPES.filter(b => !DROP_RULE_BY_KEY.get(b.key)).map(b => b.key)

/** Loot table for breaking this block with this item: an array of pools, possibly empty. Pure. */
export function dropFor(blockId, heldItemId = 0) {
  if (!canHarvest(blockId, heldItemId)) return NOTHING
  const def = BLOCK_BY_ID.get(blockId)
  if (!def) return NOTHING
  const rule = DROP_RULE_BY_KEY.get(def.key)
  // Unclaimed drops itself rather than failing boot; unmappedDrops() keeps it visible.
  if (!rule) return self(def)
  return typeof rule.drops === 'function' ? rule.drops(def, heldItemId) : rule.drops
}

/**
 * Roll a loot table into { id, count } stacks. `random` is only drawn on a real decision
 * (chance < 1 or a range wider than one) so scripted test sequences line up.
 */
export function rollDrops(pools, random = Math.random) {
  const out = []
  for (const alternatives of pools) {
    for (const entry of alternatives) {
      // First passing alternative wins the pool.
      if (entry.chance < 1 && random() >= entry.chance) continue
      const spread = entry.max - entry.min
      const count = entry.min + (spread > 0 ? Math.floor(random() * (spread + 1)) : 0)
      out.push({ id: entry.id, count })
      break
    }
  }
  return out
}
