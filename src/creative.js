import { BLOCK_TYPES, BLOCK_BY_ID } from './blocks.js'
import { ITEMS, stackMax } from './items.js'

// Creative picker categorisation: ordered rules over the item key, no catch-all. uncategorisedItems() lists
// unclaimed items and test/31-creative.spec.js fails on a non-empty list.

// Vanilla 1.19.3+ tabs (minecraft.wiki/w/Creative), seven per row. Spawn Eggs, Operator Utilities and Saved
// Hotbars are omitted; `column` closes the gaps as vanilla does. Icons missing from this world are substituted.
// A declared tab with no items throws at load.
export const TABS = [
  { id: 'building_blocks', label: 'Building Blocks', row: 'top', column: 0, icon: 'bricks' },
  { id: 'colored_blocks', label: 'Colored Blocks', row: 'top', column: 1, icon: 'cyan_wool' },
  { id: 'natural_blocks', label: 'Natural Blocks', row: 'top', column: 2, icon: 'grass' },
  // Vanilla: Oak Sign.
  { id: 'functional_blocks', label: 'Functional Blocks', row: 'top', column: 3, icon: 'crafting_table' },
  { id: 'redstone_blocks', label: 'Redstone Blocks', row: 'top', column: 4, icon: 'redstone' },
  // Special tabs hold no category. Vanilla icon is Compass.
  { id: 'search', label: 'Search Items', row: 'top', column: 5, icon: 'bookshelf', special: 'search' },

  { id: 'tools_and_utilities', label: 'Tools & Utilities', row: 'bottom', column: 0, icon: 'diamond_pickaxe' },
  { id: 'combat', label: 'Combat', row: 'bottom', column: 1, icon: 'netherite_sword' },
  // Vanilla icon is a Golden Apple.
  { id: 'food_and_drinks', label: 'Food & Drinks', row: 'bottom', column: 2, icon: 'cooked_beef' },
  { id: 'ingredients', label: 'Ingredients', row: 'bottom', column: 3, icon: 'iron_ingot' },
  // Vanilla: Chest.
  { id: 'inventory', label: 'Survival Inventory', row: 'bottom', column: 4, icon: 'barrel', special: 'inventory' },
]

export const CATEGORY_TABS = TABS.filter(t => !t.special)

