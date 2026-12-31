# POI: harvard — Harvard Science Center, Plaza and Cabot Science Library, Cambridge MA

Status: research complete. Footprint MEASURED from OpenStreetMap (relation 64766, way 939127486). Storey heights, tower vs terrace split and interior layout are from descriptions, not drawings; no public floor plan was found.

## Sources

- OpenStreetMap relation 64766 "Harvard Science Center" (1 Oxford Street, 9 levels, flat roof, Sert, construction 1972, opened 1973) and way 939127486 "Science Center Plaza", geometry pulled via the Overpass API on 2026-12-28: https://www.openstreetmap.org/relation/64766 , https://www.openstreetmap.org/way/939127486
- Wikipedia, Harvard Science Center: https://en.wikipedia.org/wiki/Harvard_Science_Center (Sert, Jackson and Associates; Edwin Land's $12.5M gift in 1968; built 1970-72, opened 1973; nine storeys plus basement and observatory floor; rooftop observatory; five large lecture halls seating 132 to 500 plus 15 classrooms; Cabot Science Library; chilled water plant under the building and courtyard; plaza made by sinking Cambridge Street and Broadway into a tunnel 1966-68; Tanner Fountain; renaming to Zimmer Hall announced June 2026)
- Harvard Magazine, "Which Harvard architecture stands the test of time?": https://www.harvardmagazine.com/architecture-design/harvard-architecture-sert-bunting-floyd ("stepped back, like the bellows of a Polaroid camera", deferring to Littauer and Memorial Hall; Sert's buildings have "white vertical framing elements and dashes of red detailing" on grey masses; "a plaza and fountain soften its entrance")
- Harvard Magazine 2012, plaza redesign by Stoss Landscape Urbanism: https://www.harvardmagazine.com/2012/11/community-space-at-harvards-crossroads (central turf replaced with custom recycled-porcelain pavers; fixed custom benches of various shapes plus movable aluminium café chairs and tables; ginkgo, sumac and fern grove replacing bamboo planters against the Science Center wall; Tanner Fountain renovated and kept; built-in tent foundations for Commencement)
- Harvard Gazette 2017, Cabot Science Library reopening: https://news.harvard.edu/gazette/story/2017/04/harvards-cabot-science-library-charges-into-the-future (Mack Scogin and Merrill Elam; white and glass surfaces; ramp up to a large projection screen at the main entrance; diner-style booths, three chat booths, Discovery Bar, Clover café; seven group study rooms with monitors and writable walls; lower level media studios; views through to the central courtyard)
- Leers Weinzapfel Associates, Science Center transformations 1998-2025: https://www.lwa-architects.com/project/harvard-science-center-transformations-1998-2025/ (building fills its whole site; exposed-aggregate precast panels in a "syncopated" window rhythm; additions in insulated channel glass echoing that rhythm; rough exposed interior concrete; skylights at the central crossroads; library stair and light well reopened and glazed)
- Harvard Crimson, 15 June 1972, via search summary (page itself 403): https://www.thecrimson.com/article/1972/6/15/old-ideas-surface-in-a-new/ (largest building on campus and "largest pre-cast concrete structure ever built"; a semi-circular lecture section with four theatres of 150 to 500 seats under nine bent steel trusses radiating from the centre of the semicircle; office-wing terraces meant to hold plants)
- Wikipedia/Harvard Magazine for Tanner Fountain: Peter Walker with Joan Brigham, 1984, 159 boulders in a circle around a mist fountain (boulder count is widely published; the Wikipedia article states boulders and mist; verify count if it matters)
- Prior session notes: `src/builds/ch2-science-center.js` header.

## Measured footprint (OSM)

The building is a single block about **142 m (E-W) x 89 m (N-S)**, its long axis turned about 15 degrees off east-west (bearing 75/255), with a **~30 x 30 m open courtyard** cut into its east half. The south face, toward the plaza, runs about 55 m straight on its east half, then steps north in two jogs (23 m and 25 m) toward the west end, where the curved lecture-hall section sits. The north face (toward Kirkland St.) is a long run of short 12 m segments: the terraced side.

