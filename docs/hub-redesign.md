# Hub redesign: a spawn that lands in three seconds

Design only. Nothing here is built yet. Written 2026-12-31 against `src/builds/hub.js`,
`src/poi.js`, `test/76-hub.spec.js` and the perf notes in `docs/EFFICIENCY.md` as they stand today.

Coordinates are hub local, the way `hub.js` writes them. (0, 0, 0) is the patch centre on the
ground (world 0, 136, 0). **+x is WEST** and -z is north. The patch runs -64..63 on both axes,
noa draws 4 chunks (128 blocks) out, and `generateSpace` caps the hub at y = +64. Plans below
are drawn north up with east on the RIGHT, so a block on the right of a drawing has a smaller x.

---

## 1. What the famous hubs do

What I could and could not find. No hub team has published design notes that searches turn up.
Hypixel and MCC Island have fan wikis that describe the layout. I found nothing usable on
Wynncraft's or Mineplex's main hubs (Mineplex only has a wiki page on its waiting lobbies). The
techniques below come from those wikis, the theme park idea that server hubs borrow from, and
the common advice in build guides. Each one says where it came from.

| technique | where it comes from | what it means here |
|---|---|---|
| **A spawn that shows everything at once** | Hypixel's spawn "offers a panoramic view of the vast lobby landscape" ([minecraftiplist guide](https://www.minecraftiplist.com/blog/exploring-hypixels-main-lobby-zones-npcs-and-ultimate-guide/)). Hub guides say the spawn view should take in the main features, portals and info boards ([SparkedHost](https://help.sparkedhost.com/en/article/how-to-make-a-minecraft-server-hub-1usxz6y), [grabcraft](https://grabcraft.pages.dev/posts/minecraft-server-spawn-hub-designs)) | Spawn on the **rim** of the plaza, not in the middle, so every choice is in front of you. Today's spawn faces north with signs to the left, the right and behind the fountain, so the first frame shows about half of them edge on |
| **One tall landmark that pulls you in** | Disney's "weenie", a tall visual icon that draws guests toward it. Cinderella Castle and Spaceship Earth are the textbook cases ([TouringPlans](https://touringplans.com/blog/disney-in-a-minute-what-is-a-wienie/), [Theme Park Tourist](https://www.themeparktourist.com/features/20190823/37337/best-weenies-walt-disney-world)). Build guides say the same about statues and monuments ([SparkedHost](https://help.sparkedhost.com/en/article/how-to-make-a-minecraft-server-hub-1usxz6y)). Hypixel's lobby has a castle and a memorial statue ([Hypixel Wiki](https://hypixel.fandom.com/wiki/Main_Lobby)) | A centrepiece taller than anything else in the hub, framed dead centre in the first frame |
| **Scale contrast** | It follows from the weenie: player 1.8, gate 10, landmark 30, beams that go up forever. Vanilla teaches this with beacon beams that run to build height ([Minecraft Wiki, Beacon](https://minecraft.fandom.com/wiki/Beacon)) | Four clear steps of height and nothing in between to muddy them |
| **One colour per destination, readable from far** | Beacon beams take the colour of stained glass placed above them ([Minecraft Wiki, Beacon](https://minecraft.fandom.com/wiki/Beacon)). A PMC build used coloured beams as a destination picker ([Planet Minecraft](https://www.planetminecraft.com/project/color-coded-teleporters-command-block-creation/)), and rainbow beam rows are a well known showcase shot ([Sportskeeda](https://www.sportskeeda.com/minecraft/minecraft-redditor-builds-huge-rainbow-352-beacon-beams)) | `HUB_MARKS` already gives each POI a colour. A beam in that colour over each gate makes the colour readable from anywhere in the hub, and makes the hub's night look |
| **Zones you can name** | Hypixel splits its lobby into 11 themed zones, each with its own guide NPC ([Hypixel Wiki](https://hypixel.fandom.com/wiki/Main_Lobby)) | Each gate wears a miniature of its own place, so a gate reads as "Shanghai" before you can read the letter |
| **A layout you understand at a glance, with room to add more** | Chunkfactory says players should be able to orient themselves at a glance and that portals need their own space ([Chunkfactory](https://chunkfactory.com/pages/buy-minecraft-lobbies)). Grabcraft says build with expansion in mind ([grabcraft](https://grabcraft.pages.dev/posts/minecraft-server-spawn-hub-designs)) | A fixed shape, an open U, that grows from 6 to 9 gates without moving the centrepiece (Omaha may split into several POIs) |
| **A few things that are just fun** | Hypixel has a parkour course, a lava fishing cave and a labyrinth with hidden relics ([Hypixel Wiki](https://hypixel.fandom.com/wiki/Main_Lobby)). Fortnite's lobby guide asks for "a fun environment while they wait" ([Epic](https://dev.epicgames.com/documentation/en-us/fortnite/building-pregame-lobbies-in-fortnite-creative)) | One easter egg, which `docs/builds/README.md` asks of every build anyway |
| **The usual hub shapes** | Floating island spawns and big central statues are the two most common commercial lobby types ([BuiltByBit floating islands](https://builtbybit.com/resources/lobby-flying-islands-185x200.106635/), [Fantasy Floating Islands Spawn](https://builtbybit.com/resources/fantasy-floating-islands-spawn.104260/), [BuiltByBit hub listings](https://builtbybit.com/resources/minecraft/builds/hub/)) | Concepts B and A below |

MCC Island's spawn, the Island Entrance, is "the main intersection for the majority of the
island's useful points of interest", with its seasonal plaza right next to spawn
([MCC Island Wiki](https://mccisland.wiki/Lobby)). The wiki does not say how its game portals are
laid out, so I took nothing from it beyond the idea of one intersection with everything reachable.

### The first frame, in numbers

The first-person reveal follows from the camera, so here it is worked out. Assume the default FOV
of 70 (vertical), which is 35 degrees above and below centre. A 16:9 window then sees about 51
degrees either side of centre, and a phone held upright about 18.

- From eye height (1.6), something 30 tall at 25 blocks tops out 48 degrees up. That is out of
  frame unless spawn tilts up. POI rows already do this (`pitch: -12` at Bilibili, -20 at
  Patronus), and `travel.go` takes a pitch. The hub row needs the same, about **-14**. That
  keeps the view up to 49 degrees and the floor in view from 4 blocks out.
- A gate 10 tall at 50 blocks tops out 10 degrees up. Gates are the bottom band of the frame, the
  centrepiece is the middle band, and beams go off the top. **Three bands, nothing stacked in
  front of anything else.** Today's 3 block sign walls at 12 to 16 blocks give you one band.
- A landmark at the plaza centre blocks whatever stands behind it. The centrepiece either floats
  (so gates show underneath it) or the gates go to the sides. Concept A floats it.

---

## 2. What the hub must keep

These hold for every concept.

- **Travel signs and their click.** One `oak_wall_sign_<facing>` per POI at y = 1, text from
  `travelSignLines(poi)`, its world key in `TRAVEL_SIGNS`, POIs in table order. `travel.signs()`,
  `useTravelSign`, touch taps (150-touch) and AI Evan's travel all read those. Only where the
  signs stand changes, through a new `SLOTS` table.
- **The letter test (76-hub).** For each sign, the box 3..7 above it and 2 either side must hold
  exactly the glyph's count of `<colour>_concrete`. In practice the letter goes at y 4..8 right
  behind the sign, as it does now, and **no other block of that colour's concrete goes within 2
  blocks of it**. Colour anywhere else on a gate uses stained glass, terracotta or wool. The
  miniature sits at y 10 or above, outside the box.
- **Spawn at (0, 11).** `test/helpers/world.js` has `SPAWN = [0.5, 137, 11.5]` and a lot of specs
  (mining, drops, buckets, the monkey) do things around it. Spawn stays put and stays on flat
  ground. The ground block within 4 of spawn stays `stone_bricks` so specs that mine under the
  player see what they see today. What moves is the plaza, north.
- **AI Evan's spot.** `EVAN_XZ = SPAWN + (2, -3)` in `src/main.js`, so he stays next to the
  visitor. The fountain he stood by moves, so 25-entity-lighting and 36-face-shading need a rerun
  (they talk about his lamplight).
- **The four plaques by spawn** and their text. No new text anywhere. The gates say who they are
  with a colour, a letter and a miniature, and the sign already carries the name.
- **Patch shape** (25-orientation: -64..63, origin 64). Unchanged.
- **The path lanterns** on the spokes, so the edges stay lit at night (182-night-light).

---

## 3. Concept A: Atlas (recommended)

A floating block globe over a fountain, ringed by two gold rings, in an open U of gates. Each
gate wears a miniature of its place and sends a beam of its colour straight up. Read left to
right, the gates run in `POIS` order, which is Evan's life in order: Omaha, Harvard, Shanghai,
New York, San Francisco, then the Climb.

### Plan (north up, east right; 1 character = 4 blocks)

```
 z=-48  . . . . . . . . . . . . . . . . . . . . . . . . . .   grass, trees, terrain
 z=-44  . . . . o . . . o . . . o . . . o . . . . . . . . .   o = beacon on a 3x3 iron pyramid, 3 behind each gate
 z=-40  . . . .[H]. . .[B]. . .[N]. . .[P]. . . . . . . . .   back row, 4 gates facing south
 z=-36  . . . ( . . . . . . . . . . . . . . . ) . . . . . .
 z=-28  . . ( . . . . . . . . . . . . . . . . . ) . . . . .   ( ) = plaza rim, r 30 round C
 z=-20  . ( . . . . . . ~ ~ ~ ~ ~ . . . . . . . . ) . . . .
 z=-14  o[O]. . . . . ~ ~ ~(G)~ ~ ~ . . . . . . .[C]o . . .   C = (0,-14): basin r 6, globe overhead
 z= -8  . ( . . . . . . ~ ~ ~ ~ ~ . . . . . . . . ) . . . .   side gates face inward (O faces east, C faces west)
 z=  0  . . ( . . . . . . . . . . . . . . . . . ) . . . . .
 z=  8  . . . ( . . . p p . E . p p . . . . . ) . . . . . .   p = the four plaques, E = AI Evan
 z= 11  . . . . . . . . . S . . . . . . . . . . . . . . . .   S = spawn (0,11), looking north
 z= 16  . . . . . . . . . | . . . . . . . . . . . . . . . .   south spoke into the grass
        x=+40 (west) ................ x=0 ................ x=-40 (east)
```

Exact numbers for six POIs:

| piece | where (local x, z) | size |
|---|---|---|
| plaza | circle r 30 round C = (0, -14), so x -30..30, z -44..16 | floor y = -1 |
| fountain basin | r 6 round C, water at y = -1, rim at y = 0 | |
| water column | x -1..1, z -15..-13, y 0..13, still water | 3 x 3 |
| globe | centre (0, 22, -14), radius 8, so y 14..30 | about 800 surface blocks, hollow |
| armillary rings | radius 11 round the globe centre: one tilted 23 degrees, one upright north to south | about 70 blocks each |
| gate 1 Omaha | (24, -14), text faces east (-x) | 7 wide, 3 deep, 10 tall |
| gates 2 to 5 Harvard, Bilibili, NY, SF | z = -40 at x = 21, 7, -7, -21, text faces south | same |
| gate 6 the Climb | (-24, -14), text faces west (+x) | same |
| beacon per gate | 3 blocks behind the gate, on a 3 x 3 `iron_block` pyramid | |
| spawn | (0, 11), `facing: 180`, `pitch: -14` | |

**More POIs.** The back row takes up to 5 at 13 block spacing (x 26, 13, 0, -13, -26) and each
side takes a second gate at z = -26 facing inward. That is 9 gates without moving the globe.
`SLOTS` becomes a table per count (6, 7, 8, 9) so the U stays even. The hub throws, as now, past 9.

### The first frame

Looking north from spawn, pitched up 14 degrees, at 1280 x 720:

- **Middle band, centre:** the globe, 17 blocks across at 25 away. Water rising out of the basin
  into its south pole. The rings cross in front of it.
- **Bottom band:** under the globe, the four back gates in a row with their miniatures. Omaha and
  the Climb sit at the left and right edges (about 41 degrees off centre), turned toward you.
- **Top band:** six beams in six colours climbing off the top of the screen, two of them on
  either side of the globe and two in the gap under it.
- **Close by:** the plaques at arm's length and AI Evan.

Nothing in the first frame needs reading. Colour, silhouette and the beams say "six places, pick
one". Walk 20 blocks and the letters read, and at the gate the sign reads.

### The gate (front elevation, text side, Harvard shown)

```
 y=22         . R R R .            miniature, up to 7 x 5, y 10..22 (here Harvard's terraces)
 y=12       . W W W W W .
 y=10   q q q q q q q              cap: a row of smooth_quartz
 y= 9   Q g g g g g Q              g = red_stained_glass with a sea_lantern behind it (cornice glow)
 y= 8   Q . # # # . Q              # = red_concrete, the 3x5 letter, y 4..8, centred on the sign
 y= 7   Q . # . # . Q
 y= 6   Q . # # # . Q
 y= 5   Q . # . # . Q
 y= 4   Q . # . # . Q
 y= 3   Q c c L c c Q              L = sea_lantern lighting the letter and sign; c = chiseled_quartz_block
 y= 2   Q c . . . c Q
 y= 1   Q c . s . c Q              s = the travel sign, on the alcove's back wall
 y= 0   Q c . . . c Q              3 x 3 alcove, 1 deep
 y=-1   = = r r r = =              threshold: red_glazed_terracotta under the alcove
        Q = quartz_pillar, . in the letter panel = smooth_quartz
```

Colour on the gate is glass and terracotta, so the only `red_concrete` in the test box is the
letter. The panel behind the letter is `smooth_quartz`, so a coloured letter on white reads at
50 blocks by day, and the sea lantern below it lights it at night.

### Beams

There is no beacon block or beam in the engine yet. Two ways to build one:

1. **A real beacon (recommended).** Add a `beacon` block (vanilla texture, emits 15 in vanilla,
   add it to `EMISSION`) and a beam renderer, `src/beam.js`. One thin-instanced box mesh, an
   unlit emissive material with the vanilla `beacon_beam.png` scrolling up, additive blend,
   tinted per instance with the POI's colour. Beams are found by scanning the hub's beacons when
   the hub is entered and cleared on a world change. Beams read the same day and night, as in
   vanilla, cost one draw call for all of them, and need no light flood.
2. **A voxel beam** (not taken): a 1 x 1 column of `<colour>_stained_glass` round a core of sea
   lanterns. It reads by day only as a glass pole, and at night every core block is a flood up to
   14 blocks in open air. About 50 emitters per beam is 300 floods for six beams, several times
   today's whole hub light budget.

### Miniatures (on each gate roof, y 10..22, footprint up to 7 x 5)

Each one borrows the place's own build research in `docs/pois/<id>.md`, so nothing in them is
made up. Colour comes from glass, terracotta and wool, never the gate's own concrete.

| gate | miniature | blocks |
|---|---|---|
| O Omaha | The Desert Dome from `docs/pois/omaha-district.md`: a 7 wide glass dome on a stone drum. If Omaha splits into several POIs, each gets its own district landmark (Omadong, the dome, the Millard water tower) | `glass`, `light_gray_stained_glass`, `smooth_stone` |
| H Harvard | The Science Center's stepped "Polaroid bellows" terraces with white bands, red accents and the two observatory domes on top (`harvard.md` signature features 1, 3, 5) | `white_concrete`, `light_gray_concrete`, `red_terracotta`, `iron_block` domes |
| B Bilibili | The TV with two antennae on two short legs, pink and sky blue on white (`bilibili.md` 1 and 2) | `pink_wool`, `light_blue_stained_glass` screen, `white_concrete`, fence post antennae |
| N No Logo | The Cable Building's Broadway portico under the green copper cornice, with the round clock opening (`nologo-ny.md` 2 and 4) | `smooth_sandstone`, `oxidized_cut_copper` (check the key; the copper family is generated in blocks.js) or `prismarine`, `black_terracotta` |
| P Patronus | One Post's dark shaft of unbroken granite piers with chamfered corners, the tallest miniature at 16 (`patronus-sf.md` 1 and 2) | `polished_blackstone`, `gray_stained_glass` |
| C the Climb | Stage blocks spiralling up round the beam, one per stage, each a stage's colour, floating with gaps you could jump | the stage palettes from `the-climb.md` |

### Palette

- Plaza: `stone_bricks` (kept round spawn), `polished_andesite` rings, a `polished_deepslate`
  band 3 wide joining the gates in order (the line you follow left to right), `calcite` inlay
  round the basin.
- Gates: `quartz_pillar`, `smooth_quartz`, `chiseled_quartz_block`, letter in
  `<colour>_concrete`, accents in `<colour>_stained_glass` and `<colour>_glazed_terracotta`.
- Globe: ocean `blue_concrete` and `light_blue_concrete` dithered, land `lime_terracotta`,
  `green_terracotta` and `sand`, ice caps `white_concrete`. North America faces spawn.
- Rings: `gold_block` with a `pearlescent_froglight` stud every 45 degrees.
- Beacon bases: `iron_block` 3 x 3 with the beacon on top.
- Lighting: `sea_lantern` (gates, rim lamps), `lantern` on dark oak fence (spokes, plaques).

### Day and night

- **Day.** White gates with bold letters, a blue and green globe on a column of water, gold rings
  catching the sun, beams faint against the sky the way vanilla beams look at noon.
- **Night.** The beams are the picture. Six colours going up into the stars. Under them the
  gates' glass cornices glow in their colour, the letters are lit from below, the globe shows a
  lit dot at each place (a `<colour>_stained_glass` block on the surface with a sea lantern
  inside the shell behind it, so Omaha, Boston, Shanghai, New York and SF glow in their gates'
  colours), and the rings carry 16 points of white light.

### Easter egg

Dropped 2026-12-31: Evan asked for no hidden room, so the globe is solid inside. The water
column still meets its south pole.

### Plaza fountain

Added 2026-12-31 at Evan's ask for something in the middle of spawn. `FOUNTAIN` in
`src/builds/hub.js`: a quartz basin r 6.5 round C with a one block rim (chiseled quartz on the
axes, moss and flowers on the diagonals), a two deep outer pool with lily pads and four low jets,
a middle bowl, and a pedestal with a lit cup and a 1 wide water jet to y 9. Nothing but the
pedestal and jet stands above y 1, so from spawn the back gates' windows clear it, and the jet
lines up with the globe's water column behind it. Five sea lanterns, four of them under the pool.
200-hub-atlas checks the water, the height and the clear ring round the rim.

### Mobile

- **Landscape phone.** The same frame as desktop, smaller. The globe, the back gates and the
  beams are big shapes in solid colours, so they read at 2 inches. Letters read from about 15
  blocks away, not 50.
- **Portrait phone (about 36 degrees across).** The globe fills the middle and the two middle
  gates sit under it. The other four beams are cut off at the edges, which says "there is more
  this way" without a hint. One swipe either side shows the rest.
- **Touch.** Signs stay at y = 1 in a 3 x 3 alcove, so a tap from the threshold hits the sign and
  not the gate.

### Perf against the budgets

The budgets are boot under 4 s, 60 fps at the hub on a real GPU (`docs/GOAL.md`), 60 fps at 4x
CPU throttle on mobile (154-mobile-perf), and boot to fully lit at 685 ms today (`docs/STATUS.md`).

| cost | today | Atlas | why |
|---|---|---|---|
| blocks written | about 5k | about 14k | globe shell 800, rings 150, 6 gates of about 250, miniatures about 300 each, plaza 2.8k. Generation is a fraction of a millisecond per thousand writes |
| light emitters | about 43 (fountain 1, rim 8, signs 6, plaques 4, spokes 24) | about 85 (gates 6 x 2, beacons 6, globe dots 6, ring studs 16, rim 12, plaques 4, spokes 24, fountain 0) | Open air floods overlap. Expect hub flood pops to go from about 32k to 55k and boot light from 58 ms to around 100 ms |
| draw calls | about 110 | about 125 | the globe crosses the y = 160 chunk boundary (local y 24), so some chunks gain a mesh layer. Stained glass adds a translucent mesh in the chunks that hold it. The beams are one draw |
| translucent overdraw | water, the fountain | water column, glass, beams | the beams are 1 block wide. Small on screen even at night |

That fits. The numbers above are estimates. Check them with `blockLight.sliceStats()`,
`window.game.perfSummary()`, 99-perf-budget, 99-perf-realworld (`PERF=1 NO_GL_FLAGS=1`) and
154-mobile-perf before calling it done.

### Risks

- **Still water.** Every fluid block is a full still block (`src/fluids.js`), so the column is a
  blue glassy pillar, not a falling jet. It may look great or it may look like a pipe. Screenshot
  it first. The fallback is `light_blue_stained_glass` round a `prismarine` core.
- **A tilted ring in voxels.** It is a stepped ellipse. At radius 11 it reads as a ring. Any
  smaller and it does not.
- **The letter test.** Any of the gate's colour of concrete within 2 blocks of the letter fails
  76-hub. The gate palette above avoids it on purpose.

---

## 4. Concept B: Archipelago

Spawn on a grassy island at ground level, with six floating islands in a wide arc, each holding
its place's landmark at a bigger scale (up to 15 x 15, 20 tall), with water falling from its
edge into a pool below. The travel sign stands at the foot of each island on a stone anchor with
the letter, and you look up from the sign to the landmark over your head.

### Plan (1 character = 4 blocks)

```
 z=-52  . . . . . . . . . . . . . . . . . . . . . . . . .
 z=-44  . . . . . (3)~ . . . (4)~ . . . . . . . . . . . .   (n) = island n, y 12..30, ~ = waterfall and pool
 z=-32  . . (2)~ . . . . . . . . . . . (5)~ . . . . . . .
 z=-16  (1)~ . . . . . . . . . . . . . . . (6)~ . . . . .
 z=  0  . . . . . ( spawn island r 16 ) . . . . . . . . .   central island round (0,0), floor at y = -1
 z= 11  . . . . . . . . S . . . . . . . . . . . . . . . .   S = spawn looking north
```

- Islands at radius 36 round (0, -8), centred at bearings -110, -66, -22, 22, 66, 110, floating
  between y 12 and 30 (bottom 12, top 18 + landmark), 13 to 17 across, ragged undersides.
- Under each island a 3 x 3 stone anchor with the letter at y 4..8 and the sign at y = 1, facing
  the spawn island.
- A short parkour route up to one island (the Climb's) as the fun thing to do.
- Spawn (0, 11), facing north, pitch -18 (the islands sit higher in the frame than Atlas's gates).

### Palette

`grass_block`, `dirt`, `stone`, `andesite`, `moss_block` undersides.
Waterfalls are still `water`. The landmarks use the palettes of
their own POI docs. Anchors are `mossy_stone_bricks` with the letter in `<colour>_concrete`.

### Day and night

By day it is the postcard. Green islands, white water, landmarks against the sky. At night the
landmarks' windows (`windowLit`, a share of 0.3) and one lantern per anchor carry it, and there
are no beams. You get some colour from the lit windows and none from the islands themselves.

### Mobile

The islands spread up as well as across, so a portrait phone sees two or three islands stacked
in height. Landmarks are bigger than Atlas's miniatures and read well small. But the sign is 12
blocks under the thing that says what it is, so on a small screen the tap target and the
identity are in two places.

### Perf

The most expensive one. Each island is about 3 to 4k blocks of terrain, so about 25k blocks in
all. Islands up to local y 30 put many chunks across the y = 160 boundary, so something like 20
to 30 extra chunk meshes and draws. The islands throw sky shadow onto the ground below, so the
sky light pass has more to do. Lit windows on six landmarks add about 60 to 100 emitters. It is
likely still inside 60 fps on desktop. It is the one most likely to fail 154-mobile-perf at 4x.

### Keeps

Signs, the letter test (the letter sits on the anchor, away from the island's colours), spawn,
plaques, Evan's spot.

### Why it is not the pick

It is the most beautiful by day and the weakest at its actual job. The thing that tells you where
a sign goes floats 12 blocks above the sign. Without beams it is dim at night. Still water makes
the waterfalls look like pillars. It costs the most.

---

## 5. Concept C: The Route

A map. Spawn stands on the rim of a sunken basin 6 deep and 100 x 56, and the basin floor is a
Pacific centred map of Evan's life: Shanghai on the left, the Pacific in water, the US on the
right. Each place is a small raised city tile with its gate and a beam, and a gold line runs
between them in the order he lived them. The Climb is a rock floating above the map.

### Plan (1 character = 4 blocks)

```
 z=-48  . . . . . . . . . . . . . . . . . . . . . . . . . .
 z=-40  [ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ]   basin y = -6, x -50..50, z -44..12
 z=-28  [ A A A A B ~ ~ ~ ~ ~ ~ ~ ~ ~ P U U O U U H U U U ]   A = Asia, U = US, cities B P O N H
 z=-16  [ A A A A A ~ ~ ~ ~ ~ ~ ~ ~ ~ U U U U U U N U U U ]
 z= -4  [ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~(C)~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ]   C = the Climb's rock, floating at y 14
 z=  8  = = = = = = = = = = = = = S = = = = = = = = = = = =   rim walk at ground level, spawn (0,11) on it
```

- Basin floor at y = -6. Ocean is `water` 1 deep over `blue_concrete`, land is grass and
  terracotta. Stairs down at both ends.
- Spawn on the rim at (0, 11), facing north, pitch +20 (looking down into the map).

### The honest problem with it

Shanghai to Boston is about 168 degrees of longitude. On a 100 block map that is 0.6 blocks a
degree, which puts New York and Boston 2 blocks apart and Omaha 12 from them. To fit five gates
the US has to be stretched until it stops being a map, and a map that is wrong on purpose is a
strange thing to put at the front of a resume. It also hits the limit at three Omaha POIs.

### Day, night, mobile, perf

- **Day.** It reads as a map from the rim and as low ground once you are down in it.
- **Night.** Beams (the same renderer as Atlas) out of a dark map, which is a lovely image.
- **Mobile.** The best of the three for the first frame (one wide picture, looking down) and
  the worst once you are walking in it, because everything is low.
- **Perf.** About 6k blocks of map, plus digging, plus 5 gates. Cheap, a bit cheaper than Atlas,
  because there is nothing tall. The water area is big, which means more fluid geometry.

### Keeps

Everything, but the signs are 6 blocks down in the basin, so the 11-commands and 177 sign sweeps
that click signs would need a path.

---

## 6. Recommendation

**Build Atlas.** It is the only one of the three where the first frame does both jobs: the globe
is the jaw drop, and six coloured beams over six gates in a row say "pick one" with no words. It
keeps spawn, the signs and the plaques where the specs expect them. It grows to 9 POIs without
redesign. It is good at night as well as by day, which the archipelago is not. Its one real new
piece of engine, the beacon beam, is also the most Minecraft thing in it.

Two things to borrow from the others. The beam renderer is shared with The Route if a map ever
goes in somewhere else. The Climb's spiral of floating stage blocks round its beam is a small
dose of the archipelago.

### Build order, when it is time

1. The `beacon` block and `src/beam.js`. Spec it on a beacon in a test world (one draw, tinted,
   visible at night with no block light).
2. `hub.js`: move the plaza and fountain to C = (0, -14), widen the `flat` box to x -33..33,
   z -47..19, put in the U of gates with the new `SLOTS` table, beacon bases, no miniatures yet.
   Run 76-hub, 25-entity-lighting, 36-face-shading, 182-night-light, 99-perf-budget.
3. Add `pitch: -14` to `HUB` and pass it through island.js and travel (POI rows already carry it).
4. The globe, water column and rings. Screenshot from spawn at noon and midnight at 1280 x 720
   and on the Pixel 7 profile (154-mobile-shots). Decide about the water column here.
5. The miniatures, one per gate, each checked against its `docs/pois/<id>.md`.
6. ~~The globe room~~ dropped: the globe is solid.
7. Update the STATUS hub notes, and the `docs/builds/README.md` paragraph that describes the
   hub as "a round stone brick plaza with a ring of travel signs".

### Questions for Evan

- Omaha. One gate with the Desert Dome, or one gate per Omaha place (Millard North with its water
  tower, Omadong, the zoo dome, the bridge)? Atlas takes up to 9 gates either way.
- ~~What goes in the room inside the globe?~~ Answered: no room.
- Walk-through gates. Server hubs usually send you through a portal you walk into. Should
  stepping into the alcove send you, as well as clicking the sign? I lean no, because walking
  into the wrong gate by accident costs a load.

---

## Sources

- [Hypixel Wiki, Main Lobby](https://hypixel.fandom.com/wiki/Main_Lobby) (from search results; the page itself returned 402 to a direct fetch)
- [minecraftiplist, Hypixel main lobby guide](https://www.minecraftiplist.com/blog/exploring-hypixels-main-lobby-zones-npcs-and-ultimate-guide/)
- [MCC Island Wiki, Island Entrance / Lobby](https://mccisland.wiki/Lobby)
- [Mineplex Wiki, Waiting Lobby](https://mineplex.fandom.com/wiki/Waiting_Lobby)
- [TouringPlans, What is a "Wienie"?](https://touringplans.com/blog/disney-in-a-minute-what-is-a-wienie/)
- [Theme Park Tourist, best weenies at Walt Disney World](https://www.themeparktourist.com/features/20190823/37337/best-weenies-walt-disney-world)
- [SparkedHost, How to make a Minecraft server hub](https://help.sparkedhost.com/en/article/how-to-make-a-minecraft-server-hub-1usxz6y)
- [Grabcraft, server and spawn hub designs](https://grabcraft.pages.dev/posts/minecraft-server-spawn-hub-designs)
- [Chunkfactory, buying Minecraft lobbies](https://chunkfactory.com/pages/buy-minecraft-lobbies)
- [Epic, building pregame lobbies in Fortnite Creative](https://dev.epicgames.com/documentation/en-us/fortnite/building-pregame-lobbies-in-fortnite-creative)
- [Minecraft Wiki, Beacon](https://minecraft.fandom.com/wiki/Beacon)
- [Planet Minecraft, colour coded teleporters](https://www.planetminecraft.com/project/color-coded-teleporters-command-block-creation/)
- [Sportskeeda, 352 rainbow beacon beams](https://www.sportskeeda.com/minecraft/minecraft-redditor-builds-huge-rainbow-352-beacon-beams)
- [BuiltByBit, Lobby Flying Islands 185x200](https://builtbybit.com/resources/lobby-flying-islands-185x200.106635/)
- [BuiltByBit, Fantasy Floating Islands Spawn](https://builtbybit.com/resources/fantasy-floating-islands-spawn.104260/)
- [BuiltByBit, hub and lobby builds](https://builtbybit.com/resources/minecraft/builds/hub/)