// First match wins. Each row is [pattern, tab, why], read off the wiki's per-tab lists. Non-cube families
// are stripped of their suffix and asked again, as in sounds.js.
const RULES = [
  // Non-blocks first, since they carry material names the block rules would claim.
  [/_(sword|bow)$|^(bow|arrow)$|_(helmet|chestplate|leggings|boots)$/, 'combat',
    'vanilla moved all armor into Combat in 1.19.3; swords, bows and arrows were already there'],
  [/_(pickaxe|axe|shovel|hoe)$|^(shears|flint_and_steel|bucket|water_bucket|lava_bucket|fishing_rod)$/,
    'tools_and_utilities',
    'Tools & Utilities: the five tool shapes plus shears, flint and steel, buckets and rods. '
    + 'The filled buckets are spelled out rather than matched as a `_bucket` suffix, because '
    + 'vanilla files the MILK bucket under Foods'],
  [/^(wheat_seeds|beetroot_seeds|\w+_sapling)$/, 'natural_blocks', 'vanilla lists seeds and saplings in Natural Blocks'],
  [/^(carrot|potato|beetroot)$/, 'food_and_drinks', 'Food & Drinks, as in vanilla'],
  [/_door$/, 'building_blocks', 'vanilla lists doors in Building Blocks beside the trapdoors and gates'],
  [/^(soul_)?lantern$|^soul_torch$/, 'functional_blocks', 'Functional Blocks, beside the torch'],
  [/^lever$/, 'redstone_blocks', 'Redstone Blocks, as in vanilla'],
  [/^(cooked_)?(beef|porkchop|mutton|chicken)$/, 'food_and_drinks',
    'the meats the passive mobs drop, raw and cooked, are Food & Drinks'],
  [/^egg$/, 'ingredients', 'vanilla files the egg under Ingredients'],
  [/^(stick|coal|charcoal|flint|clay_ball|leather|string|feather|gunpowder|paper|book|wheat|slime_bal)/,
    'ingredients', 'Ingredients holds every crafting material that is not a block'],
  [/^(iron|gold|copper|netherite)_(ingot|nugget|scrap)$|^raw_(iron|gold|copper)$/, 'ingredients',
    'ingots, nuggets and raw metal are Ingredients; their BLOCKS are Natural'],
  [/^(diamond|emerald|lapis_lazuli|redstone|quartz|amethyst_shard)$/, 'ingredients',
    'the bare gems and dusts are Ingredients; the blocks of them are Natural'],
  [/^(brick|nether_brick)$/, 'ingredients',
    'the brick ITEM, not `bricks` the block -- the singular key is the item'],
  [/^bowl$/, 'ingredients', 'vanilla files the empty bowl under Ingredients'],
  // Bamboo is a block now; sugar cane is not.
  [/^sugar_cane$/, 'natural_blocks',
    'vanilla has this as a Natural Block because it IS one; since blocks part 4 it places the cane here too'],
  [/^bamboo$/, 'natural_blocks',
    'bamboo generates in jungles and is vanilla\'s own Natural Blocks entry for it'],
  // Signs, beds and banners match by family so future variants land here.
  [/_bed$|_banner$/, 'colored_blocks', 'Colored Blocks: vanilla lists beds and banners by dye colour'],
  [/^chest$/, 'functional_blocks', 'Functional Blocks, beside the barrel'],
  [/^(powered|detector|activator)_rail$/, 'redstone_blocks', 'Redstone Blocks, beside the rail'],
  [/^\w+_sign$/, 'functional_blocks',
    'Functional Blocks, where vanilla lists signs -- next to the torch, and for '
    + 'the same reason: it is a block you place to do a job rather than to build with'],
  // Vanilla files the painting under Functional Blocks. Anchored: variants should never reach this table.
  [/^painting$/, 'functional_blocks',
    'Functional Blocks, where vanilla lists the painting -- beside the sign, '
    + 'the torch and the ladder, which are the other things you hang ON a build'],
  [/^(torch|ladder)$/, 'functional_blocks',
    'Functional Blocks, which is where vanilla lists both. The torch is a real '
    + 'block now and places one; the ladder is still unplaceable (no block mesh, '
    + 'see items.js), and the tab is about what the thing IS either way'],

  [/_pressure_plate$|_button$|_fence_gate$|_trapdoor$|^rail$/, 'redstone_blocks',
    'Redstone Blocks: vanilla lists plates, buttons, gates, trapdoors and rails there'],
  [/^snow$/, 'natural_blocks', 'Natural Blocks: vanilla lists the snow layer beside the snow block'],
  [/_fence$|^iron_bars$|_wall$/, 'building_blocks',
    'Building Blocks: vanilla lists every fence and iron bars with their material family'],
  [/^(\w+_stained_)?glass_pane$/, 'colored_blocks',
    'vanilla files the plain glass pane beside stained glass in Colored Blocks'],

  // Colour before material.
  [/_(wool|carpet)$/, 'colored_blocks', 'Colored Blocks: the sixteen wools'],
  [/_concrete(_powder)?$/, 'colored_blocks', 'Colored Blocks: concrete and concrete powder'],
  [/^(\w+)_(glazed_)?terracotta$/, 'colored_blocks',
    'Colored Blocks: the dyed and glazed terracottas. Plain `terracotta` has no '
    + 'colour prefix so it falls past this to Natural, which is where vanilla files it'],
  [/_stained_glass$/, 'colored_blocks', 'Colored Blocks: stained glass'],

  [/^(redstone_block|redstone_lamp|target|observer|piston|sticky_piston|dispenser|dropper|tnt)$/,
    'redstone_blocks',
    'Redstone Blocks. Note the Block of Redstone is here rather than with the '
    + 'other mineral blocks -- vanilla treats it as a component, because it is one'],

  [/^(crafting_table|furnace|blast_furnace|smoker|bookshelf|chiseled_bookshelf|barrel|loom|cartography_table|fletching_table|smithing_table|beehive|bee_nest|note_block|jukebox|lodestone|respawn_anchor)$/,
    'functional_blocks', 'Functional Blocks: the workstations and the interactables'],
  [/^beacon$/, 'functional_blocks', 'Functional Blocks, where vanilla lists the beacon beside the conduit'],
  [/^(glass|tinted_glass)$/, 'functional_blocks',
    'glass moved out of Building Blocks into Functional Blocks in the 1.19.3 reshuffle'],
  [/^(sea_lantern|glowstone|shroomlight|ochre_froglight|verdant_froglight|pearlescent_froglight)$/,
    'functional_blocks', 'Functional Blocks collects the light sources'],
  [/^(hay_block|dried_kelp_block|honeycomb_block|slime_block|sponge|wet_sponge)$/,
    'functional_blocks', 'Functional Blocks: the odd-behaviour blocks (bouncy, absorbent, compostable)'],

  [/_ore$|^ancient_debris$/, 'natural_blocks', 'ores generate; Natural Blocks'],
  [/^(coal|iron|gold|diamond|emerald|lapis|netherite)_block$|^raw_(iron|copper|gold)_block$/,
    'natural_blocks', 'the mineral storage blocks sit with their ores in Natural Blocks'],
  [/_(log|wood|stem|hyphae|leaves)$|^(stripped_)?bamboo_block$/, 'natural_blocks',
    'logs, the bark-on-six-sides `_wood` forms, their stripped variants and leaves'],
  [/^(grass|podzol|mycelium|dirt|coarse_dirt|rooted_dirt|farmland|mud|clay|gravel|sand|red_sand|snow_block|ice|packed_ice|blue_ice|moss_block|terracotta)$/,
    'natural_blocks', 'the surface materials (vanilla lists farmland after rooted dirt), plus plain undyed terracotta (a badlands block)'],
  [/nylium$/, 'natural_blocks', 'crimson and warped nylium generate in the nether forests'],
  [/^(short_grass|fern|dead_bush|tall_grass|large_fern|dandelion|poppy|blue_orchid|allium|azure_bluet|(red|orange|white|pink)_tulip|oxeye_daisy|cornflower|lily_of_the_valley|lilac|rose_bush|peony|brown_mushroom|red_mushroom|lily_pad)$/,
    'natural_blocks', 'grass, ferns, flowers, mushrooms and lily pads: vanilla files every plant under Natural Blocks'],
  [/^(stone|andesite|diorite|granite|tuff|calcite|dripstone_block|deepslate|cobbled_deepslate|smooth_basalt|basalt|blackstone|obsidian|crying_obsidian|magma_block|bedrock|reinforced_deepslate)$/,
    'natural_blocks', 'the rock the world is made of, in its as-generated form'],
  [/^(netherrack|soul_sand|soul_soil|nether_wart_block|warped_wart_block|sculk|sculk_catalyst|end_stone|prismarine|dark_prismarine|amethyst_block|budding_amethyst|bone_block|resin_block)$/,
    'natural_blocks', 'the nether, the end, the deep dark and the ocean monument, as generated'],
  [/^(melon|pumpkin|carved_pumpkin|jack_o_lantern|brown_mushroom_block|red_mushroom_block|mushroom_stem)$/,
    'natural_blocks', 'crops and huge-mushroom blocks generate or grow; Natural Blocks'],
  [/^copper_(ore|block)$|^(exposed|weathered|oxidized)_copper$/, 'natural_blocks',
    'the un-cut copper blocks oxidise on their own, so vanilla files them as natural. '
    + 'CUT copper is a player-made shape and falls through to Building Blocks'],

  // Building blocks last and enumerated, no trailing catch-all.
  [/^(planks|\w+_planks|bamboo_mosaic)$/, 'building_blocks', 'every plank and the bamboo mosaic'],
  [/brick|cobblestone|_tiles$|stone_bricks$/, 'building_blocks',
    'everything brick- or cobble-shaped: the player stacked it, so it builds'],
  [/^(smooth_stone|polished_\w+|chiseled_\w+|cut_\w+|\w+_pillar|quartz_block|purpur_block|sandstone|red_sandstone|smooth_sandstone|smooth_red_sandstone|smooth_quartz|sea_lantern)$/,
    'building_blocks', 'the worked stone shapes -- polished, chiselled, cut, pillared'],
  [/^(cut|exposed_cut|weathered_cut|oxidized_cut|chiseled|exposed_chiseled|weathered_chiseled|oxidized_chiseled)_copper$|^copper_(bulb|grate)$/,
    'building_blocks', 'cut and chiselled copper are shapes a player makes'],
  [/^(cracked_\w+|mossy_\w+|gilded_blackstone|polished_basalt|quartz_bricks|resin_bricks)$/,
    'building_blocks', 'the weathered and decorative stone variants'],
  [/^packed_mud$/, 'building_blocks', 'Packed Mud is a crafted block, not a generated one'],
]

