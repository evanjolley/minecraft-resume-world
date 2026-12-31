import { BLOCK_BY_ID, BLOCK_TYPES } from './blocks.js'
// hud.js draws the air bubbles off the same constants.
import { MC } from './physics.js'

// Minecraft block sounds via Web Audio. Samples come from `npm run sounds` into gitignored public/sounds/;
// with no manifest everything is silent instead of throwing. The AudioContext waits for a user gesture.

// SoundType families. GROUP_RULES maps block to family, SOUND_GROUPS is the family's (volume, pitch).
// `from` is the family to play when the build did not extract this one. Numbers come from minecraft/sounds.json
// (1.21.8, index 26). metal and glass reuse step/stone; only SoundType.METAL's 1.5 pitch makes iron ring.
export const SOUND_GROUPS = {
  /* The six the build has always produced, from both sources. */
  stone: { volume: 1.0, pitch: 1.0 },
  grass: { volume: 1.0, pitch: 1.0 },
  wood: { volume: 1.0, pitch: 1.0 },
  gravel: { volume: 1.0, pitch: 1.0 },
  sand: { volume: 1.0, pitch: 1.0 },
  snow: { volume: 1.0, pitch: 1.0 },

  /* Extracted by the vanilla build, because the terrain patch is made of them. */
  deepslate: { volume: 1.0, pitch: 1.0, from: 'stone' },
  tuff: { volume: 1.0, pitch: 1.0, from: 'stone' },
  moss: { volume: 1.0, pitch: 1.0, from: 'grass' },
  sculk: { volume: 1.0, pitch: 1.0, from: 'stone' },
  calcite: { volume: 1.0, pitch: 1.0, from: 'stone' },
  amethyst: { volume: 1.0, pitch: 1.0, from: 'stone' },
  basalt: { volume: 1.0, pitch: 1.0, from: 'stone' },
  cloth: { volume: 1.0, pitch: 1.0, from: 'grass' },

  // Mapped but not extracted; each resolves through `from`.
  metal: { volume: 1.0, pitch: 1.5, from: 'stone' },   // SoundType.METAL
  glass: { volume: 1.0, pitch: 1.0, from: 'stone' },   // stone steps, glass break
  copper: { volume: 1.0, pitch: 1.0, from: 'stone' },
  dripstone: { volume: 1.0, pitch: 1.0, from: 'stone' },
  netherrack: { volume: 1.0, pitch: 1.0, from: 'stone' },
  nether_bricks: { volume: 1.0, pitch: 1.0, from: 'stone' },
  nether_ore: { volume: 1.0, pitch: 1.0, from: 'stone' },
  netherite: { volume: 1.0, pitch: 1.0, from: 'stone' },
  bone_block: { volume: 1.0, pitch: 1.0, from: 'stone' },
  froglight: { volume: 1.0, pitch: 1.0, from: 'stone' },
  resin: { volume: 1.0, pitch: 1.0, from: 'stone' },
  coral: { volume: 1.0, pitch: 1.0, from: 'stone' },
  nether_wood: { volume: 1.0, pitch: 1.0, from: 'wood' },
  cherry_wood: { volume: 1.0, pitch: 1.0, from: 'wood' },
  bamboo_wood: { volume: 1.0, pitch: 1.0, from: 'wood' },
  stem: { volume: 1.0, pitch: 1.0, from: 'wood' },
  cherry_leaves: { volume: 1.0, pitch: 1.0, from: 'grass' },
  nylium: { volume: 1.0, pitch: 1.0, from: 'grass' },
  netherwart: { volume: 1.0, pitch: 1.0, from: 'grass' },
  shroomlight: { volume: 1.0, pitch: 1.0, from: 'grass' },
  sponge: { volume: 1.0, pitch: 1.0, from: 'grass' },
  honey: { volume: 1.0, pitch: 1.0, from: 'grass' },
  slime: { volume: 1.0, pitch: 1.0, from: 'grass' },
  rooted_dirt: { volume: 1.0, pitch: 1.0, from: 'gravel' },
  soul_sand: { volume: 1.0, pitch: 1.0, from: 'sand' },
  soul_soil: { volume: 1.0, pitch: 1.0, from: 'sand' },
  mud: { volume: 0.5, pitch: 1.0, from: 'gravel' },
  packed_mud: { volume: 0.3, pitch: 0.95, from: 'stone' },
  mud_bricks: { volume: 0.5, pitch: 1.0, from: 'stone' },
}

const DEFAULT_GROUP = 'stone'

