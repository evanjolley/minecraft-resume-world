# POI: nologo-ny — No Logo, New York (the Cable Building, 611 Broadway) and Shenzhen

Status: exterior research complete and solid (LPC designation report + OSM footprint + NYC height). Which floor(s) No Logo occupied and what the office looked like inside could not be found publicly; defaults below, questions filed. Nothing usable was found for the Shenzhen office.

## Sources

- NYC Landmarks Preservation Commission, **NoHo Historic District Designation Report**, LP-2039, 29 June 1999, Cable Building entry pp. 95-97: https://s-media.nyc.gov/agencies/lpc/lp/2039.pdf . Key text: "Stories: 8 with attic story. Structure/material: Steel and iron frame with brick, stone, and terra-cotta facing. Broadway: Five bays; chamfered corner; three vertical stages... Stage 1: Limestone base with two-story arcade featuring show windows with decorative iron spandrels and elaborate keystones... elaborate entry portico to upper floors featuring statuary, ovolo, geometrical bronze grille, bracketed hood, and carved lettering 'Cable Building'... base crowned by wide fret molding. Stage 2: Four stories; grouped fenestration beneath multi-story arcades and flanking brick piers with decorative caps supporting elaborate terra-cotta entablature; panelled and molded spandrels. Stage 3: two stories; windows beneath two-story arches with terra-cotta architraves and keystones; attic story with square fenestration, cartouches, and dentils; prominent copper cornice with lions' faces, egg and dart moldings, and surmounting acanthus. West Houston Street: Similar to Broadway; seven bays; angled corners; wrought-iron fire escape; box awnings. Mercer Street: Similar to Broadway; five bays; angled corner with recessed commercial entry way; non-historic marquee; loading docks at north bays... North wall: Brick with lot-line windows." Upper floors were "offices arranged around a large internal court with two rectangular light wells."
- OpenStreetMap way 247848710 "The Cable Building" (NYC DoITT BIN 1008240, **height 41.3 m**), geometry via Overpass 2026-12-28: https://www.openstreetmap.org/way/247848710
- Daytonian in Manhattan, "McKim, Mead & White's 1893 Cable Building": https://daytoninmanhattan.blogspot.com/2017/12/mckim-mead-whites-1893-cable-building.html (frontages **Broadway 127.6 ft, Houston 200 ft, Mercer 128.8 ft**; two-storey limestone base, **beige brick** above with terra cotta; arches at each of three levels; chamfered Broadway/Houston corner; Broadway portico with a **round opening holding a clock** flanked by two 11 ft bas-relief women by J. Massey Rhind; a 3,000 sq ft interior light court spanned by glass-enclosed galleries on each floor)
- Wikipedia, Cable Building: https://en.wikipedia.org/wiki/Cable_Building_(New_York_City) (Stanford White, 1892-94; NYC landmark 1999; basement dug ~46 ft for four 32 ft cable wheels; Keith Haring's studio 1982-85; Angelika Film Center in the basement since 1989; Crate & Barrel on the ground and second floors from 2002, 40,217 sq ft; offices on the other floors)
- newyorkitecture.com, Cable Building: https://www.newyorkitecture.com/cable-building/ ("light orange brick and terra cotta above a limestone base"; both Houston corners chamfered; reads as eight storeys, the ninth is an attic shown by small square windows under the cornice; McKim, Mead & White's first all-steel-frame building)
- Public No Logo description (corpus research of nologo.com, 2026-09-17): offices in New York, Shenzhen and Los Angeles. The live site returned 404 on 2026-12-28.
- Prior session notes: `src/builds/ch4-new-york.js` header.

Note on colour: sources disagree between "beige brick" and "light orange brick". Photos of the building commonly read as a warm buff-orange. Use a buff-orange.

## Measured footprint and height

| item | value | source |
|---|---|---|
| Broadway frontage (east) | 127.6 ft = **38.9 m**, 5 bays, chamfered SE corner | Daytonian, LPC |
| Houston St. frontage (south) | 200 ft = **61.0 m**, 7 bays, angled corners | Daytonian, LPC, OSM edge 59.4 m |
| Mercer St. frontage (west) | 128.8 ft = **39.3 m**, 5 bays, angled SW corner with recessed entry and marquee | Daytonian, LPC |
| footprint area | 2,257 m² | OSM |
| height | **41.3 m** to roof | OSM / NYC DoITT |
| storeys | 8 + attic; stages 2 / 4 / 2 + attic | LPC |
| internal court | ~3,000 sq ft (~280 m²), two light wells, glass galleries across | Daytonian, LPC |
| basement | ~46 ft deep (cable wheels); now the Angelika | Wikipedia |

