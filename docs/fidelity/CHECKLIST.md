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

Ground truth: sounds.json in asset index 26 (1.21.8) and the playSound
arguments of each caller. Evidence for every row is test/131-ui-fidelity
("sound mix against vanilla") unless named otherwise.

| Event | Vanilla | Here | Status |
|---|---|---|---|
| step | Entity.playStepSound, v * 0.15, SoundType pitch, no random | same; the old 0.34 lift is gone | CLOSED, test/131, test/12-sounds |
| break / place | (v+1)/2, pitch * 0.8 | same | CLOSED, test/131, test/12-sounds |
| hit (mining tick) | (v+1)/8, pitch * 0.5, every 4 ticks | same | CLOSED, test/131, test/12-sounds |
| fall / land | v * 0.5, pitch * 0.75 | same | CLOSED, test/131, test/12-sounds |
| SoundType volumes | GRASS (1.0, 1.0), packed mud (0.3, 0.95), METAL pitch 1.5 | grass was 0.6, now 1.0 | CLOSED, test/131 |
| Per-event pitch randomisation | getVoicePitch (r-r)*0.2+1 on entity voices; block events none | `vary` on hurt, eat, mobs, splash; none on block events | CLOSED, test/131 |
| UI click | forUI, volume 0.25 | 0.25 (was lifted to 0.35) | CLOSED, test/12-sounds, test/131 |
| hurt / death | entity.player.hurt, damage/hit1-3 | same set | CLOSED, test/12-sounds |
| fall small / big | > 4 damage is big_fall | same; both at 0.7 so a damaging fall does not clip (recorded mix deviation in sounds.js) | CLOSED, test/12-sounds |
| splash / swim / underwater | entity.generic.splash, player.swim, ambient.underwater.* | wired; free set lacks samples, synthesised bed | CLOSED with the gap recorded, test/28-underwater |
| eat | entity.generic.eat, vol 0.5 or 1.0, every 4 ticks after 7, plus one on completion | food.js chews on the same tick schedule | CLOSED, test/131 (7 chews for a 32-tick bite) |
| burp | entity.player.burp 0.5, pitch r*0.1+0.9 | on completion | CLOSED, test/131 |
| drink | entity.generic.drink 0.5, r*0.1+0.9 | potions.js; vanilla set ships random/drink, free set silent | CLOSED, test/92-potions, gap recorded |
| ambient.cave mood | BiomeAmbientSoundsHandler: sample within 8, sky>0 drains j/15*0.001, else +(1-block)/6000, play at 1.0 offset 2, reset | same accumulator on 50 ms game ticks; 23 cave samples in the vanilla build, silent in the free build | CLOSED, test/131 |
| Doors, trapdoors, fence gates | vol 1.0 x 0.9, pitch r*0.1+0.9 | MIX doorOpen/Close etc, callable by vanilla name (`sounds.play('block.wooden_door.open', null, pos)`) | CLOSED, test/131; blocks themselves are the blocks agent's |
| Chest | 0.5, r*0.1+0.9 | chestOpen/Close | CLOSED, test/131 |
| Button, lever, pressure plate | 0.3 at 0.6/0.5 (button, lever), 0.8/0.7 (plate) | same | CLOSED, test/131 |
| Volume categories | SoundSource sliders | master node plus per-category gain at play time; rain scales by weather | CLOSED, test/131 |
| Music | music.game | not implemented: no CC0 music, and vanilla's is not redistributable | CLOSED as recorded deviation (the Music slider stores a value with nothing behind it) |

## Menus

Geometry is in GUI pixels at the base scale of 2 and measured back from the
rendered DOM by dividing by the button height (20). Screenshots in
test/screenshots/ui-*.png.

