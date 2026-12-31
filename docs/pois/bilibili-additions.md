# Bilibili POI: Shanghai skyline and Great Wall additions (research, 2026-12-31)

Research only. Nothing here is built yet. It is written to be block-ready, at 1 block = 1 m wherever a person walks, with every compression stated.

## What the POI is today (from docs/pois/bilibili.md and src/builds/poi/bilibili.js)

- It is a stylised set for Evan's Bilibili **channel**, not a real place. A giant TV (54 x 36) with a walk-in studio inside the screen, the follower chart (today's tower is 28 tall, at x 78, z 71), the like / coin / favourite pads, and two abstract "bili" towers (to y 46 and 47) with a glass sky bridge on the north edge. These stand in for the Yangpu HQ campus that Ennead designed. The research doc says outright "The set is not a real place, so nothing here is measured."
- The POI row's label is "Shanghai" (src/poi.js). The only Shanghai fact is Bilibili's: the company is headquartered there. **The corpus does not say Evan lived in, worked in, or visited Shanghai.** Nothing below should imply that he did. Signs, AI Evan lines and the tour may say "Bilibili is based in Shanghai". They must not say "Evan's time in Shanghai".
- Plot 90 x 80, biome dark_forest, 44 blocks of generated terrain margin on every side (POI_MARGIN). The visitor arrives at the south (spawn 50, 66), facing 197 degrees, which is north and a little toward -x.
- Compass convention: sf-city.js states +x is WEST and +z is SOUTH. bilibili.js only says "+x is on the viewer's LEFT facing -z", which agrees. Below, **north = -z, east = -x, west = +x, south = +z**. Confirm with F3's facing readout before building, because the true bearings below depend on it.

### Hard limits that shape everything

| limit | value | source |
|---|---|---|
| POI build ceiling | ground + 96 (`ceilingY: POI_GROUND_Y + 96`) | src/builds/poiWorld.js |
| vertical chunk load | 3 chunks x 32 = 96 above the player's chunk | src/main.js `chunkAddDistance: [4, 3]`, comment in src/dimensions.js |
| horizontal chunk load | 4 chunks x 32 = **128 blocks**, removed at 6 (192) | src/main.js |
| plot bounds | the stamper **throws** on any write outside the plot, so the plot must grow (patronus-sf.js precedent: `PAD = { x: 20, z: 48 }` shifts the old build) | src/builds/stamp.js |
| bilibili meta | `meta.size.y: 64`, must rise to >= 93 if the tallest tower is 92 | src/builds/poi/bilibili.js |
| perf budget | 60 fps at every POI. Real-GPU p95 under 8.3 ms per phase. About 110 draw calls at the hub | docs/GOAL.md, docs/EFFICIENCY.md |
| perf guards | 99-perf-budget, 99-perf-realworld, 185-city-volumes, 99-poi-verify-shots | docs/EFFICIENCY.md, city.js |

Consequences:
1. **Nothing can be taller than 95 blocks**, so the 632 m Shanghai Tower needs a vertical scale of about 0.145.
2. **Nothing more than about 128 blocks from where the player stands is guaranteed to load.** A "far horizon" skyline at true Bund distance (1.1 km) cannot be voxels. Everything has to sit within about 100 to 125 blocks of both the spawn (50, 66) and the chart top (78, 71). See the load note under risks.
3. Tall towers built with city.js `volume()` are cheap. They are solid, buried faces are culled, and block light only floods the street side. A tall tower's cost is mostly its surface and the extra chunks it touches. The skyline adds roughly 12 to 20 chunks (2 x 3 columns x 3 vertical), so about 20 to 40 more draw calls. That fits the budget, but it is the number to measure.

## Geography, with real bearings

Coordinates from OpenStreetMap (Overpass, building outlines) and Wikipedia. Bearings and distances were computed with the haversine formula.