The plot is nearly a full block-end: Broadway on the east, Houston on the south, Mercer on the west, a lot-line brick wall on the north.

## Signature features

1. **Three stages** of arches: a two-storey limestone arcade, four storeys of brick piers with grouped windows under tall arches, two storeys under arches again, then an attic of small square windows.
2. **The copper cornice**, deep and green, with lions' faces.
3. **The chamfered corners** (all of them on Houston).
4. **The Broadway portico**: columns, a bracketed hood, carved "CABLE BUILDING", and above it the round clock opening flanked by two tall relief figures.
5. **The Angelika marquee** at the Mercer/Houston corner.
6. Context: Houston St. wide and busy, the Broadway-Lafayette subway entrance, cast-iron SoHo/NoHo loft fronts on neighbours (e.g. 620 Broadway, "the Little Cary Building", cast iron, 26.7 m), Citi Bike docks on the sidewalk, yellow cabs.

## Materials to Minecraft 1.21 blocks

| real | block(s) |
|---|---|
| limestone base, arcade piers | `calcite` (cool off-white; sandstone is too yellow), `smooth_stone_slab` for mouldings |
| buff-orange brick | `smooth_red_sandstone` reads too red; best match is `cut_sandstone` + `terracotta` (plain terracotta is a warm orange-tan) in a 3:1 mix; or `orange_terracotta` lightly mixed into `terracotta` for brick texture |
| terra-cotta ornament, entablatures, keystones | `chiseled_sandstone` (keystones), `sandstone_stairs`/`sandstone_wall` (mouldings) |
| copper cornice | `oxidized_cut_copper` (2 deep) with `oxidized_cut_copper_stairs` overhang, `weathered_cut_copper` for the lions-face course |
| windows | `glass_pane`, sash and mullions `black_stained_glass_pane` or `dark_oak_fence` |
| iron spandrels in the arcade | `iron_bars` panels, `polished_blackstone` behind |
| bronze grille at the portico | `iron_bars` over `copper_grate` (1.21 block) — copper grate is ideal here |
| portico columns | `quartz_pillar` |
| clock | `clock` item frame not available; a 3x3 round of `polished_andesite` with a `black_concrete` hand pattern |
| fire escape (Houston, Mercer) | `iron_trapdoor` platforms + `ladder` / `chain` |
| Angelika marquee | `black_concrete` box with `sea_lantern` edge and white sign text |
| sidewalk | `smooth_stone`, kerb `polished_andesite`, granite-edge corners `polished_diorite` |
| asphalt | `gray_concrete` (Houston), lane paint `white_concrete`/`yellow_concrete` |
| Citi Bike dock | 1 x 8 strip of `light_blue_concrete` with `iron_bars` posts (bikes as `blue` banners? keep to blocks) |
| subway entrance | `dark_oak_fence` railings painted as `green` via `green_concrete` posts, two `glowstone` globes in `lime_stained_glass` |
| neighbour cast-iron fronts | `white_concrete` and `light_gray_concrete` columns, `iron_bars` ornament |

## Recommended scale

**1 block = 1 m.** The building is 39 x 61 x 41: small enough to build whole and walk every floor. 41 blocks fits the world's 64-block air budget (ground 136 to ceiling 200). This is the one POI where true scale costs nothing.

Vertical breakdown (sums to 41, matching the measured 41.3 m):

| stage | storeys | y range | blocks per storey |
|---|---|---|---|
| base arcade | 1-2 | 0..9 | 10 total (5 + 5) |
| fret moulding | — | 10 | 1 |
| stage 2 | 3-6 | 11..26 | 4 each |
| entablature | — | 27 | 1 |
| stage 3 | 7-8 | 28..35 | 4 each |
| attic | 9 | 36..38 | 3 |
| copper cornice | — | 39..41 | 3, overhang 2 |

## Site plan (north up)

```
            (neighbour 623 Broadway, cast-iron, 5 storeys) <- north lot line, brick wall
   x0 ............................................................... x61
 z0 +---------------------------------------------------------------+
    | MERCER ST                                                      | BROADWAY
    | (west, 1 lane)  +-------------------------------------------+  | (east, wide,
    |                 |            CABLE BUILDING                 |  |  one-way south)
    |  5 bays         |      +----------- court -----------+      |  | 5 bays
    |  loading docks  |      |  2 light wells, glass        |      |  | PORTICO at
    |  (north bays)   |      |  galleries spanning (14x20)  |      |  | centre bay
    |                 |      +------------------------------+      |  |
    |  ANGELIKA  ->  /  angled                         chamfer  \  |
    |  marquee   corner                                 corner   ` |
    +-----------------\-----------7 bays------------------------/---+
                         W. HOUSTON STREET (south, 6 lanes, median)
       Citi Bike dock on the Houston sidewalk     subway: Broadway-Lafayette (B D F M)