| Screen | Status |
|---|---|
| Pause: Back to Game 204, three pairs of 98 with 8 between and 4 down, Save and Quit 204, grid at a quarter of the free height, title y 40, blurred dark background. Options... sits in vanilla's slot (left of the third pair); the other halves are resume links | CLOSED, test/131 ("the pause grid"), test/09-menus |
| Pause does not stop the world clock, holds input | CLOSED, test/09-menus |
| Options: FOV slider and Difficulty on top, 2 x 150 grid of the 1.21 entries, Done 200 | CLOSED, test/131 |
| FOV slider drives the camera's vertical FOV (30..110, Normal at 70) | CLOSED, test/131 |
| Video Settings: render distance (2..32 vanilla chunks, mapped to 32-block noa chunks), GUI scale (Auto = largest fitting 320x240), view bobbing, fullscreen live; graphics, smooth lighting etc. shown disabled | CLOSED, test/131. Default render distance 8 (vanilla 12) recorded deviation for the chunk budget |
| View bobbing | hand bob only: this world has no camera bob, so OFF stops the hand bob | CLOSED as recorded deviation |
| Controls > Mouse Settings: sensitivity on vanilla's (s*0.6+0.2)^3 curve normalised at 100%, invert mouse | CLOSED, test/131 |
| Controls > Key Binds: vanilla categories and order; noa-routed actions (move, jump, sneak, sprint, attack, use, pick, inventory) rebind and Reset; keys listened for directly (Q, 1-9, T, /, F3, F5) are shown greyed | CLOSED, test/131; the greyed ones recorded |
| Music & Sounds: Master full width, then the nine SoundSource sliders | CLOSED, test/131 |
| Escape inside Options steps back one screen | CLOSED, test/131 |
| Option widgets: slider and disabled buttons drawn from the button sprite with a filter, as public/ui has no widget/slider sprite | CLOSED as recorded deviation |
| Inventory screen: 36 slots, character, split stack, Escape closes | CLOSED, test/05-inventory, test/50-inventory-escape |
| Chat: 10 s fade with the last 1 s fading, 0.5 line background, input box 0.5 | CLOSED, test/59-chat-lock-handoff, chat.js FADE_TICKS |
| Chat tab-completion visuals: #chat-suggestions box 0xD0000000, 12 px rows, selected 0xFFFF00, others 0xAAAAAA (index.html) | CLOSED for styles; the list itself is filled by the /tp autocomplete work |
| Death screen: 0x60500000 to 0xA0803030 gradient, title at 2x at y 60, message 85, Score 100 in yellow, Respawn and Title Screen 200 wide at h/4+72 and +96 | CLOSED, test/131, test/08-death, test/33-death-cursor. Title Screen is disabled (there is none) and the 20-tick button delay is not reproduced, recorded |
| Title screen panorama | not applicable: there is no title screen, the world boots straight in | CLOSED as recorded deviation |

## HUD

| Element | Status |
|---|---|
| Hotbar 9 slots, held item name above bar and moves up for armour | CLOSED, test/04-hud |
| Held item name: toolHighlightTimer 40 ticks, alpha timer*256/10 (solid 1.5 s, fades 0.5 s), re-shown only when the item or name changes | CLOSED, test/131 |
| Hearts: 10, half hearts, damage flash 3 pulses over 20 ticks, tremble under 2 hearts | CLOSED, test/04-hud, test/26-heart-animation |
| Hearts: regeneration bob (index tick % 25 up 2 px) | CLOSED, test/131 |
| Hearts: poisoned and withered | CLOSED, test/131; recoloured plain sprites since public/ui lacks the variant sprites, recorded |
| Hunger 10 icons; shake when saturation is 0 (tick % (food*3+1)); Hunger effect green icons (recoloured) | CLOSED, test/04-hud, test/131 |
| XP bar, armour bar, air bubbles | CLOSED, test/04-hud, test/28-underwater |
| XP number 0x80FF20 with a 1 px black outline on four sides | CLOSED, index.html #xp-level, test/04-hud strip shot |
| Crosshair 15 x 15 GUI px, difference blend | CLOSED, test/131 |
| Action bar: y h-68, 60 ticks, fades the last 20 | CLOSED, test/131 |
| Titles: 4x title at -10, 2x subtitle at 5, fade 10/70/20, `/title` clear, reset, title, subtitle, actionbar, times (ticks or 1s / 1d units), JSON text with colour | CLOSED, test/131 |
| GUI scale: --gui-zoom on HUD, effects, crosshair, titles, pause, options and death; Auto as Window.calculateScale | CLOSED, test/131. Default is 2, not vanilla's Auto (Auto is 3 at 1280x720 and every HUD spec was written at 2); chat and the container screens keep the fixed scale of 2. Both recorded |
| F3 debug screen | CLOSED, test/23-debug-screen (not changed this pass) |
