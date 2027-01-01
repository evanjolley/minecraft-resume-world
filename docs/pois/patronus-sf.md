# POI: patronus-sf — Patronus AI, One Post Street, San Francisco

Status: exterior research complete (OSM footprint and height, Wikipedia, owner listings). Lobby after the recent renovation is described only in marketing language; the Patronus office interior is not public. Defaults below, questions filed.

**Rule for every builder and writer: this POI never shows, states or implies which floor the office is on.** No floor numbers on elevator panels, directories, signs, windows lit at a countable height, or in any text. The office is reached by an elevator that has no numbers.

## Sources

- OpenStreetMap way 32946671 "McKesson Plaza", One Post, 1 Post Street: **building:levels 38, height 161 m**, geometry via Overpass 2026-12-28: https://www.openstreetmap.org/way/32946671
- Wikipedia, McKesson Plaza: https://en.wikipedia.org/wiki/McKesson_Plaza (Welton Becket & Associates, completed 1969; 38 storeys, 161 m / 528 ft to roof; 389,654 sq ft; natural stone cladding in repetitive geometric patterns; triangular "flatiron" lot where the Crocker flatiron building stood; SWA Group landscape: an **octagonal two-tier opening** down to Montgomery Street BART, lined with trees, shops and granite steps people sit on; owner Brookfield Properties; McKesson HQ until April 2019)
- CBRE listing, 1 Post Street: https://www.cbre.com/properties/properties-for-lease/retail/details/US-SMPL-41921/1-post-street-san-francisco-ca-94104 (Brookfield bought it in 2017; "transformative renovation"; ~424,000 sq ft; direct access to Montgomery BART/Muni)
- Brookfield property page (now redirects to VTS marketplace, empty to fetchers), via search summary: "dramatic new lobby and outdoor plaza transformation", new tenant fitness centre, on-site retail: https://brookfieldproperties.com/en/our-properties/one-post-street-409
- Prior session notes: `src/builds/ch5-san-francisco.js` header ("dark granite strokes rising out of the ground and into the sky", dark windows with lintels set slightly back so the tower reads as all vertical lines; sources Wikipedia, SFYIMBY, buildingsdb.com).
- Corpus research: Patronus AI public description (patronus.ai): simulation research and infrastructure, Digital World Models, products Lynx, GLIDER, Percival; $50M Series B announced 25 June 2026.

## Measured footprint and height

| item | value | source |
|---|---|---|
| tower plan | a near-square **~34 x 34 m** with chamfered corners (~5 m), turned about 9 degrees off the street grid; area **1,130 m²** | OSM |
| height | **161 m** to roof (529 ft) | OSM, Wikipedia |
| storeys | 38 above ground | OSM, Wikipedia |
| floor-to-floor | 161 / 38 ≈ **4.2 m** (includes a taller lobby and mechanical top) | derived |
| gross area | 389,654 sq ft (Wikipedia) or ~424,000 sq ft (CBRE) | both |
| lot | triangular flatiron at Market / Post / Montgomery; the tower sits on part of it with the plaza on the rest | Wikipedia |

```
OSM tower outline, 2 m per char, north up
   ....................
   .........#######....
   ..###############...
   .#################..
   ##################..
   ##################..
   ##################..
   .#################..
   .##################.
   .##################.
   ..#################.
   ..###########.......
   ....###.............
```

## Signature features

1. **Dark granite vertical piers** running unbroken from the plaza to the roof, with the windows and spandrels set back between them. From the street the tower is a bundle of dark vertical lines.
2. **Chamfered corners** on a squarish shaft.
3. **The plaza on Market Street** with the **octagonal, two-tier opening down to BART**, ringed by trees and granite seating steps.
4. **The flatiron lot**: Market Street meets Post and Montgomery at an acute angle.
5. Context that says "SF Financial District": Market Street with streetcar tracks and the historic F-line cars, One Montgomery Tower (152 m, 38 levels per OSM) across Montgomery, Crocker Galleria's glass barrel vault behind, Lotta's Fountain a block west at Market/Kearny/Geary, the Palace Hotel on New Montgomery.

## Materials to Minecraft 1.21 blocks

