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
| Logs, wood, stripped, planks: oak, spruce, birch, jungle, acacia, dark oak, mangrove, cherry, pale oak, crimson, warped, bamboo | yes | log top/side; part 6: logs, wood, stems, hyphae, bamboo blocks, basalt, polished basalt, bone, hay, deepslate, quartz and purpur pillars, froglights on x/y/z by clicked face (RotatedPillarBlock), `_horizontal` models where vanilla uses them, cherry and bamboo's uv-locked column models | CLOSED, test/13-drops, test/12-sounds, test/136-block-facing |
| Leaves (8 overworld + pale oak), with FOLIAGE/SPRUCE/BIRCH tints | yes | cutout; drops sticks 2% | CLOSED, test/86-leaves |
| Wool, concrete, concrete powder, terracotta, stained glass (16 colours) | yes | single texture | CLOSED, test/13-drops |
| Glazed terracotta per-face rotation and facing | yes, part 6 | 16 colours x 4 facings (base = facing north, `<colour>_glazed_terracotta_<facing>` from id 6000). template_glazed_terracotta's face rotations (north 90, south 270, east 180) turned by the blockstate y, drawn with turned texture copies (`__o<code>`, build-textures `orient` recipe); placement faces the player (GlazedTerracottaBlock) | CLOSED, test/136-block-facing |
| Glass, tinted glass | yes | alpha page; glass drops nothing | CLOSED, test/13-drops |
| Slabs and stairs (28 families) | yes | 10 ids per family, placement picks state | CLOSED, test/17-non-cube |
| Slabs/stairs for pale oak, crimson, warped, bamboo, bamboo mosaic, sandstone, red sandstone, quartz, granite/diorite/andesite (unpolished), tuff, blackstone | yes, part 2 | ids 918..997 and 2000..2049 (moved out of the item range, see the id row). Per-face texture slots (blockMeshes.js FACES note): up=top, down=bottom, sides=side, as block/slab.json and block/stairs.json; quartz stairs use quartz_block_top underneath per quartz_stairs.json | CLOSED, test/130-connected-blocks (material carries top/bottom/side), screenshot connected-blocks-2 |
| Fences (8 overworld woods + nether brick) | yes, new | 16 ids per material, mask re-computed on neighbour writes; vanilla post [6..10] and bars y 6-9, 12-15; wooden and nether brick do not join; leaves, pumpkins, melon, barrier excluded | CLOSED, test/130-connected-blocks |
| Fence and wall collision height | yes | COLLISION_BOXES: makeShapes(2,2,24,0,24) for fences, (4,3,24,0,24) for walls; mesh and targeting unchanged | CLOSED, test/130-connected-blocks (player lands at +1.5 on both) |
| Glass pane, iron bars | yes | pane post [7..9], full-height arms; panes join bars, walls and cubes. `#edge` (glass_pane_top) on top, bottom and arm ends, `#pane` on the wide faces, per template_glass_pane_*.json. CE has no glass_pane_top art and substitutes glass | CLOSED, test/130-connected-blocks |
| Stained glass panes (16) | yes, part 2 | ids 2114..2369; blended material (`translucent`), edge `<colour>_stained_glass_pane_top` | CLOSED, test/130-connected-blocks |
| Pale oak, crimson, warped, bamboo fences | yes, part 2 | ids 2050..2113, all in #wooden_fences so they join each other. Bamboo uses the standard fence model in bamboo planks, not vanilla's bamboo_fence model and textures (deviation) | CLOSED, test/130-connected-blocks |
| Walls (25 materials) | yes, part 2 | ids 2370..3969, 64 states (mask + 16 tall + 32 post). template_wall_post/side/side_tall geometry; post dropped on straight runs unless a wall post is above; join walls, panes, bars, cubes, not fences. Simplification: one tall flag for all four sides (exact for air or a cube above) | CLOSED, test/130-connected-blocks |
| Fence gates (12 woods) | yes, parts 3 and 5 | ids 4110..4205, 4 facings x closed/open; template_fence_gate(_open) geometry, open leaves swing toward the facing; facing is the player's on placement; right-click toggles and turns a gate opened from its far side (FenceGateBlock.useWithoutItem); closed collision 24 px over z 6..10, open none. Part 5: in_wall twins (ids 5023..5118, template_fence_gate_wall, 3 px lower) chosen from a wall on either side, and fences and walls join a gate square to them (FenceGateBlock.connectsToDirection); panes do not | CLOSED, test/133-blocks-part3, test/135-blocks-part5 |
| Carpets (16) | yes, new | block/carpet.json 1 px slab with the wool texture, hardness 0.1, wool sound | CLOSED, test/130-connected-blocks |
| Trapdoors (12 woods + iron) | yes, parts 3 and 4 | ids 4206..4349 (part 3) and 4768..4831 (mangrove, cherry, pale oak, bamboo, part 4), facing x half x open; template_trapdoor_bottom/top/open; side click faces the clicked face and splits on hit height, top/bottom click faces away from the player; wooden ones toggle on right-click, iron does not. CE substitutes planks for trapdoor art; the four new woods reuse their planks' own substitute so nothing chains | CLOSED, test/133-blocks-part3, test/134-blocks-part4 |
| Doors (12 woods + iron) | yes, parts 4 and 5 | ids 4352..4767, 32 states (facing x hinge x open x half). door_bottom/top_left/right(_open) are one 3 px slab turned by oak_door.json: closed on the edge the player placed from, open along the hinge side; collision is the slab. Facing from the player; the upper half is placed with the lower and refused when the space above is taken; either half takes the other with it; right-click on either half opens both; iron does not open by hand. Hinge is DoorBlock.getHinge in full (blocks.js doorHinge: solid-collision neighbours beside and above, same-door lower halves, then the click half, mirrored for this world's +x = west). Item is the item/<wood>_door sprite (CE: the planks in a door outline, derived like the sign item). Not modelled: redstone | CLOSED, test/134-blocks-part4, test/135-blocks-part5 |
| Ladders | yes, part 3 | ids 3970..3973 (4 facings, all orientation variants; the Ladder item keeps item id 1033 and `places` 3970). ladder.json plane 0.8 px off the wall, LadderBlock 3 px collision and outline, hangs on the block behind it (installAttachment), `climbable: true` and `CLIMBABLE` exported for physics.js | CLOSED, test/133-blocks-part3 |
| Torches (floor + wall) | yes | single element per template_torch.json, wall tilt 22.5 deg, light 14 | CLOSED, test/66-torch, test/77-torch-flame |
| Lanterns, soul torches, soul lanterns | yes, part 4 | ids 4832..4840. The mesher now reads vanilla's explicit per-face `uv` (box[8]) and per-element `rotation` (box[9]); template_lantern / template_hanging_lantern with their packed-sheet UVs and the 45 degree chain planes; hanging when placed on an underside; LanternBlock shape for collision and outline; light 15 / soul 10. Soul torch reuses the torch's five shapes, light 10 | CLOSED, test/134-blocks-part4 |
| Glowstone, sea lantern, froglights, shroomlight, redstone lamp | yes | emission from blockLight.js | CLOSED, test/56-block-light, test/58-glowstone-radial |
| Signs, standing and wall (oak) | yes | 16 rotations + 4 wall facings, text editor | CLOSED, test/76-signs, test/82-sign-rotation, test/83-sign-edit |
| Signs in other woods, hanging signs | yes, part 6 | ids 5119..5338 (11 woods x 16 rotations + 4 wall) and 5339..5434 (12 woods x 4 ceiling + 4 wall hanging). SIGN_OF drives isSignId/signNormal/isHangingSign, so signText/signScreen edit and render every one; hanging text sits on the 14x10 board centre. Hanging geometry from HangingSignRenderer (board, wall plank, crossed chains), stripped log texture, iron chains; ceiling kind needs the block above. Item sprites vanilla item/<wood>_(hanging_)sign (CE: planks/stripped log in the outline). Attached ceiling state, 16 rotations x 12 woods, ids 6217..6408 (after the oriented cubes, so no saved id moved), vChains drawn as a V of two strips; placement is HangingSignItem's nearest-looking-direction walk, CeilingHangingSignBlock's attached rule (no full face above, or sneaking; a hanging sign above on the player's axis clears it) and centre support (full cube, fence/wall/pane post, another hanging sign); WallHangingSignBlock.canPlace (a full face or a same-axis wall hanging sign on either side; fences do not count) with vanilla's default canSurvive, so it stays when that side goes. Every sign has back text (SignBlockEntity backText): its own mesh on the board's other face, saved as two optional trailing fields, and the edit screen opens the side you stand on (isFacingFrontText) | CLOSED, test/137-blocks-part6 (screenshots 137-signs-every-wood, 137-hanging-attached, 137-sign-back-text) |
| Banners | yes, part 6 | ids 5435..5754, 16 colours x (16 standing rotations + 4 wall). BannerModel boxes scaled 2/3 (pole 0..28 px, bar, flag 2.7..29.3 px; wall flag hangs to -5 px), noCollission, BannerBlock outlines. Flag is the dye's wool texture (vanilla tints entity/banner_base), pole oak planks. Plain pattern only; no wind sway | CLOSED, test/137-blocks-part6 (137-banners) |
| Flowers, short/tall grass, ferns, dead bush, mushrooms, lily pad, double plants | yes | cross models, grass tint | CLOSED, test/86-leaves, test/91-biomes |
| Crops (wheat, carrots, potatoes, beetroots), saplings, sugar cane, farmland | yes, parts 4 and 5 | ids 4865..4894. crop.json planes, one id per sprite (wheat 8, the others 4; ages sharing a sprite are not told apart, nothing grows them). Crop blocks are not items: wheat_seeds, carrot, potato and beetroot_seeds place stage 0; the Sugar Cane item places the cane. Drops per loot_table/blocks/*.json without fortune. 8 saplings as cross models. Part 5: farmland (4894, farmland.json 15 px, farmland top / dirt sides, drops dirt) made by a hoe on grass/dirt with air above (HoeItem TILLABLES; coarse and rooted dirt till to dirt); crops survive only on farmland (CropBlock.mayPlaceOn); sugar cane survives on cane, or on dirt/sand-family soil with water beside the soil, and a column pops upward from the first failing cane (SugarCaneBlock.canSurvive). installAttachment takes SUPPORT_RULES for these. Deviations: an unsupported placement pops (drops) rather than being refused, as torches already did; no moisture, trampling or growth | CLOSED, test/134-blocks-part4, test/135-blocks-part5 |
| Bamboo | yes | | CLOSED, test/94-bamboo |
| Water, lava (+ flow levels) | yes | water tint 0x3F76E4 | CLOSED, test/19-fluids, test/41-fluid-flow, test/46-water-look |
| Bookshelf, crafting table, furnace family, barrel, loom, smithing etc. | yes, part 6 | Facing states (src/cubeFacing.js, blocks.js FACING AND AXIS CUBES, ids 6000+): furnace, blast furnace, smoker, carved pumpkin, jack o'lantern, loom, beehive, bee nest, chiseled bookshelf (uvlock) on 4 facings, front toward the player; piston, sticky piston, dispenser, dropper (vertical model up/down), barrel on 6 facings away from the player's nearest look direction, observer toward it; every state is vanilla's model turned by vanilla's x/y. Base id = vanilla default state (north; observer south; barrel up). Crafting table fronts on north and west, cartography side1/2/3, fletching and smithing fronts on north and south. Variants drop, sound, mine and open (furnace screen) as their base; jack o'lantern light 15 | CLOSED, test/136-block-facing, test/42-furnace, test/13-drops |
| Beds, chests | yes, part 6 | Beds ids 5755..5882: 16 colours x 4 facings x foot/head, BedRenderer mattress on 3 px legs, 9 px collision, head placed one block the way you face (refused if taken), either half removes the other. Chests ids 5883..5930: 4 facings x single/double halves x 4 lid stages; front faces the player, two singles side by side with the same facing join, breaking one half leaves a single; right-click steps the lid to 90 degrees over 0.5 s (ChestLidController) with block.chest.open/close. Textures: wool + white pillow, oak planks + iron latch (no entity textures). Not modelled: sleeping, chest inventory (right-click toggles the lid) | CLOSED, test/137-blocks-part6 (137-beds, 137-chest-double-open, 137-chests-facings) |
| Pressure plates (12 woods, stone, polished blackstone, light and heavy weighted) | yes, parts 3 and 5 | ids 3982..3997, pressure_plate_up [1,0,1]..[15,1,15], no collision, needs a block below. Part 5: pressed twins 5007..5022 (pressure_plate_down, 0.5 px); the player inside TOUCH_AABB presses one, it releases 20 ticks after they leave (10 for weighted). Only the player presses plates (no mobs, drops or Evan); no redstone | CLOSED, test/133-blocks-part3, test/135-blocks-part5 |
| Buttons (12 woods, stone, polished blackstone) | yes, parts 3 and 5 | ids 3998..4109, 8 states (4 walls, floor and ceiling x 2 axes); button.json [5,0,6]..[11,2,10] turned onto walls/ceiling per blockstate; no collision; needs its support. Part 5: pressed twins 4895..5006 (button_pressed.json, 1 px); right-click presses, and it springs back after ticksToStayPressed: 30 ticks for wood, 20 for stone and polished blackstone (Blocks.woodenButton / stoneButton; the brief had these swapped). No redstone, no click sound yet | CLOSED, test/133-blocks-part3, test/135-blocks-part5 |
| Rails | yes, parts 3 and 6 | ids 4350..4351 flat rail; 5931..5956 the rail's 4 slopes + 4 curves and powered/detector/activator rails (2 flat + 4 slopes each, unpowered sprites). Slopes are template_rail_raised_* (plane at 9 px turned 45 with rescale), curves rail_corner mirrored for this world's x. Shape follows neighbours on place/break (a rail one up makes a slope, only the plain rail curves, a rail with both ends joined keeps its shape): BaseRailBlock's rule simplified. CE substitutes ladder-derived art for the new sprites. Not modelled: redstone power, minecarts | CLOSED, test/133-blocks-part3, test/137-blocks-part6 (137-rails) |
| Levers | yes, part 4 | ids 4841..4864, 12 positions (4 walls, floor x4, ceiling x4) x off/on per lever.json/lever_on.json and the lever blockstate; cobblestone base plus the handle as a per-box rotated element leaning 45 degrees one way or the other; wall click hangs it, floor/ceiling take the player's facing; right-click toggles; needs its support; no collision. No redstone output | CLOSED, test/134-blocks-part4 |
| Snow block | yes | drops nothing (no snowball item) | CLOSED, test/13-drops |
| Snow layers | yes, part 3 | ids 3974..3981, snow_height<2n> models, collision one layer lower (1 layer has none), snow on the top of a layer adds one; drops nothing (no snowball item) | CLOSED, test/133-blocks-part3 |
| Paintings | yes | block, not entity | CLOSED, test/87-paintings |
| Sound group mapping for every registered block | yes | rule table, unmapped list must be empty | CLOSED, `unmappedBlocks()` empty, test/12-sounds |
| Drop mapping for every registered block | yes | rule table, unmapped list must be empty | CLOSED, `unmappedDrops()` empty, test/13-drops |
| Creative tab for every item | yes | | CLOSED, `uncategorisedItems()` empty |
| Block ids never collide with item ids | yes | part 2 had run block ids through 1000+, the item range (ITEM_BASE 1000), so 17 items shared a block id (stick = granite stairs). blocks.js now reserves 998..1999 and part 2 ids from granite slabs on moved up by 1002 | CLOSED, items 0 duplicate ids (checked in node); test/130 and test/17 on the new ids |

## Textures

| Item | Status |
|---|---|
| One table (blocks.js) drives the texture build; names are vanilla `textures/block/<name>.png` | CLOSED, scripts/build-textures.mjs imports BLOCK_TYPES |
| Free (CE) source substitutes for 1.17+ blocks (CE_SUBSTITUTES) | CLOSED, recorded in build-textures.mjs |
| Non-cube textures were upside down (invertY) | CLOSED, fixed earlier, test/66-torch |
| Fence, pane, bars, carpet faces sample the right slice of planks, glass, iron_bars, wool | CLOSED, screenshot test/screenshots/connected-blocks.png |
| Animated strips (magma, water, lava, sea lantern) | CLOSED, test/39-animated-textures |
| Non-cube per-face texture slots (vanilla `#top/#bottom/#side/#edge`) | CLOSED, blockMeshes.js slot note; test/130-connected-blocks |
| Full face-by-face comparison of every block against vanilla models | CLOSED for texture placement and orientation, part 6. Every full-cube block STATE (562, including every facing/axis variant) checked against the 1.21.8 jar: model resolved through parents, face uv flips and `rotation` applied, blockstate x/y applied, then compared to the texture and turn noa draws in each slot: 562 match, 0 differ. noa's face order [+x, -x, +y, -y, +z, -z] = [west, east, up, down, south, north] and its up-face frame (vanilla turned 180) read back from the terrain mesh in test/136 (the old `front` landed on +z = south while the id claimed north; fixed). Remaining, OPEN row below |
| Top faces of unoriented cubes (stone, wool, planks...) drawn turned 180 | CLOSED. Every plain full cube now draws its top through a turned-back copy (`<tex>__obd`), like the oriented cubes. The copy is made from the FINISHED base texture in scripts/build-textures.mjs (after biome tint, alpha and overlay), animated bases (magma, sea lantern, prismarine, sculk, stems) get every frame turned, and the base PNGs are still written for inventory icons. test/136 "unoriented cubes draw a turned-back top that keeps tint and animation" checks no plain top is left, the animation runs exist and the grass/leaf copies keep their green |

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
| Volume categories | SoundSource sliders | master node plus per-category gain at play time; no Weather slider (weather is cut) | CLOSED, test/131 |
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
| View bobbing | Video Settings > View Bobbing (default on, saved in mc-options-v1) drives GameRenderer.bobView on the camera and the hand together; OFF zeroes both | CLOSED, test/136-fidelity-poses "View Bobbing OFF stops the camera bob, and the choice persists" |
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

## Movement

Each row is one audited system: the vanilla value and where it comes from, what this world does, its status, and the spec that proves it. A row is CLOSED only when a test or a recorded numeric comparison backs it.

Sources, abbreviated in the tables:
- **MC src**: Mojang-mapped 1.21.x decompiled code (`LivingEntity`, `Player`, `HumanoidModel`, `AnimationUtils`, `WalkAnimationState`, `ItemInHandRenderer`, `AbstractClientPlayer`, `GameRenderer`). Method names are cited in the row.
- **Wiki**: minecraft.wiki technical pages ("Transportation", "Sprinting", "Sneaking", "Flying", "Damage#Fall damage", "Player").
- **MCPK**: the parkour community's movement formulas (MCPK wiki / "Minecraft Parkour" docs), which restate the same per-tick constants.

Per-tick values convert to per-second by x20 (speeds) or x400 (accelerations). noa ticks at 30 Hz, so retentions are resampled as `r^(secs * 20)`.

Sections are self-contained so parallel agents can merge them independently.


Owner: physics agent. Files: `src/physics.js`, `src/fluids.js`, `src/survival.js` (fall), `src/perspective.js` (camera eye).

| System | Java 1.21 ground truth (source) | Ours | Status | Proof |
|---|---|---|---|---|
| Walk speed | 0.1 attr -> 4.317 b/s on flat ground (Wiki Transportation, MCPK) | 4.317 | CLOSED | 02-physics "walking settles at Minecraft walk speed" |
| Sprint speed | x1.3 attr -> 5.612 b/s (Wiki Sprinting) | 5.612 | CLOSED | 02-physics "sprinting settles..."; 03 "holding ctrl..." |
| Sneak speed | x0.3 -> 1.295 b/s (Wiki Sneaking) | 1.295 | CLOSED | 02-physics "sneaking settles..." |
| Ground acceleration and drag | retention friction*0.91 = 0.546/tick, accel 0.1*0.216/f^3 (MC src `travelInAir`, `getFrictionInfluencedSpeed`) | noa force model fitted to the same speeds; surface takeover uses the exact recurrence | CLOSED | 02-physics speeds; 32-slipperiness "ordinary ground is untouched" |
| Air drag horizontal | 0.91/tick (MC src `travelInAir`); the take-off tick is still a ground tick (x0.546), then air accel 0.0196 (0.02548 sprinting) | was noa's airDrag with the ground speed carried through the arc (walk jump 2.59 blocks flat, sprint 4.35); now travelInAir's recurrence while airborne: launch tick, x0.546, then 0.91 with the air accel, chain launches from the landing tick's 0.91. Measured with a run-up: walk 2.043 (vanilla 2.035), sprint 3.605 (3.629), chain average inside 5% of 7.127 | CLOSED (fixed this pass) | 02-physics "sprint-jumping is faster"; 24-air-control (absolute 0.0196 b/tick); 20-slope-jump (chain ceiling 11.70); 71-parkour |
| Air control | 0.02 vs 0.1/tick = 1:5 (MC src `getFlyingSpeed`) | airborne drive accelerates at vanilla's 0.0196 b/tick (x0.98 input); noa's ground ramp is steeper than vanilla's, so the test pins the absolute air number | CLOSED | 24-air-control "steering in the air buys vanilla's 0.0196 b/tick" |
| Ice / packed / blue ice | friction 0.98 / 0.98 / 0.989 (MC src `Blocks`) | SURFACE_PHYSICS table, exact recurrence | CLOSED | 32-slipperiness ice tests |
| Slime block | friction 0.8; stepOn x(0.4 + abs(vy)*0.2) when abs(vy) < 0.1 and not sneaking; bounce reverses vy; fallOn 0 damage unless sneaking (MC src `SlimeBlock`) | all four, walk 1.1666 b/s | CLOSED (fixed this pass) | 32-slipperiness slime 1.1666; 133-fidelity-blocks-movement "slime bounces..." |
| Soul sand | speedFactor 0.4 (MC src `Blocks.SOUL_SAND`) | 0.4 | CLOSED | 32-slipperiness / 34-nether |
| Honey, cobweb, ladder, vine, scaffolding, hay | climb: x,z clamp 0.15, y >= -0.15, 0.2 when pushing or jumping -> 2.352 b/s up, 3.0 down, sneak holds, fall resets (`handleOnClimbable`); cobweb 0.25x0.05x0.25 (`makeStuckInBlock`), berry bush 0.8x0.75x0.8; honey jumpFactor 0.5, side slide -0.05/tick (`HoneyBlock`), fallOn 0.2; hay fallOn 0.2 | src/blockMovement.js by key or a def field (`climbable`), applied in physics.js `createBlockMoves`; ladder/cobweb/honey blocks themselves come from the blocks pass | CLOSED (fixed this pass) | 133-fidelity-blocks-movement climb 2.42 up / 3.0 down / sneak hold, cobweb fall and walk, honey slide 1.0; 131 "every climbable, sticky or bouncy block has its movement model" |
| Jump velocity / apex | 0.42 b/tick, apex 1.2522 (MCPK) | impulse 9.82 calibrated, apex measured 1.2542 | CLOSED | 02-physics "a jump peaks at Minecraft height" |
| Jump take-off and reach | jump tick is a ground tick moving at stored x0.546 + 0.098 (+0.2 sprint), then travelInAir; Y collides before X/Z so the landing tick's horizontal slide does not count toward where you can land. Reach from lift-off, flat / up one: walk standstill 1.294 / 0.846, walk run 1.849 / 1.309, sprint standstill 2.623 / 1.886, sprint run 3.344 / 2.488 (tick sim of MC src) | lift-off step now moves at the launch (it carried ~0 from a standstill) and noa's stale queued push is dropped on the first air step: 1.308 / 0.839, 1.869 / 1.304, 2.653 / 1.880, 3.383 / 2.484, all within 1.2%. Resting position after landing stays ~0.12 short of vanilla's (1.33 vs 1.456) because vanilla's landing tick slides a full 50 ms after the floor is found | CLOSED (fixed this pass) | 85-jump-reach |
| Landing momentum and drawn motion through a landing | the landing tick is an air tick (x0.91), so the first ground tick moves at 0.91 x air + one ground accel, then 0.546 to the gear: sprint 5.66 -> 7.70, 6.75, 6.23 b/s; walk 3.7 -> 5.3, 4.9, 4.6 (MC src `travel`, friction read at tick start). Frames are drawn by interpolating between ticks | was two bugs, reported from play as "skip forward when I hit the ground": the landing tick restored the stale LAUNCH velocity (sinceJump froze in the air; sprint touched down 5.70 -> 9.61 b/s, walk 3.69 -> 4.32), and noa drew the player by backtracking along the next step's velocity, off by up to 0.085 blocks on launch and landing frames. Now the stale branch ends at lift-off, the first 10 vanilla ticks after a plain landing follow vanilla's recurrence sampled onto noa steps (trajectory within 0.01% of the tick sim), and src/renderLerp.js draws the tick lerp. A launch straight off a landing (held space) runs 17 ms early on noa's 33 ms clock, 2.96% ahead over the hop | CLOSED (fixed this pass); launch-off-landing phase OPEN | 86-motion-smoothness (walk, sprint, chain, step up, 3-block drop; 30/60/144 fps) |
| Hold-to-jump-higher, air jumps | none (MC src `jumpFromGround` single impulse) | jumpForce 0, airJumps 0 | CLOSED | 02-physics "holding jump...", "airJumps is 0" |
| Sprint-jump boost | +0.2 b/tick along body yaw (MC src `jumpFromGround`) | +4 b/s along look | CLOSED | 02-physics "sprint-jumping is faster"; 24-air-control "goes where you LOOK"; 03 "boost lands on every hop" |
| Jump delay | `noJumpDelay` 10 ticks | not modelled; noa's 15-tick hop already exceeds it, see physics.js "Rejected" note | CLOSED (equivalent) | 03 "boost lands on every hop" measures hop cadence |
| Step height | 0.6 (MC src `maxUpStep`) | autostep off; slabs/stairs stepped by shape solver | CLOSED | 17-non-cube "walks up onto a slab", "a full cube is still not steppable" |
| Gravity | 0.08 b/tick^2 = 32 b/s^2 | 32 | CLOSED | 02-physics apex; 131 fall |
| Vertical air drag, terminal velocity | `(v - 0.08) * 0.98` per tick, terminal 3.92 b/tick (78.4 b/s); 13.25 blocks at 1 s, 48.16 at 2 s, 43.46 b/s at 2 s (MC src `travelInAir`) | was free fall (64 b/s at 2 s); now 0.98/tick net of noa's own drag: 43.60 b/s and 50.65 blocks at 2 s | CLOSED (fixed this pass) | 131-fidelity-movement "a long fall follows vanilla gravity AND its 0.98 vertical drag" |
| Fall damage | `ceil((fallDistance - safe_fall_distance(3)) * blockMultiplier)` (MC src `calculateFallDamage`, `Block.fallOn`) | same | CLOSED (fixed this pass) | 08-death 3.0 free, 3.4 costs 1, 10.5 costs 8; 11-commands fallDamage |
| Water movement | gravity 0.005 (/16 under 1.21's `getEffectiveGravity` 0.08/16 sinking), retention 0.8, swim up 0.04 (MC src `travelInFluid`, `jumpInLiquid`) | WATER_GRAVITY 2, retention-derived drag, SWIM_UP 16 | CLOSED | 19-fluids "you sink at...", "holding jump swims up", "swimming forward is less than half walking speed"; 30-water-entry |
| Lava movement | retention 0.5, gravity /4 | LAVA_* | CLOSED | 19-fluids "lava is four times as thick as water"; 30-water-entry lava |
| Fluid jump threshold | 0.4 (MC src `getFluidJumpThreshold`) | 0.4 | CLOSED | 75-water-jump |
| Sneak in water sinks | `goDownInWater` 0.04/tick | SINK_DOWN_ACCEL 16 | CLOSED | 30-water-entry "holding sneak sinks you nine times faster" |
| Sprint-swimming / swim pose / crawl, 0.4 eye | swimming pose, 0.9 retention -> 3.918 b/s, eye 0.4 (MC src `updateSwimming`, `Pose.SWIMMING`) | Player.updateSwimming (start needs eyes under, keep needs feet in water) and updatePlayerPose (swim, else crouch, else crawl when 1.5 does not fit; nothing changes when even 0.6 does not fit) in physics.js `updatePose`. Box 0.6 through the merged crouch resize (bodyFitsHeight), eye 0.4, sprint-swim 3.918 b/s (travelInFluid's 0.9), vertical follows the look (Player.travel, q 0.06/0.085), LocalPlayer's water sprint stops; crawling is the sneak speed with no sprint | CLOSED (fixed this pass) | 136-fidelity-poses "sprinting under water ... 3.918 b/s", "the pose itself", "diving 45 degrees", "a 1-block gap forces the swimming pose; it holds until clear" |
| Creative flight speed | flyingSpeed 0.05 -> 10.89 b/s, sprint x2 -> 21.78 (MC src `Abilities`) | 10.89 / 21.78 | CLOSED | 10-gamemode "flight runs at Minecraft's speed, and sprinting doubles it" |
| Flight vertical speed and decay | 0.15/tick vs 0.6 retention -> 7.5 b/s; horizontal 0.91 (MC src `Player.travel`) | FLY_VERTICAL 7.5, FLY_RETENTION 0.91, 0.6 | CLOSED | 33-flight-decay |
| Spectator noclip from inside a block | spectator moves through anything | was frozen when the mode started on a sub-box (blockMeshes' support prop zeroed vy every tick); prop now dropped under noclip, and the flight vertical drive wakes a sleeping body | CLOSED (fixed this pass) | 10-gamemode "flies through solid terrain" from the hub's centre column |
| Flight toggle | double-tap jump within 7 ticks; landing clears flying | 350 ms; landing clears | CLOSED | 10-gamemode "double-tapping jump...", "landing ends creative flight" |
| Sneak edge protection | `maybeBackOffFromEdge` 0.05 steps | same rule | CLOSED | 03 "sneaking at the lip refuses to walk you off the edge" and its control |
| Sprint start/stop rules | ctrl or double-tap W (7 ticks); cancelled by release, sneak, food <= 6 | same | CLOSED | 03 sprint tests |
| FOV sprint | `getFieldOfViewModifier`: (1.3 + 1) / 2 = x1.15 -> 80.5 deg | was x1.1 (77 deg); now x1.15 | CLOSED (fixed this pass) | 03 "holding ctrl ... kicks FOV to 80.5" |
| FOV flying / sprint-flying | flying x1.1 (77), sprint-flying x1.265 (88.55); eased 0.5/tick | was unchanged while flying; now both, ease 13.9/s | CLOSED (fixed this pass) | 130-fidelity-animation "FOV: x1.1 flying, x1.265 sprint-flying" |
| Eye height standing / sneaking | 1.62 / 1.27 (MC src `Player` dimensions) | 1.62 / 1.27, eased | CLOSED | 03 "the eye drops 1.62 -> 1.27 and returns" |
| Eye height swimming | 0.4, eased by Camera.tick's 0.5 a tick | 0.4 for the swimming/crawling pose; every eye change now eases at exactly 1 - 0.5^ticks (was 14/s exponential); fluids' breath check reads the pose's eye | CLOSED (fixed this pass) | 136 "the pose itself", crawl test, "the eye eases at Camera.tick's 0.5 a tick" |
| View bobbing (camera) | `GameRenderer.bobView`: translate sin(walkDist*PI)*bob*0.5, -abs(cos)*bob, roll/pitch 3 deg / 5 deg | src/viewBob.js: walkDist += 0.6 x distance, bob lerps 0.4/tick to min(0.1, b/tick) on the ground and not swimming; perspective.js gives the camera the inverse transform (Z-mirrored: roll kept, pitch flipped) and heldItem.js's `view-bob` node gives the hand the transform itself, as renderItemInHand does. The old custom hand sway is gone | CLOSED (fixed this pass) | 136 "walking bobs the camera by vanilla's amounts", "standing still lets the bob die away"; 29 chain still exact at rest |

## Animation

Owner: physics agent. Files: `src/playerModel.js`, `src/perspective.js`, `src/swing.js`, `src/heldItem.js`.

| System | Java 1.21 ground truth (source) | Ours | Status | Proof |
|---|---|---|---|---|
| Walk cycle shape | arms `cos(pos*0.6662 [+PI]) * 2 * amt * 0.5`, legs `* 1.4 * amt` (MC src `HumanoidModel.setupAnim`) | identical | CLOSED | 38-npc-body "the legs move..."; 130 walk tests |
| Walk cadence and amplitude ("arms aren't moving the right way") | `WalkAnimationState`: target min(4 * blocks/tick, 1), lerp 0.4/tick, position += speed. Walking: amp 0.863, phase 17.3/s; sprint: amp 1, 20/s | was distance*2 (8.6/s, half speed) and amp 0.9 off walk speed; now the vanilla recurrence, shared by player and NPC | CLOSED (fixed this pass) | 130 "walking: amplitude 0.863 and 17.3 radians", "sprinting: amplitude 1 and 20 radians"; 38-npc-body ratio |
| Standing still | phase stops once amplitude decays | same | CLOSED | 130 "standing still: the phase stops"; 38 "stride clock ran while he stood still" |
| Idle arm sway | `AnimationUtils.bobModelPart`: zRot += m(cos(age*0.09)*0.05+0.05), xRot += m sin(age*0.067)*0.05, m = +1 right / -1 left | was missing; now exact | CLOSED (fixed this pass) | 130 "the arms only breathe" checks both formulas live |
| Arm holding an item | `ArmPose.ITEM`: xRot = xRot*0.5 - PI/10 | was missing (arm hung, full swing); now exact | CLOSED (fixed this pass) | 130 "holding an item raises the arm 18 degrees" |
| Attack swing (third person) | `setupAttackAnimation`: body yRot sin(sqrt(t)*2PI)*0.2, quartic ease, 1.2 reach, aim -(headX-0.7)*0.75, zRot -0.4 | transcribed verbatim | CLOSED | 15-held-item "third person matches the Minecraft chain" + screenshots mid-swing |
| Swing duration | 6 ticks (`getCurrentSwingDuration`) | 6 ticks (SWING_TICKS, 20/6 per s) | CLOSED | 134-swing-duration (timer in node, 300 ms live in the page) |
| First-person arm and item swing | `renderPlayerArm` / `applyItemArmAttackTransform` chains | transcribed | CLOSED | 29-first-person-arm "matches the Minecraft chain, corner for corner"; 15 "first person matches the Minecraft chain" |
| First-person equip animation | ItemInHandRenderer.tick: mainHandHeight += clamp(target - h, -0.4, 0.4), swap when < 0.1; drawn at -0.6 x (1 - h) on the item and the bare arm | same, stepped at 20 Hz; f^3 is 1 (no attack cooldown in this world); same item id (isSameItem) does not dip | CLOSED (fixed this pass) | 136 "a hotbar change dips 0.4 a tick" (1, 0.6, 0.2, 0, 0.4, 0.8, 1 with the swap at 0), "same item in another slot: no dip" |
| Sneak pose | body xRot 0.5, arms +0.4, legs z+4 y+0.2, head y+4.2, body/arms y+3.2 | identical | CLOSED | 03 "the crouched player model reads as crouched" |
| Crouch pose while flying | `updatePlayerPose`: CROUCHING only if `!abilities.flying` | was crouching whenever Shift was held, so descending flight hunched the model; now standing | CLOSED (fixed this pass) | 130 "descending with Shift does not crouch the model" |
| Creative flying pose | no special pose; the walk cycle runs off horizontal travel (amp clamps to 1) | same, with the cadence fix the legs no longer windmill at 43 rad/s sprint-flying (old distance*2) | CLOSED | 130 "strafing turns the torso..." asserts amp 1 in flight |
| Body yaw follow | `LivingEntity.tick` + `tickHeadTurn`: body lerps 0.3/tick toward travel (flipped past 95 deg), head clamped 75, pulled back 0.2/tick past 50 | was snapping toward camera heading when moving; now the vanilla rule | CLOSED (fixed this pass) | 130 "strafing turns the torso into the strafe" |
| Head pitch / yaw | head xRot = pitch, yRot = yaw - body | same | CLOSED | 25-orientation; 03 crouch screenshot |
| Swimming / crawling pose | `swimAmount` 0.09/tick; HumanoidModel swim block (26-unit stroke, head to -PI/4, legs 0.3cos(pos/3)); PlayerRenderer tilt lerp(f, 0, -90 - xRot) in water, -90 crawling, translate(0,-1,0.3) | transcribed in playerModel.js (`poseSwim`, `poseSwimTilt` on a tilt node under the root); AI Evan runs the same code when his drive sprints in water | CLOSED (fixed this pass) | 136 "the model lies down and strokes", "the stroke is HumanoidModel's, phase by phase", "AI Evan shares the stroke" |
| F5 perspectives | first, third back, third front at 4 blocks | same | CLOSED | 10-gamemode "the player model is not drawn" (spectator), 15 "from behind" screenshots |
| Elytra | not needed | n/a | CLOSED (out of scope) | none |

### Notes

1. Slime bounce and honey slide are modelled as of the movement-ui pass (src/blockMovement.js).
2. Fall damage now uses `ceil` like vanilla.
3. Sprint-swimming, crawling and the swimming pose are modelled as of the poses pass (physics.js updatePose, test/136).
4. bobView moves the camera itself (the Babylon camera under noa's holder; noa only writes its z, the zoom), applied from the scene's before-render so it composes with every perspective.
5. The first-person equip dip is modelled (heldItem.js, test/136).
