# nologo-ny additions: walkable NoHo/SoHo and a real-bearing skyline

Research only (2026-12-31). Nothing here is built. Places only. Companion to `docs/pois/nologo-ny.md`.

## 1. Frame of reference (read this first)

From `src/builds/poi/nologo-ny.js` and `ny-city.js`:

- Plot is **130 x 112** (`W`, `D`), 1 block = 1 m. **+x is WEST, -x is east, -z is north, +z is south.**
- The Cable Building is x 33..93, z 12..50 (Broadway face at x 33, Houston face at z 50). Its centre is about **(63, 31)**. Spawn is (10, 31) on the Broadway sidewalk, facing the portico.
- Broadway runs along z (x 13..27), Mercer along z on the west (x 98..106), Houston along x on the south (z 57..76).
- **The game's "north" is the street grid's north, not true north.** OSM geometry of the Cable Building and Broadway (Overpass, 2026-12-31, ways 247848710 and 957085297) gives Broadway a true bearing of **32.7 / 212.7 degrees** and West Houston **303 / 123 degrees**. So:

  `grid bearing = true bearing - 32.7`, and a target at grid bearing g and distance d sits at `dx = -d sin g` (+ is west), `dz = -d cos g` (- is north).

- Height budget: `src/dimensions.js` says noa loads 3 chunks of 32 vertically, so the visible top is ground + 96. The SF skyline towers stop at 95 for that reason (`docs/pois/patronus-sf.md`, "Neighbours and skyline").
- Horizontal load: `chunkAddDistance: [4, 3]` in `src/main.js`, so about 128 blocks of terrain around the player. The sky dome (`src/skyDome.js`) is a Babylon mesh of radius 400 drawn with no depth write.
- Perf reference: SF currently sits at **491 meshes** (313 on main) after its city volumes (`docs/STATUS.md`). Every extra loaded chunk costs meshes; one custom Babylon mesh costs one draw call.

## 2. What is really there: bearings and distances from 611 Broadway

The origin is the Cable Building's OSM centroid (40.72592, -73.99696). Positions come from OSM centroids (Overpass, 2026-12-31) unless noted. The ring columns are worked out in section 4.

| target | OSM way | dist m | true brg | grid brg | game dx, dz | where it reads from Broadway/Houston |
|---|---|---|---|---|---|---|
| Woolworth Building | 75363809 | 1778 | 212.7 | **180.0** | -1, +1778 | **dead centre down Broadway to the south.** Same street (233 Broadway), so it sits on the vanishing point |
| One World Trade Center | 713565776 | 1984 | 223.6 | 190.9 | +376, +1948 | 11 degrees right of the Broadway axis looking south |
| 56 Leonard ("Jenga") | 1208 m, OSM "Jenga Building", 250 m | 1208 | 220.5 | 187.8 | +164, +1197 | 8 degrees right of the axis, south |
| 8 Spruce St (Gehry) | OSM 271.6 m | 1825 | 203.6 | 170.9 | -288, +1802 | 9 degrees left of the axis, south |
| Brooklyn Bridge, Manhattan tower | derived from way 375157262 (see note) | ~2080 | ~183 | ~150 | ~-1040, +1810 | south-south-east, behind the east side of Broadway |
| Brooklyn Bridge, Brooklyn tower | derived | ~2440 | ~175 | ~142 | ~-1500, +1920 | same direction, farther |
| Statue of Liberty | 32965412 | 5721 | 224.6 | 191.9 | +1175, +5599 | due down Broadway, 12 degrees right; about 0.9 degrees tall at this range |
| Empire State Building | 34633854 | 2678 | 20.9 | **348.2** | +550, -2621 | 12 degrees left of the Broadway axis looking north |
| Flatiron Building | 264768896 | 1788 | 20.1 | 347.4 | +391, -1744 | in line with the ESB, much lower; hidden behind the street wall |
| One Vanderbilt | 265875648 | 3385 | 27.3 | 354.6 | +316, -3370 | north, 5 degrees left |
| Chrysler Building | 42500770 | 3389 | 32.6 | **359.9** | +8, -3389 | **exactly on the grid-north axis** |
| 432 Park Avenue | 261499924 | 4505 | 28.0 | 355.3 | +365, -4490 | north, 5 degrees left |
| Central Park Tower | 261509934 | 4698 | 16.7 | 344.0 | +1297, -4515 | north, 16 degrees left |
| Grace Church (Broadway at 10th) | 160947235 | 845 | 37.2 | 4.5 | -66, -843 | sits where Broadway bends, so it closes the long view north |
| Washington Square Arch | 248166269 | 591 | 358.8 | 326.1 | +329, -490 | north-west, about 4 blocks. **Not visible from the corner** (NYU blocks and lofts in between) |
| Washington Square fountain | 959929617 | ~544 | 355 | 322 | +331, -432 | inside the park, south of the arch on the Fifth Ave axis |
| Williamsburg Bridge | 533212910 | 2431 | 123.5 | **90.8** | -2430, +36 | **dead on the Houston St axis looking east** |
| Puck Building | 247844314 | 202 | 139.8 | 107.1 | -193, +60 | east along Houston at Lafayette |
| NYU Paulson Center, 181 Mercer | 247848680 | 84 | 328.7 | 296.0 | +76, -37 | just off the plot to the north-west, **60.4 m**, the tallest near neighbour |
| Haughwout Building, 488 Broadway | coords from memory, approx | ~535 | ~204 | ~171 | ~-85, +528 | down Broadway on the east side at Broome |