| real | block(s) |
|---|---|
| dark granite piers | `polished_blackstone` (main), `polished_deepslate` for a slightly lighter alternate face; `blackstone` rough at the base |
| set-back windows | `gray_stained_glass_pane` (dark from outside), spandrels `polished_blackstone_slab` |
| lobby (renovated, warm modern) | `smooth_quartz` floor, `stripped_oak_log`/`oak_planks` wall slats, `polished_blackstone` reception desk, `glass` storefront, `moss_block` planter or a feature tree inside |
| plaza paving | `smooth_stone` with `polished_granite` bands (warm grey granite) |
| granite seating steps | `polished_granite_stairs` / `polished_andesite_stairs` |
| octagonal BART opening | two tiers, rims `polished_andesite_slab`, `iron_bars` railing, escalator walls `smooth_stone`, bottom `polished_deepslate` floor and a BART sign (blue disc, `blue_concrete`) |
| street trees | London plane: `oak` with `birch` trunks, or jungle-leaf crowns trimmed small |
| Market Street | `gray_concrete` roadway, streetcar rails as `polished_blackstone_slab` lines, red-brick crosswalk bands `bricks`, wide `smooth_stone` sidewalk with `polished_granite` kerb |
| F-line streetcar | 3 x 14 x 4 car in `green_concrete`/`lime_concrete` or `orange_concrete` with `glass_pane` windows, a `chain` pole to an `iron_bars` overhead wire |
| One Montgomery Tower | `white_concrete` + `light_gray_concrete` mid-century grid, ~60 blocks if at the tower's scale |
| office interior | see below |

## Recommended scale

The world's build ceiling is 64 blocks above ground (ground y 136, ceiling y 200, per docs/builds/README.md). A 161 m tower at 1:1 is 2.5 times that.

Recommended: **plan 1:1, tower height compressed to 60 blocks**, and the **office as a separate interior space reached by elevator**.

- Plaza, lobby, street, BART opening: 1 block = 1 m, fully walkable.
- Tower shaft: 34 x 34 at 1:1 on plan, 60 blocks tall, with the facade drawn as **38 thin horizontal spandrel lines at ~1.5-block spacing** (alternate 1 and 2 blocks) so the storey count is right even though the height is not. The verticals do the recognising, not the storey height, so the compression barely shows.
- Office: a separate room at true scale (ceiling 3 blocks clear) placed off-map or underground, entered from a lobby elevator with no floor buttons and no number display. This keeps the "never the floor" rule structurally, not by discipline.

If the engine's ceiling is raised for standalone POIs, a 1:1 tower is 161 blocks; still use the separate-room office.

## Site plan (north up; Market St runs NE-SW, approximated as a diagonal)

```
                     POST ST (to the west, one-way)
       +--------------------------------------------+
       |  Crocker Galleria (glass vault, behind)    |
       |                                            |
 MONT- |   +-------------+                          |
 GOMERY|   |  ONE POST   |  lobby entrance on       |
 ST    |   |  TOWER 34x34|  the plaza side          |
 (east)|   |  chamfered  |                          |
       |   +-------------+    trees  trees          |
       |      PLAZA    __________                   |
       |   trees      /  BART    \   granite steps  |
       |             |  octagon   |  (two tiers)    |
       |              \__________/                  |
       |  ---------------------------------------- |  <- acute flatiron tip
        \     MARKET STREET  (F-line tracks)       /
         \_______________________________________/
                 One Montgomery Tower across Montgomery
```

## Block-by-block

### Tower shaft (y 0..60)

- Plan 34 x 34, corners chamfered 5 (stairs-step diagonal of 5 blocks).
- Piers: on each face, 1-wide `polished_blackstone` piers every 3 blocks (so 11 piers a face), standing proud 1 block from the glass plane. Piers run unbroken y 0 to 60.
- Between piers: `gray_stained_glass_pane` set back 1; spandrel lines `polished_blackstone_slab` at the storey rhythm (38 lines between y 4 and y 58).
- Chamfered corners: solid `polished_blackstone`, no glass, which is what makes the corners read as dark strokes.
- Base (y 0..6): lobby glazing taller, 6 blocks of `glass` between piers, pier bases `blackstone` with a `polished_blackstone_slab` plinth.
- Crown (y 58..60): piers run past the last spandrel to a flat roof; a `polished_blackstone` parapet. No lit windows in a countable band anywhere: if windows are lit at night, light them randomly across the whole shaft.

### Lobby (y 0..6, inside the shaft)