const NON_CUBE_SUFFIX = /_(slab|slab_top|stairs)$|_stairs_(north|south|east|west)_(top|bottom)$/

export function ruleFor(key) {
  for (const [pattern, tab, why] of RULES) if (pattern.test(key)) return { tab, why }
  const stripped = key.replace(NON_CUBE_SUFFIX, '')
  if (stripped !== key) {
    // Wood families strip to a bare wood name, so retry as `<wood>_planks`.
    const inherited = ruleFor(stripped) ?? ruleFor(`${stripped}_planks`)
    if (inherited) return { tab: inherited.tab, why: `${inherited.why} (from ${stripped})` }
  }
  return null
}

// Every item. A slab/stair family is one Slab and one Stairs entry; placement picks the orientation variant
// and items.js (isOrientationVariant) keeps the variants out. Water, lava and the barrier have no item.
export const PICKER_ITEMS = ITEMS

/** Every picker item no rule claims. */
export const uncategorisedItems = () =>
  PICKER_ITEMS.filter(i => !ruleFor(i.key)).map(i => i.key)

const BY_TAB = new Map(CATEGORY_TABS.map(t => [t.id, []]))
for (const it of PICKER_ITEMS) {
  const hit = ruleFor(it.key)
  if (hit) BY_TAB.get(hit.tab).push(it.id)
}