Note on the Brooklyn Bridge: OSM way 375157262 (man_made=bridge) runs anchorage to anchorage, about 1,053 m on a true bearing of 136.3 degrees. Wikipedia gives side spans of 930 ft (283 m) and a main span of 486.3 m. The tower points above were placed by stepping those distances along the outline, so treat them as +-20 m.

**Street axes, which is what you see from the pavement:**
- **Broadway south (grid 180):** Woolworth sits exactly on the axis, with 1WTC, 56 Leonard and 8 Spruce fanned out within about 11 degrees either side. This is the real hero view.
- **Broadway north (grid 0):** Grace Church closes the street where Broadway bends. Wikipedia says only that Broadway "bends to the south-southwest" there; the claim that you can see it "from far down Broadway" is not on that page. Chrysler sits exactly on the axis behind it, and the ESB sits 12 degrees to the left.
- **Houston east (grid 90):** the Williamsburg Bridge sits on the axis, 2.4 km out.
- **Houston west (grid 270, true 303):** the Hudson. The true bearing is about the midsummer sunset azimuth at this latitude. That is my own calculation, not a source, and the in-game sun path would also have to agree.
- **From the roof (y 40):** every target in the table clears the 25 to 52 m neighbours, so the roof is the vista deck. Real-world check: the ESB, 1WTC and Woolworth would all show above the lofts from a 41 m roof. That is geometry, not a cited photo.

Geometry from the street: with 25 to 30 m street walls about 15 m to the side, a target 11 degrees off the axis clears the wall only if it stands taller than about 13 degrees. 1WTC (15.3 degrees) shows from the east pavement of Broadway; the Flatiron (3 degrees) never does.

## 3. Landmark facts, block-ready (1 block = 1 m)

All from Wikipedia unless marked; fetched 2026-12-31.

### Empire State Building — https://en.wikipedia.org/wiki/Empire_State_Building
- Roof **381 m**, tip **443.2 m**, 102 floors. Footprint **129.2 x 57.0 m** (the long side runs east-west along 34th St). The base is five storeys and fills the lot.
- Setback of **18 m on all sides above the 5th floor**. Further setbacks at floors **21, 25, 30, 72, 81, 85**. Mast above the 86th floor is **48 m**; the pinnacle above the 102nd is **61.9 m**.
- Indiana limestone ("blonde"), vertical nickel-chrome steel mullions with aluminium spandrels, so it reads as cream with silver vertical lines.
- Night: since 1977 the top is lit in seasonal and event colours; since 2012 it uses 1,200 LED fixtures with 16M+ colours. Blocks: the top 30 floors plus the mast as emissive. Rotate white / red-white-blue / green-red / a pink option.