| from | to | bearing | distance |
|---|---|---|---|
| The Bund (Customs House, 31.2390 N 121.4903 E) | Oriental Pearl | 56 deg (NE) | 572 m |
| The Bund | Jin Mao | 100 deg (E) | 1,072 m |
| The Bund | SWFC | 103 deg (E) | 1,236 m |
| The Bund | Shanghai Tower | 110 deg (ESE) | 1,115 m |
| Yangpu HQ site (Yangshupu Rd x Pingding Rd, about 31.266 N 121.546 E) | Lujiazui trio | 231 deg (SW) | 5.3 to 5.4 km |
| Bilibili's current office, 485 Zhengli Rd (OSM node 7190124016) | Lujiazui | 180 deg (due S) | 8.4 km |
| Shanghai (any of the above) | Mutianyu Great Wall | **338 deg (NNW)** | **1,110 km** |

The classic Lujiazui view is from the Bund promenade, looking **east** across the Huangpu. Seen from there, left to right (north to south): the Pearl well to the left, then Jin Mao, SWFC just behind it, and Shanghai Tower furthest right. That order is the thing to keep.

Seen from the HQ site the skyline is 5 km away to the SW and would subtend under 7 degrees. That is too small and in the wrong direction to be worth building as "the view from Bilibili". **The Bund framing is the right one.** It puts the visitor on a riverfront like the Yangpu campus's own, and it is the view anyone recognises.

## Landmark data, block-ready

Vertical scale for the Pudong skyline: **V = 0.145** (632 m becomes 92 blocks, just under the 96 ceiling). Plan footprints are exaggerated to about 0.2 m a block, about 1.4x V, so the silhouettes read at about 100 blocks. Site spacing is compressed much harder and placed by hand (next section). Every number marked *default* is not in a source and is a judgement call.

### 1. Oriental Pearl TV Tower (the pink spheres)

Sources: https://en.wikipedia.org/wiki/Oriental_Pearl_Tower , https://structurae.net/en/structures/oriental-pearl-radio-television-tower , OSM way 40778038 (31.2419 N 121.4953 E, base outline 98 x 98 m)

| real | value | blocks (V 0.145, spheres exaggerated) |
|---|---|---|
| total height incl. antenna | 468 m | 68 |
| top floor | 351 m | 51 |
| antenna | 137 m | y 51 to 68: `lightning_rod` / `end_rod` / `iron_bars` mast, 1 wide |
| lower sphere | 50 m diameter, observation level about 90 m | centre y 14, **r 5.5** (11 across, about 1.5x true) |
| upper sphere | 45 m diameter, deck at about 259 to 263 m (sources differ) | centre y 38, **r 4.5** |
| "space module" top sphere | 14 m (one source says 16), about 350 m | centre y 51, r 2 |
| five small hotel spheres between the big ones | about 12 m each | three r 1 bumps between y 20 and 32 (*default*, reduced from five) |
| three columns | 9 m diameter each | three 1 x 1 columns on a triangle 4 apart, from the ground to the upper sphere, then a single 1 x 1 shaft to the top |
| three inclined legs | a tripod splayed out from the lower sphere to the ground (from photos, angle *default*) | three diagonal 1-wide legs from the lower sphere's equator to the ground 8 blocks out |
| skin | concrete tiles and laminated **red glass panes** (Wikipedia) | spheres in `magenta_stained_glass` over `pink_concrete` cores, horizontal bands of `magenta_concrete`. Columns `light_gray_concrete` |

Why first: it is the single most recognisable Shanghai shape, it is small in plan, and **its pink sits right next to Bilibili pink**. At night a few `pearlescent_froglight` cells behind the sphere glass make it glow pink.

### 2. Shanghai World Financial Center (the bottle opener)

Sources: https://en.wikipedia.org/wiki/Shanghai_World_Financial_Center , https://www.skyscrapercenter.com/build/shanghai-world-financial-center/131 , https://old.skyscraper.org/EXHIBITIONS/TEN_TOPS/swfc.php , OSM way 10691100 (65 x 65 m outline, height=492)