```

Coordinates: building x 0..60 (Houston frontage, along x), z 0..38 (Broadway/Mercer frontages, along z). Streets are outside that box: Houston z 39..60 (sidewalk 5, roadway 16), Broadway x 61..80, Mercer x -10..-1.

## Block-by-block

### Broadway (east) elevation, 39 wide, 5 bays

Bay width 39 / 5 ≈ 7.8; use piers 2 wide and openings 6 wide: pattern `PP oooooo PP oooooo PP oooooo PP oooooo PP oooooo PP` = 2+(6+2)*5 = 42, so trim the corner piers to 1 at the chamfer end. Centre bay (bay 3) is the **portico**.

```
y39-41  ~~~~~~~~~~~~~~~ oxidized copper cornice, 2 overhang ~~~~~~~~~~~~~~~
y36-38  [] [] [] [] [] [] [] [] [] [] [] [] [] [] [] [] []   attic squares (2x2), dentils below
y28-35  ( arch )  ( arch )  ( arch )  ( arch )  ( arch )     two-storey arches, keystones
y27     =========== terra-cotta entablature ================
y11-26  |P| ||||| |P| ||||| |P| ||||| |P| ||||| |P| ||||| |P|  four storeys, brick piers
                                                              2-3 grouped windows per bay
y10     =========== fret moulding ===========================
y0-9    (  arch  )(  arch  )( PORTICO )(  arch  )(  arch  )   limestone two-storey arcade
                              clock oculus at y 7..9