### Chrysler Building — https://en.wikipedia.org/wiki/Chrysler_Building
- Spire tip **319 m**, roof 282 m, 77 floors. Lot about **61 x 51-62 m** (trapezoid).
- Crown: **seven radiating terraced arches** in Nirosta stainless steel, triangular windows, a needle on top. Eagle gargoyles at the 61st floor, radiator-cap ornaments at the 31st.
- White brick shaft with grey and black brick bands; black granite at ground level.
- Night: fluorescent tubes frame **120 triangular window openings** in the crown (since 1981). This is the most recognisable night silhouette: white chevrons stepping up.

### One World Trade Center — https://en.wikipedia.org/wiki/One_World_Trade_Center
- Roof **417 m**, parapet +10.2 m, architectural top **541.3 m**. Footprint a **61 m square**. Base **56 to 57 m** tall, clad in angled glass fins over stainless steel.
- From floor 20 the edges are chamfered into **eight tall isosceles triangles**. The plan is a **perfect octagon at mid-height** and ends in a **square rotated 45 degrees** at the top.
- Spire **124.3 m** on a circular ring. At night a vertical beam shines from the spire.
- Blue-grey glass. Blocks: `light_blue_stained_glass` / `gray_stained_glass` edges with a white `end_rod` mast.

### Woolworth Building — https://en.wikipedia.org/wiki/Woolworth_Building
- **241 m**, about 30-storey base plus a 30-storey tower flush with Broadway. Lot about **46 m on Broadway x 59 to 60 m deep**.
- Tower plates: floors 30 to 45 measure 84 x 86 ft (**26 m**), floors 46 to 50 measure 69 x 71 ft (**21 m**), square below the 50th floor and octagonal above. A pyramidal roof (**originally gilded, now green**) has three stacked layers plus a spire, about **19 m** in all. Four corner turrets sit at the 45th and 50th setbacks and four tourelles at the top.
- Cream glazed terracotta, so it reads as `white_terracotta` / `smooth_sandstone` with an `oxidized_copper` top. Night: floodlights above the 31st floor, brighter with height.

### 432 Park Avenue — https://en.wikipedia.org/wiki/432_Park_Avenue
- **425.5 m**, a **28 m square** plan, a white-cement concrete grid of **3 m square windows, six per side per floor**. **Five open two-storey windbreak floors, one every 12 floors.** In the distance it is a thin white stick with dark gaps.

### Flatiron Building — https://en.wikipedia.org/wiki/Flatiron_Building
- **93.6 m**, 22 floors. Triangle **60.2 (Fifth) x 65.4 (Broadway) x 26 m (22nd St)**, limestone base and glazed terracotta. It cannot be seen from Houston St (3 degrees tall, 1.8 km off, behind the lofts). It is only worth building if Evan wants it on the ring as a postcard.

### Brooklyn Bridge — https://en.wikipedia.org/wiki/Brooklyn_Bridge
- Towers **84.8 m** above mean high water, limestone and granite, **two Gothic pointed arches** each, every opening **36 m tall x 10.3 m wide**. Tower footprint **43 x 18 m**.
- Main span **486.3 m**, side spans **283 m**, deck **38.7 m** above the water. **Four main cables of 40 cm** plus about **400 diagonal stays**, which make the web pattern.

### Statue of Liberty — https://en.wikipedia.org/wiki/Statue_of_Liberty
- Statue **46 m**, ground to torch **93 m**, on Fort Wood's **eleven-point star**, verdigris green copper. From Houston it subtends **0.9 degrees** and is blocked in reality. Do not put it on the ring at true scale. At most a tiny green figure, or skip it.

### Washington Square Arch — https://en.wikipedia.org/wiki/Washington_Square_Arch
- Stanford White, designed 1891, dedicated 1895, **white Tuckahoe marble**. Height **23 m** (text) or 22.4 m (infobox), OSM says 20.5. Width **17 m**, span between piers **9.1 m**, opening **14 m** high.
- North face: two Washington statues on the piers (east by MacNeil, west by Calder). The south face, the one you meet walking up from SoHo, is plainer. The fountain lies south of the arch on the Fifth Ave axis (OSM node 959929617, about 45 m south of the arch).
- Blocks: `calcite`/`smooth_quartz` piers, `quartz_stairs` for the curve, `chiseled_quartz_block` frieze, two `quartz_pillar` statue niches on the north face. At 1:1 it is small: 17 x 23 x about 9 deep.