- Double-height, 30 x 20 inside the core walls.
- Floor `smooth_quartz` with a `polished_granite` border.
- Reception desk 6 x 2 in `polished_blackstone` with a `stripped_oak_log` top. Sign: "One Post" only (the building's own name). The Patronus name appears only in the office.
- Elevator bank: 4 cars on the core wall, doors `iron_door`, call buttons `stone_button`. **No floor numbers, no floor directory.** Car interior: `polished_blackstone` walls, `sea_lantern` ceiling, one button.
- Warm slat wall (`stripped_oak_log` vertical every other block) behind the desk; a big planter (`moss_block`, `azalea`) in the middle.
- Turnstiles: `iron_bars` posts with `glass_pane` paddles.

### Plaza (y 0, with the BART cut to y -8)

- Octagon: radius 8 at the top tier, 5 at the lower tier; tier 1 drops 4, tier 2 drops a further 4; granite steps around tier 1 double as seats.
- Trees on a ring around the octagon, 6 of them.
- Shops: two low glass storefronts along the plaza edge (`glass` with `polished_blackstone` frames).

### The office (separate interior, default)

What is known: Patronus AI, San Francisco; frontier-AI startup doing simulation and evaluation; recently raised a Series B. What it looks like inside is not public.

Default modern SF startup floor, about 30 x 24, ceiling 3 clear:
- Open plan: two rows of `birch_planks` bench desks, monitors `black_concrete` 2 x 1, chairs `gray_wool` on `iron_bars`.
- Polished concrete floor `smooth_stone`, exposed ceiling `gray_concrete` with `sea_lantern` strip lights.
- Glass meeting rooms (`glass_pane` walls) along one side; one with a whiteboard wall (`white_concrete`).
- Kitchen with a cold-brew tap (Evan drinks cold brew; this is from the corpus and harmless): a `cauldron` and `barrel`s on a `smooth_quartz` counter.
- Reception with the name "Patronus AI" on a sign. No logo art: the company's logo and colours are not confirmed.
- Windows on one side showing a city view (a painted skyline or a few distant towers), deliberately without a height reference that would hint at a floor.
- What the company does can appear as objects: a whiteboard with an abstract eval chart, screens showing simulated "worlds". Nothing about roadmap or unannounced work.

## Evan's role here

Founding Marketer at Patronus AI since September 2026. Marketing did not exist there before him, so he is building the function from scratch, and he completely redid the company's visual identity. He lives in San Francisco now, after two years in New York, and wants an SF equivalent of the Citi Bike riding he did in New York and is looking forward to hiking. Patronus's roadmap is confidential.

## Verified (real GPU, 2026-12-28)

Shots: `shots/sf-*.png`, taken with ANGLE Metal by `test/99-poi-verify-shots.spec.js` (four corners, spawn, plaza, lobby, the north face). No shot is taken inside the office.

Matches the research:
- Tower 34 x 34 on plan with solid granite chamfered corners, a granite pier every third cell running plaza to parapet, glass set back behind them and backed black, so the shaft reads as dark vertical strokes.
- Plaza with the two-tier octagonal BART cut, trees and granite steps; Market Street with the F-line car; flatiron lot at Market, Post and Montgomery; neighbouring towers.
- Lobby: quartz floor with granite border, oak slats behind a blackstone desk, feature tree, four elevator cars with no numbers, no directory and one button.

Fixed in this pass:
- Storey lines: the old spacing put the first line next to the lobby band and the last next to the crown, so they fused and 35 showed. Now 38 lines each stand alone with glass above and below.

Never shown: which floor the office is on. The office is a sealed room reached by a link from a numberless car; lit windows are scattered at random across the whole shaft. No floor numbers anywhere.

Intentional simplifications: height compressed (161 m drawn in 88 blocks), which puts the crown at cloud level.

## Neighbours and skyline (2026-12-30)

Built in `src/builds/poi/sf-city.js` as closed volumes (`src/builds/city.js`): every one has four sides, a roof, a dark solid core behind the glass and lit windows scattered on a hash. The plot is padded 20 east and 48 north (`PAD` in `patronus-sf.js`, row size 170 x 168) so the blocks across Montgomery and Post and the skyline to the north have room. Plan 1:1, heights at One Post's compression (V = 0.55 a metre). Spec `test/185-city-volumes.spec.js` checks every one is closed and lit.

Positions come from an OpenStreetMap Overpass query (2026-12-30) around way 32946671, read as metres east/north of One Post's centre.

| building | where from One Post | facts used | source |
|---|---|---|---|
| 1 Montgomery, the former First National / Crocker banking hall | north across Post, at Montgomery | Willis Polk 1908, built 12 floors, upper floors removed 1982; roof became a public terrace; Italian Renaissance Revival, paired Tuscan columns; OSM way 132125162 height 15 m | https://noehill.com/SF/LANDMARKS/sf297.asp , https://en.wikipedia.org/wiki/One_Montgomery_Tower |
| Crocker Galleria, 50 Post | north across Post, west of the banking hall | SOM 1982, three levels under a glazed barrel vault modelled on Milan's Galleria; OSM way 132125164, 15 m | https://en.wikipedia.org/wiki/Crocker_Galleria |
| One Montgomery Tower, 120 Kearny | north-west, at Kearny | 38 floors, 152 m, 1982; red granite on the columns, square windows in aluminium frames, small squares where four windows meet; first two floors black granite and steel; OSM way 148716020 | https://en.wikipedia.org/wiki/One_Montgomery_Tower |
| 44 Montgomery | east across Montgomery, the corner with Market | 43 floors, 172 m, 1967, aluminium clad; OSM way 32963370 | https://en.wikipedia.org/wiki/44_Montgomery , https://ohp.parks.ca.gov/pages/1067/files/CA_San%20Francisco_Hobart%20Building_DRAFT.pdf |
| Hobart Building, 582 Market | east of 44 Montgomery on Market | Willis Polk 1914, 21 floors, 86 m (OSM), terra-cotta clad, a lozenge-shaped tower rising from the centre | https://en.wikipedia.org/wiki/Hobart_Building |
| bank building west of One Post | same lot, west | OSM way 32946665 "First National Bank of Northern California", 43 m. Facade not researched: default stone grid | OSM |
| 650 Market | same lot, south-west along Market | OSM way 32946667, 22 m. Facade default | OSM |
| Palace Hotel, 2 New Montgomery | across Market, south-east | Trowbridge & Livingston, opened 1909, 9 floors, 37 m; Garden Court under a glass ceiling (drawn as a glass roof lit from below). Facade colour not found in a source: pale stone default | https://en.wikipedia.org/wiki/Palace_Hotel,_San_Francisco , https://pcad.lib.washington.edu/building/992 |
| 33 New Montgomery | across Market, east of the Palace | OSM way 79377223, 20 floors, 80 m | OSM |
| Salesforce Tower | east, across Market, about 510 m | 326 m, 61 floors, tallest in the city; nine-floor LED crown "Day for Night" by Jim Campbell (lit at night here). Tapering rounded-square shape drawn from photos, not a cited source | https://en.wikipedia.org/wiki/Salesforce_Tower , https://www.ledsmagazine.com/articles/2018/06/salesforce-tower-skyscraper-crowned-with-six-floor-led-art-project-in-san-francisco.html |
| Transamerica Pyramid | north, about 710 m | 260 m, white quartz-aggregate precast panels, aluminium-clad spire (top 65 m), two wings (lift shaft east, stair west) | https://en.wikipedia.org/wiki/Transamerica_Pyramid |
| 555 California | north-north-west, about 370 m | 237 m, polished red carnelian granite, faceted bronze-tinted bay windows, a sawtooth wall | https://www.som.com/projects/555-california-street/ |

Compression and placement: the ceiling is ground + 96, so the three skyline towers stop at 95 and keep their order (Salesforce, Transamerica, 555 California); their distance is compressed to the plot edge in the right compass direction. Not built: 101 California, 345 California, 181 Fremont, Millennium Tower, Hunter-Dulin (north across Sutter; no room after the pad), the de Young / Chronicle building (west across Kearny, off the plot). Sutter St is drawn north of the banking hall and Galleria.

Unsourced defaults, filed as questions: the Palace's facade colour, the facades of the bank building west of One Post and of 650 Market.

## Room pass

The lobby has pendant lanterns on chains, seating, runners and planters. The office has desk pods, furnished glass meeting rooms, a kitchen and a lounge, and it stays reached only by the numberless car. The mechanical penthouse is solid. The Crocker Galleria vault is an arcade with shop fronts, cafe tables and lamp posts, reached by a lit lift pad on the Post St sidewalk under its arch (`galleria-up` and `galleria-down` in sf-city.js).
