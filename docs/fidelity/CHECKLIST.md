# Fidelity checklist (Java 1.21)

Every audited system, one row each. Status is CLOSED (a test or a recorded
comparison stands behind it) or OPEN (missing or wrong, with what is left).
Ground truth is vanilla 1.21 `blockstates/`, `models/block/` and `sounds.json`,
plus minecraft.wiki for hardness, tools and screen layouts. Vanilla files are
only read for comparison; nothing from them is copied into the repo.

The Movement and Animation sections are written by a separate agent and are
not part of the sections below.

## Blocks

Columns: family, present, model shape, per-face texture, orientation, tint,
transparency, light, hardness/tool, drops, sound, status and evidence.

| Family | Present | Notes | Status |
|---|---|---|---|
| Grass, dirt, coarse dirt, podzol, mycelium, rooted dirt, mud | yes | grass top/side/bottom split, plains GRASS tint on greyscale sources only | CLOSED, test/01-world, test/91-biomes |
| Stone, cobble, andesite/diorite/granite + polished, smooth stone, bricks, mossy variants | yes | single texture; hardness via `T()` from raw vanilla hardness | CLOSED, test/13-drops, test/14-tools |
| Deepslate set, tuff set, calcite, dripstone, amethyst | yes | deepslate top/side pillar; chiseled tuff top/side | CLOSED, test/13-drops |
| Ores (overworld, deepslate, nether) | yes | drop minerals, pickaxe tiers | CLOSED, test/13-drops, test/14-tools |
| Sand, red sand, gravel, clay, sandstone families | yes | sandstone top/bottom/side; smooth = top on all faces | CLOSED, test/13-drops (gravel flint roll) |
| Logs, wood, stripped, planks: oak, spruce, birch, jungle, acacia, dark oak, mangrove, cherry, pale oak, crimson, warped, bamboo | yes | log top/side | CLOSED, test/13-drops, test/12-sounds |
| Leaves (8 overworld + pale oak), with FOLIAGE/SPRUCE/BIRCH tints | yes | cutout; drops sticks 2% | CLOSED, test/86-leaves |
| Wool, concrete, concrete powder, terracotta, glazed terracotta, stained glass (16 colours) | yes | glazed terracotta does not rotate per face (noa has no per-face UV rotation) | CLOSED, recorded deviation in blocks.js TERRACOTTA note |
| Glass, tinted glass | yes | alpha page; glass drops nothing | CLOSED, test/13-drops |
| Slabs and stairs (28 families) | yes | 10 ids per family, placement picks state | CLOSED, test/17-non-cube |
| Slabs/stairs for pale oak, crimson, warped, bamboo, sandstone, quartz, granite/diorite/andesite (unpolished), tuff, blackstone | no | single-texture rule in nonCubeSet blocks the multi-texture ones | OPEN |
| Fences (8 overworld woods + nether brick) | yes, new | 16 ids per material, mask re-computed on neighbour writes; vanilla post [6..10] and bars y 6-9, 12-15; wooden and nether brick do not join; leaves, pumpkins, melon, barrier excluded | CLOSED, test/130-connected-blocks |
| Fence collision height | deviation | vanilla collision is 24 px (unjumpable); here collision equals the 16 px mesh | CLOSED as recorded deviation (blockMeshes.js connected-shapes note) |
| Glass pane, iron bars | yes, new | pane post [7..9], full-height arms; panes join bars and cubes. Edge faces use the glass slice, not `glass_pane_top` | CLOSED, test/130-connected-blocks; edge texture recorded deviation |
| Stained glass panes | no | needs translucent (not cutout) non-cube material | OPEN |
| Pale oak, crimson, warped, bamboo fences | no | ids not allocated | OPEN |
| Walls (cobblestone etc.), fence gates | no | walls need tall/low side states on top of the mask | OPEN |
| Carpets (16) | yes, new | block/carpet.json 1 px slab with the wool texture, hardness 0.1, wool sound | CLOSED, test/130-connected-blocks |
| Doors, trapdoors | no | need open/closed interaction state and two-block doors | OPEN |
| Ladders | no | item exists, unplaceable (items.js UNPLACEABLE) | OPEN |
| Torches (floor + wall) | yes | single element per template_torch.json, wall tilt 22.5 deg, light 14 | CLOSED, test/66-torch, test/77-torch-flame |
| Lanterns, soul torches, soul lanterns | no | lantern model has per-face UVs this mesher does not support | OPEN |
| Glowstone, sea lantern, froglights, shroomlight, redstone lamp | yes | emission from blockLight.js | CLOSED, test/56-block-light, test/58-glowstone-radial |
| Signs, standing and wall (oak) | yes | 16 rotations + 4 wall facings, text editor | CLOSED, test/76-signs, test/82-sign-rotation, test/83-sign-edit |
| Signs in other woods, hanging signs | no | | OPEN |
| Banners | no | | OPEN |
| Flowers, short/tall grass, ferns, dead bush, mushrooms, lily pad, double plants | yes | cross models, grass tint | CLOSED, test/86-leaves, test/91-biomes |
| Crops (wheat etc.), saplings, sugar cane | no | | OPEN |
| Bamboo | yes | | CLOSED, test/94-bamboo |
| Water, lava (+ flow levels) | yes | water tint 0x3F76E4 | CLOSED, test/19-fluids, test/41-fluid-flow, test/46-water-look |
| Bookshelf, crafting table, furnace family, barrel, loom, smithing etc. | yes | front faces | CLOSED, test/42-furnace, test/13-drops (bookshelf 3 books) |
| Beds, chests | no | entity-rendered in vanilla | OPEN |
| Buttons, levers, pressure plates, rails | no | | OPEN |
| Snow block | yes | drops nothing (no snowball item) | CLOSED, test/13-drops |
| Snow layers | no | | OPEN |
| Paintings | yes | block, not entity | CLOSED, test/87-paintings |
| Sound group mapping for every registered block | yes | rule table, unmapped list must be empty | CLOSED, `unmappedBlocks()` empty, test/12-sounds |
| Drop mapping for every registered block | yes | rule table, unmapped list must be empty | CLOSED, `unmappedDrops()` empty, test/13-drops |
| Creative tab for every item | yes | | CLOSED, `uncategorisedItems()` empty |