### Haughwout Building — https://en.wikipedia.org/wiki/Haughwout_Building
- 488-492 Broadway at Broome, 1857, J. P. Gaynor, cast iron from Badger's Architectural Iron Works. **Five storeys, 24 m**, arcaded with two orders of columns modelled on Venice's Sansovino Library, painted **"Turkish drab"** (a warm grey-tan, so `light_gray_concrete` mixed with `stone`). It had the first passenger elevator (Otis, 1857). This is the archetypal SoHo cast-iron front.

### Street furniture
- **Water towers.** About 10,000 gallons, **10 to 12 ft (3 to 3.7 m)** in diameter and height, 3 inch cedar staves with iron hoops, on a steel frame with a conical roof. Three makers: Rosenwach, Isseks Brothers, American Pipe and Tank. https://cooperatornews.com/article/roof-tanks-101 , https://www.6sqft.com/nyc-water-towers-history-use-and-infrastructure/ . Wikipedia notes NYC once required them on buildings over six storeys: https://en.wikipedia.org/wiki/Water_tower . **The existing tank in `ny-city.js` is 5 x 5 x 5 with no cone.** Use a 3-wide or 4-wide round with a `spruce_stairs` cone and `chain` hoops, which is closer and cheaper.
- **Subway entrances (OSM railway=subway_entrance, 2026-12-31).** Broadway-Lafayette B/D/F/M: **Broadway & Houston NE corner** (node 5799471979, about 48 m east and 43 m south of the centroid, so diagonally across from the portico) and the **SE corner** (7142969928). Bleecker St (6 train): Lafayette & Bleecker, NW and SW corners (7142969911, 7142969905), about 185 m east. Prince St R/W entrances: about 190 m south on Broadway (1289044035/36). The current build's entrance on the Houston sidewalk east of Broadway matches the NE corner.
- **Yellow cabs.** About 5 x 2 x 1.5 m. Cabs already exist; add a roof light (`yellow_stained_glass` over `glowstone` at night) and the black checker-free side.
- **Fire escapes** on brick fronts already exist. Extend them to the Mercer and Houston lofts with `iron_bars` rails, `chain` drop ladders and diagonal stair runs (`polished_blackstone_stairs`), not just slabs.

## 4. Proposed composition

### A. The skyline ring (one custom mesh, not voxels)

The SF method, voxel towers at the plot edge capped at 95, fails here for the reason `nologo-ny.md` already gives: at 1:1 the plot is small and a 95-block tower 50 m away reads as a neighbour. Real skyline towers are **1.8 to 4.7 km away and 5 to 15 degrees tall**.

Proposal: a **single Babylon mesh per the NY dimension**, built the way `src/skyDome.js` builds the dome. It is a ring of flat-shaded silhouettes (extruded prisms with vertex colours) at radius **R about 300** around the Cable Building centre. That is outside the 128-block chunk ring and inside the 400-radius dome. Each landmark stands at its real **grid bearing** and is sized by its real angular height.

- Cost: **1 draw call** and a few thousand vertices. It adds no chunks, no light flood, no `meshChunk` work and no change to terrain hashes. Compared with SF's 491 meshes it is effectively free.
- Night: recolour vertex colours from `celestial.js` each tick, as the dome does. Emissive vertices are the ESB top (colour cycle), Chrysler's crown chevrons, 1WTC's beacon, Woolworth's floodlit crown, a warm scatter of windows, and Brooklyn Bridge tower floodlights.
- Fog: fade towards the dome's horizon colour with distance, so towers farther away in reality (432 Park at 4.5 km) are paler than near ones (Woolworth at 1.8 km). This depth cue matters more than the absolute height.
- Hiding: draw it **before terrain with depth test on**, so neighbours and the Cable Building correctly occlude it. Then it shows only along the street axes and from the roof, which is what happens in reality.