```

- Arcade (y 0..9): `calcite` piers 2 wide; between them a round-headed opening 6 wide, 9 tall, arch formed by stepping `calcite` stairs in from y 7. Shop glass `glass_pane` floor to y 4, then an `iron_bars` spandrel row at y 5, then second-floor glass y 6..8. Keystone `chiseled_sandstone` at the crown.
- Portico (centre bay, y 0..9): two `quartz_pillar` columns either side of the door (`dark_oak_door` pair), a bracketed hood at y 4 (`smooth_quartz_slab` on `quartz_stairs` brackets), carved "CABLE BUILDING" on a `calcite` band at y 5 (use a sign or block letters; mind mirroring), `copper_grate` above the door, a round clock 3x3 at y 7..9, and two relief figures as 1-wide, 7-tall `calcite` reliefs with `chiseled_quartz_block` heads either side of the clock. Keep them as columns of carved stone, no faces.
- Stage 2 (y 11..26): brick piers 2 wide of `terracotta` with `cut_sandstone` caps at y 26; in each bay three 1-wide windows per storey separated by `cut_sandstone` mullions; spandrel panels `sandstone` at each slab line (y 14, 18, 22).
- Entablature (y 27): `smooth_sandstone` with `sandstone_stairs` projecting 1.
- Stage 3 (y 28..35): each bay one tall arch spanning two storeys, `chiseled_sandstone` keystone at y 35, window glass with a `dark_oak_slab` floor line at y 31.
- Attic (y 36..38): two 2x2 square windows per bay with `chiseled_sandstone` cartouche between, `cut_sandstone` dentil row (alternate block/air) at y 36 base.
- Cornice (y 39..41): `oxidized_cut_copper` slab line at y 39, projecting `oxidized_cut_copper_stairs` (upside down) at y 40 out 2, a `weathered_cut_copper` course at y 40 for the lions' faces, top lip `oxidized_cut_copper_slab` at y 41.

### Houston (south) elevation, 61 wide, 7 bays

Same stages. 7 bays at ~8.4: piers 2, openings 6, plus angled corners (one-block diagonal chamfer, 3 blocks long) at both ends. Fire escape on bays 2-3 from y 11 to y 35 (`iron_trapdoor` landings every 4, `chain` ladders). Box awnings on the ground-floor shop bays (`white_concrete` slabs out 2).

### Mercer (west) elevation, 39 wide, 5 bays

Same stages. SW angled corner holds the **Angelika** entry: recessed 3, marquee projecting 3 at y 4..5 (`black_concrete` with `sea_lantern` edge, word "ANGELIKA" in white). Loading docks in the two north bays (`iron_trapdoor` roller doors at y 0..3). One section of cornice missing per LPC (leave a 4-block gap in the copper at the north end).

### North wall

Plain `terracotta` brick with a few lot-line windows; mostly hidden by the neighbour (623 Broadway, 5 storeys cast iron, 4 bays).

### Interior

- Floors 1-2 (y 0..9): one retail volume (Crate & Barrel per Wikipedia; it may have changed) with an open stair. Default: leave as a generic double-height shop hall with white tables, or as the building lobby only.
- Basement: Angelika lobby and one small cinema (seats `red_wool` + `dark_oak_stairs`, screen `white_concrete`) down a stair from the Mercer corner. Cheap and charming.
- Office floors 3-9: a ring of office around the central court. Court 14 x 20 from y 11 to the roof, open to the sky, with two light wells; glass galleries (`glass` floor bridge 3 wide, `glass_pane` walls) cross the court at each floor.
- **No Logo office (default)**: one full floor in stage 2 (which floor is unknown). Open plan, long `birch_planks` benching desks, an exposed-brick inner wall (`terracotta`, matching the facade brick), timber floor (`oak_planks`), a sample wall of shelves (`chiseled_bookshelf`/`barrel`s/`decorated_pot`s) showing physical products since the company makes physical goods, a meeting room in `glass_pane` with a long `spruce_slab` table, a kitchen counter. Label only with "No Logo" at the reception if a sign is used. **Nothing about clients, factories or margins.**
- Stairs: one stair core in the north-west corner up to the roof; roof has a water tank (`spruce_planks` cylinder on `iron_bars` legs, r 3) and a view down Broadway.

### Street context (in the build space)

- Broadway: 5 lanes one-way south, yellow cabs (3 x 6 boxes, `yellow_concrete`, `black_concrete` tyres).
- Houston: 6 lanes, a median, crossing paint.
- Citi Bike dock on the Houston sidewalk (8 docks, `light_blue_concrete` base, bikes as `blue_concrete`/`iron_bars` silhouettes). This is Evan's link to the city.
- Broadway-Lafayette subway entrance on the Houston sidewalk east of Broadway: stairs down 5 to a short platform.
- Opposite corners: low cast-iron loft fronts in `white_concrete`/`light_gray_concrete` with `iron_bars`.

## Shenzhen office

Nothing public was found: no address, photos or description of No Logo's Shenzhen office. The corpus says Evan spent time there and scaled the office from two part-time contractors to twenty full-time. Default if a Shenzhen annex is wanted: a single generic high-rise office floor (white walls, grey carpet `light_gray_carpet`, 20 desks, a sample table) seen through a window onto a skyline of glass towers, plus a Huaqiangbei-style electronics market stall row as the street-level Shenzhen cue. Ask Evan before building anything specific.

## Evan's role here

Product and Growth at No Logo, employee number two, June 2025 to August 2026, in New York. Built growth from zero, onboarded clients, and owned product thinking from day one; $12M GMV. He also spent time in Shenzhen scaling the office from two part-time contractors to twenty full-time. He lived in New York for two years and cycled all over it on Citi Bikes. The company has since wound down its US operations. Client names, margins and factory relationships are off limits.

## Verified (real GPU, 2026-12-28)

Shots: `shots/ny-*.png`, taken with ANGLE Metal by `test/99-poi-verify-shots.spec.js` (four high corners, Broadway arrival, portico, Houston, Mercer, court, office).

Matches the research:
- Footprint 61 x 39 x 42 at 1:1; Broadway 5 bays, West Houston 7 bays, Mercer 5 bays (`faceOf` / `bayOf` in the build), north lot-line wall in plain brick.
- Three stages: two-storey limestone arcade with iron spandrels and keystones, fret moulding, four brick storeys with grouped windows under arched heads, terra-cotta entablature, two storeys under tall arches, attic of square windows, then the green copper cornice with a lions' face course and a gap on Mercer.
- Broadway portico in the centre bay: quartz columns, hood, bronze grille, round clock with the two relief figures.
- Chamfered Houston corners; Angelika recess and lit marquee at Mercer/Houston; fire escape on Houston bays 2-3; Mercer loading docks; open court with glass galleries; water tank on the roof.
- Street context: Broadway, Houston with a median, cabs, Citi Bike dock, subway entrance, loft fronts opposite.

Fixed in this pass: no geometry mismatches found. The old shot positions for the Broadway and Houston views had drifted inside neighbouring buildings and now stand in the street.

Intentional simplifications: the chamfers are two blocks on the diagonal rather than three; which floor No Logo had is unknown (one floor in the middle stage is the default).

## Neighbours and skyline (2026-12-30)

Built in `src/builds/poi/ny-city.js` as closed volumes (`src/builds/city.js`): four sides, a roof, a solid dark core, scattered lit windows, lit shopfronts, projecting cornices, fire escapes on the brick fronts and timber water tanks. The plot grew to 130 x 112 (south and west, so nothing at the portico moved). 1:1 like the rest of the POI; heights are OSM / NYC DoITT. Spec `test/185-city-volumes.spec.js`.

OSM Overpass query 2026-12-30 around way 247848710, read as metres east/north of the Cable Building.

| building | where | facts used | source |
|---|---|---|---|
| Little Cary Building, 620 Broadway | across Broadway (east) | cast iron, 26.7 m (OSM way 247848725) | OSM, https://www.wikipedia.com/wiki/File:Little_Cary_Building_620_Broadway.jpg |
| lofts north of 620 | across Broadway | 29.5 m and 31 m (OSM ways 247848708, 247848711, 247848713). Fronts default | OSM |
| 610 Broadway | across Broadway, NE corner of Houston | listing says completed 2004, class A office; facade not found: stone default | https://www.commercialsearch.com/commercial-property/us/ny/new-york/610-broadway/ |
| loft north of the Cable Building | Broadway, north lot line | 25.1 m (OSM way 247848721) | OSM |
| 194 Mercer | Mercer, north of the Cable Building | 48.0 m (OSM way 247848733) | OSM |
| across Mercer | west | 39.1 m (OSM 247850452) and 169 Mercer 28.6 m (OSM 247850435) | OSM |
| 600-602 Broadway | SE corner, across Houston and Broadway | cast iron, Samuel A. Warner, 1883-84; floors not confirmed | https://www.optimalspaces.com/rent-office-600-602-broadway/ |
| 599 Broadway | SW corner, across Houston | 12 floors, 1917; its Houston side carries Forrest Myers' "The Wall" (drawn as a grid of protruding bars; colours not from a source); OSM 52 to 56 m on that block, 52 used | https://www.metro-manhattan.com/buildings/599-broadway-soho-international-arts-center/ |
| lofts across Houston | south | OSM 25 to 30 m | OSM |

Skyline: One World Trade Center (417 m roof, 541 m to the spire tip) is down Broadway to the south, but at this POI's 1:1 scale and a 96-block ceiling it cannot be drawn without looking like a neighbour, so it is left out. The Puck Building (Lafayette and Houston, two blocks east) is off the plot.

## The grown plot (2026-12-31)

The plot grew from 130 x 112 to 170 x 252: 70 north, 70 south and 20 each
side. `poiGeometry` centres the plot, so the corner keeps its world
coordinates and is drawn at `PAD` = (20, 70); everything in `nologo-ny.js`
is still in the old local coordinates. New work, in full coordinates
(`ny-places.js`, `ny-city.js` `MORE`), follows `nologo-ny-additions.md`:

- A cross street at z 56..69 with Broadway and Mercer continued north, NYU
  volumes between them and a 60 m Paulson Center stand-in on Mercer.
- Washington Square's south-east corner (x 130..169, z 0..55): the arch
  (17 x 23 x 9, centred x 152, z 6..14) and the fountain at (152, 34).
- Grace Church at the north end, east of Broadway. **The spire top (57 m) is a
  default**: its height is not sourced.
- Prince St at z 187..194 with two subway stairs on the Broadway sidewalks,
  and the Haughwout Building (x 0..27, z 222..244) on Broome.
- A spruce roof deck standing at y 42 by the Broadway/Houston corner, above
  the copper parapet, reached by half steps from the roof.
- One `tank()` and one `fireEscape()` in `ny-city.js` for every roof tank
  and fire escape.

The far skyline (Woolworth, One WTC, Midtown) is left to the vista work;
the Broadway roadway is kept clear end to end as its sightline.

## Room pass

Every office floor of the Cable Building has the same generic fit-out (src/builds/poi/interiors.js): desk pods with monitors, a meeting table, a lounge, a kitchen and planters. The ground-floor shop has rugs, stock barrels and pendant lanterns. No Logo's floor adds reception, the sample wall and a glass meeting room with a screen. `node scripts/room-audit.mjs nologo-ny` reports every room reachable, furnished and lit.