## Textures

| Item | Status |
|---|---|
| One table (blocks.js) drives the texture build; names are vanilla `textures/block/<name>.png` | CLOSED, scripts/build-textures.mjs imports BLOCK_TYPES |
| Free (CE) source substitutes for 1.17+ blocks (CE_SUBSTITUTES) | CLOSED, recorded in build-textures.mjs |
| Non-cube textures were upside down (invertY) | CLOSED, fixed earlier, test/66-torch |
| Fence, pane, bars, carpet faces sample the right slice of planks, glass, iron_bars, wool | CLOSED, screenshot test/screenshots/connected-blocks.png |
| Animated strips (magma, water, lava, sea lantern) | CLOSED, test/39-animated-textures |
| Full face-by-face comparison of every block against the vanilla backup library | OPEN, not done in this pass |

## Sounds

| Event | Vanilla | Here | Status |
|---|---|---|---|
| step | SoundType volume * 0.15, pitch | 0.34 (lifted, ratios kept), pitch per group | CLOSED, recorded deviation in sounds.js MIX note; test/12-sounds |
| break / place | (v+1)/2, pitch * 0.8 | 0.8, 0.8 | CLOSED, test/12-sounds |
| hit (mining tick) | (v+1)/8, pitch * 0.5 | 0.22, 0.5 | CLOSED, test/12-sounds |
| fall / land | v * 0.5, pitch * 0.75 | 0.55, 0.75 | CLOSED, test/12-sounds |
| METAL pitch 1.5 (iron block, now iron bars) | yes | yes | CLOSED, test/12-sounds |
| UI click on button release | ui.button.click | yes | CLOSED, test/12-sounds |
| player hurt and death share damage/hit1-3 | yes | yes | CLOSED, test/12-sounds |
| water enter, swim, underwater ambience | yes | wired; free set lacks samples | CLOSED with the gap recorded, test/28-underwater |
| eat, drink | entity.generic.eat / drink | free set lacks drink sample | OPEN |
| ambient cave, music | | not implemented | OPEN |

## Menus

| Screen | Status |
|---|---|
| Pause: Back to Game (wide), paired link rows, Save and Quit to Title (wide). Vanilla's Advancements/Statistics/Feedback/Player Reporting are replaced with resume links, layout kept | CLOSED, test/09-menus ("the menu screens render"), test/37-menu-cursor |
| Pause does not stop the world clock, holds input | CLOSED, test/09-menus |
| Options and Controls | CLOSED for presence, test/09-menus; full option list OPEN |
| Inventory screen: 36 slots, character, split stack, Escape closes | CLOSED, test/05-inventory, test/50-inventory-escape |
| Chat: 10 s fade with the last 1 s fading, history, T and / open | CLOSED, test/59-chat-lock-handoff, chat.js FADE_TICKS |
| Chat tab-completion UI | OPEN, owned with /tp autocomplete work |
| Death screen | CLOSED, test/08-death, test/33-death-cursor |

## HUD

| Element | Status |
|---|---|
| Hotbar 9 slots, held item name above bar and moves up for armour | CLOSED, test/04-hud |
| Hearts: 10, half hearts, empty from the right, damage flash 3 pulses over 20 ticks, tremble under 2 hearts | CLOSED, test/04-hud, test/26-heart-animation |
| Hunger 10 icons | CLOSED, test/04-hud |
| XP bar, armour bar, air bubbles | CLOSED, test/04-hud, test/28-underwater |
| Crosshair difference blend | CLOSED, index.html `mix-blend-mode: difference`; test/04-hud "HUD strip" shot |
| F3 debug screen | CLOSED, test/23-debug-screen |
| Action bar, titles | OPEN, not found in hud.js |