// Block key -> family, by rule because blocks.js generates most of the palette. First match wins, so specific
// before general. Dirt is SoundType.GRAVEL. `null` is a deliberate silence. Unmatched keys are reported.
const GROUP_RULES = [
  // Fluids have no SoundType (splash and swim are separate events), flow levels included.
  [/^(water|lava)(_[1-7]|_falling)?$/, null, 'fluids have no SoundType'],
  // Vanilla barrier inherits stone.
  [/^barrier$/, 'stone', 'vanilla barrier inherits SoundType.STONE'],
  [/^light$/, null, 'vanilla light block is never stepped on or hit'],

  // Signs before the wood rules, since the non-cube stripper does not know `_r<n>` or `_wall_sign_<facing>`.
  // Vanilla paintings are entities with no SoundType; wood is the nearest family.
  [/^oak_sign(_r\d+)?$|^oak_wall_sign_(north|south|east|west)$/, 'wood', 'SoundType.WOOD'],
  // Blocks part 6. Signs and hanging signs take their wood's set
  // (NETHER_WOOD, CHERRY_WOOD, BAMBOO_WOOD; HANGING_SIGN's variants map the same way).
  [/^(crimson|warped)_(wall_)?(hanging_)?sign/, 'nether_wood', 'SoundType.NETHER_WOOD(_HANGING_SIGN)'],
  [/^cherry_(wall_)?(hanging_)?sign/, 'cherry_wood', 'SoundType.CHERRY_WOOD(_HANGING_SIGN)'],
  [/^bamboo_(wall_)?(hanging_)?sign/, 'bamboo_wood', 'SoundType.BAMBOO_WOOD(_HANGING_SIGN)'],
  [/_(wall_)?(hanging_)?sign(_r\d+|_(north|south|east|west))?$/, 'wood', 'SoundType.WOOD / HANGING_SIGN'],
  [/_(wall_)?banner(_r\d+|_(north|south|east|west))?$|_bed(_\w+)?$|^chest(_\w+)?$/, 'wood',
    'banners, beds and chests are SoundType.WOOD'],
  [/^(powered|detector|activator)_rail(_\w+)?$|^rail_(ascending|north|south)_?\w*$/, 'metal', 'SoundType.METAL'],
  [/^painting(_wall_(south|east|west))?$/, 'wood',
    'vanilla painting is an entity with its own events; wood is the nearest block family'],

  /* ---- foliage, before anything that matches a wood name ---- */
  [/^cherry_leaves$/, 'cherry_leaves', 'SoundType.CHERRY_LEAVES'],
  // Azalea leaves have their own family in vanilla; this world has none.
  [/_leaves$/, 'grass', 'SoundType.GRASS'],
  [/^(short_grass|tall_grass|fern|large_fern|dead_bush|lily_pad)(_top)?$/, 'grass', 'SoundType.GRASS'],
  [/^(dandelion|poppy|blue_orchid|allium|azure_bluet|(red|orange|white|pink)_tulip|oxeye_daisy|cornflower|lily_of_the_valley|lilac|rose_bush|peony)(_top)?$/,
    'grass', 'SoundType.GRASS'],

  /* ---- the nether, before the wood and stone rules eat it ---- */
  [/nylium$/, 'nylium', 'SoundType.NYLIUM'],
  [/wart_block$/, 'netherwart', 'SoundType.WART_BLOCK'],
  [/^shroomlight$/, 'shroomlight', 'SoundType.SHROOMLIGHT'],
  [/^(stripped_)?(crimson|warped)_/, 'nether_wood', 'SoundType.NETHER_WOOD'],
  [/^netherrack$/, 'netherrack', 'SoundType.NETHERRACK'],
  [/nether_brick/, 'nether_bricks', 'SoundType.NETHER_BRICKS'],
  // Nether ores and gilded blackstone share block/nether_ore in sounds.json.
  [/^(nether_gold_ore|nether_quartz_ore|gilded_blackstone)$/, 'nether_ore', 'SoundType.NETHER_ORE'],
  [/^soul_sand$/, 'soul_sand', 'SoundType.SOUL_SAND'],
  [/^soul_soil$/, 'soul_soil', 'SoundType.SOUL_SOIL'],
  [/^ancient_debris$/, 'basalt', 'block.ancient_debris.step IS block/basalt/step*'],
  [/basalt$/, 'basalt', 'SoundType.BASALT'],
  [/^netherite_block$/, 'netherite', 'SoundType.NETHERITE_BLOCK'],
  [/^bone_block$/, 'bone_block', 'SoundType.BONE_BLOCK'],
  [/^glowstone$/, 'glass', 'SoundType.GLASS'],
  [/froglight$/, 'froglight', 'SoundType.FROGLIGHT'],
  [/^resin/, 'resin', 'SoundType.RESIN / RESIN_BRICKS'],

  // Deepslate ores are DEEPSLATE, so this beats the ore rule. Bricks and tiles are folded in.
  [/deepslate/, 'deepslate', 'SoundType.DEEPSLATE'],
  [/^sculk/, 'sculk', 'SoundType.SCULK'],
  [/^moss_block$/, 'moss', 'SoundType.MOSS'],
  [/tuff/, 'tuff', 'SoundType.TUFF / TUFF_BRICKS'],
  [/^calcite$/, 'calcite', 'SoundType.CALCITE'],
  [/amethyst/, 'amethyst', 'SoundType.AMETHYST'],
  [/^dripstone_block$/, 'dripstone', 'SoundType.DRIPSTONE_BLOCK'],

  /* ---- ground ---- */
  [/^grass$/, 'grass', 'SoundType.GRASS -- the grass BLOCK, and only it'],
  [/^rooted_dirt$/, 'rooted_dirt', 'SoundType.ROOTED_DIRT'],
  [/^(dirt|coarse_dirt|podzol|mycelium|clay|gravel|farmland)$/, 'gravel', 'SoundType.GRAVEL'],
  [/^(sand|red_sand)$/, 'sand', 'SoundType.SAND'],
  // Concrete powder is SAND; set concrete is STONE, and the rule below it.
  [/_concrete_powder$/, 'sand', 'SoundType.SAND'],
  [/^mud$/, 'mud', 'SoundType.MUD'],
  [/^packed_mud$/, 'packed_mud', 'SoundType.PACKED_MUD'],
  [/^mud_bricks$|^mud_brick_wall(_\d+)?$/, 'mud_bricks', 'SoundType.MUD_BRICKS'],
  [/^snow_block$/, 'snow', 'SoundType.SNOW'],
  // All three ices are SoundType.GLASS.
  [/^(ice|packed_ice|blue_ice)$/, 'glass', 'SoundType.GLASS'],

  /* ---- wood, in order of specificity ---- */
  [/^(stripped_)?cherry_/, 'cherry_wood', 'SoundType.CHERRY_WOOD'],
  [/bamboo/, 'bamboo_wood', 'SoundType.BAMBOO_WOOD'],
  [/mushroom/, 'wood', 'SoundType.WOOD'],
  [/^(planks|melon|pumpkin|carved_pumpkin|jack_o_lantern|bookshelf|chiseled_bookshelf|crafting_table|note_block|jukebox|barrel|loom|cartography_table|fletching_table|smithing_table|beehive|bee_nest)$/,
    'wood', 'SoundType.WOOD'],
  [/_(planks|log|wood|stem|hyphae)$/, 'wood', 'SoundType.WOOD'],
  // Blocks.TORCH and WALL_TORCH are SoundType.WOOD.
  [/^(torch|wall_torch_(north|south|east|west))$/, 'wood', 'SoundType.WOOD'],
  [/^(oak|spruce|birch|jungle|acacia|dark_oak|mangrove|pale_oak)_fence(_\d+)?$/, 'wood', 'SoundType.WOOD'],
  [/^(\w+_stained_)?glass_pane(_\d+)?$/, 'glass', 'SoundType.GLASS'],
  [/^iron_bars(_\d+)?$/, 'metal', 'SoundType.IRON (1.21.2+), METAL before; same step/stone samples at 1.5 pitch here'],
  [/_carpet$/, 'cloth', 'SoundType.WOOL'],
  [/^ladder_/, 'wood', 'SoundType.LADDER (wood samples)'],
  [/^snow(_[2-8])?$/, 'snow', 'SoundType.SNOW'],
  [/^(light|heavy)_weighted_pressure_plate(_pressed)?$|^iron_trapdoor/, 'metal', 'SoundType.METAL / IRON'],
  [/^(stone|polished_blackstone)_(pressure_plate|button)/, 'stone', 'SoundType.STONE'],
  [/^(\w+)_(pressure_plate|button|fence_gate|trapdoor)/, 'wood', 'SoundType.WOOD (nether and bamboo woods have their own sets)'],
  [/^rail(_east_west)?$/, 'metal', 'SoundType.METAL'],
  [/^iron_door/, 'metal', 'SoundType.METAL'],
  [/_door(_\w+)?$/, 'wood', 'SoundType.WOOD (nether and bamboo woods have their own sets)'],
  [/^(soul_)?lantern(_hanging)?$/, 'metal', 'SoundType.LANTERN (metal samples)'],
  [/^soul_(wall_)?torch/, 'wood', 'SoundType.WOOD, as the torch'],
  [/^lever/, 'wood', 'SoundType.WOOD'],
  [/_stage\d$|_sapling$|^sugar_cane_block$/, 'grass', 'SoundType.CROP / GRASS'],
  // Marker: slabs and stairs fall through to the stripper, which re-runs the rules on the source cube's name.
  [/_(slab|slab_top|stairs)$|_stairs_/, null, 'HANDLED BY THE NON-CUBE STRIPPER'],

  /* ---- soft things ---- */
  [/_wool$/, 'cloth', 'SoundType.WOOL -- step/cloth, dig/cloth'],
  [/^(hay_block|dried_kelp_block|tnt|target)$/, 'grass', 'SoundType.GRASS'],
  [/^honeycomb_block$/, 'coral', 'SoundType.CORAL_BLOCK'],
  [/^honey_block$/, 'honey', 'SoundType.HONEY_BLOCK'],
  [/^slime_block$/, 'slime', 'SoundType.SLIME_BLOCK -- the slime mob samples'],
  [/sponge$/, 'sponge', 'SoundType.SPONGE / WET_SPONGE'],
  [/glass$/, 'glass', 'SoundType.GLASS'],
  [/^(redstone_lamp|sea_lantern|beacon)$/, 'glass', 'SoundType.GLASS'],

  // The six mineral blocks are METAL; coal and raw blocks are STONE.
  [/^(iron|gold|diamond|emerald|lapis|redstone)_block$/, 'metal', 'SoundType.METAL'],
  // Copper ore and raw copper are stone, so they leave before the copper rule.
  [/^(copper_ore|raw_copper_block)$/, 'stone', 'SoundType.STONE'],
  [/copper/, 'copper', 'SoundType.COPPER'],

  // Stone is enumerated, not a catch-all, so unmatched blocks get reported (build-sounds and 12-sounds.spec fail).
  [/stone|cobble|brick|sandstone|quartz|purpur|prismarine|terracotta|concrete|obsidian|magma_block|andesite|diorite|granite|_ore$|^(coal|iron|gold|diamond|emerald|lapis|redstone|copper)_block$|^raw_\w+_block$|^(furnace|blast_furnace|smoker|piston|sticky_piston|dispenser|dropper|observer|bedrock|lodestone|respawn_anchor)$/,
    'stone', 'SoundType.STONE'],
]