```
OSM footprint, 4 m per char, north up (# = building, space = courtyard, p = plaza)
  ...........................####.....
  .......................########.....
  ....................###########.....
  ................################....
  .............##################.....
  ..........######################....
  .....###################    #####...
  ...##################       #####...
  .####################       #####...
  .####################        ####...
  ..###################        #####..
  ######################       #####..
  ######################       #####..
  .#####################       #####..
  ..#####################  ##########.
  ..#################################.
  ..##################################
  ....############################....
  ........####################........
  .pp.............##..#...............
  .pppppp.............................
  .pppppppppp.........................
  pppppppppppppppppp..................
  pppppppppppppppppppppp..............
  ...ppppppppppppppppppppppp..........
  .......ppppppppppppppppppppppp......
  ..........ppppppppppppppppppp.......
  ..............ppppppppppppppp.......
  ..................ppppppppppp.......
```

The plaza polygon is **about 118 m x 52 m**, a long lozenge running WNW-ESE (bearing 105/285) along the south side of the building, sitting on the lid of the Cambridge Street tunnel, with Harvard Yard (Holworthy, Stoughton, Hollis, Canaday) beyond its south edge and Memorial Hall to the west.

Neighbours from the same OSM pull: Littauer Center (81 x 33 m, hipped roof) to the WEST (OSM way 29530404's centroid is 125 m due west, bearing 269; an earlier pass said north-east, which was wrong), Memorial Hall to the west, Canaday Hall and Holworthy Hall in the Yard to the south, the Cambridge Fire Department HQ at 491 Broadway nearby.

## Heights

| part | storeys | blocks (5 per storey) | note |
|---|---|---|---|
| tall slab (east, by Oxford St.) | 9 + observatory | 45 + domes to ~50 | OSM 9 levels; observatory floor and rooftop domes from Wikipedia |
| terraced bellows (middle) | steps 8, 6, 4 | 40, 30, 20 | "stepped back like bellows"; exact step count not published, 3 steps is the default |
| lecture-hall section (west) | 2 to 3 tall volumes | ~15 to the truss tops | semicircle under 9 radiating steel trusses |
| Cabot library | ground + lower level (+ one more per LWA, "three floors") | 5 + basement | |

## Signature features

1. The **stepped "Polaroid bellows" massing**: terraces stepping down from the tall slab, each terrace edge a horizontal concrete band.
2. **Exposed-aggregate precast panels** with **white vertical fins** between floor slabs and a "syncopated" (not regular) window rhythm.
3. **Dashes of red** (Sert's accent colour) on doors, railings or panel edges, and blue on some interior accents.
4. The **semicircular lecture section** with its fan of steel trusses on the roof.
5. The **rooftop observatory domes**.
6. The **glass-roofed arcade / passage** running through the building from the plaza to the north campus.
7. On the plaza: **Tanner Fountain** (a ring of boulders around a mist bed on a paved/grass base), **food trucks** along the edge, **sculptural fixed benches** plus **movable aluminium chairs**, a **ginkgo grove** against the building wall, and in winter a **skating rink**.

## Materials to Minecraft 1.21 blocks

| real | block(s) |
|---|---|
| exposed-aggregate precast panel (warm grey with pebble texture) | `light_gray_concrete_powder` is too soft-looking; use `andesite` for panel faces, `polished_andesite` for smooth bands |
| white vertical fins / framing | `white_concrete` (or `quartz_pillar` for a crisper fin) |
| floor-slab edge bands | `smooth_stone` and `smooth_stone_slab` on terrace lips |
| windows | `gray_stained_glass_pane` (it reads dark from outside, which matches photos) |
| channel glass additions | `white_stained_glass` |
| red accents | `red_concrete` on door frames and stair rails, `red_terracotta` for softer patches |
| lecture-hall trusses | `iron_bars` over `polished_blackstone` ribs, or `chain` for the thin members; dark grey steel reads best as `polished_deepslate_wall` |
| observatory domes | `smooth_quartz` dome over `iron_block` slit |
| plaza pavers (recycled porcelain, light grey) | `smooth_stone` with a `polished_andesite` grid every 4 |
| Tanner Fountain boulders | `tuff`, `stone`, `cobblestone` and `andesite` 1x1 to 2x2 boulders in a ring of ~R 15; mist via an engine particle if one exists, otherwise a shallow `water` bed at y 0 |
| ginkgo grove | birch trunks with `jungle_leaves` (ginkgo yellow-green) or `azalea_leaves` |
| benches | `smooth_quartz_slab` on `stone_brick_wall` legs, varied lengths; café chairs `iron_trapdoor` |
| food trucks | 3 x 6 x 3 boxes in `white_concrete`/`orange_concrete` with `iron_trapdoor` service windows |
| Yard brick (Holworthy etc.) | `bricks`, white trim `smooth_quartz`, slate roofs `deepslate_tile_stairs` |
| Memorial Hall | `bricks` with `red_nether_bricks` polychrome bands and `deepslate_tiles` roof, a tall tower; background only |
| interior concrete (painted white) | `white_concrete` walls; brick-tile floors (per the renovating architects, quoted in ch2 notes) as `polished_granite` |
| Cabot library | `white_concrete`, `glass`, `smooth_quartz`; booths `red_wool`, `blue_wool`, `yellow_wool` (coloured furnishings) |

## Recommended scale

**1 block = 1 m on plan, 5 blocks per storey.** The building is 142 x 89 and the plaza 118 x 52; with the Yard edge and Memorial Hall as a backdrop the whole site fits in about 200 x 190 blocks, which a standalone POI can afford. At 1:1 every passage, lecture-hall rake and library booth is the right size to walk. Storey height is about 4 m real, but 5 blocks gives a slab and 4 air, matching how ch1 and ch2 already work. The tall slab is then 45 blocks to the roof, which is the right weight against a 1:1 plaza.

Build it axis-aligned, not rotated 15 degrees (long axis along x): voxel diagonals look ragged and the real skew is small.

## Site plan (axis-aligned, north up, x east)

```
 z0   Kirkland St (north) ......................................................
      | (terraces step down from the tall slab in the EAST toward the WEST)          |
 z5   +----------+------------------------------------------+-------------------+
      | LECTURE  |  BELLOWS  terraces 8 / 6 / 4 storeys      |  TALL SLAB 9 st   |
      | SEMI-    |  classrooms, math dept, offices          |  labs, offices    |
      | CIRCLE   |                                           |  +----------+     |  Oxford St
      | halls A-E|====== GLASS ARCADE (passage N-S) ========|  | COURTYARD|     |  (east)
      | trusses  |  CABOT LIBRARY (ground + lower level)    |  | 30 x 30  |     |
      +----------+---------+                                 |  +----------+     |
 z89            step       +------ step ----+------- main south face (55 m) ------+
 z90  ================= SCIENCE CENTER PLAZA (118 x 52) ==============================
      |  ginkgo grove     TANNER FOUNTAIN (R~15)    benches   food trucks (south edge) |
 z142 ======================================================================= Yard fence
      Harvard Yard: Holworthy Hall, Canaday, elms, brick paths      Memorial Hall (west, behind)
```

## Block-by-block plan

Origin: building's SW corner = (0, 0, 0), x east 0..141, z south 0..88 measured from the north face, y up.

### South elevation (faces the plaza; this is the money shot)

```
y50                                                              () ()   <- observatory domes
y45                                                     +-------------------+
y40                                          +----------+  TALL SLAB 9 st    |
y30                               +----------+ terrace  |  |w|w|w|  |w|w|w|  |
y20  .-------.            +-------+ terrace  |          |  syncopated windows|
y15 / truss  \  +---------+ ter-  |          |          |                    |
y5 |  LECTURE |=|  ARCADE ENTRY (glass, 2 storeys tall)  |  CABOT entrance    |
y0 +----------+-+------------------------------------------------------------+
   x0       x28 x30                                    x86                 x141
```

- Panel grid: each storey is 5 tall. Panel faces `andesite`, a `white_concrete` fin every 3 blocks, but alternate the window widths 2 / 1 / 2 / 2 / 1 (the "syncopated" rhythm) so no two adjacent bays match.
- Terrace lips: `smooth_stone_slab` on the edge of each step, `oak_leaves`/`azalea` planters every 4 blocks (the Crimson's "terraces meant to hold plants").
- Arcade entry: a 6-wide, 10-tall opening at the plaza with `glass` roof over the passage, running north through the building to the north face.
- Red: door frames at the arcade and Cabot entrance in `red_concrete`, plus the stair railing up to the lecture section.

### Lecture section (x 0..28)

- Semicircle on plan, radius 26 centred on the north-west corner region, 15 tall.
- Nine trusses on the roof radiating from the centre, each a 1-wide rib of `polished_deepslate` rising 3 blocks above the roof and falling to the rim.
- Inside: four or five raked halls (Hall C the biggest, 500 seats). Rake: `oak_stairs` rows, each row 1 up and 2 deep, desks `spruce_slab`, front wall a 12 x 6 `black_concrete` chalkboard with a `white_concrete` projection screen above.

### Cabot Science Library (ground floor, middle-east, plus lower level)

- Entrance from the arcade through a `glass_pane` wall.
- A ramp (`smooth_quartz_slab` rising 1 in 4) up to a 10 x 5 projection screen (`white_concrete` framed in `black_concrete`).
- Diner booths along the courtyard glass: `red_wool` and `blue_wool` benches facing each other over `smooth_quartz_slab` tables.
- Seven glass-walled group rooms on the lower level, each 5 x 6 with a writable wall (`white_concrete`) and a monitor (`black_concrete` 3 x 2).
- Café counter (`white_concrete`, `barrel`s) at the arcade side.
- Views through `glass` to the courtyard (30 x 30, grass and the ginkgo theme repeated).

### Plaza (z 90..142)

- Paving: `smooth_stone` field, `polished_andesite` grid lines every 4.
- Tanner Fountain: centred at (60, 115); ring of ~40 boulders, each 1-2 blocks, radius 13-15, on `smooth_stone`; centre a shallow bed of `water` one deep in a `mud_bricks` dish if no mist effect exists.
- Ginkgo grove: 8 trees along the building wall between x 30 and x 80, birch trunk 5 tall, `jungle_leaves` crowns.
- Benches: 10 sculpted fixed benches in varied lengths 3-7, `smooth_quartz_slab` on `stone_brick_wall` legs; 12 movable-chair sets.
- Food trucks: 3 trucks parked along the south edge near the Yard gate.
- Yard edge at z 142: `iron_bars` fence on `bricks` piers with a gate opposite the arcade; behind it a strip of grass with two elms (dark oak big trees) and the corner of Holworthy Hall (`bricks`, 4 storeys, `deepslate_tile_stairs` roof).

## Names and signs

The building was renamed **Zimmer Hall** in June 2026 per Wikipedia. Evan knew it as the Science Center. Default: sign it "Science Center" on the plaza and leave the new name off; see questions.

## Evan's role here

He studied Applied Mathematics with Computer Science as the area of application at Harvard and graduated in December 2024 (minor in Spanish). The Science Center houses the maths department and the big intro lecture halls, which is presumably why it was chosen, but nothing in the corpus says what he did in this building specifically. His Perplexity student-tier and campus ambassador work happened while he was a student.

## Verified (real GPU, 2026-12-28)

Shots: `shots/harvard-*.png`, taken with ANGLE Metal by `test/99-poi-verify-shots.spec.js` (four high corners, arrival at the Yard gate, Oxford St., arcade, Cabot, lecture-hall interior, trusses from above).

Matches the research:
- Stepped "bellows" profile: tall slab of 9 storeys by Oxford St., the courtyard ring's north bar at 8, then terraces at 6 and 4 stepping west, with planters on the lips.
- Semicircular lecture section at the west end with nine steel trusses radiating from the centre of the semicircle; one raked hall inside.
- Sert facade vocabulary: aggregate panels, white fins, syncopated 2/1/2/2/1 window bays, red door frames.
- Glass-roofed arcade through the building, rooftop observatory domes, open courtyard with ginkgos.
- Plaza: paved grid, Tanner Fountain's boulder ring, ginkgo grove against the wall, benches and food trucks, the Yard fence and Holworthy beyond, Memorial Hall to the west.
- Cabot Science Library under the south bar: ramp up to the projection screen, red and blue diner booths on the courtyard glass, seven glass study rooms.

Fixed in this pass:
- The lecture stage and front rows were black (ceiling lamps 14 up). Stage lights now hang low on rods.

Intentional simplifications: axis-aligned instead of the real 15 degree skew; one lecture hall instead of four or five; signed "Science Center", not Zimmer Hall.

## Neighbours and skyline (rebuild pass, 2026-12-30)

Correction: Memorial Hall is EAST of the Science Center, not west. The earlier
notes and build put it west of the plaza.

Sources:
- OpenStreetMap via the Overpass API, 2026-12-30: way 29530473 Memorial Hall (height 24 m, roof:shape many), way 29791196 Holworthy Hall (4 levels, hipped roof), way 29795309 Stoughton Hall (4 levels, gabled), way 29630925 Hollis Hall (4 levels, hipped), ways 1188763599/600/601 Canaday Hall, way 29530404 Littauer Center (hipped), Oxford, Kirkland and Quincy Street centre lines. https://www.openstreetmap.org/way/29530473 , https://www.openstreetmap.org/way/29791196
- Wikipedia, Memorial Hall (Harvard University): https://en.wikipedia.org/wiki/Memorial_Hall_(Harvard_University) (Ware and Van Brunt, built 1870 to 1877, High Victorian Gothic; red-orange brick; steep slate roof in pale blue, light brown and red-orange stripes; three parts, Annenberg Hall, the Memorial Transept and Sanders Theatre; 305 x 113 ft; tower 190 ft (195 ft in a 2012 source); four-faced clock added 1897; tower top lost to fire 1956 and rebuilt 1996; 22 stained-glass windows by La Farge, Tiffany and others)
- Wikipedia, Holworthy Hall: https://en.wikipedia.org/wiki/Holworthy_Hall (opened 1812, first-year dormitory). No text source found for its materials; brick walls and slate roof are from photographs, not a citation.

Measured from OSM, metres from the Science Center's centroid (east +, north +):

| building | east | north | notes |
|---|---|---|---|
| Memorial Hall | 88 to 184 | -79 to -15 | long axis east-west; polygonal Sanders end at the east, Annenberg's gable at the west |
| Holworthy Hall | -64 to -19 | -113 to -92 | 45 x 21 m, north edge of the Yard |
| Oxford St. | 10 to 84 | -15 northward | runs north from Kirkland St. |
| Kirkland St. | 84 eastward | -15 to 22 | passes north of Memorial Hall |

In the build (engine x = 189 - east, z = 50 - north, after the 106 block
shift that makes room for it):
- Memorial Hall: Annenberg nave x 66..101 (eaves 14, ridge 26), Memorial
  Transept x 49..65 z 70..124 with the tower over the crossing (stone bands,
  belfry openings, four clock faces, striped spire with corner pinnacles,
  gold finial, top about y 55 to 58 = 190 ft), Sanders Theatre as a half
  octagon of radius 21 at the east end with a stepped conical roof and a
  ventilator lantern. Lancet windows in five stained-glass colours between
  buttresses. Roof striped in the sourced three colours. Interior empty but
  closed; some windows lit from inside at night, lamps over every door.
- Holworthy Hall: 45 x 21, four storeys, hipped slate roof, two chimneys,
  three Yard-side entries with lamps, scattered lit windows. Moved 10 m
  south of its OSM position so the Yard fence line stays where it was.
- Built 2026-12-31 from docs/pois/harvard-additions.md (src/builds/poi/harvard-yard.js):
  Canaday AB, CD and EFG, Stoughton and Phillips Brooks House at 1:1; Memorial
  Church with its spire to y 61, University Hall, the John Harvard statue facing
  west, Johnston Gate, Widener's steps and colonnade, the T headhouse, an
  unsigned kiosk and red brick at the Square corner (ring 2, compressed 0.5
  beyond 140 m); Yard elms and path lamps; the Science Center roof (y 45) as a
  lookout with a lift. The plot is now 331 x 326 with a ceiling of 96; it grew
  south and west only, so nothing built before moved.
- Not built yet: Hollis, Littauer, Thayer, Harvard Hall, Massachusetts Hall,
  Sever, Weld, and the Boston skyline (waiting on the vista system).
- Correction: the blue-capped river-house tower is LOWELL House, not Eliot
  (Eliot's cupola is turquoise or green, Dunster's gold and crimson); see
  harvard-additions.md.