| real | value | blocks |
|---|---|---|
| architectural height | 492 m (roof 487.4, top floor 474) | 71 |
| plan | square prism about 58 m on a side, cut by two sweeping arcs into a six-sided plan that tapers to **a single diagonal line at the apex** | base **13 x 13** |
| aperture | **trapezoid** (the 46 m circle was dropped in 2005 after objections that it looked like the rising sun on Japan's flag) | see below |
| observation decks | 94F 423 m, 97F 439 m, 100F 474 m | 61, 64, 69 |

Voxel rule: at height h (t = h / 71), keep the cells of the 13 x 13 square whose distance across diagonal A is <= w(t), with w falling linearly from the half-diagonal (9) to 1 at the top. The square becomes a blade along diagonal B. Aperture: cut through the blade (along A) from **y 63 to 69**, the band between the 97F and 100F decks, so it is approximate. Make it about 5 wide at the bottom and 8 at the top. The width and the "wider at the top" reading come from photographs and should be checked against one before building. Leave a 1-block bridge at y 70 above the hole (the 100F skywalk). Skin: `light_gray_stained_glass` over `gray_concrete` core, `iron_block` corner trims.

### 3. Shanghai Tower (twisting, 632 m)

Sources: https://en.wikipedia.org/wiki/Shanghai_Tower , https://www.architecturalrecord.com/articles/7890-shanghai-tower , https://enr.com/articles/451-sheer-innovation?page=2 , OSM way 165792123 (103 x 96 m outline including the podium, height=632)

| real | value | blocks |
|---|---|---|
| architectural / tip | 632 m | 92 |
| roof | 587.4 m | 85 (the twisting outer skin runs past the roof as an open crown, from 85 to 92) |
| floors | 128 | about 21 glass bands of 4 blocks (*default*: a spandrel line every 4) |
| twist | the outer skin turns **120 degrees** base to top (ENR: about 1 degree a floor) | rotate the section 120 degrees over 0 to 92 |
| plan | outer skin a rounded triangle ("cam-shaped") with **a V-notch** that spirals up. Inner skin circular | rounded triangle, corner radius 2.5 |
| width | not found in the sources checked. The OSM outline includes the podium | **base r 7 (about 14 across), tapering to r 4 at y 85** (*default*) |

Voxel rule: for each y, t = y / 92, theta = 120 deg x t, R = 7 - 3t. A cell is inside if it falls in the rounded equilateral triangle of circumradius R rotated by theta, minus a 1-block V-notch on one vertex's bisector (it twists with theta). y 85 to 92: shell only, no core, a hollow glass crown. Skin `light_blue_stained_glass` and `light_gray_stained_glass` in alternating bands over `cyan_terracotta` core (pale blue-green glass from photos, *default*). The stepped edges this makes are what read as "twist" at 100 blocks. They add faces but stay cheap.

### 4. Jin Mao Tower (pagoda setbacks)

Sources: https://en.wikipedia.org/wiki/Jin_Mao_Tower , OSM way 376075961 (89 x 95 m including the podium, height=420.5)

| real | value | blocks |
|---|---|---|
| architectural top | 420.5 m | 61 |
| roof | 385.5 m, then a 35 m spire | 56, spire to 61 |
| floors | 88 (the number 8 drives the design: octagonal core, 8 supercolumns, dedicated 28 Aug 1998) | |
| massing | 88 floors in **16 segments** that step in as they rise like a tiered pagoda. Wikipedia: each segment is "1/8 shorter than the 16-story base" (ambiguous) | **8 tiers** (a nod to 8): tier heights 16, 9, 7, 6, 5, 4, 3, 3 = 53, then the crown |
| plan | octagonal core, glass, stainless steel, aluminium and granite curtain wall, aluminium pipe lattice | 11 x 11 square with 2-block chamfered corners (an octagon) at the base. Step in 1 block (alternate faces) per tier from tier 3 on |
| crown | four mechanical storeys forming the spire, **lit at night** | y 53 to 56 ribbed crown, `yellow_stained_glass` over `ochre_froglight` (gold at night), then a 1-wide spire to 61 |

At each tier top put a ring of `polished_andesite_slab` one block proud. That flared ledge is what makes it read as a pagoda. Skin: gridSkin with `light_gray_concrete` mullions, `gray_stained_glass`.

### 5. Skyline fillers (cheap, via city.js `volume()`)

Without these it reads as four objects. From the OSM Overpass result for the Lujiazui bbox (31.232 to 31.244 N, 121.493 to 121.506 E), with heights tagged in OSM:

| tower | OSM way | height | blocks at V |
|---|---|---|---|
| Two IFC | 423304682 | 259.9 m | 38 |
| ICBC Tower (工银大厦) | 499430063 | 256 m | 37 |
| HSBC Building (Pudong) | 164968674 | 249.9 m | 36 |
| Taiping Financial Mansion | 135635393 | 238 m | 35 |
| Riviera TwinStar Square 1 | 166126953 | 216 m | 31 |
| Shanghai 21st Century Central | 113520430 | 210 m | 30 |
| Oriental Financial Centre | 375966620 | 200 m | 29 |

Use 7 x 7 to 9 x 9 boxes with `gridSkin`, `WARM_ONLY` lit windows at a low share (0.06), and roofs at the listed heights. They sit between and behind the four icons.

### 6. The Huangpu, the Bund and Nanjing Road

Sources: https://en.wikipedia.org/wiki/Huangpu_River , https://en.wikipedia.org/wiki/The_Bund , https://en.wikipedia.org/wiki/Custom_House,_Shanghai , https://en.wikipedia.org/wiki/Peace_Hotel , https://en.wikipedia.org/wiki/Nanjing_Road

- **Huangpu**: about 400 m wide on average, 9 m deep, flows north. Draw it 18 blocks wide (*compressed*), 3 deep, one still-water surface in a trench with stone banks. Add one small ferry or tour boat as a static prop (*optional*).
- **Bund promenade**: the Bund runs about 1.6 km from Yan'an Rd to Waibaidu Bridge and has 52 historic buildings, mostly Eclectic and Art Deco. A flood levee now stands about 10 m above street level, and the promenade was widened in 2008 to 2010. Draw it 6 wide in `polished_granite`, raised 3 above the street with stair flights, an `iron_bars` rail on the river side, and lamp posts.
- **Bund facades** (they face east onto the river, so from the TV side you see their backs). Use a second, gentler scale of **V = 0.25**. That is forced perspective: they are 1 km nearer than Lujiazui in reality, so a larger scale is right.
  - **Peace Hotel (Sassoon House, 1926 to 1929)**, 20 East Nanjing Rd: 77 m roofline, 83 m to the spire, Art Deco, steep **copper pyramid roof gone light green**, about 10 m tall, granite and terracotta. That is 19 blocks to the roof plus a 3-tall `oxidized_copper` / `warped_planks` pyramid. It sits on the north corner of Nanjing Road.
  - **Custom House (No. 13, 1927)**: **90 m clock tower**, tallest on the Bund when built, Greek revival, granite, four Doric columns, 4 clock faces 5.3 m across, Big Ben-style bells. That is 22 blocks: an 8-storey block of `smooth_stone` / `polished_diorite` (V gives 9 to 10) with a stepped tower and four 1 to 2-block clock faces (`white_concrete` with a `black_concrete` hand, lit with `sea_lantern` at night).
  - **HSBC Building (No. 12, 1923)**, next door to the south: Wikipedia gives no dome dimensions. A *default* low dome (`light_gray_concrete` quarter-sphere, r 3) on a 10-block colonnaded block reads as "the domed bank".
  - At night the real Bund is floodlit warm gold (*default*, from photos). Use `ochre_froglight` uplights in the promenade paving, not lit windows.
- **Nanjing Road**: runs west from the Bund. The East Nanjing Road pedestrian street is 1,200 m long and about 28 m wide, extended to the Bund in 2019 to 2020. Draw a 5-wide, 20 to 25-block stub running west from the promenade between Peace Hotel and Custom House into the TV forecourt's east side, with vertical "blade" signs every 3 blocks on both sides. Use coloured glass over froglights, **abstract bars or generic glyphs only, with no real shop names or brands**. Wikipedia does not document the neon, so treat the look as a photo-based *default*.

### 7. Bilibili's own buildings (already covered)

- New Yangpu campus (Ennead, https://www.ennead.com/work/bili): already represented by the two "bili" towers. No height is published, so they keep being unlabelled abstractions.
- Current office: OSM tags "哔哩哔哩" at 485 Zhengli Rd, Yangpu (node 7190124016). Nothing found says it is architecturally notable, so **add nothing for it**.

## The Great Wall: does it belong?

Honest answer: **not geographically.** The nearest famous sections (Mutianyu, Badaling) are about 1,110 km NNW of Shanghai. A Great Wall visible from the Bund would be false, and every other POI in this world is measured.

What argues for it anyway:
1. This POI alone is declared a stylised set, not a real place. A collage fits here and nowhere else.
2. **The true bearing from Shanghai to Mutianyu is 338 degrees (NNW).** Put it on the north-west horizon and it points the right way. The direction is honest and only the distance is not.
3. Mutianyu's ridges are wooded, and this POI's margin biome is already dark_forest, so the wall can climb out of trees that are already there.

**Recommendation: include it, small, as a ridge segment on the north-west horizon**, set apart from the Lujiazui sightline (Lujiazui is east), so nobody reads "the Great Wall next to Shanghai". Rules: no sign that says it is in Shanghai, and AI Evan's location lookup must call it "a nod to Beijing's Great Wall, far to the north-west". If Evan would rather keep the POI strictly Shanghai, the zero-risk fallback is a framed Great Wall painting in the studio (the painting system in docs/paintings.md). That costs almost nothing but has little wow.

### Wall dimensions (Mutianyu, the model)

Sources: https://en.wikipedia.org/wiki/Mutianyu , https://www.travelchinaguide.com/china_great_wall/scene/beijing/badaling-facts.htm , https://travelchinaguide.com/china_great_wall/facts/how-tall.htm (the travel-site figures are lower confidence), OSM way 85322148 (慕田峪长城, 1,689 m traced)

| real (Mutianyu unless noted) | value | blocks |
|---|---|---|
| wall height | 7 to 8.5 m | walkway at +7 |
| top width | 4 to 5 m | walkway **5** wide |
| base width (Badaling, travel site) | 6.5 to 7.5 m | base **7**, battered 1 in over the lower 4 |
| parapets | **crenellated on both sides** (merlons on the outer AND inner parapet, rare elsewhere) | both parapets 2 tall: a solid course, then alternating merlon / gap 1:1 on top |
| watchtowers | **22 along 2,250 m**, so about 107 m apart | 9 x 9 towers, 6 above the walkway, 3 arched openings a side, crenellated flat roof. **Every 14 to 16 blocks** (4 to 5 towers): the count is compressed, the tower size is not |
| material | mainly granite | `stone_bricks` body, `cracked_stone_bricks` / `mossy_stone_bricks` scattered (hash), `polished_andesite` walkway, `stone_brick_stairs` where the walk climbs |

### Ridge profile (real elevations)

Elevations along OSM way 85322148, sampled from the Copernicus 90 m DEM through the Open-Meteo elevation API (https://open-meteo.com/en/docs/elevation-api). That DEM smooths ridges, so treat the result as a shape, not survey heights. Mapped to blocks: run compressed to about 60 blocks (about 28 m a block), height **y = (elev - 470) x 0.17 + 4**, which exaggerates the vertical about 3x for drama.

| along the wall | 0% | 7% | 14% | 21% | 28% | 36% | 43% | 50% | 57% | 64% | 71% | 78% | 85% | 92% | 100% |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| real elevation (m) | 641 | 650 | 588 | 559 | 560 | 557 | 534 | 491 | 502 | 501 | 524 | 513 | 476 | 512 | 573 |
| ground y (blocks) | 33 | 35 | 24 | 19 | 19 | 19 | 15 | 8 | 9 | 9 | 13 | 11 | 5 | 11 | 22 |

The shape is a high shoulder, a long descent, a saddle, then a climb, which is Mutianyu's real rise and fall. Put towers on the local highs (0%, 7%, 43%, 71%, 100%). The walk plus 7 puts the highest walkway at y 42 and tower roofs at y 48. That is under the ceiling and level with the bili towers, so it reads as "far hills". Fill the ridge solid (stone under grass, `coarse_dirt` scree) and let the margin's dark-forest trees climb its flanks.

## Composition (old plot coordinates; negative x is the new east pad)

```
            NORTH (-z)
   x: -60 .. -36   -35..-18     -17..-12   -11..0      0 .. 89 (existing)          90 .. 130
      PUDONG        HUANGPU      PROMENADE  BUND ROW    bili HQ  .  TV  .  bili HQ   GREAT WALL ridge
 z  0  .  fillers   (water,      raised 3   Peace Hotel                               climbing NW,
 z 20  PEARL (-40,20)  18 wide)   granite   [Nanjing Rd stub z 31..35 -> forecourt]   z -30 .. 10
 z 44  JIN MAO (-46,44)                     Custom House (clock 22)
 z 54  SWFC (-54,54)                        HSBC (dome)              chart z 71,
 z 66  SHANGHAI TOWER (-46,66)                               spawn (50,66)  today x 78
            SOUTH (+z)
```

Left to right as seen from the promenade looking east: Pearl, Jin Mao, SWFC (set back), Shanghai Tower. That is the real Bund order. Distances: spawn to the towers is 95 to 110 blocks. Chart top to the towers is 124 to 133 (see risks). The ridge is about 100 to 120 from spawn, at 40 to 55 degrees left of north, so it shows past the west bili tower's flank.

Plot growth: about +64 east (shifting the old build like patronus-sf's PAD), about +44 west for the ridge, about +36 north (another shift). That takes the plot from 90 x 80 to about 198 x 116. Grow `size` in src/poi.js and SIZE/meta in bilibili.js, raise `meta.size.y` to 96, and move spawn by the PAD.

Spawn tweak (optional): turn the facing from 197 to about 215 so the TV fills the left two thirds and the Pearl stands in the right edge on arrival. Shanghai Tower is then the reveal on a quarter turn right, or from the top of the chart. Check against the camera FOV.

## Ranked by wow per effort

| rank | addition | wow | effort | notes |
|---|---|---|---|---|
| 1 | **Oriental Pearl** | very high | low | spheres plus columns, small plan, its pink matches Bilibili pink |
| 2 | **Huangpu strip + raised promenade** | high | low | frames everything. One water layer, a granite strip, a rail, lamps |
| 3 | **SWFC bottle opener** | high | low-med | one prism rule plus a cut-out. Instantly legible |
| 4 | **Shanghai Tower twist** | very high | medium | tallest (92), one rotation formula. Check the stepped faces in 99-perf |
| 5 | **Skyline fillers** (`volume()`, 7 towers) | medium | very low | turns four icons into a skyline. Reuses city.js and its registry test |
| 6 | **Jin Mao pagoda + gold crown** | medium-high | medium | the night crown is the payoff |
| 7 | **Great Wall ridge (NW)** | high | medium | terrain ridge plus a wall path along the profile. Collage, labelled honestly |
| 8 | **Bund facades + Nanjing Road neon stub** | medium | med-high | the most detail work. The stub links the forecourt to the river |
| 9 | Non-voxel impostor meshes past 128 blocks (true-height towers at true distance) | high | **high, new engine code** | no impostor or billboard system exists (grep). It would not match voxel lighting or night. **Skip** |

## Risks and checks

- **Load radius.** Towers at 124 to 133 blocks from the chart top sit right at noa's 4-chunk add distance. A visitor whose saved position restores them to the chart top (see the session-resume bug) may see the far towers pop in on the first step. Arriving at spawn loads them (about 100 away), and the 6-chunk remove distance keeps them. Add a spec: stand at the chart top on a cold load and assert the Shanghai Tower's chunk is meshed. If it fails, pull the Pudong cluster 10 blocks west by narrowing the river to 14.
- **Ceiling.** Shanghai Tower at 92 leaves 3 blocks of headroom. Don't add a beacon or particles above it.
- **Block light.** Keep emitters sparse: lit-window share 0.06 on fillers, crown and sphere glow only on the icons. Solid volumes keep the flood on the surface (city.js header).
- **Draw calls.** Expect +20 to 40. Run 99-perf-budget and 99-perf-realworld (`PERF=1 NO_GL_FLAGS=1`) and 185-city-volumes, then retake `test/99-poi-verify-shots.spec.js`.
- **Water.** A single still-water layer in a walled trench. Make sure nothing triggers flow (fluids.js), and check how docs/water.md's animated surface reads at night.
- **Honesty.** Scales: the Bund row at V 0.25, Pudong at V 0.145 with plans about 1.4x, site spacing hand-compressed, the Great Wall a collage piece (bearing true, distance not). Record these in docs/pois/bilibili.md when built. No real shop names on Nanjing Road. No claims that Evan was in Shanghai.
- **AI Evan.** Whatever location lookup is added for the "where are we" bug should list these landmarks with the composition caveat, so he can say "that's Lujiazui across the river, and the Great Wall up on the ridge is a nod to Beijing".

## Sources

- https://en.wikipedia.org/wiki/Shanghai_Tower
- https://www.architecturalrecord.com/articles/7890-shanghai-tower
- https://enr.com/articles/451-sheer-innovation?page=2
- https://en.wikipedia.org/wiki/Shanghai_World_Financial_Center
- https://www.skyscrapercenter.com/build/shanghai-world-financial-center/131
- https://old.skyscraper.org/EXHIBITIONS/TEN_TOPS/swfc.php
- https://en.wikipedia.org/wiki/Jin_Mao_Tower
- https://en.wikipedia.org/wiki/Oriental_Pearl_Tower
- https://structurae.net/en/structures/oriental-pearl-radio-television-tower
- https://en.wikipedia.org/wiki/The_Bund
- https://en.wikipedia.org/wiki/Custom_House,_Shanghai
- https://en.wikipedia.org/wiki/Peace_Hotel
- https://en.wikipedia.org/wiki/Huangpu_River
- https://en.wikipedia.org/wiki/Nanjing_Road
- https://en.wikipedia.org/wiki/Mutianyu
- https://www.travelchinaguide.com/china_great_wall/scene/beijing/badaling-facts.htm
- https://travelchinaguide.com/china_great_wall/facts/how-tall.htm
- https://www.ennead.com/work/bili
- OpenStreetMap via Overpass (overpass.kumi.systems / overpass-api.de): Lujiazui building ways listed above; Mutianyu wall ways 85322148, 85322145, 89612497; Bilibili office node 7190124016; Pingding Rd way 39676067 (Nominatim)
- Open-Meteo elevation API (Copernicus DEM 90 m): https://open-meteo.com/en/docs/elevation-api