// Non-cube families take their source block's family: strip the suffix and re-run the rules.
const NON_CUBE_SUFFIX = /_(slab|slab_top|stairs)$|_stairs_(north|south|east|west)_(top|bottom)$/

/** The family for a block key, or null for a deliberate silence. */
function ruleFor(key) {
  for (const [pattern, group, why] of GROUP_RULES) {
    if (!pattern.test(key)) continue
    if (why === 'HANDLED BY THE NON-CUBE STRIPPER') break
    return { group, why }
  }
  const stripped = key.replace(NON_CUBE_SUFFIX, '')
  if (stripped !== key) {
    // Wood families strip to a bare wood name, so retry as `<wood>_planks`.
    const inherited = ruleFor(stripped) ?? ruleFor(`${stripped}_planks`)
    if (inherited) return { group: inherited.group, why: `${inherited.why} (from ${stripped})` }
  }
  return null
}

const RULE_BY_KEY = new Map(BLOCK_TYPES.map(b => [b.key, ruleFor(b.baseKey ?? b.key)]))

const soundRuleForKey = (key) => RULE_BY_KEY.get(key) ?? null

/** Every registered block no rule claims. */
export const unmappedBlocks = () =>
  BLOCK_TYPES.filter(b => !RULE_BY_KEY.get(b.key)).map(b => b.key)

/** The SoundType family for a block id, or null for air and for fluids. */
function groupForBlock(id) {
  if (!id) return null
  const def = BLOCK_BY_ID.get(id)
  if (!def) return null
  const rule = RULE_BY_KEY.get(def.key)
  // Unmapped still makes a noise; unmappedBlocks() reports it.
  if (!rule) return DEFAULT_GROUP
  return rule.group
}


