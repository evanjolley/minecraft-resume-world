# Harvard POI additions: the Yard, the Square, the river towers and the Boston skyline

Status: research only, nothing built. Written 2026-12-31. Companion to `docs/pois/harvard.md`, which covers the Science Center, the plaza, Memorial Hall and Holworthy (all built).

## What is already there (from harvard.md, STATUS.md and the code)

- Built: Science Center, plaza, Tanner Fountain, Cabot, Memorial Hall (Annenberg nave, transept, tower, Sanders), Holworthy Hall (moved 10 m south), Yard fence at sc z 148 with the gate at sc x 88..98.
- Annenberg is already in: it is the nave of Memorial Hall (`harvard-neighbours.js`, `NAVE`).
- Noted as not built: Canaday, Stoughton, Hollis, Littauer.
- Plot: `meta.size = { x: 306, y: 64, z: 195 }`, `DX = 106`, row size `{ w: 306, d: 195 }` in `src/poi.js`, 44 blocks of forest margin round it (`POI_MARGIN`).

## Orientation and the coordinate rule

+x is WEST and +z is SOUTH in this POI (harvard.js header). harvard.md already fixes the plot frame against OpenStreetMap: with E and N in metres east and north of the Science Center's centroid (OSM relation 64766 centre, 42.376444 N, 71.116733 W),

```
plot x = 189 - E        plot z = 50 - N
```

So the Science Center centroid is plot (189, 50), the spawn (199, 152) stands about 10 m west and 102 m south of it, and everything in the Yard lies at larger z (south). Two consequences:

1. Extending the plot SOUTH (bigger z) or WEST (bigger x) shifts nothing already built. Only east or north growth needs a re-shift like the 106 block `DX`.
2. The spawn faces north at the Science Center, so the whole Yard is behind the arriving visitor. That is fine (the money shot stays the plaza), but the Yard should be good enough to turn round for.

## Measured positions (OSM via Overpass, 2026-12-31)

Distances and bearings from the Science Center centroid. Bearing is the compass bearing (0 north, 90 east). "1:1 plot" is where the building's centroid falls with no compression; anything with z > 194 or x > 305 is off today's plot.

