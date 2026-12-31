# POI patronus-sf: additions research (Golden Gate, Bay Bridge, Ferry Building, skyline, cable cars)

Status: research only, 2026-12-31. Nothing here is built yet. Places only.
Companion to `docs/pois/patronus-sf.md` (One Post, the plaza, the neighbours) and `src/builds/poi/sf-city.js`.

## 0. Engine facts that shape every proposal

| fact | value | where |
|---|---|---|
| orientation | **+x is WEST, +z is SOUTH.** A real compass bearing `b` (clockwise from north) points along engine `(x, z) = (-sin b, -cos b)` | `patronus-sf.js` header, `sf-city.js` header |
| One Post tower centre | full plot coords about **(106, 90)** (local tower box 70..103 x 26..59 plus `PAD` {x 20, z 48}). Transamerica is drawn at x 106, due north, which agrees | `patronus-sf.js` |
| plot | 170 x 168 (`FULL`, row in `src/poi.js`), plus `POI_MARGIN` 44 blocks of terrain each side | `src/poi.js` |
| vertical scale | `V = 0.55` blocks a metre (One Post's 161 m drawn as 88) | `sf-city.js` |
| build ceiling | ground + 96 (noa loads 96 above the player); skyline towers already stop at 95 | `sf-city.js`, `patronus-sf.js` |
| **voxel view distance** | `chunkAddDistance: [4, 3]` with 32-block chunks: **about 128 blocks horizontally**. Voxels further away are never loaded, and the menu's render-distance slider can make it shorter | `src/main.js` |
| far plane | no `camera.maxZ` set anywhere, so Babylon's default 10,000 applies. Sun and moon are plain Babylon planes at 260 units. The sky dome and stars are `infiniteDistance` with depth write off, so a far mesh drawn in front of them works | `src/sky.js`, `src/skyDome.js` |
| fog | air fog density is 0 (only underwater writes `fogDensity`), so distant meshes get no free haze. Fake it in vertex colour | `src/underwater.js` |
| perf | budget: 60 fps on a real GPU at every POI and a 4 s boot (`docs/GOAL.md`). **SF is 491 meshes now (313 on main)** with 16.7 ms frames (`docs/STATUS.md`). The hub is about 110 draw calls; the render cost is mostly per-draw GL calls (`docs/EFFICIENCY.md`). Guards: `test/99-perf-budget.spec.js`, `99-perf-realworld`, `154-mobile-perf` | docs |

Consequences:
1. Anything more than about 120 blocks from where the player stands has to be a **non-voxel mesh** or it won't render. So the Golden Gate, Bay Bridge, Alcatraz and the hills can't be voxel builds. That's fine, because they're vistas.
2. Anything taller than 96 above ground has the same problem. The real skyline order (Salesforce far taller than everything else) can't be shown in voxels at V = 0.55.
3. Walkable additions (the Ferry Building, a cable car street) grow the plot, which grows meshes. Re-run the three perf specs after each one.

## 1. Real geography from One Post (OSM Overpass, 2026-12-31)

Centre of OSM way 32946671 (One Post) = 37.78879, -122.40268. Distances are flat-earth metres. Landmark positions come from OSM ways and nodes, except the Bay Bridge anchorages and Yerba Buena Island, which are approximate coordinates from memory (marked ~). Treat those three as approximate.

| landmark | bearing | distance | engine direction (x, z) | source |
|---|---|---|---|---|
| Salesforce Tower | 78 (ENE) | 515 m | (-0.98, -0.21) | OSM way 431972186 |
| 181 Fremont | 81 (E) | 654 m | (-0.99, -0.16) | OSM way 445566153 |
| Millennium Tower | 72 (ENE) | 597 m | (-0.95, -0.31) | OSM way 72963089 |
| Transamerica Pyramid | 0 (N) | 707 m | (0, -1) | OSM way 24222973 |
| **Ferry Building** | **48 (NE), at the foot of Market** | **1,107 m** | (-0.74, -0.67) | OSM way 558731934 |
| Coit Tower / Telegraph Hill | 350 (N by W) | 1,528 m | (+0.17, -0.98) | OSM way 28824850, node 358807538 (ele 91 m) |
| Nob Hill | 294 (WNW) | 1,211 m | (+0.91, -0.41) | OSM node 358806914 (ele 113 m) |
| Russian Hill | 312 (NW) | 1,463 m | (+0.74, -0.67) | OSM node 358807215 (ele 97 m) |
| Bay Bridge, SF anchorage (Rincon Hill) ~ | 100 (E by S) | ~1,175 m | (-0.98, +0.17) | approx. coords 37.7869, -122.3895 |
| Bay Bridge, centre anchorage ~ | 66 (ENE) | ~2,375 m | (-0.91, -0.41) | approx. coords 37.7975, -122.3780 |
| Yerba Buena Island ~ | 54 (NE) | ~3,940 m | (-0.81, -0.59) | approx. coords 37.8096, -122.3664 |
| Alcatraz | 337 (NNW) | ~4,560 m | (+0.39, -0.92) | approx. coords 37.8267, -122.4230 |
| **Golden Gate Bridge, midspan** | **304 (NW by W)** | **8,250 m** | (+0.83, -0.56) | OSM ways 1557712986/7 (centre E -6,820, N +4,650) |
| Painted Ladies, 710-720 Steiner | 242 (WSW) | ~3,000 m | (+0.88, +0.47) | approx. coords 37.7763, -122.4327; OSM Alamo Square way 745183964 |
| Twin Peaks (Sutro Tower beside it) | 224 (SW) | 5,638 m | (+0.69, +0.72) | OSM node 11778655699 |

The same objects seen from the **Ferry Building**, which is the natural place to look at the bay:
- Bay Bridge west span sweeps from **161 (SSE, SF anchorage) through 81 (centre anchorage, 1.4 km) to 57 (Yerba Buena)**, about 100 degrees of horizon. It's close and huge here, so it needs real parallax and shouldn't be a camera-locked backdrop.
- Coit Tower at 305 (1.34 km), Golden Gate at **297 (8.6 km)**, Alcatraz at **323 (4.3 km)**. In reality Telegraph Hill and Coit sit almost in front of the Golden Gate from here. Stage that on purpose: the bridge's south tower peeks out from behind Telegraph Hill.

## 2. Facts, block-ready (1 block = 1 m on plan; heights also at V = 0.55)

### Golden Gate Bridge
Sources: official stats https://www.goldengate.org/bridge/history-research/statistics-data/design-construction-stats/ ; colour and Art Deco https://www.goldengate.org/bridge/history-research/bridge-features/color-art-deco-styling/ and https://www.goldengate.org/exhibits/art-deco-on-a-grand-scale/ ; https://en.wikipedia.org/wiki/Golden_Gate_Bridge ; https://en.wikipedia.org/wiki/International_orange ; PBS on Morrow's fluting https://www.pbs.org/wgbh/americanexperience/features/goldengate-morrow

| item | real | note |
|---|---|---|
| main span (tower to tower) | **1,280 m** (4,200 ft) | official |
| side spans | **343 m** each (1,125 ft) | official |
| suspension length (main + sides) | 1,966 m | official |
| total, abutment to abutment | 2,737 m (8,981 ft) | official |
| tower height above water | **227 m** (746 ft) | official |
| tower height above roadway | **152 m** (500 ft) | official |
| tower leg base | **10 x 16 m** (33 x 54 ft) per leg | official |
| deck clearance | **67 m** (220 ft) above mean higher high water | official |
| deck width | 27 m (90 ft); 19 m kerb to kerb; six lanes plus a walkway each side | official, Wikipedia |
| main cable | 0.92 m diameter (36 3/8 in), two cables | official |
| cable sag | **not published on the pages read.** Derived: the cable reaches roughly deck level at midspan, so sag is about 152 m minus a few metres, **about 145 m**. Draw it as a parabola from the tower tops to about 3 m above the deck at midspan | derived |
| alignment | north-south, Marin to the north. From downtown the span is seen nearly end-on, slightly from the side | Wikipedia, OSM |
| opened | 27 May 1937 | Wikipedia |
| colour | **International Orange. Official CMYK 0 / 69 / 100 / 6**, which converts to **#F04A00**. That matches Wikipedia's (unsourced) infobox value. The nearest off-the-shelf paint is Sherwin-Williams Fireweed SW 6328 | official, converted |
| Art Deco (Irving Morrow) | the rectangular tower portals **get smaller going up**, so the tower looks taller. **Wide vertical ribbing** on the horizontal tower bracing catches the sun. Stepped, angular, non-structural brackets on the struts. Vertical fluting on the towers. Art Deco streetlights (128 lamp posts), railings and walkways | official, PBS |
| portal struts above the deck | **four**, each a stepped Art Deco panel, legs stepping in at each strut. **From photos, not a cited source** | photos |

Block mapping (voxel or voxel-impostor): towers and cables `orange_concrete` (the closest vanilla colour; `orange_terracotta` is too brown), deck underside and truss `orange_concrete` + `orange_stained_glass` for the lattice look, roadway `gray_concrete`, lamps `lantern` on `chain`. For a far mesh, use vertex colour #F04A00 mixed about 30-45% toward the current sky or fog colour so it reads as distant.

### Bay Bridge, western span (SF to Yerba Buena Island)
Sources: https://en.wikipedia.org/wiki/San_Francisco%E2%80%93Oakland_Bay_Bridge ; Bay Lights return: ABC7 https://abc7news.com/post/san-francisco-bay-bridge-lights-public-art-display-officially-returns-grand-relighting-ceremony/18743484/ and CBS https://www.cbsnews.com/sanfrancisco/news/bay-bridge-lights-return-double-number-lights-better-visibility

| item | real |
|---|---|
| west span length | **3,141 m** (10,304 ft) |
| form | **two complete suspension spans meeting at a concrete centre anchorage** halfway between SF and Yerba Buena. So there are 4 towers, an anchorage in the middle, and the cables dip twice |
| longest main span | 704 m (2,310 ft) |
| tower height | 160 m (526 ft) |
| clearance | 67 m above water |
| deck | **double deck** (westbound upper, eastbound lower), 5 lanes, 17.5 m |
| colour | silver-grey (from photos, not cited). Use `light_gray_concrete` / `iron_block`, mesh colour about #9EA3A8 |
| Bay Lights | Leo Villareal, LEDs on the vertical suspender cables, first lit 2013 and dark 2023-2026. **Relit as "Bay Lights 360" at a ceremony on 20 March 2026**, about 50,000 LEDs, visible from both sides (sources differ on whether every East Bay-facing light is on). So night animation on the suspenders is current and correct |

### The four towers east of One Post
Sources: Wikipedia pages below; footprints are minimum-area rectangles computed from the OSM outlines (Overpass, 2026-12-31).

| tower | height | footprint (OSM) | shape, crown, colour | source |
|---|---|---|---|---|
| **Salesforce Tower**, 415 Mission | **326 m** architectural, **296 m** roof; 61 floors | **54 x 54 m**, rounded square (83-node outline) | obelisk that tapers smoothly to a rounded top; glass with a lattice of **white aluminium fins** and perforated sunshades; the top 150 ft is an ornamental open crown with the 9-storey LED work "Day for Night" (Jim Campbell, 11,000 LEDs). OSM `building:colour #FFFFFF` | https://en.wikipedia.org/wiki/Salesforce_Tower |
| **181 Fremont** | roof **210 m**, parapet 227 m, **spire 244.6 m**; 57 floors | **41 x 36 m** | slender tower; the page says nothing about colour or the exoskeleton. From photos: silver-white glass with a diagonal-braced frame on the faces and a tapering top that splits into a spire. **Photo claims, not cited** | https://en.wikipedia.org/wiki/181_Fremont |
| **Millennium Tower**, 301 Mission | roof **184 m**, antenna spire 197 m; 58 floors | OSM box about 53 x 55 including the low wing | **blue-grey glass**, slender, with an 11-storey 38 m tower at the NE end joined by a 2-storey glass atrium. **Leans** (about 28 in at the roof per the article; too small to draw) | https://en.wikipedia.org/wiki/Millennium_Tower_(San_Francisco) |
| **Transamerica Pyramid** (already built) | **260 m**, 48 floors; the top **65 m is spire** | **54 x 54 m** base | white crushed-quartz cladding, aluminium spire, two wings (lift shafts east, stair and smoke tower west), **red aircraft light in a glass cap**, "Crown Jewel" beacon on holidays | https://en.wikipedia.org/wiki/Transamerica_Pyramid |

Block mapping: Salesforce `white_concrete` fins on `light_blue_stained_glass` / `gray_stained_glass`, crown open lattice of `white_concrete` with `sea_lantern` / `pearlescent_froglight` behind (Day for Night). 181 Fremont `light_gray_concrete` braces in an X every 6 blocks over `light_gray_stained_glass`, spire `iron_bars` then `lightning_rod`. Millennium `light_blue_stained_glass` + `cyan_stained_glass`, `light_gray_concrete` mullions.

### Ferry Building
Source: https://en.wikipedia.org/wiki/San_Francisco_Ferry_Building ; OSM way 558731934.

| item | real |
|---|---|
| clock tower | **75 m** (245 ft), so 41 blocks at V = 0.55 |
| clock | **4 dials, 6.7 m** (22 ft) each, so 7 blocks across at 1:1 |
| building | OSM footprint **201 x 56 m**, long axis along the Embarcadero (bearing 144 / 324). The second-floor Great Nave is 200 m long |
| style | A. Page Brown, Beaux-Arts, designed 1892, opened 13 July 1898. The Giralda (Seville) is "long asserted" as the tower's model, but the article finds no evidence. Say "echoes of the Giralda", not "modelled on" |
| colour (from photos) | buff/cream sandstone-coloured walls, arched arcade along the front, red tile roof. Use `smooth_sandstone`, `cut_sandstone`, arch keystones `chiseled_sandstone`, roof `red_terracotta` / `granite_stairs`, dials `white_concrete` with `black_concrete` hands, belfry arcade `sandstone_wall` |

### Coit Tower and the hills
- Coit Tower: **64 m** (210 ft), 55 m fluted main shaft, unpainted reinforced concrete (OSM `#E0E0E0`), arcade of openings at the top with the observation deck 9.8 m below the top; Arthur Brown Jr. and Henry Howard, 1933; on Telegraph Hill. https://en.wikipedia.org/wiki/Coit_Tower
- Hill heights (OSM `ele`): **Nob Hill 113 m, Russian Hill 97 m, Telegraph Hill 91 m.**
- Twin Peaks with Sutro Tower (the red-and-white three-legged mast) to the SW. **Not fetched in this pass.** Check its height and the hill's elevation on https://en.wikipedia.org/wiki/Sutro_Tower and https://en.wikipedia.org/wiki/Twin_Peaks_(San_Francisco) before building.

### Cable cars
Source: https://en.wikipedia.org/wiki/San_Francisco_cable_car_system

| line | route | cars |
|---|---|---|
| **California St (61/C)** | east-west on California St, from **California & Market (Drumm)** up over **Nob Hill** to Van Ness | **12 double-ended cars, 9.2 x 2.4 m**, 68 riders, **no turntables needed** (they just reverse) |
| Powell-Mason (59) | from **Powell & Market** north over the crest at California, then Mason, Columbus, Taylor to Bay | single-ended, **8.4 x 2.4 m**, 60 riders, **turned on manual turntables** at each end |
| Powell-Hyde (60) | the Powell route to the crest, then down Hyde (about 21%) past Lombard to Beach | as above |

Cable speed is a constant **9.5 mph = 4.25 m/s**, which makes it easy to animate. Livery isn't on the page; from photos it's maroon/burgundy with cream panels, blue trim, gold lettering and varnished wood (uncited). From One Post, California St is four blocks north (the street 555 California stands on) and the Powell turntable is about 600 m south-west down Market.

**Can a cable car be a simple moving entity? Yes, and the California car is the easy one.** It's double-ended, so it shuttles back and forth on a straight track at a constant speed with no turning. Build it as a Babylon mesh from block-textured boxes (the way `npc.js` and `mobs.js` build entities), give it a fixed polyline track, and set position = lerp(track, t·4.25 m/s) ping-pong. Dwell about 4 s at each end and ring the bell (`sounds.js`). v1: not rideable, with a soft push-out collider so it never traps the player. v2: riding as an attached seat (`inputLock` exists), because noa has no moving-platform carry and standing on a moving body would slide. A Powell car on a turntable that a gripman turns by hand is the higher-charm version, but it needs a rotation animation.

### Painted Ladies
https://en.wikipedia.org/wiki/Painted_ladies : **710-720 Steiner St**, opposite Alamo Square; **seven** houses ("Postcard Row", "Seven Sisters"), 1892-1896, developer Matthew Kavanaugh. The page gives no colours or style for this row. From photos: Victorian, narrow (about 7.5 m lots), 3 storeys, pastel with white trim, and the famous view is from the Alamo Square slope looking NE over them to downtown.
**Honest fit:** they're 3 km away and can't be seen from Market St, and at far-mesh scale a 12 m house at 500 blocks is a speck. See ranking (low).

### Alcatraz
https://en.wikipedia.org/wiki/Alcatraz_Island : about **511 x 180 m**, top at **41 m** (135 ft), 22 acres, about 1.25 mi offshore. Main concrete cellhouse (1909-12), lighthouse, water tower, ruins of the warden's house, dock. As a far object: a low rocky lump (`stone`/`andesite` colour, green patches), a long pale cellhouse block on top, a thin lighthouse with a **blinking beacon** at night, and the water tower on the north end.

## 3. Composition (stage SF the way Minecraft city builds do)

Three rings, each with its own technique.

```
                      N (-z)
        Alcatraz (far)        Coit/Telegraph Hill (far)
   Golden Gate (far, NW) ^        Transamerica (existing, plot edge)
         Russian Hill    |  555 Cal (existing)
  W (+x)  Nob Hill  [California St + cable car, NEW north strip]       Yerba Buena Is. (far)
         ----------- One Post plaza -----------    Market St ---> FERRY BUILDING (NEW, walkable)
                      |   \                               \        |  bay water
     Powell turntable (opt.)  Market SW                   Salesforce/181/Millennium -> Bay Bridge (far, E)
                      S (+z)                                         E (-x)
```

**Ring 1: walkable voxels (within about 120 blocks of play).** One Post, the plaza and the neighbours (exist), plus:
- **Market St extended NE to the Ferry Building.** Real 1,107 m, compressed to about **100-115 blocks** from the plaza's NE side so the tower is inside the 128-block load radius from the plaza and Market's axis ends on the clock tower. That's the real postcard view down Market. The plot grows **east (more `PAD.x`) and north (more `PAD.z`) by roughly 70-80 each**, to about 240-250 x 230-240. Building: a compressed nave about 100 long (half the real 201) x 30 deep, the tower at 1:1 plan (about 14 x 14 from photos), 41 tall with the 7-block dials. Behind it an Embarcadero promenade and a strip of **bay water** to the plot edge. That shoreline is where the bay vista is seen.
- **California St strip** along the north edge, running along x with a cable car track. It climbs **westward (+x)** in a stepped grade toward Nob Hill (bearing 294), with the east terminal toward the Ferry/Drumm end. That's real, because the line does end at California & Drumm near the Ferry Building.

**Ring 2: skyline voxels with mesh tops (inside the plot, out of reach).** The existing Salesforce, Transamerica and 555 Cal stop at 95. Add **181 Fremont** and **Millennium Tower** beside Salesforce at the plot's east edge (both are 50-150 m from it in reality). Fix the order problem with **mesh tops**: draw each tower in voxels to y 95, and the rest as one static Babylon mesh (block-textured boxes) above it, at true V = 0.55 heights: **Salesforce 179, Transamerica 143 (spire from 107), 181 Fremont 134 spire / 116 roof, 555 Cal 130, Millennium 101 roof / 108 spire**, against One Post's 88. That restores Salesforce clearly topping the skyline, which is the thing anyone from SF will check. The tops are only looked at, never walked on, so a mesh is fine.

**Ring 3: far vista meshes (outside the voxel world, static world-space, real bearings).** Use static world-space meshes, not camera-locked ones, because the Bay Bridge spans 100 degrees from the Ferry and needs parallax. Place each at a compressed distance **d' = 160 + 0.12·d blocks** from One Post's centre, on its true bearing, and **exaggerate size about 2.5-3x** over true angular size so it reads. One Post-centred offsets (engine x west, z south):

| object | real d | d' | offset (x, z) from One Post centre | size at s = 0.35-0.4 |
|---|---|---|---|---|
| Golden Gate midspan | 8,250 | ~1,150 | (+953, -643) | towers 80-91 above water, main span 450-510, deck at 23-27, span axis N-S (runs along z) |
| Alcatraz | 4,560 | ~710 | (+276, -651) | island about 180 x 65, top 15 |
| Coit Tower / Telegraph Hill | 1,528 | ~345 | (+60, -338) | hill to 35-40 above ground, tower 25 on top |
| Russian Hill / Nob Hill | 1,463 / 1,211 | 336 / 305 | (+249, -225) / (+279, -124) | soft mounds 35-45 high dotted with house boxes (pastel, white) |
| Bay Bridge centre anchorage | 2,375 | ~445 | (-407, -181) | towers 55-65, two dips, SF end landing near the Ferry shoreline (bearing 100, offset about (-296, +52)), far end on Yerba Buena (bearing 54, about (-512, -372)) |
| Twin Peaks + Sutro Tower | 5,638 | ~840 | (+581, +602) | hills 80-100 with a three-legged mast (verify heights first) |

Water: one flat plane (two triangles, or a ring) at ground level from the plot edge to about 1,500 blocks out over the N and E sectors (the bay), coloured like the world's water and hazed. Land sectors (W, SW) get a low "city carpet" mesh: a field of small boxes in grey and pastel, darker toward the horizon.

Sightlines that make it pay off:
- **Down Market St (NE):** the Ferry clock tower on the axis, with the Bay Bridge's towers and cables behind and to its right. This is real.
- **From the Embarcadero behind the Ferry:** the whole bay. Bay Bridge sweeping SE to E, Yerba Buena, Alcatraz NNW, and the **Golden Gate on the NW horizon peeking past Telegraph Hill and Coit**. Put a bench or a pier end here. This is the money shot.
- **From the 1 Montgomery roof terrace** (exists, a real public terrace): Transamerica up Montgomery with Coit to its left. The Golden Gate is behind One Montgomery Tower from there, which is realistic.
- **Never** put a Golden Gate view in the office backdrop. A level view of the towers would imply a floor height, which breaks the POI's rule.

Fog ("Karl"): a slow-moving band of white, semi-transparent quads lying under the Golden Gate's deck and over the strait, with the towers poking through. Cheap (a few quads, one material, UV scroll) and the most SF thing you can add. It also hides how simple the far bridge is.

## 4. LOD and performance plan

- **Far objects: one merged static mesh per landmark** (or all of Ring 3 in one mesh with vertex colours), `freezeWorldMatrix()`, `isPickable = false`, lighting off with an emissive/vertex colour tinted by time of day (reuse `skyColor`/`fogColor` from `celestial.js`), and depth write on so voxels in front occlude it. Triangle counts: Golden Gate about 1-2k (towers as about 12 boxes each with stepped portals, deck box, truss strip, cables as 2 x 24-segment thin boxes, suspenders skipped or as one alpha-tested quad strip), Bay Bridge about 2k, Alcatraz and hills under 1k each. **About +3 to +6 draw calls in total**, against 491 meshes now. A night pass adds one emissive mesh: tower aviation lights, a dotted roadway lamp line, Alcatraz beacon, Bay Lights suspender strip animated with a UV-offset or uniform. One more draw.
- **Better-looking option: voxel impostors.** Build the Golden Gate and Bay Bridge with the same stamper at 1 block = 2.5-3 m into a scratch grid, greedy-mesh them offline (or once at POI load) into a single mesh using the terrain atlas. You keep the Minecraft look at the same draw-call cost. More effort; do it second.
- **Mesh tops (Ring 2):** one merged mesh for all five crowns, +1-2 draws.
- **Ring 1 is the real cost.** Growing the plot to about 245 x 235 roughly doubles the area. Most of the new area is street, water and a low nave, which mesh into few chunks and few materials. **Rough estimate: +80 to +150 meshes** (dominated by the Ferry Building's materials across about 6-9 chunks and the water). Mitigations: Ferry Building in few materials (sandstone family + terracotta + glass), no lit windows in the nave (use a few emitters in the arcade only), water as a world mesh plane rather than fluid blocks if fluid meshing is costly (see `docs/water.md`).
- **Cable car:** one entity, one mesh (or a few with a shared material). Negligible.
- After each step run `99-perf-budget`, `99-perf-realworld` (`PERF=1 NO_GL_FLAGS=1`, after `npm run build:deploy`) and `154-mobile-perf`, and update the SF mesh count in `docs/STATUS.md`.

## 5. Ranked by wow per effort

| rank | addition | wow | effort | why |
|---|---|---|---|---|
| 1 | **Golden Gate far mesh + bay water plane + fog band** | very high | medium (new far-mesh module, about 1 file + hook into POI enter/leave) | the image everyone expects; stays cheap at any size |
| 2 | **Bay Bridge far mesh with Bay Lights at night** | high | low once #1 exists (same module) | fills the east horizon; animated LEDs are current (relit March 2026) |
| 3 | **Ferry Building at the end of Market (walkable)** | very high | high (plot growth, perf) | ends Market's axis; creates the vista deck that makes #1 and #2 read |
| 4 | **Mesh tops for the skyline (Salesforce 179 tall, etc.) + 181 Fremont and Millennium volumes** | high | medium-low | fixes the wrong-looking skyline; Salesforce's lit crown at night |
| 5 | **Alcatraz + Telegraph Hill/Coit + Nob/Russian Hill silhouettes** | medium-high | low (in the #1 module) | puts the city on hills; Alcatraz beacon blinking |
| 6 | **California St cable car (shuttling entity, bell)** | high charm | medium | moving life on screen; the line really ends near the Ferry |
| 7 | **Powell turntable with a car being turned** | medium | medium-high | lovely, but at the far SW end of Market; needs a rotation animation |
| 8 | **Painted Ladies** | low here | medium | 3 km away and invisible from Market. Cheapest honest version: a framed painting of Postcard Row in the One Post lobby (`paintingSlot` in kit). A real vignette belongs in another place, not on Market |

## 6. Open questions / not verified
- The Golden Gate's portal strut count (4) and cable sag (about 145 m) come from photos and derivation, not a cited table.
- The Bay Bridge's grey, the cable-car livery, the 181 Fremont exoskeleton and colour, and the Ferry Building's colours are photo-based.
- Sutro Tower and Twin Peaks heights weren't fetched.
- Bay Bridge anchorage, Yerba Buena, Alcatraz and Painted Ladies coordinates are approximate (from memory, not OSM). Pull them from Overpass before placing.
- Check that a mesh placed about 1,150 units out sits behind the cloud layer (`sky.js`, radius about 576) the way you want, and that depth precision at that range is fine with the camera's default near plane.