// Event -> sample set with Minecraft's pitch and volume, as functions of SoundType volume v:
// step v*0.15, hit (v+1)/8, land v*0.5, break and place (v+1)/2.
// `cat` is the vanilla SoundSource the Music & Sounds sliders scale.
const MIX = {
  step: { set: 'step', cat: 'blocks', volume: (v) => v * 0.15, pitch: 1.0 },
  hit: { set: 'step', cat: 'blocks', volume: (v) => (v + 1) / 8, pitch: 0.5 },
  land: { set: 'step', cat: 'blocks', volume: (v) => v * 0.5, pitch: 0.75 },
  break: { set: 'dig', cat: 'blocks', volume: (v) => (v + 1) / 2, pitch: 0.8 },
  place: { set: 'dig', cat: 'blocks', volume: (v) => (v + 1) / 2, pitch: 0.8 },

  // `shared` sets are not keyed by block family. hurt and death share damage/hit1-3 like vanilla, so there is no
  // `death` set. `vary` is getVoicePitch, (rand - rand) * 0.2 + 1.
  hurt: { set: 'hurt', shared: true, volume: 0.85, pitch: 1.0, vary: 0.2 },
  death: { set: 'hurt', shared: true, volume: 0.85, pitch: 1.0, vary: 0.2 },

  // Fall thumps sit under hurt: three voices fire in one frame and would clip.
  fallBig: { set: 'fallBig', shared: true, volume: 0.7, pitch: 1.0 },
  fallSmall: { set: 'fallSmall', shared: true, volume: 0.7, pitch: 1.0 },

  // SimpleSoundInstance.forUI hardcodes 0.25.
  uiClick: { set: 'uiClick', shared: true, cat: 'master', volume: 0.25, pitch: 1.0 },

  // Player.take plays pickup at 0.2, pitch ((rand - rand) * 0.7 + 1) * 2. random/pop is not extracted yet,
  // so `fallback` plays the UI click.
  pickup: { set: 'pickup', fallback: 'uiClick', shared: true, volume: 0.3, pitch: 2.0, vary: 0.7 },

  // Water sounds are entity and ambient events, so they are shared. Volumes from sounds.json where published;
  // splash and swim are mixed by ear.
  splash: { set: 'splash', shared: true, volume: 0.6, pitch: 1.0, vary: 0.2 },
  splashHigh: { set: 'splashHigh', shared: true, volume: 0.7, pitch: 1.0, vary: 0.2 },
  swim: { set: 'swim', shared: true, volume: 0.3, pitch: 1.0, vary: 0.4 },
  // block.water.ambient is pitch 0.5 to 1.5 in sounds.json.
  waterAmbient: { set: 'waterAmbient', shared: true, volume: 0.35, pitch: 1.0, vary: 0.5 },
  underwaterEnter: { set: 'underwaterEnter', shared: true, volume: 0.5, pitch: 1.0 },
  underwaterExit: { set: 'underwaterExit', shared: true, volume: 0.3, pitch: 1.0 },
  lavaAmbient: { set: 'lavaAmbient', shared: true, volume: 0.4, pitch: 1.0, vary: 0.2 },
  lavaPop: { set: 'lavaPop', shared: true, volume: 0.4, pitch: 1.0, vary: 0.3 },
  breath: { set: 'breath', shared: true, volume: 0.5, pitch: 1.0, vary: 0.1 },

  // Potions use vanilla callers' arguments. The throw pitch 0.4 / (rand*0.4 + 0.8) spans 0.333 to 0.5,
  // reproduced as pitch 0.4167 vary 0.2. Shatter stays at vanilla's 1.0.
  drink: { set: 'drink', shared: true, volume: 0.5, pitch: 0.95, vary: 0.05 },
  potionThrow: { set: 'potionThrow', shared: true, volume: 0.5, pitch: 0.4167, vary: 0.2 },
  shatter: { set: 'shatter', shared: true, volume: 1.0, pitch: 0.95, vary: 0.05 },

  // Passive mobs. Mob.getSoundVolume is 1 except the cow's 0.4.
  cowSay: { set: 'cowSay', shared: true, volume: 0.4, pitch: 1.0, vary: 0.2 },
  cowHurt: { set: 'cowHurt', shared: true, volume: 0.4, pitch: 1.0, vary: 0.2 },
  pigSay: { set: 'pigSay', shared: true, volume: 1.0, pitch: 1.0, vary: 0.2 },
  pigDeath: { set: 'pigDeath', shared: true, volume: 1.0, pitch: 1.0, vary: 0.2 },
  sheepSay: { set: 'sheepSay', shared: true, volume: 1.0, pitch: 1.0, vary: 0.2 },
  chickenSay: { set: 'chickenSay', shared: true, volume: 1.0, pitch: 1.0, vary: 0.2 },
  chickenHurt: { set: 'chickenHurt', shared: true, volume: 1.0, pitch: 1.0, vary: 0.2 },
  chickenPlop: { set: 'chickenPlop', shared: true, volume: 1.0, pitch: 1.0, vary: 0.2 },

  // Eating: entity.generic.eat at 0.5 or 1.0 (volumeRoll), every 4 ticks after 7; burp at 0.5.
  eat: { set: 'eat', shared: true, cat: 'players', volume: 0.5, volumeRoll: () => 0.5 + 0.5 * Math.floor(Math.random() * 2), pitch: 1.0, vary: 0.2 },
  burp: { set: 'burp', shared: true, cat: 'players', volume: 0.5, pitch: 0.95, vary: 0.05 },

  cave: { set: 'cave', shared: true, cat: 'ambient', volume: 1.0, pitch: 1.0 },

  // Interactive blocks, also reachable by vanilla event name via VANILLA_EVENTS. Volumes are caller x sounds.json.
  doorOpen: { set: 'doorOpen', shared: true, cat: 'blocks', volume: 0.9, pitch: 0.95, vary: 0.05 },
  doorClose: { set: 'doorClose', shared: true, cat: 'blocks', volume: 0.9, pitch: 0.95, vary: 0.05 },
  trapdoorOpen: { set: 'trapdoorOpen', shared: true, cat: 'blocks', volume: 0.9, pitch: 0.95, vary: 0.05 },
  trapdoorClose: { set: 'trapdoorClose', shared: true, cat: 'blocks', volume: 0.9, pitch: 0.95, vary: 0.05 },
  fenceGateOpen: { set: 'fenceGateOpen', shared: true, cat: 'blocks', volume: 0.9, pitch: 0.95, vary: 0.05 },
  fenceGateClose: { set: 'fenceGateClose', shared: true, cat: 'blocks', volume: 0.9, pitch: 0.95, vary: 0.05 },
  chestOpen: { set: 'chestOpen', shared: true, cat: 'blocks', volume: 0.5, pitch: 0.95, vary: 0.05 },
  chestClose: { set: 'chestClose', shared: true, cat: 'blocks', volume: 0.5, pitch: 0.95, vary: 0.05 },
  buttonOn: { set: 'buttonClick', shared: true, cat: 'blocks', volume: 0.3, pitch: 0.6 },
  buttonOff: { set: 'buttonClick', shared: true, cat: 'blocks', volume: 0.3, pitch: 0.5 },
  leverOn: { set: 'click', shared: true, cat: 'blocks', volume: 0.3, pitch: 0.6 },
  leverOff: { set: 'click', shared: true, cat: 'blocks', volume: 0.3, pitch: 0.5 },
  pressurePlateOn: { set: 'click', shared: true, cat: 'blocks', volume: 0.3, pitch: 0.8 },
  pressurePlateOff: { set: 'click', shared: true, cat: 'blocks', volume: 0.3, pitch: 0.7 },
}