| place | OSM | E m | N m | dist m | bearing | 1:1 plot (x, z) | OSM tags |
|---|---|---|---|---|---|---|---|
| Holworthy Hall | way 29791196 | -41 | -102 | 110 | 202 | (230, 152) | 4 levels, hipped (built) |
| Littauer Center | way 29530404 | -125 | -2 | 125 | 269 | (314, 52) | hipped |
| Canaday Hall CD | way 1188763600 | 61 | -111 | 127 | 151 | (128, 161) | dormitory |
| Canaday Hall AB | way 1188763599 | 39 | -128 | 134 | 163 | (150, 178) | dormitory |
| Canaday Hall EFG | way 1188763601 | 97 | -139 | 170 | 145 | (92, 189) | dormitory |
| Phillips Brooks House | way 29684554 | -99 | -88 | 132 | 228 | (288, 138) | 3 levels, gabled |
| Stoughton Hall | way 29795309 | -84 | -116 | 143 | 216 | (273, 166) | 4 levels, gabled |
| Thayer Hall | way 29788731 | -2 | -157 | 157 | 181 | (191, 207) | 5 levels, hipped |
| Mower Hall | way 29940870 | -125 | -106 | 164 | 230 | (314, 156) | 2 levels |
| Memorial Church | way 29789985 | 58 | -170 | 180 | 161 | (131, 220) | |
| Hollis Hall | way 29630925 | -93 | -157 | 183 | 211 | (282, 207) | 4 levels, hipped |
| Harvard Hall | way 29934296 | -121 | -177 | 215 | 214 | (310, 227) | 2 levels, gabled |
| John Harvard statue | node 358277010 | -38 | -220 | 223 | 190 | (227, 270) | |
| University Hall | way 29530618 | -29 | -221 | 223 | 187 | (218, 271) | 3 levels, hipped |
| Johnston Gate | node 8699773897 | -144 | -196 | 244 | 216 | (333, 246) | |
| Sever Hall | way 29530656 | 103 | -231 | 253 | 156 | (86, 281) | 3 levels, hipped |
| Massachusetts Hall | way 29938509 | -128 | -222 | 256 | 210 | (317, 272) | 3 levels, gabled |
| Weld Hall | way 29824449 | -33 | -280 | 282 | 187 | (222, 330) | 3 levels |
| Widener Library | way 29725638 | 20 | -331 | 332 | 177 | (169, 381) | flat |
| Kiosk (former Out of Town News) | way 653516582 | -194 | -332 | 385 | 210 | (383, 382) | building=kiosk, now tagged "Cambridge Visitor's Information Center" |
| Harvard station, main headhouse | node 13895032892 | -183 | -342 | 388 | 208 | (372, 392) | station |
| T entrances by Johnston Gate | nodes 6124562829, 6124562823 | -159 / -186 | -224 / -235 | 275 / 300 | 215 / 218 | | subway_entrance |
| Leverett F and G towers | ways 29934603, 29583816 | 27 / 54 | -762 / -795 | 762 / 797 | 178 / 176 | | 11 levels each |
| Eliot House | way 32965954 | -368 | -684 | 777 | 208 | | 4 levels, hipped |
| Weeks Footbridge | way 33727088 | -116 | -885 | 893 | 187 | | the river is about 850 to 900 m due south |
| Weld Boathouse | way 28603381 | -443 | -780 | 897 | 210 | | 2 levels, hipped |
| Anderson Memorial Bridge | way 580628926 | -532 | -831 | 986 | 213 | | |
| MIT Great Dome | way 479313188 | 2029 | -1855 | 2749 | 132 | | height 40.69 |
| Boston Citgo sign | node 7599402961 | 1683 | -3019 | 3456 | 151 | | height 43 (sign on a roof) |
| Prudential Tower | way 29869880 | 2815 | -3253 | 4302 | 139 | | height 228.6, 52 levels |
| 111 Huntington Ave | way 240255515 | 2900 | -3329 | 4415 | 139 | | height 169, 36 levels |
| Zakim Bridge | way 508557869 | 4407 | -854 | 4489 | 101 | | bridge |
| 200 Clarendon (Hancock) | way 405843558 | 3422 | -3026 | 4568 | 131 | | height 240.8, 60 levels |

Lowell House and Dunster House did not come back from the name query (probably mapped as relations). Lowell's bell tower is roughly 650 m south, bearing about 185 (estimate from the map, verify before building). Dunster House's Wikipedia coordinate gives 862 m at bearing 179.

Two corrections to earlier notes and to the request:
- **Littauer is WEST of the Science Center**, not north-east (OSM way 29530404 centroid is 125 m due west, bearing 269). harvard.md's first pass says north-east.
- **The blue-capped tower is Lowell House, not Eliot.** Lowell's bell tower is "blue-capped" (Wikipedia, Lowell House). Eliot's cupola is turquoise or green (Harvard Crimson 2006, "its turquoise cupola"; Harvard Gazette describes a green dome). Dunster's is gold and crimson.

## Facts per landmark (block-ready, 1 block = 1 m)