Ring table at R = 300, centre (63, 31). "True height" keeps the real angle. Real angles read small in a game FOV, so the recommendation is **x1.8 vertical**. It keeps order and bearing and still clears the street wall along the axes.

| landmark | grid brg | ring x, z | true angle | height at R300 (true / x1.8) | width at R300 |
|---|---|---|---|---|---|
| One World Trade Center | 190.9 | 120, 326 | 15.3 deg | 82 / 148 (cap near 130) | 9 |
| 56 Leonard | 187.8 | 104, 328 | 11.7 | 62 / 110 | 7 |
| Woolworth Building | 180.0 | 63, 331 | 7.7 | 41 / 73 | 8 |
| 8 Spruce | 170.9 | 16, 327 | 8.3 | 44 / 79 | 7 |
| Brooklyn Bridge towers + cables | 150 / 142 | -85, 292 / -121, 268 | 2.3 | 12 / 22 | span about 60 on the ring |
| Statue of Liberty (optional) | 191.9 | 125, 325 | 0.9 | 5 / 9 | 1 |
| Empire State Building | 348.2 | 124, -263 | 9.4 | 50 / 89 | 6 |
| Flatiron (optional) | 347.4 | 128, -262 | 3.0 | 16 / 28 | 10 |
| One Vanderbilt | 354.6 | 91, -268 | 7.2 | 38 / 68 | 5 |
| 432 Park Avenue | 355.3 | 88, -268 | 5.4 | 28 / 51 | 2 |
| Chrysler Building | 359.9 | 64, -269 | 5.4 | 28 / 51 | 5 |
| Central Park Tower | 344.0 | 146, -257 | 5.7 | 30 / 54 | 3 |
| Grace Church spire | 4.5 | 39, -268 | spire height unsourced | about 25 / 45 | 5 |
| Williamsburg Bridge | 90.8 | -237, 35 | 2.2 (94 m towers, from memory) | 12 / 22 | 5 |

Width is the real angular width. Keep it true even when the height is stretched, so the towers stay slender, as they look in reality. Midtown cluster: the ESB, One Vanderbilt, Chrysler and 432 Park fall within 11 degrees of grid north, so **looking north the whole Midtown skyline stacks behind Grace Church**. Downtown cluster: 1WTC, 56 Leonard, Woolworth and 8 Spruce fall within 21 degrees of grid south. One cluster lies on each end of Broadway, which makes for a strong composition with no cheating on bearings.

Silhouette recipes (prisms, so cheap):
- **ESB**: three stacked boxes (base, shaft, upper shaft) with the 72/81/85 steps, a slim mast and a needle. The width ratio comes from 129 x 57 m. Cream, with lit top bands.
- **Chrysler**: a square shaft, then 7 shrinking arch tiers (approximate each as a box with a notched V top) and a needle. Silver.
- **1WTC**: an 8-vertex antiprism (square base to a 45-degree-rotated square top), a cube podium and a thin mast. Blue-grey, lighter on the sun side.
- **Woolworth**: a wide low base, a square shaft stepping at 45 and 50, an octagonal top, a green pyramid and a spire.
- **432 Park**: a white stick with 5 dark gaps.
- **56 Leonard**: a stack of offset boxes (cantilevers).
- **8 Spruce**: a slab with a rippled edge (stepped verticals).
- **Brooklyn Bridge**: two twin-arch towers (a box with two pointed holes), a deck line and 4 cable catenaries as line strips, plus a fan of stays.

Voxel fallback, if a custom mesh is ruled out: place only **Woolworth and 1WTC** as SF-style closed volumes at the south edge on the Broadway axis (grid 180 to 191), capped at 95, and grow the plot about 40 south so they stand at least 100 blocks from spawn. Expect about +60 to 120 meshes, comparable to what SF added. Everything else stays off.

### B. The walkable near zone (voxels, 1:1, compressed distances)

Keep the corner untouched; add three walkable pockets, each compressed along its real bearing.