const VANILLA_EVENTS = {
  'entity.player.hurt': 'hurt',
  'entity.player.death': 'death',
  'entity.player.big_fall': 'fallBig',
  'entity.player.small_fall': 'fallSmall',
  'ui.button.click': 'uiClick',
  'entity.item.pickup': 'pickup',
  'entity.generic.splash': 'splash',
  'entity.player.splash.high_speed': 'splashHigh',
  'entity.player.swim': 'swim',
  'entity.generic.eat': 'eat',
  'entity.player.burp': 'burp',
  'entity.generic.drink': 'drink',
  'ambient.cave': 'cave',
  'block.wooden_door.open': 'doorOpen',
  'block.wooden_door.close': 'doorClose',
  'block.wooden_trapdoor.open': 'trapdoorOpen',
  'block.wooden_trapdoor.close': 'trapdoorClose',
  'block.fence_gate.open': 'fenceGateOpen',
  'block.fence_gate.close': 'fenceGateClose',
  'block.chest.open': 'chestOpen',
  'block.chest.close': 'chestClose',
  'block.wooden_button.click_on': 'buttonOn',
  'block.wooden_button.click_off': 'buttonOff',
  'block.lever.click': 'leverOn',
  'block.wooden_pressure_plate.click_on': 'pressurePlateOn',
  'block.wooden_pressure_plate.click_off': 'pressurePlateOff',
}

const DEFAULT_CAT = { hurt: 'players', death: 'players', fallBig: 'players', fallSmall: 'players',
  pickup: 'players', splash: 'players', splashHigh: 'players', swim: 'players', breath: 'players',
  drink: 'players', potionThrow: 'players', shatter: 'neutral',
  waterAmbient: 'blocks', lavaAmbient: 'blocks', lavaPop: 'blocks',
  underwaterEnter: 'ambient', underwaterExit: 'ambient' }
for (const [k, m] of Object.entries(MIX)) {
  if (!m.cat) m.cat = DEFAULT_CAT[k] ?? (/^(cow|pig|sheep|chicken)/.test(k) ? 'neutral' : 'master')
}

const SOUND_CATEGORIES = ['master', 'music', 'records', 'weather', 'blocks', 'hostile',
  'neutral', 'players', 'ambient', 'voice']

const CAVE_MOOD = { tickDelay: 6000, blockSearchExtent: 8, soundPositionOffset: 2.0 }

// LivingEntity.getFallDamageSound: over 4 damage is a big fall (damage, not distance).
const BIG_FALL_DAMAGE = 4

// Every 4 ticks while mining.
const HIT_INTERVAL = 0.2

const LAND_MIN_SPEED = 3

// Pool the panner/gain chain; a source node is one-shot by spec. A separate non-positional pool avoids a
// panner sitting on the listener.
const POSITIONAL_VOICES = 16
const FLAT_VOICES = 8

// A clock stands in for Entity.playSwimSound's distance-based step.
const SWIM_INTERVAL = 0.3

const ambientGap = () => 2 + Math.random() * 6

// Vanilla samples 667 positions a tick at 1/64; 32 samples at 667/(64*32) keeps the same expected rate.
const FLOW_SOUND_SAMPLES = 32
const FLOW_SOUND_CHANCE = 667 / (64 * FLOW_SOUND_SAMPLES)
const rand16 = () => Math.floor(Math.random() * 33) - 16

// Quieter than vanilla's 0.65 because the synthesised bed is broadband and constant.
const BED_VOLUME = 0.5
const SYNTH_BED_VOLUME = 0.28

const GESTURES = ['mousedown', 'touchstart', 'touchend', 'keydown']

function noiseBuffer(ctx, seconds = 2) {
  const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate)
  const d = buf.getChannelData(0)
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  return buf
}

const MASTER_GAIN = 0.9

const FETCH_AFTER_MS = 4000