/** Item ids in a tab, in registry order (already grouped by family). */
export const tabItems = (id) => BY_TAB.get(id) ?? []

for (const t of CATEGORY_TABS) {
  if (!BY_TAB.get(t.id).length) throw new Error(`creative tab "${t.id}" has no items`)
}

// Search lists items grouped by tab order (1.19.3 changelog); an item in two tabs is listed once.
const ALL_IN_TAB_ORDER = [...new Set(CATEGORY_TABS.flatMap(t => tabItems(t.id)))]

/** Case-insensitive substring match on name or key, like vanilla's plain query. `#tag` is not supported. */
export function searchItems(query) {
  const q = query.trim().toLowerCase()
  if (!q) return ALL_IN_TAB_ORDER
  const asKey = q.replace(/\s+/g, '_')
  const match = (id) => {
    const it = ITEM_BY_ID.get(id)
    return it.name.toLowerCase().includes(q) || it.key.includes(asKey)
  }
  return ALL_IN_TAB_ORDER.filter(match)
}

const ITEM_BY_ID = new Map(PICKER_ITEMS.map(i => [i.id, i]))

// A click on the creative list (minecraft.wiki/w/Creative_inventory). Plain left-click gives one, not a stack;
// shift, middle-click and number keys give a full stack. Pure; `null` means no change.
export function creativeListClick(carried, id, { button = 'left', shift = false } = {}) {
  const max = stackMax(id)
  if (shift) return { id, count: max }

  // Clicking a different item deletes what you carry.
  if (carried && carried.id !== id) return null

  if (!carried) {
    return { id, count: 1 }
  }

  if (button === 'left') {
    return carried.count >= max ? carried : { id, count: carried.count + 1 }
  }
  // Right-click: the second click puts one back.
  return carried.count <= 1 ? null : { id, count: carried.count - 1 }
}

/** A full stack (1 for tools and armor). */
export const fullStack = (id) => ({ id, count: stackMax(id) })

// Blocks with no picker entry; should be only those items.js gives no item.
export const blocksWithoutEntry = () => {
  // Reachable means some entry places this block, so read `places` too (bamboo's item id differs from its block).
  const have = new Set(PICKER_ITEMS.flatMap(i => [i.id, i.places]))
  // Orientation variants are reached through their family entry via `drops`.
  const reachable = (b) => have.has(b.id) || (b.drops !== undefined && have.has(b.drops))
  // Fluid flow levels redirect to water and lava, which themselves have no entry, so report the canonical id.
  const canonical = (b) => (b.drops !== undefined ? BLOCK_BY_ID.get(b.drops) ?? b : b)
  return [...new Set(BLOCK_TYPES.filter(b => !reachable(b)).map(b => canonical(b).key))]
}