1. **Cable Building roof as the vista deck.** It already has the copper cornice and a water tank. Add a door from the NW stair core, a timber roof deck and a parapet bench. From y 40 the whole ring shows: Midtown over the north lofts, Downtown down Broadway, the bridge to the SE. It costs almost nothing.
2. **North to Washington Square (grid 326, real 591 m, compress to about 100 to 120 blocks).** Grow the plot about 100 north and about 40 west. Continue Mercer and Broadway north for one "telescoped" block, standing in for Bleecker, W 3rd and W 4th, with NYU brick volumes. Add the NYU Paulson Center, 60 m at the real NW corner just off the plot. Then the park's south-east corner opens: paths, `oak_leaves` London plane canopy, the round fountain, and the **arch at 1:1 (17 wide, 23 tall, 9.1 m span, 14 m opening)**. Its north face carries the two statue niches and its axis looks up Fifth Ave. The ring's Midtown cluster stands behind the arch from inside the park, which is roughly true: the ESB sits about 30 degrees right of the Fifth Ave axis from the arch, and should be checked before building. Cost: about 12 to 20 extra chunk columns. Use `volume()` for the NYU blocks so it stays solid and cheap.
3. **South along Broadway: the cast-iron run.** Use the existing `loft()` styles on Broadway below Houston. Give the SE block an upgraded **Haughwout front at the end of the vista**: 5 storeys, 24 m, two orders of arcaded columns, "Turkish drab". Also add the Prince St subway entrances and vault-light sidewalks (`glass` dots in `smooth_stone`). This frames the Downtown cluster on the ring.

Plot growth estimate: 130 x 112 grows to about 170 x 250 if both pockets are built. That is close to SF's 170 x 168 in width but about 50% deeper, so measure meshes at spawn and at the arch against SF's 491. Building only the roof deck and the ring keeps the plot as it is.

### C. Small and cheap everywhere
- Water tanks on about 6 more roofs, with a cone and at the right size (section 3).
- Fire escapes with diagonal stairs on 3 more brick fronts.
- A second subway entrance on the SE corner, with a green globe lamp pair.
- 3 to 5 more cabs with lit roof signs, one stopped at the portico.
- Steam from a street pipe (an orange-and-white stack with `campfire` smoke), if particles allow it. It is a strong NYC cue, but I found no source for its position, so treat it as generic.

## 5. Ranked by wow per effort

1. **Skyline ring mesh, Downtown cluster (Woolworth on the Broadway axis, 1WTC, 56 Leonard, 8 Spruce).** Highest wow, one draw call, true bearings. Visible from spawn looking south.
2. **Skyline ring, Midtown cluster (ESB, Chrysler, One Vanderbilt, 432 Park) plus night colours** on the ESB and Chrysler crowns. Same mesh, so nearly free once item 1 exists.
3. **Roof vista deck** on the Cable Building (door, deck, bench). Trivial, and it turns the ring into a payoff.
4. **Brooklyn Bridge towers and cables on the ring** (SSE). Cheap in the mesh, instantly recognisable.
5. **Water towers and fire escapes, done right**, across all neighbours. Low effort, a big NYC texture gain at street level.
6. **Washington Square Arch pocket** to the north-west. Medium to high effort (plot growth, chunk cost), but it is the one walkable landmark.
7. **Haughwout cast-iron front closing the south block** plus the Prince St entrances. Medium effort and authentic SoHo.
8. **Williamsburg Bridge on the Houston east axis, Grace Church closing Broadway north, optional tiny Statue of Liberty.** Low effort on the ring and low wow, but bearing-true easter eggs.

## 6. Open points and unsourced items
- Spire heights not fetched this pass: Grace Church's (OSM gives 32.5 m for the building), the Williamsburg Bridge towers (94 m from memory), One Vanderbilt and Central Park Tower (OSM 397 m and 472 m).
- The Haughwout Building's position is approximate, not from an OSM query.
- Whether the ESB actually shows above the street wall from Broadway at Houston has not been checked against a photo; this doc's answer is geometric.
- The custom ring mesh needs a check that a POI dimension can own a Babylon mesh. The dome does, so the pattern exists.