export function installSounds(noa, deps = {}) {
  const { interaction, movement, survival, fluids } = deps

  let ctx = null
  let master = null
  let manifest = null
  let encoded = null      // logical name -> ArrayBuffer, fetched before the gesture
  let buffers = new Map() // logical name -> AudioBuffer, decoded after it
  let decodeErrors = []
  let positional = []
  let flat = []
  let nextPositional = 0
  let nextFlat = 0

  // Samples download on the first gesture or a few seconds after boot, not at boot, so they do not race the
  // world build. The manifest is still fetched early.
  let startFetch
  const fetchGate = new Promise((resolve) => { startFetch = resolve })
  setTimeout(() => startFetch(), FETCH_AFTER_MS)

  const loading = fetchGate.then(() => fetch('/sounds/manifest.json'))
    .then(r => (r.ok ? r.json() : null))
    .then(async (m) => {
      if (!m) return
      manifest = m
      encoded = new Map()
      const jobs = []
      const grab = (name) => jobs.push(fetch(`/sounds/${name}.ogg`)
        .then(r => (r.ok ? r.arrayBuffer() : null))
        .then(buf => { if (buf) encoded.set(name, buf) })
        .catch(() => {}))

      for (const [group, sets] of Object.entries(m.groups)) {
        for (const [set, count] of Object.entries(sets)) {
          for (let i = 1; i <= count; i++) grab(`${set}/${group}${i}`)
        }
      }
      // `sets` names samples by vanilla path. Optional for older builds.
      for (const paths of Object.values(m.sets ?? {})) paths.forEach(grab)

      await Promise.all(jobs)
      if (ctx) await decodeAll()
    })
    .catch(() => { /* no sounds built; stay silent */ })

  async function decodeAll() {
    if (!ctx || !encoded) return
    const jobs = []
    for (const [name, data] of encoded) {
      if (buffers.has(name)) continue
      // decodeAudioData detaches the buffer, so decode a copy (a second pass would throw).
      jobs.push(ctx.decodeAudioData(data.slice(0))
        .then(buf => buffers.set(name, buf))
        .catch(err => decodeErrors.push(`${name}: ${err.message}`)))
    }
    await Promise.all(jobs)
  }

  function buildGraph() {
    const AC = window.AudioContext || window.webkitAudioContext
    if (!AC) return false
    ctx = new AC()
    master = ctx.createGain()
    master.gain.value = MASTER_GAIN * volumes.master
    master.connect(ctx.destination)

    for (let i = 0; i < POSITIONAL_VOICES; i++) {
      const panner = ctx.createPanner()
      // equalpower, not HRTF: cheaper with many live voices.
      panner.panningModel = 'equalpower'
      panner.distanceModel = 'inverse'
      // Sounds carry about 16 blocks; no falloff inside refDistance.
      panner.refDistance = 3
      panner.rolloffFactor = 1.2
      panner.maxDistance = 48
      const gain = ctx.createGain()
      gain.connect(panner)
      panner.connect(master)
      positional.push({ gain, panner })
    }
    for (let i = 0; i < FLAT_VOICES; i++) {
      const gain = ctx.createGain()
      gain.connect(master)
      flat.push({ gain })
    }
    return true
  }

  // Underwater bed: a loop gated by gain (like rainAudio.js). Builds without `underwaterLoop` (free, deploy)
  // synthesise it as white noise through a 260 Hz lowpass rather than ship an unattributed sample.
  let bedGain = null
  let bedSynthetic = false

  function buildBed() {
    if (bedGain) return true
    if (!ctx || ctx.state !== 'running') return false
    bedGain = ctx.createGain()
    bedGain.gain.value = 0

    const loopPath = manifest?.sets?.underwaterLoop?.[0]
    const loopBuf = loopPath && buffers.get(loopPath)
    const src = ctx.createBufferSource()
    src.loop = true

    if (loopBuf) {
      src.buffer = loopBuf
      src.connect(bedGain)
    } else {
      bedSynthetic = true
      src.buffer = noiseBuffer(ctx)
      const lp = ctx.createBiquadFilter()
      lp.type = 'lowpass'
      lp.frequency.value = 260
      // No resonance, or the noise whistles.
      lp.Q.value = 0.4
      src.connect(lp).connect(bedGain)
    }
    bedGain.connect(master)
    src.start()
    return true
  }

  function setUnderwaterBed(on) {
    if (!on && !bedGain) return
    if (!buildBed()) return
    const target = on ? (bedSynthetic ? SYNTH_BED_VOLUME : BED_VOLUME) * categoryGain('ambient') : 0
    // setTargetAtTime, not a ramp: this runs every tick and ramps would fight.
    bedGain.gain.setTargetAtTime(target, ctx.currentTime, 0.12)
  }

  // Stay attached until the context runs; Chrome can create it suspended and tab switches suspend it.
  const unlock = () => {
    startFetch()
    if (!ctx && !buildGraph()) return
    if (ctx.state !== 'running') ctx.resume().catch(() => {})
    decodeAll()
    if (ctx.state === 'running') {
      for (const ev of GESTURES) {
        window.removeEventListener(ev, unlock, true)
      }
    }
  }
  // touchend because phones grant audio activation on the end of a tap.
  for (const ev of GESTURES) {
    // Capture phase: menus and chat stop propagation on some of these.
    window.addEventListener(ev, unlock, true)
  }

  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)]

  /**
   * Pick a random variant and return its logical name (what `lastPlayed` reports).
   *
   * @param group a SoundType family, or null for one of the shared sets.
   */
  function sampleName(set, group) {
    if (!manifest) return null
    if (!group) {
      const paths = manifest.sets?.[set]
      return paths?.length ? pick(paths) : null
    }
    const built = builtGroup(group)
    const count = built && manifest.groups[built]?.[set]
    return count ? `${set}/${built}${1 + Math.floor(Math.random() * count)}` : null
  }

  // Follow SOUND_GROUPS' `from` chain to a family the build has. Only samples fall back; the mix stays with
  // the mapped family (iron plays stone samples at METAL's 1.5 pitch).
  function builtGroup(group) {
    let g = group
    // Bounded: a cycle is a typo in SOUND_GROUPS.
    for (let i = 0; g && i < 8; i++) {
      if (manifest.groups?.[g]) return g
      g = SOUND_GROUPS[g]?.from
    }
    return null
  }

  const local = [0, 0, 0]
  let lastPlayed = null

  // Category volume folds into each one-shot's gain; master is the master node so it also reaches loops.
  const volumes = Object.fromEntries(SOUND_CATEGORIES.map(c => [c, 1]))
  const categoryGain = (cat) => (cat && cat !== 'master' ? (volumes[cat] ?? 1) : 1)
  function setVolume(cat, v) {
    if (!(cat in volumes)) return false
    volumes[cat] = Math.max(0, Math.min(1, +v))
    if (cat === 'master' && master) master.gain.value = MASTER_GAIN * volumes.master
    return true
  }

  /**
   * @param event one of MIX's keys
   * @param group a SoundType family name, or a block id to derive one from.
   *              Ignored for the `shared` events, which have no block.
   * @param worldPos [x,y,z] to play it at, or null for a non-positional sound
   */
  function play(event, group = null, worldPos = null) {
    if (!ctx || ctx.state !== 'running') return false
    if (!MIX[event] && VANILLA_EVENTS[event]) event = VANILLA_EVENTS[event]
    const mix = MIX[event]
    if (!mix) return false
    if (mix.shared) group = null
    else {
      if (typeof group === 'number') group = groupForBlock(group)
      if (!group) return false
    }
    // `fallback` is a stand-in for a sample the build does not produce, not for one that failed to load.
    const set = (mix.fallback && !manifest?.sets?.[mix.set]) ? mix.fallback : mix.set
    const name = sampleName(set, group)
    const buf = name && buffers.get(name)
    if (!buf) return false

    const voice = worldPos
      ? positional[nextPositional = (nextPositional + 1) % positional.length]
      : flat[nextFlat = (nextFlat + 1) % flat.length]

    const src = ctx.createBufferSource()
    src.buffer = buf
    // playbackRate pitches by resampling, like Minecraft. Mix uses the mapped family, not the fallback one.
    const family = (group && SOUND_GROUPS[group]) || { volume: 1, pitch: 1 }
    const pitch = mix.pitch * family.pitch
    src.playbackRate.value = mix.vary
      ? pitch * (1 + (Math.random() - Math.random()) * mix.vary)
      : pitch
    const base = typeof mix.volume === 'function'
      ? mix.volume(family.volume)
      : (mix.volumeRoll ? mix.volumeRoll() : mix.volume) * family.volume
    voice.gain.gain.value = base * categoryGain(mix.cat)

    if (worldPos) {
      // Panner coordinates are local: noa rebases the world origin and the listener lives in that frame.
      noa.globalToLocal(worldPos, null, local)
      const p = voice.panner
      if (p.positionX) {
        p.positionX.value = local[0]
        p.positionY.value = local[1]
        p.positionZ.value = local[2]
      } else {
        p.setPosition(local[0], local[1], local[2])
      }
    }

    src.connect(voice.gain)
    src.start()
    src.onended = () => { try { src.disconnect() } catch { /* already gone */ } }
    lastPlayed = { event, set, name, group, cat: mix.cat, gain: voice.gain.gain.value, rate: src.playbackRate.value }
    return true
  }

  // Listener follows the render camera's world matrix; noa.camera.getDirection() goes stale without pointer lock.
  noa.on('beforeRender', () => {
    if (!ctx || ctx.state !== 'running') return
    const cam = noa.rendering.camera
    if (!cam) return
    const m = cam.getWorldMatrix().m
    // A non-finite AudioParam value throws (a NaN camera is repaired later by renderWatchdog.js).
    for (const i of [4, 5, 6, 8, 9, 10, 12, 13, 14]) if (!Number.isFinite(m[i])) return
    const l = ctx.listener
    if (l.positionX) {
      l.positionX.value = m[12]; l.positionY.value = m[13]; l.positionZ.value = m[14]
      l.forwardX.value = m[8]; l.forwardY.value = m[9]; l.forwardZ.value = m[10]
      l.upX.value = m[4]; l.upY.value = m[5]; l.upZ.value = m[6]
    } else {
      l.setPosition(m[12], m[13], m[14])
      l.setOrientation(m[8], m[9], m[10], m[4], m[5], m[6])
    }
  })

  const center = (p) => [p[0] + 0.5, p[1] + 0.5, p[2] + 0.5]
  const unsubscribe = []

  if (interaction) {
    unsubscribe.push(interaction.onBlockBreak(({ id, position }) => {
      play('break', id, center(position))
    }))
    unsubscribe.push(interaction.onBlockPlace(({ id, position }) => {
      play('place', id, center(position))
    }))

    // Rate-limited to every 4 ticks; resets on release so tapping cannot machine-gun it.
    let sinceHit = HIT_INTERVAL
    unsubscribe.push(interaction.onBreakProgress(({ id, position, dt }) => {
      if (!position) { sinceHit = HIT_INTERVAL; return }
      sinceHit += dt
      if (sinceHit < HIT_INTERVAL) return
      sinceHit = 0
      play('hit', id, center(position))
    }))
  }

  if (survival) {
    // Vanilla plays hurt or death on a hit, never both.
    unsubscribe.push(survival.onHurt(({ amount, health, cause }) => {
      // The fall thump is separate from the landing thud: it plays only when the fall cost health.
      if (cause === 'fall') play(amount > BIG_FALL_DAMAGE ? 'fallBig' : 'fallSmall')

      // Every cause here takes the plain hurt sound; vanilla's variants (fire, drowning, freezing, berries) do not occur.
      if (health > 0) play('hurt')
    }))

    unsubscribe.push(survival.onDeath(() => play('death')))
  }

  // ui.button.click, delegated off .mc-button on mousedown like vanilla (plays on press). Not pointerdown: the
  // autoplay gate on window is a mousedown listener and must run first. Inventory slots are silent in vanilla.
  const onUiClick = (e) => {
    if (e.target instanceof Element && e.target.closest('.mc-button')) play('uiClick')
  }
  document.addEventListener('mousedown', onUiClick, true)
  unsubscribe.push(() => document.removeEventListener('mousedown', onUiClick, true))

  // Water sounds hang off fluids.js's sensor. The splash follows the feet; submerged sounds follow the eyes.
  if (fluids) {
    const body = () => noa.ents.getPhysics(noa.playerEntity)?.body
    // installFluids runs after installSounds, so flow is read per tick.
    const flowMeta = (id) => fluids.flow?.metaOf(id)

    let wasFeet = null
    let wasEyes = null
    let sinceSwim = 0
    let untilAmbient = ambientGap()
    let untilLavaPop = 0
    let lastBubbles = null

    const onFluidTick = (dtMs) => {
      const dt = dtMs / 1000
      const feet = fluids.feet
      const eyes = fluids.eyes

      if (feet === 'water' && wasFeet !== 'water') {
        // Vanilla splits the splash on fall distance; vertical speed stands in (8 b/s is about a two-block drop).
        const vy = body()?.velocity[1] ?? 0
        play(vy < -8 ? 'splashHigh' : 'splash')
      }

      if (eyes === 'water' && wasEyes !== 'water') play('underwaterEnter')
      if (eyes !== 'water' && wasEyes === 'water') play('underwaterExit')
      setUnderwaterBed(eyes === 'water')

      const b = body()
      const moving = b && Math.hypot(b.velocity[0], b.velocity[2]) > 0.8
      if ((feet === 'water' || eyes === 'water') && moving) {
        sinceSwim += dt
        if (sinceSwim >= SWIM_INTERVAL) { sinceSwim = 0; play('swim') }
      } else {
        // Reset rather than freeze so pushing off starts a fresh stroke.
        sinceSwim = SWIM_INTERVAL
      }

      /*
       * BlockLiquid.randomDisplayTick: flowing water (level 1-7) plays liquid.water at 1/64 per sampled cell.
       * RenderGlobal samples 667 cells a tick; this takes 32 and raises p to 667 / (64 * 32) for the same rate.
       */
      if (flowMeta) {
        for (let n = 0; n < FLOW_SOUND_SAMPLES; n++) {
          const p = noa.ents.getPosition(noa.playerEntity)
          const x = Math.floor(p[0]) + rand16()
          const y = Math.floor(p[1]) + rand16()
          const z = Math.floor(p[2]) + rand16()
          const m = flowMeta(noa.getBlock(x, y, z))
          if (!m || m.fluid !== 'water' || m.level === 0 || m.falling) continue
          if (Math.random() < FLOW_SOUND_CHANCE) { play('waterAmbient'); break }
        }
      }

      if (eyes === 'water') {
        untilAmbient -= dt
        if (untilAmbient <= 0) { untilAmbient = ambientGap(); play('waterAmbient') }
      } else {
        untilAmbient = ambientGap()
      }

      if (feet === 'lava') {
        untilLavaPop -= dt
        if (untilLavaPop <= 0) {
          untilLavaPop = 0.5 + Math.random() * 2.5
          play(Math.random() < 0.7 ? 'lavaPop' : 'lavaAmbient')
        }
      } else {
        untilLavaPop = 0
      }

      // Watched, not subscribed: survival.js emits nothing for a lost bubble. Refilling is silent in vanilla.
      if (survival && eyes === 'water') {
        const bubbles = Math.ceil((survival.air * MC.AIR_BUBBLES) / MC.AIR_TICKS)
        if (lastBubbles !== null && bubbles < lastBubbles) play('breath')
        lastBubbles = bubbles
      } else {
        lastBubbles = null
      }

      wasFeet = feet
      wasEyes = eyes
    }

    noa.on('tick', onFluidTick)
    unsubscribe.push(() => noa.off('tick', onFluidTick))
  }

  // Cave mood, BiomeAmbientSoundsHandler: each 50 ms game tick samples a block within 8 of the eyes; darkness
  // adds 1/6000, sky light drains. At 1.0 ambient.cave plays 2 blocks further out and the meter resets.
  let mood = 0
  let moodClock = 0
  const lightApi = () => deps.light ?? (typeof window !== 'undefined' ? (window.blockLight?.live ?? window.blockLight) : null)
  function moodTick() {
    const light = lightApi()
    if (!light?.getSkyLight) return
    const ext = CAVE_MOOD.blockSearchExtent
    const span = ext * 2 + 1
    const p = noa.ents.getPosition(noa.playerEntity)
    const eyeY = p[1] + 1.62
    const x = Math.floor(p[0] + Math.floor(Math.random() * span) - ext)
    const y = Math.floor(eyeY + Math.floor(Math.random() * span) - ext)
    const z = Math.floor(p[2] + Math.floor(Math.random() * span) - ext)
    const sky = light.getSkyLight(x, y, z) ?? 15
    if (sky > 0) mood -= (sky / 15) * 0.001
    else mood -= ((light.getBlockLight(x, y, z) ?? 0) - 1) / CAVE_MOOD.tickDelay
    if (mood >= 1) {
      const dx = x + 0.5 - p[0], dy = y + 0.5 - eyeY, dz = z + 0.5 - p[2]
      const d = Math.hypot(dx, dy, dz) || 1
      const k = (d + CAVE_MOOD.soundPositionOffset) / d
      play('cave', null, [p[0] + dx * k, eyeY + dy * k, p[2] + dz * k])
      mood = 0
    } else {
      mood = Math.max(mood, 0)
    }
  }
  const onMoodTick = (dtMs) => {
    moodClock += dtMs
    while (moodClock >= 50) { moodClock -= 50; moodTick() }
  }
  noa.on('tick', onMoodTick)
  unsubscribe.push(() => noa.off('tick', onMoodTick))

  if (movement) {
    // Non-positional: your own feet.
    unsubscribe.push(movement.onFootstep(({ blockId }) => play('step', blockId)))
    unsubscribe.push(movement.onLand(({ blockId, speed }) => {
      // Filters ground brushes; a real jump lands at about 8.9 b/s.
      if (speed > LAND_MIN_SPEED) play('land', blockId)
    }))
  }

  return {
    play,
    groupForBlock,
    /** Mix an event would play at (pre-slider volume, centre pitch), for the specs. */
    mixFor(event, group = null) {
      const key = MIX[event] ? event : VANILLA_EVENTS[event]
      const mix = MIX[key]
      if (!mix) return null
      const family = (!mix.shared && group && SOUND_GROUPS[group]) || { volume: 1, pitch: 1 }
      return {
        key, set: mix.set, cat: mix.cat,
        volume: typeof mix.volume === 'function' ? mix.volume(family.volume) : mix.volume * family.volume,
        pitch: mix.pitch * family.pitch, vary: mix.vary ?? 0,
      }
    },
    setVolume,
    get volumes() { return { ...volumes } },
    categoryVolume: (cat) => volumes.master * categoryGain(cat),
    get mood() { return mood },
    set mood(v) { mood = v },
    moodTick,
    // `unmapped` is the same list build-sounds.mjs refuses to build against.
    groups: SOUND_GROUPS,
    ruleForKey: soundRuleForKey,
    unmapped: unmappedBlocks,
    // `synthetic` says whether the bed is Mojang's recording or the noise stand-in; read from the manifest until built.
    get underwaterBed() {
      const synthetic = bedGain ? bedSynthetic : !manifest?.sets?.underwaterLoop?.[0]
      return { running: !!bedGain, synthetic, gain: bedGain?.gain.value ?? 0 }
    },
    get state() { return ctx ? ctx.state : 'off' },
    get context() { return ctx },
    get manifest() { return manifest },
    get decoded() { return buffers.size },
    get decodeErrors() { return decodeErrors },
    // The graph cannot say which sample played, and hurt and death share a set.
    get lastPlayed() { return lastPlayed },
    ready: () => loading,
    dispose() { unsubscribe.forEach(fn => fn()) },
  }
}