The current build runs heights at about 1 block per metre (Memorial Hall's 190 ft tower tops out at y 55 to 58). Keep that.

### Close: Harvard Yard

**Widener Library.** Horace Trumbauer; dedicated 24 June 1915. 250 x 200 x 80 ft high (76 x 61 x 24 m). "Harvard brick" with Indiana limestone; walls 3 ft thick. "Colonnaded on its front by immense pillars with elaborate Corinthian capitals ... at the head of a flight of stairs that would not disgrace the capitol in Washington." The front (the Main Reading Room, now Loker, 42 ft deep and high) is the north wing, facing Memorial Church across Tercentenary Theatre. Column count and step count are not in the sources; photos show a wide flight of about 30 steps under a row of a dozen columns. Count from a photo before building. Source: https://en.wikipedia.org/wiki/Widener_Library , OSM way 29725638.
- Blocks: `bricks` walls; `smooth_sandstone` is too yellow, use `smooth_quartz` or `calcite` for the limestone (cornice, column shafts, steps); Corinthian capitals as a `chiseled_quartz_block` over `quartz_pillar`; steps `smooth_quartz_stairs`, 1 up and 1 deep, full facade width; a flat roof with a `smooth_quartz_slab` balustrade. Columns 2x2, 16 tall, on a podium about 6 up.
- Only the north facade and the steps matter. Build it as a closed volume 76 wide x 20 deep (`city.js` `volume`), not the 61 m depth.

**Memorial Church.** Coolidge, Shepley, Bulfinch & Abbott; dedicated 11 November 1932 to Harvard's World War I dead; stands opposite Widener (https://en.wikipedia.org/wiki/Memorial_Church_of_Harvard_University). The 1932 Crimson says the spire rises "higher than any other building on the Cambridge horizon", passing Memorial Hall's battlements by five feet, covered in copper and slate, with a six foot copper wind vane (https://www.thecrimson.com/article/1932/3/21/new-chapel-tower-tops-memorial-hall). A search summary attributes 265 ft to Harvard Magazine and the Gazette; that conflicts with the Crimson comparison and is not verified. Default: about 60 m to the vane, which is Memorial Hall's tower top plus two blocks, so the two read as rivals.
- Shape from photos (unsourced): Georgian Revival red brick box, white columned portico facing the Yard, square tower rising in white stages to an octagonal lantern and a needle spire.
- Blocks: `bricks`, `white_concrete` or `smooth_quartz` portico and tower stages, `quartz_pillar` columns, spire in `oxidized_copper` over `deepslate_tiles` (copper and slate), `lightning_rod` plus `copper_block` vane at the tip.
- Needs `meta.size.y` raised from 64 to 96 (SF did the same). The spire top at about y 60 with the vane sits under 64, but the margin is thin.

**University Hall and the John Harvard statue.** Bulfinch, built 1813 to 1815 of white Chelmsford granite (https://en.wikipedia.org/wiki/University_Hall_(Harvard_University)); OSM 3 levels, hipped. The statue: Daniel Chester French, bronze, 1884, seated; moved in 1924 to the WEST side of University Hall, "facing Harvard Hall, Massachusetts Hall, and the Johnston Gate"; tourists rub the left shoe (https://en.wikipedia.org/wiki/John_Harvard_statue). OSM node 358277010.
- Blocks: hall in `calcite` or `smooth_stone` walls with `polished_diorite` trim, `deepslate_tile_stairs` roof. Statue: a 3 x 3 granite plinth (`polished_andesite`, 3 high) with a seated figure in `oxidized_copper`-family blocks (bronze patina; `copper_block` for the chair, `exposed_copper` for the figure) and one `gold_block` pixel for the rubbed shoe. Faces +x (west, toward Johnston Gate).
- There is a crypt under the plinth in the old stage `src/builds/02-harvard.js`; do not confuse the two builds.

**Johnston Gate.** Completed 1889, Georgian Revival, McKim, Mead & White; opens onto Peabody Street; the traditional entrance (https://en.wikipedia.org/wiki/Johnston_Gate). OSM node 8699773897. Shape from photos: tall brick and stone piers with urns, wrought-iron gates and an iron overthrow, low brick walls either side.
- Blocks: piers `bricks` with `smooth_quartz` caps and a `decorated_pot` or `flower_pot` urn, gates `iron_bars` and `black` ironwork as `chain`/`iron_bars`, overthrow of `iron_bars` with a `lantern`.

**Massachusetts Hall.** Built 1718 to 1720, the oldest surviving Harvard building; president's offices on the first two floors and half the third, still a dorm above (https://en.wikipedia.org/wiki/Massachusetts_Hall_(Harvard_University)). OSM 3 levels, gabled.

**Hollis, Stoughton, Holworthy, Canaday.** Hollis 1763 (Thomas Dawes; housed Washington's troops), Stoughton 1805, Holworthy 1812, Canaday 1974 and "the newest dormitory in Harvard Yard", designed after the 1969 takeover of University Hall with features "meant to confound student organizing" (https://en.wikipedia.org/wiki/List_of_Harvard_College_freshman_dormitories). OSM: Hollis 4 levels hipped, Stoughton 4 levels gabled; Canaday is three linked ways (AB, CD, EFG), no levels tag.
- Hollis and Stoughton: reuse `holworthy()` in `harvard-neighbours.js` with different footprints and roofs (Stoughton gabled, Hollis hipped). Brick, white trim, slate.
- Canaday: 1970s brick, flat roofs, deep set windows. `bricks` with `brown_terracotta` bands, `gray_stained_glass` windows. Height not sourced; 5 storeys from photos, verify.

**Yard elms.** No count source. The Yard is famous for its tree canopy; Tercentenary Theatre is "a wide grassy area bounded by Widener Library, Memorial Church, University Hall, and Sever Hall" (https://en.wikipedia.org/wiki/Harvard_Yard). Blocks: vase-shaped crowns, `dark_oak_log` trunk 8 to 10 tall branching into a wide `oak_leaves` umbrella (radius 6 to 7) that starts high so you see under it. Grass with brick diagonal paths (`bricks` or `mud_bricks` path lines).

### Harvard Square

**The kiosk.** Harvard station's first headhouse was a one-storey 40 x 60 ft (12 x 18 m) oval brick and stone structure; it was "replaced by a smaller structure in 1928"; "the reconstructed former headhouse was returned to the square and occupied by Out of Town News in 1984"; it is now "a public information and art gallery space" (https://en.wikipedia.org/wiki/Harvard_station). OSM way 653516582 tags it as a kiosk.
- Shape from photos: small domed copper-roofed stone kiosk. Blocks: `smooth_sandstone` or `calcite` walls, `oxidized_cut_copper` roof, newspaper racks as `lectern`/`bookshelf` and a red `banner`. Sign "Out of Town News" is a question for Evan (closed 2019, see Questions).

**The T.** "The glass-and-steel main headhouse is located in a plaza at the south end of the square"; small brick headhouses at Church Street by Johnston Gate; main lobby and headhouse opened 2 March 1985 (https://en.wikipedia.org/wiki/Harvard_station). Blocks: `glass` and `iron_block` canopy over a stair down (stairs end at a black wall, nothing below), red circle "T" sign as a `wallSign`.

**Red brick.** Brick sidewalks and Mass Ave are from photos, not a source. `bricks` for sidewalks, `gray_concrete` road, `white_concrete` crosswalks.

### Further

**Charles River, Weld Boathouse, river house towers.**
- Weld Boathouse: Peabody and Stearns, 1906 to 1907; women's heavyweight and lightweight crews, house crews; beside the Anderson Memorial Bridge, at the halfway point of the Head of the Charles (https://en.wikipedia.org/wiki/Weld_Boathouse). OSM 2 levels, hipped. Style and colours not in the source.
- The Charles has Newell (Harvard men's rowing) and Weld (women's) among its boathouses (https://en.wikipedia.org/wiki/Charles_River).
- Lowell House: blue-capped bell tower (https://en.wikipedia.org/wiki/Lowell_House). Eliot House: "the 231-foot tower" with "its turquoise cupola" and clock faces (https://www.thecrimson.com/article/2006/6/30/workers-resculpt-paint-eliot-house-tower/). 231 ft is implausible for the tower of a 4 level house and may be a height above datum; draw it from photos at roughly 3 times the eaves. Dunster: "gold and crimson clock tower" after Oxford's Tom Tower (search summary of https://news.harvard.edu/gazette/story/2021/03/an-introduction-to-the-houses-first-years-will-call-home ; verify).
- The river is 850 to 900 m south. From the Science Center roof it is below the roofline of the Square and the river houses; only the towers show.

**Boston skyline and MIT.**
- Prudential Tower: 1964, 749 ft (228 m), 52 floors, 907 ft (276 m) with its mast; window lights used for messages such as "GO SOX" (https://en.wikipedia.org/wiki/Prudential_Tower).
- 200 Clarendon (John Hancock Tower): I. M. Pei & Partners (Henry Cobb), 1976, 60 storeys, 790 ft (240 m), tallest in New England, blue reflective glass (https://en.wikipedia.org/wiki/200_Clarendon_Street). Plan is a thin rhomboid (from photos), so it reads as a blade from some angles.
- Zakim Bridge: cable-stayed, 2003, height 270 ft (82 m), main span 745 ft (227 m), total 1,432 ft (436 m), deck 183 ft (56 m), pylon tops shaped like obelisks after the Bunker Hill Monument (https://en.wikipedia.org/wiki/Leonard_P._Zakim_Bunker_Hill_Memorial_Bridge). The pylons are inverted Y shapes (photos).
- Citgo sign: 1940, current logo 1965, two-sided, 60 ft square (18 m), white with the red trimark, thousands of LEDs that switch off at midnight (https://en.wikipedia.org/wiki/Citgo_sign).
- MIT Great Dome: on Building 10, the Maclaurin Buildings (Bosworth, 1913 to 1916), facade "a colonnade of 10 monumental columns of the classic Ionic order", dome adapted from Columbia's Low Library (https://en.wikipedia.org/wiki/Great_Dome_(MIT)). OSM height 40.69 m.
- Bearing coincidence worth keeping: the Great Dome (132) sits almost exactly in front of the Hancock (131) from the Science Center. Prudential and 111 Huntington share bearing 139.

## Constraints that shape the composition

- **Render distance is 128 blocks** (`chunkAddDistance [4, 3]`, 32 block chunks; island.js comment). Anything voxel must be within about 128 blocks of where you stand to be seen. Vertical load reaches ground + 96.
- **Plot ceiling 64 today**; SF runs 96. Memorial Church needs at least 64 with room, so raise to 96.
- **Night light**: lit windows are level 15 emitters; keep the share at or under 0.35, one block deep (kit.js `windowLit` notes). Use `city.js` `volume()` for every new building: solid core, closed, registered for spec 185.
- **Non-voxel meshes exist and are cheap**: `src/skyDome.js` is a camera-centred low-poly sphere (radius 400) with per-vertex colours and no depth write; clouds are geometry out to 576 blocks. A skyline can be built the same way, untouched by chunk distance.
- **What you can actually see**: from the plaza, Canaday (17 m high at about 130 m) blocks everything below 7 degrees to the south-east. The Hancock at 4.6 km is 3.0 degrees tall. So from the ground the real skyline is hidden, and only the Science Center roof (y 45, the real observatory floor) sees over the Yard.

## Proposed composition

Three rings, each true to bearing from the Science Center centroid.

**Ring 1, 1:1 (0 to 140 m): already the plot, plus Canaday.** Canaday AB and CD land at 1:1 inside today's plot (centroids (150, 178) and (128, 161)); EFG at (92, 189) clips the south edge. Phillips Brooks House (288, 138) and Stoughton (273, 166) also fit. Littauer's centroid (314, 52) is 9 blocks past the west edge: grow x to 330 or build its east end only.

**Ring 2, compressed 0.5 beyond 140 m (the Yard and the Square).** Map distance r to r' = 140 + 0.5 (r - 140), keep the bearing, keep building sizes 1:1. Plot grows SOUTH to z about 325 and WEST to x about 330 (no re-shift needed in either direction). Centroids:

| place | compressed plot (x, z) |
|---|---|
| Hollis | (271, 189) |
| Thayer | (191, 198) |
| Memorial Church | (137, 201) |
| Harvard Hall | (289, 196) |
| Johnston Gate | (302, 204) |
| Massachusetts Hall | (288, 222) |
| University Hall | (213, 230) |
| John Harvard statue | (220, 229), facing +x to the gate |
| Sever Hall | (109, 229) |
| Weld Hall | (214, 260) |
| Widener Library | (175, 285), north face and steps at about z 255 |
| Kiosk | (321, 276) |
| T headhouse | (314, 283) |

The Old Yard (Hollis, Harvard Hall, Mass Hall, Stoughton) is dense; at 0.5 the footprints touch, so nudge each along its own bearing until there is a 6 block lane. Tercentenary Theatre between Memorial Church and Widener's steps comes out about 40 blocks across, which reads well at Minecraft scale (the real gap is about 120 m). Plot becomes about 331 x 326, 1.8 times today's columns; Omaha is 200 x 268 for comparison. A cheaper variant stops at z 260 (Memorial Church, Thayer, University Hall, John Harvard, Johnston Gate, Old Yard) and drops Widener and the Square.

Sight lines in ring 2: from the spawn at the Holworthy gate, turning round (heading 0, south) shows Thayer, University Hall and the Memorial Church spire behind it at 50 to 110 blocks, inside render distance. From the John Harvard statue, Widener's colonnade is about 55 blocks south-east and the Memorial Church spire about 80 east: the Tercentenary Theatre view.

**Ring 3, the panorama (800 m to 4.6 km): a camera-centred impostor, not voxels.** One mesh like `skyDome.js`, radius about 350, drawn after the sky and before terrain with no depth write, so every block in front hides it. Silhouettes placed at their real bearings, with heights by angular size:

| item | bearing | real angular height | drawn (x2) |
|---|---|---|---|
| Leverett F and G towers | 176 to 178 | about 2.6 deg (11 levels at 780 m) | 5 deg |
| Dunster tower, gold and crimson | 179 | estimate | |
| Lowell bell tower, blue cap | about 185 | estimate | |
| Eliot tower, turquoise cupola | 208 | estimate | |
| Zakim pylons, obelisk tops, cables as lines | 101 | 1.05 deg | 2.1 deg |
| Hancock, blue blade | 131 | 3.0 deg | 6.0 deg |
| Great Dome, in front of the Hancock | 132 | 0.85 deg | 1.7 deg |
| Prudential, mast | 139 | 3.0 deg, 3.7 with mast | 6.1 / 7.3 |
| 111 Huntington, crown | 139 | 2.2 deg | 4.4 deg |
| Citgo sign, red triangle on white | 151 | 0.7 deg | 1.4 deg |

Doubling the heights is the recommended exaggeration: at true size the Hancock is about 30 pixels tall in a 720 pixel view. Per-vertex colours by day; at night swap to dark silhouettes with a few hundred lit window points (vertex colour, no textures), the Citgo trimark lit red until midnight local, the Prudential top lit, Zakim lit blue-white. Cost: one draw call, a few hundred vertices, no chunk work and no block light. Visible only above the near roofline, which in practice means from the Science Center roof, as in real life.

Make the roof a destination: open the observatory roof of the tall slab (plot x about 118 to 144, y 45) with a guard rail, a sign "Boston" pointing south-east, and two `spyglass`-style telescopes (Harvard's rooftop observatory is real, harvard.md). Stairs or a lift from the arcade.

**The Charles itself.** It cannot be seen from anywhere on the plot and the real river is 850 m south. Options, cheapest first: a CC photo of Weld Boathouse and the river in a `paintingSlot` in Cabot (the photo pipeline exists, docs/paintings.md); a low blue band in the impostor between the river towers (it would be dishonest, since the river is hidden by the towers); or a real voxel river vignette at the far end of ring 2, which costs another 60 rows of plot for a view nobody gets from the Yard. Recommend the painting.

## Ranked by wow per effort

1. **Skyline impostor plus the roof deck.** Hancock, Pru, Great Dome, Citgo and Zakim at true bearings, lit at night, from the real observatory roof. One small module modelled on `skyDome.js`, no plot change, no chunk or light cost. Biggest wow per line of code. Risk: new render layer; keep it Harvard-only and test against the sky dome's draw order.
2. **Canaday, Stoughton, Phillips Brooks and Yard elms inside today's plot.** All at 1:1, no plot growth; `volume()` and a reused `holworthy()`; elms are a handful of loops. Fills the view behind the spawn. Low effort.
3. **Memorial Church spire.** Plot south +35 and ceiling 96. The spire is visible over the Yard dorms from the plaza and the gate, and rivals Memorial Hall's tower exactly as the 1932 Crimson describes. Medium effort.
4. **University Hall, John Harvard and Johnston Gate (ring 2 cheap variant, z to 260, x to 330).** The postcard trio. Statue is small detail work; the hall is a granite box. Medium.
5. **Widener steps and colonnade (ring 2 full, z to 325).** The single most recognisable facade, but it needs the biggest plot growth and closes Tercentenary Theatre. Medium to high.
6. **River house towers in the impostor.** Nearly free once item 1 exists; Lowell's blue cap, Eliot's turquoise cupola, Dunster's gold and crimson, the Leverett towers.
7. **Harvard Square kiosk, T headhouse, brick.** Charming but at the far west corner of ring 2 and needs the west growth. Medium.
8. **Charles River and Weld Boathouse.** Painting slot only; a voxel river is low wow per effort here.

Also cheap: Littauer at the west edge (hipped, 81 x 33) to close the plaza's west side, and Hollis next to Stoughton.

## Questions

- Sign the kiosk "Out of Town News" (what most people remember) or leave it unsigned, since it closed in 2019 and is now an information and art space?
- Exaggerate skyline heights 2x (recommended) or keep true angular size?
- Grow the plot to about 331 x 326, or stop at the cheaper z 260 variant?
- Memorial Church spire height: the Crimson comparison suggests about 60 m, a search summary claims 265 ft. Needs one more source before the ceiling is set.

## Sources

- OpenStreetMap via Overpass API, queried 2026-12-31: all ways and nodes cited in the table above, https://www.openstreetmap.org/ (for example https://www.openstreetmap.org/way/29725638 Widener, https://www.openstreetmap.org/way/405843558 200 Clarendon, https://www.openstreetmap.org/node/7599402961 Citgo sign, https://www.openstreetmap.org/way/479313188 Great Dome)
- https://en.wikipedia.org/wiki/Widener_Library
- https://en.wikipedia.org/wiki/Memorial_Church_of_Harvard_University
- https://www.thecrimson.com/article/1932/3/21/new-chapel-tower-tops-memorial-hall
- https://en.wikipedia.org/wiki/University_Hall_(Harvard_University)
- https://en.wikipedia.org/wiki/John_Harvard_statue
- https://en.wikipedia.org/wiki/Johnston_Gate
- https://en.wikipedia.org/wiki/Massachusetts_Hall_(Harvard_University)
- https://en.wikipedia.org/wiki/List_of_Harvard_College_freshman_dormitories (Hollis, Stoughton, Holworthy, Canaday)
- https://en.wikipedia.org/wiki/Harvard_Yard
- https://en.wikipedia.org/wiki/Harvard_station (kiosk, Out of Town News, headhouses)
- https://en.wikipedia.org/wiki/Weld_Boathouse
- https://en.wikipedia.org/wiki/Charles_River
- https://en.wikipedia.org/wiki/Lowell_House
- https://en.wikipedia.org/wiki/Eliot_House
- https://www.thecrimson.com/article/2006/6/30/workers-resculpt-paint-eliot-house-tower/
- https://news.harvard.edu/gazette/story/2021/03/an-introduction-to-the-houses-first-years-will-call-home (Dunster tower colours, via search summary)
- https://en.wikipedia.org/wiki/Prudential_Tower
- https://en.wikipedia.org/wiki/200_Clarendon_Street
- https://en.wikipedia.org/wiki/Leonard_P._Zakim_Bunker_Hill_Memorial_Bridge
- https://en.wikipedia.org/wiki/Citgo_sign
- https://en.wikipedia.org/wiki/Great_Dome_(MIT)
- Engine facts: `src/main.js` (chunkAddDistance), `src/island.js` render distance comment, `src/skyDome.js`, `src/builds/kit.js` (window light budget), `src/builds/city.js`, `src/poi.js` (POI_MARGIN), `docs/pois/patronus-sf.md` (skyline compression precedent)
