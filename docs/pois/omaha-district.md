# POI: omaha (district) — a compressed collage of Omaha landmarks

Status: built 2026-12-31 as `src/builds/poi/omaha.js` (one 540 x 288 POI composed for the view rather than the map, Millard North called unchanged at x 340, the old world frame kept through the row's `frame`), checked by `test/196-omaha-district.spec.js`. Below are the research notes it follows. This turns the `omaha` POI (today only Millard North High School, see `docs/pois/omaha.md` and `src/builds/poi/millard-north.js`) into a walkable west-to-east strip of Omaha landmarks. Everything is at 1 block = 1 m on plan unless a section says otherwise. Heights are 1:1 where they fit under the POI ceiling (ground + 96, `src/builds/poiWorld.js` `ceilingY: POI_GROUND_Y + 96`) and compressed where they do not, the way `sf-city.js` does it.

Two corrections to the brief, found while measuring:

1. **The MILLARD water tower is not next to Millard North.** It stands at 14405 Q Street in old Millard, about **5.1 km due south** of the school. The water tower nearest the school is the **Boys Town Water Tower**, about 1.1 km NE, near Dodge St. Both are fine in a collage; just do not write in-world text claiming the Millard tower is beside the school.
2. **The elevated West Dodge Expressway does not run 114th to 156th.** The viaduct section runs from the I-680 interchange (about 106th St) to about 122nd St. West of there, out past 144th and 156th, West Dodge is an at-grade or depressed freeway with the cross streets bridged over it. The elevated part is what people picture, so that is what to build, but it sits east of Millard, not beside it.

Also: Millard North to downtown is about **17 km** in a straight line (OSM), not 25.

## Sources (all fetched 2026-12-31)

- OpenStreetMap via the Overpass API, geometry measured with a local projection (1° lat = 111,320 m, 1° lon = 83,700 m at 41.26° N):
  - Mutual of Omaha Headquarters Tower, ways 1315233225 and 1550470503 (215 S 15th St, `building:levels 44`, `height 206`, `building:material glass`); podium/garage way 1550470401 "Mutual of Omaha Parking", `height 40`: https://www.openstreetmap.org/way/1550470503 , https://www.openstreetmap.org/way/1550470401
  - First National Bank Tower way 1366272332 (`height 193`, 45 levels); Woodmen Tower way 537946908 (`height 145.7`, 30 levels); Union Pacific Center way 256628406 (`height 93`, 19 levels); Durham Museum way 107367985; Joslyn Art Museum way 256985023; Gene Leahy Mall way 693662659; Charles Schwab Field relation 7120081; Heartland of America Park relation 18712388
  - Desert Dome & Kingdoms of the Night way 188284570 (`roof:shape dome`, `roof:material glass`, `height 40`); Lied Jungle way 188281702: https://www.openstreetmap.org/way/188284570
  - Bob Kerrey Pedestrian Bridge outline way 454976793 (`man_made=bridge`), deck centrelines ways 177074790, 662864648, 1423771480; pylon nodes 8713008361 and 3297987020 (`bridge:support=pylon`); Missouri River water area relation 933167: https://www.openstreetmap.org/way/454976793
  - West Dodge Road Expressway viaducts, ways 91383499 and 118528898 (`bridge=viaduct`, `layer 2`, 3 lanes each), plus 91380663: https://www.openstreetmap.org/way/91383499
  - Millard Water tower way 607502253 (operator MUD); Boys Town Water Tower way 900672144; Millard North HS way 170703707
- Wikipedia:
  - Mutual of Omaha Headquarters Tower: https://en.wikipedia.org/wiki/Mutual_of_Omaha_Headquarters_Tower
  - Henry Doorly Zoo (Desert Dome redirects here): https://en.wikipedia.org/wiki/Desert_Dome
  - Bob Kerrey Pedestrian Bridge: https://en.wikipedia.org/wiki/Bob_Kerrey_Pedestrian_Bridge
  - Old Market: https://en.wikipedia.org/wiki/Old_Market_(Omaha,_Nebraska)
  - Durham Museum: https://en.wikipedia.org/wiki/Durham_Museum,_Omaha,_Nebraska
  - Charles Schwab Field: https://en.wikipedia.org/wiki/Charles_Schwab_Field_Omaha
  - Gene Leahy Mall: https://en.wikipedia.org/wiki/Gene_Leahy_Mall
  - First National Bank Tower: https://en.wikipedia.org/wiki/First_National_Bank_Tower
  - Woodmen Tower: https://en.wikipedia.org/wiki/Woodmen_Tower
  - Union Pacific Center: https://en.wikipedia.org/wiki/Union_Pacific_Center
  - Joslyn Art Museum: https://en.wikipedia.org/wiki/Joslyn_Art_Museum
- Wikidata Q131150032 (Millard Water Tower, address 14405 Q Street, Omaha 68137): https://www.wikidata.org/wiki/Q131150032 ; Q131149349 (Boys Town Water Tower)
- Wikimedia Commons photos (looked at, not copied):
  - Millard water tower, public domain, Declan M Martin, 25 March 2025, camera facing east from 41.2051, -96.1450: https://commons.wikimedia.org/wiki/File:Millard_water_tower_cropped.jpg and the uncropped https://commons.wikimedia.org/wiki/File:Millard_water_tower_2025.jpg
  - Mutual tower from Gene Leahy Mall (east face), 2026-08-18: https://commons.wikimedia.org/wiki/File:Mutual_of_Omaha_Tower,_2026-08-18.jpg ; from the north, August 2026: https://commons.wikimedia.org/wiki/File:Mutual_of_Omaha_Tower_viewed_from_the_north,_August_2026.jpg
  - Bob Kerrey bridge: https://commons.wikimedia.org/wiki/File:Bob_Kerrey_Pedestrian_Bridge_Best_view.jpg , https://commons.wikimedia.org/wiki/File:Bob_Kerrey_Pedestrian_Bridge_2025b.jpg
  - Desert Dome: https://commons.wikimedia.org/wiki/File:Desert_Dome_Omaha_Zoo.jpg
- Mutual tower press: REjournals on the Pickard Chilton dedication (Dec 3, 2026): https://rejournals.com/pickard-chilton-celebrates-dedication-of-mutual-of-omahas-new-hq-in-omaha/ ; WOWT on the ribbon cutting and the shape question (Nov 18 and 19, 2026): https://www.wowt.com/2026/11/18/mutual-omaha-cut-ribbon-new-downtown-headquarters/ , https://www.wowt.com/2026/11/19/its-rorschach-test-mutual-omaha-ceo-answers-question-about-shape-new-skyscraper/ ; Chicago YIMBY (the only place "Omadong" turned up, in a reader comment): https://chicagoyimby.com/2026/04/sister-cities-mutual-of-omaha-tower-tops-out-as-tallest-in-region.html ; Dezeen (403 to the fetcher, search summary only): https://www.dezeen.com/2024/09/09/tallest-tower-nebraska-under-construction-omaha/
- Desert Dome: Guinness World Records, largest glazed geodesic dome (137 ft / 41.75 m above the main level): https://guinnessworldrecords.com/world-records/108532-largest-glazed-geodesic-dome ; SAH Archipedia (403 to the fetcher; search summary: 1,760 quarter-inch acrylic triangular panels on a 32 ft stone-clad concrete ring wall): https://sah-archipedia.org/node/16160
- Bob Kerrey bridge: NPS https://www.nps.gov/places/bob-kerrey-pedestrian-bridge.htm ; Livability (state line photo stop, curve built from straight segments): https://livability.com/ne/omaha/experiences-adventures/the-longest-pedestrian-bridge-in-the-u-s-connecting-two-states/ ; Only In Your State (two white towers, 80 cables): https://www.onlyinyourstate.com/nebraska/bob-kerrey-pedestrian-bridge-ne/ ; AISC/NSBA prize page and Modern Steel "Meandering" (2008) both 403 to the fetcher: https://www.aisc.org/nsba/prize-bridge-awards/prize-bridge-winners/bob-kerrey-pedestrian-bridge/
- West Dodge Expressway: Roads & Bridges, "Omaha's Insurance" (2005): https://www.roadsbridges.com/asphalt/road-construction/article/10583480/omahas-insurance ; NBI record for the WB viaduct, structure S006 36428B: https://bridgelookup.com/bridge/332242 ; OPPD and Hawkins (search summaries: 45 ft above West Dodge, I-680 to 124th St): https://oppdthewire.com/?p=4213 , https://www.hawkins1.com/?p=1225 ; AARoads (opening dates): https://www.aaroads.com/blog/?p=72
- Durham Museum history page (Great Hall 160 x 72 ft, 60 ft ceiling, six 13 ft chandeliers): https://durhammuseum.org/our-museum/history-of-union-station/
- Gene Leahy Mall slides (metal twin slides from 1982, kept in the 2022 redesign): https://omahaexploration.com/2024/07/21/gene-leahy-mall-twin-slides

---

## 1. Mutual of Omaha Headquarters Tower ("Omadong")

| item | value | source |
|---|---|---|
| address | 215 South 15th Street, Omaha NE 68102, at the **west end of Gene Leahy Mall** | Wikipedia, OSM, REjournals |
| coordinates | 41.2582 N, 95.9353 W | OSM |
| height | **206 m / 677 ft** to roof; tallest building in Nebraska | Wikipedia, OSM |
| storeys | 44 | Wikipedia, OSM |
| floor area | ~800,000 sq ft (74,000 m²) | Wikipedia, REjournals |
| architects | Pickard Chilton (design), HOK / Kendall/Heaton (record; sources differ) | Wikipedia, search |
| contractor, cost | JE Dunn; US$600 m | Wikipedia |
| podium | lower levels hold ~2,200 parking stalls (public evenings and weekends); OSM podium block **~81 m E-W x 86 m N-S, 40 m tall** | REjournals, OSM |
| tower plan | OSM outline is a crude rectangle, **~35 m N-S x ~90 m E-W** (long axis runs east-west, along the mall). The 35 m east face matches the photo from the mall, where the shaft is a bit under half the podium's width. Treat the 90 m as approximate | OSM, photo |
| amenity floors | sky lobby; landscaped outdoor terraces on floors 16 to 18 (Wikipedia) or 16 to 20 (REjournals) | both |
| top | conference floor with a two-storey atrium at 44; "signature crown lighting" | REjournals |
| entry | a 40 ft (12 m) tall wood feature wall at the street entry | REjournals |
| facade | high-performance glass curtain wall, floor-to-ceiling glazing | REjournals, OSM `building:material glass` |

**Status at the end of 2026:** finished and open. Structural steel topped out at 677 ft in March 2026; ribbon cutting 18 November 2026; Pickard Chilton dedication reported 3 December 2026. Employees move in in phases from early 2027, and the five-floor sky lobby is due in 2027. So in a world dated "now" it is a complete building with its crown lit.

**The nickname.** "Omadong" is not official. The only written use found is a reader comment on Chicago YIMBY. WOWT reported in November 2026 that the shape has drawn phallic jokes since the 2022 reveal; the CEO called it "a Rorschach test" and compared it to the Nebraska State Capitol. Recommendation: build the shape faithfully and leave the nickname out of signs, books and AI Evan's scripted lines. Evan can choose to use it himself.

### Massing, from the two 2026 Commons photos

- **Shaft:** one slab-like tower on a broad podium, long axis east-west. The faces are not flat: each long face bows outward gently through the middle and **curves back in over the top third**, so the silhouette from any side is a tall, slightly swollen lozenge with rounded shoulders. There is no setback and no spire; the top is flat with a low parapet.
- **Corners:** each corner is cut back as a separate narrow vertical plane, so the tower reads as a fat central bundle with slimmer slices at the corners. Near the top the corner slices end just below the roof and step in, giving the crown a notched outline (visible in both photos).
- **East face (toward the mall):** a narrow, darker **vertical slot runs the full height** down the centre of the face, splitting it into two halves.
- **Skin:** blue-grey reflective glass, a fine grid of **white or silver vertical mullion fins** running the whole height, thin horizontal lines at each floor. From a distance it reads as a pale blue-grey cylinder of vertical pinstripes.
- **Sign:** "Mutual of Omaha" in big white letters near the top of the north face (August 2026 photo). The company's Indian-head logo was not seen in the photos.
- **Podium:** on each side of the shaft, a glass box about 9 to 10 storeys high (the 40 m garage block), flat roofed, framed by the same light mullions; a roof terrace with a shade pavilion sits on the podium's south-east corner.
- **Plaza:** the tower opens east onto the open lawn of Gene Leahy Mall. In the photo there are young street trees, lamp posts and a tall colourful sculpture in front of the entry. A designed plaza is not described in any text source found.

### Materials to blocks

| real | block |
|---|---|
| blue-grey glass curtain wall | `light_blue_stained_glass` (main), `cyan_stained_glass` for the darker corner planes |
| white vertical fins | `white_concrete` or `smooth_quartz` columns every 2 blocks on every face |
| floor lines | `light_gray_stained_glass` row every 4 blocks |
| central dark slot (east face) | 2-wide `gray_stained_glass` / `black_stained_glass` stripe full height |
| podium | `light_blue_stained_glass` with `iron_block` or `light_gray_concrete` mullions, `smooth_stone` roof |
| crown lighting | `sea_lantern` ring just under the parapet; `white_concrete` sign letters on the north face |
| entry wood wall | `stripped_oak_log` / `oak_planks` wall 12 high inside the glass lobby |

### Recommended scale

Plan 1:1 (35 x ~70 shaft on an 81 x 86 podium; trim the 90 m to 70 if space is short). Height: the shaft cannot be 206 blocks. Use the SF rule: **compress height to 92 blocks** (V ≈ 0.45), and keep the storey count honest with 44 floor lines at ~2-block spacing. At that scale the podium is 18 blocks. Make the bow-and-taper with a per-height inset table: full plan from y 18 to y 60, inset 1 per side by y 72, 2 by y 82, 3 by y 88, then the notched corner crown to y 92.

---

## 2. Henry Doorly Zoo: Desert Dome, Kingdoms of the Night, Lied Jungle

| item | value | source |
|---|---|---|
| location | Omaha's Henry Doorly Zoo and Aquarium, 41.2257 N, 95.9278 W (about 3.7 km **south** of the Mutual tower, beside I-80) | OSM |
| dome diameter | **70 m / 230 ft**; OSM footprint 71 x 72 m, area 4,018 m² | Wikipedia, OSM |
| dome height | **42 m / 137 ft** above the main level ("13 stories") | Wikipedia, Guinness |
| base | the dome sits on a **32 ft (~10 m) reinforced concrete ring wall clad in stone** | SAH Archipedia via search |
| glazing | **1,760 triangular acrylic panels**, ¼ inch thick, in **four shades, some clear** | Wikipedia, SAH via search |
| record | largest glazed geodesic dome (Guinness) | Guinness |
| opened | April 2002 | Wikipedia |
| desert floor | ~42,000 sq ft (3,900 m²) | Wikipedia |
| Kingdoms of the Night | **beneath the dome**, opened April 2003, another ~42,000 sq ft (3,900 m²); world's largest nocturnal exhibit; includes a swamp and a wet cave with a 14 ft (4.3 m) deep aquarium | Wikipedia |
| Lied Jungle | opened 4 April 1992, **24 m / 80 ft tall**, 123,000 sq ft of floor, 1.5 acre footprint; OSM footprint an irregular octagon **~80 x 79 m** (4,849 m²), about 210 m SSW of the dome; inside a 15 m (50 ft) waterfall | Wikipedia, OSM |

### What it looks like (Commons photo)

- A dome that is a little less than a hemisphere, sitting on the drum: the glazed part starts about 10 m up.
- Framing is a dense **triangular geodesic grid** in white or pale aluminium. Most panels are clear or faintly milky; seen from outside they flash silver and pale blue with sky. The "four shades" show as a subtle mottling, not stripes. Frame material and exact panel tints were not found in text.
- The drum below is rough **tan and brown fieldstone**, topped by a smooth cream band (a fascia or cornice) where the glass begins. A small cap or vent sits at the apex.
- Through the glass at the bottom you see red-orange sandstone rock work of the desert exhibit.

### Materials to blocks

| real | block |
|---|---|
| acrylic panels | `glass` mostly, with 10 to 15 % `white_stained_glass` and a few `light_gray_stained_glass` (the four shades) |
| geodesic frame | `white_concrete` or `smooth_quartz` struts along the triangle edges. At 70 blocks a voxel geodesic is mostly a staircase; draw struts every ~4 blocks along great-circle lines so it reads as triangles from the ground |
| ring wall | `mud_bricks`, `packed_mud`, `granite` and `brown_terracotta` mixed (fieldstone), 10 high |
| cream fascia | `smooth_sandstone` band 1 to 2 high |
| desert inside | `red_sand`, `sandstone`, `red_sandstone` rock work, `cactus`, `dead_bush` |
| Kingdoms of the Night | below ground, `water` swamp, `mangrove_roots`, `verdant_froglight` dim moonlight, very low light on purpose |
| Lied Jungle | 24-tall `glass` and `light_gray_concrete` shell, `jungle` trees inside, a 15-block waterfall |

### Recommended scale

1:1. A 35-radius dome on a 10-high drum is 42 blocks tall, well under the ceiling. Build Kingdoms of the Night as a single dark room under the dome, 8 blocks deep, reached by a stair; it gives the zoo an interior without new land. The Lied Jungle is optional: a shell 80 x 79 x 24 next door, or leave it out and plant a jungle tree clump where it would be.

---

## 3. Bob Kerrey Pedestrian Bridge

| item | value | source |
|---|---|---|
| crosses | the Missouri River, from the Omaha RiverFront (Nebraska) to Tom Hanafan River's Edge Park, Council Bluffs (Iowa) | Wikipedia |
| type | cable-stayed footbridge (also bikes) | Wikipedia, OSM tags |
| total length | **3,000 ft (910 m)** | Wikipedia, NPS |
| main span | **506 ft (154 m)**; OSM pylon nodes are 151 m apart | Wikipedia, OSM |
| clearance | **52 ft (16 m)** above the river | Wikipedia |
| pylons | **two, 200 ft (61 m)** tall | Wikipedia |
| cables | **80** (secondary source only) | Only In Your State |
| deck width | not published in anything found. The OSM `man_made=bridge` outline is **~5 m wide** (measured at several points; rough, traced from Bing) | OSM |
| deck surface | concrete | OSM tags |
| opened | 28 September 2008 | Wikipedia |
| designer | HNTB (lead designer named as Ted Zoli in Wikipedia, Hans Hutton in Modern Steel) | Wikipedia, search |
| 2025 extension | the "Baby Bob" ramp to 10th Street downtown opened 21 March 2025 | NPS |

### Plan shape (OSM way 454976793, measured)

The whole structure covers **~614 m E-W x ~326 m N-S**. Read west to east:
1. **Omaha end:** the deck comes off the RiverFront in a **tight hook**, a loop of ~30 m radius that turns back on itself (a ramp gaining height).
2. **Main body:** an almost straight, very gently curved run east, with the **west (Nebraska) pylon** at the west bank and the **east pylon** 151 m further east. This straight stretch is the main span.
3. **Iowa end:** past the east pylon the deck **sweeps south-east in a long, broad curve** (radius roughly 200 m) and comes down to the Iowa park.

So the "S" is: hook at the Omaha end, straight across the channel, long opposite curve on the Iowa side. Livability notes the curves are made of straight steel segments set at small angles, which suits block building.

### River and banks (OSM)

At the bridge's latitude the mapped river is **~220 m wide** (bank to bank). The west pylon stands on the Omaha bank (~11 m inland of the mapped bank line). OSM puts the east pylon inside the mapped channel, ~80 m off the Iowa bank; the 2025 photo shows its base right at the water's edge. The west bank is a parkland lawn with concrete paths and an amphitheatre-like seating ring; the Iowa bank is low and wooded.

### Pylons and cables (from the two Commons photos)

- Each pylon is a **single slender white mast**, rectangular in section, tapering slightly, not an A-frame and not an H. The deck passes **alongside** each mast, not through it.
- The top few metres of each mast are a **darker cable-anchor head with vertical slots** (looks dark grey/black).
- Cables fan out from the mast head in **both directions** (to the main span and the back span), in two near-vertical fans, a dozen or more per side per pylon. Cables are thin and pale grey.
- The deck is a thin steel edge girder, white/light grey, with a **light open railing** (looks like mesh panels with a top rail). Undersides show regular cross beams.
- At night the bridge is lit (widely photographed; colour scheme not documented in sources found).

### State line

Several visitor guides say there is a **state line marker on the deck**, where people stand with one foot in each state. Sources disagree on where (midpoint, "slightly beyond the half-mark", "three-quarters of the way"). The legal line follows the river, so it falls over the channel, inside the main span. Exact marker design and text: **not verified**. Recommendation: a plain `polished_andesite` strip across the deck at the middle of the main span, with a sign reading "NEBRASKA | IOWA". Don't invent state colours for the marker.

### Materials to blocks

| real | block |
|---|---|
| masts | `white_concrete` 3 x 2 section, `smooth_quartz` faces, top 5 blocks `polished_deepslate` with `iron_bars` slots |
| cables | `chain` is too heavy for 61 m runs; use `end_rod` or thin `iron_bars` lines stepped along each stay; 8 to 10 stays per fan per side reads fine |
| deck | `smooth_stone_slab` walkway 5 wide, `white_concrete` edge girder, `iron_bars` or `glass_pane` railing |
| lights | `sea_lantern` under the rail every 8 blocks |
| river | `water` 4 to 6 deep, `mud`/`sand` bottom, a sandbar or two |

### Recommended scale

Main span and pylons 1:1: **154 blocks between pylons, masts 61 tall, deck 16 above the water**. All of that fits under the ceiling. Compress the river from 220 to ~170 so the pylons sit right on the banks, and cut the approach curves: keep the Omaha hook as one ~25-radius loop that ramps up 16 blocks, and replace the long Iowa curve with a shorter bend of ~60 blocks down to an Iowa lawn. Total bridge in the world: ~300 blocks of deck instead of 910.

---

## 4. West Dodge Expressway (the elevated section)

| item | value | source |
|---|---|---|
| route | US 6, "West Dodge Road Expressway" | OSM |
| elevated extent | twin viaducts from the **I-680 interchange (about 106th St) to about 122nd St**; OSM viaduct ways run from 96.0798 W to 96.1044 W, **~2.0 km**. Press says "I-680 to 124th". It **bypasses the 114th and 120th St intersections** | OSM, OPPD/Hawkins, AARoads |
| west of 124th | not elevated. Out past 132nd, 144th and 156th the expressway is an at-grade/depressed freeway; OSM shows West Dodge passing **under** 144th St (layer -1) | OSM |
| decks | **two separate bridges, one per direction**, each **3 lanes**, deck width **49.9 ft (15.2 m)** | NBI S006 36428B, OSM, Roads & Bridges |
| length (WB bridge) | 5,215.9 ft (1,590 m), **40 spans**, longest span 169.9 ft (51.8 m); mean span ~40 m | NBI |
| superstructure | prestressed concrete stringer/multi-beam (girders) | NBI |
| height | **40 to 45 ft (12 to 14 m)** above at-grade West Dodge Road | Roads & Bridges (40), OPPD/Hawkins (45) |
| below | local West Dodge Road at grade (4 lanes under the bridge per NBI) with frontage roads alongside | NBI, Roads & Bridges |
| piers | **hammerhead piers on narrow columns**; the column shape was changed **from rectangular to octagonal**; squeezed into the strip between West Dodge and the frontage roads | Roads & Bridges |
| finish | three-tone coloured coating on selected girder faces and the barriers; retaining walls textured and coloured to look like **natural limestone**; decorative lighting along the outer faces of both bridges, floodlights on the piers; berms, terrace walls and pavers underneath | Roads & Bridges |
| grade | up to 6 % on part of the length | Roads & Bridges |
| dates | built 2003 to 2006 (NBI year 2004); WB elevated lanes opened 27 July 2006, EB 13 October 2006 | NBI, AARoads |
| centreline spacing | the two decks are ~28 to 60 m apart centre to centre in OSM, wider near the ramps | OSM |

Not found: the exact three tones of the coating, barrier profile, light pole model and spacing. From general practice for 2000s NDOR bridges: single-slope or F-shape concrete barrier, about 1 m tall, light poles on the barrier. Mark those as defaults.

### Materials to blocks

| real | block |
|---|---|
| deck and girders | `smooth_stone` deck, `light_gray_concrete` girder fascia with a `stone_bricks` / `andesite` / `tuff` three-tone band (the colours are unknown; pick three warm greys) |
| roadway | `gray_concrete`, lane lines `white_concrete` (dashed), edge line `yellow_concrete` on the left shoulder |
| barrier | `smooth_stone_slab` on `light_gray_concrete`, 1 high plus slab |
| piers | octagonal column ~2 x 3 (`light_gray_concrete` with chamfered corners in `stone_stairs`), hammerhead cap 15 wide in `smooth_stone` |
| light poles | `iron_bars` pole 6 high on the barrier, `lantern` or `sea_lantern` arm every 20 blocks; pier floodlights as `sea_lantern` set in the berm |
| under-bridge | `cut_sandstone` / `smooth_sandstone` limestone-look retaining walls, grass berms, a 4-lane at-grade road with `gray_concrete` |

### Recommended scale

Plan 1:1 for the cross section: **two 15-wide decks, 12 blocks above ground, piers every 40 blocks**. Length compressed to ~120 to 160 blocks (three or four spans) so it carries the visitor east from the Millard zone and ramps down at each end. Height 12 is honest and fits easily.

---

## 5. Millard water tower (and the Boys Town one)

| item | Millard Water Tower | Boys Town Water Tower |
|---|---|---|
| where | 14405 Q Street (144th and Q), old Millard; 41.20497 N, 96.13934 W | 14115 (address number only in OSM), near 140th and Dodge; 41.25859 N, 96.13421 W |
| from Millard North (1010 S 144th St) | **~5.1 km south**, 134 m east | **~1.1 km NE** (563 m E, 903 m N) |
| operator | Metropolitan Utilities District (MUD); MUD put out a repainting contract (WP2019) | OSM, ConstructConnect via search |
| footprint | OSM outline ~19 x 20 m (circle of the legs) | OSM ~18 x 18 m |

### What the Millard tower looks like (Commons, March 2025)

- **Multi-leg ("multi-column") tower** with an **ellipsoidal tank**: a squashed sphere, wider than tall (about 1.7 : 1 in the photo), all white.
- **Six or so straight tubular legs** around the tank, plus a **wider central riser pipe** under the middle, with diagonal tension rods between the legs.
- A **catwalk balcony ring** with a light railing around the tank's equator, where the legs meet it.
- A small **railing and vent at the very top** of the tank.
- **MILLARD** in plain black capital sans-serif letters on the tank, just above the balcony, running about a third of the way round.

Height and capacity: **not found** in any source. From the photo, the tank is ~18 m wide (taking the OSM leg circle as the tank's width) and ~10 to 11 m tall; legs are hidden by trees, so total height is a guess, likely in the 35 to 45 m range typical for this tower type. Build height in-world: **~36 blocks to the top** (legs 24, tank 11, rail 1). Mark it as an estimate.

### Blocks

| part | block |
|---|---|
| tank | `white_concrete` ellipsoid, radius 9 horizontally, 5.5 vertically |
| legs and riser | `white_concrete` 1x1 legs (6 around radius 8), `smooth_quartz` 2x2 riser in the middle |
| tension rods | `iron_bars` diagonals between legs (or skip; they barely read) |
| balcony | `smooth_quartz_slab` ring at the equator with `iron_bars` rail |
| lettering | `black_concrete` block letters 3 tall, "MILLARD", on the side facing the arrival path (letters read correctly only from outside; mind the mirror note in docs/builds/README.md) |
| top | small `iron_bars` rail ring and a `lightning_rod` |

---

## 6. Suggested extras (pick 4 to 6)

1. **The Old Market and Howard Street.** Omaha's best known neighbourhood: a few blocks of 1880s to 1910s brick warehouses between 10th and 13th Streets, Farnam to Jackson, two to six storeys (the P.E. Iler Block is six, the Morse-Coe Shoe warehouse five, the Windsor Hotel three). Turn-of-the-century **brick streets**, iron canopies over the sidewalks, cast-iron storefronts, metal cornices, the plant-filled Passageway and horse-drawn carriages. In blocks: a 120 x 60 street of `bricks`, `red_terracotta` and `brown_terracotta` fronts 3 to 6 storeys (5 blocks each), `iron_bars` canopies, a `packed_mud`/`bricks` road (Wikipedia says brick; `cobblestone` reads too grey). About 400 m SE of the Mutual tower in real life. Source: Wikipedia Old Market.
2. **Gene Leahy Mall and the slides.** The park directly in front of the Mutual tower: 9.6 acres, five blocks from 13th to 8th Street (OSM ~549 x 105 m), redesigned by OJB and reopened July 2022 with a pavilion, lawn and waterfront walk. Its pair of **steep metal slides from 1982** survived the redesign and are the thing every Omaha kid remembers; three small slides were added next to them. Slide length was not published anywhere found; build them as two parallel 2-wide chutes about 12 blocks long down a grassy bank (`iron_block`/`smooth_quartz` with `light_weighted_pressure_plate`). The lawn doubles as the Mutual tower's plaza, so it costs almost nothing extra.
3. **The Durham Museum (Union Station).** The 1931 art deco Union Pacific station by Gilbert Stanley Underwood, now the city's history museum at 801 S 10th St. OSM footprint **~170 x 45 m**, two levels. Inside, the **Great Hall is 160 x 72 ft (49 x 22 m) under a 60 ft (18 m) ceiling**, with six 13 ft chandeliers, terrazzo floors, black and blue Belgian marble, gold and silver leaf trim and ten tall plate glass windows. Exterior material and colour were not confirmed in text (photos show a pale stone or terracotta deco block; verify). A walkable Great Hall at 1:1 is a strong interior for an otherwise outdoor POI. Sources: Wikipedia, durhammuseum.org.
4. **Charles Schwab Field (the College World Series).** Opened 2011, 24,505 seats (expandable to 35,000), lines 335 ft (102 m), centre 408 ft (124 m), diamond aimed south-east. OSM site ~213 x 213 m, about 1 km north of the Mutual tower. Home of the NCAA Men's College World Series, which is what the rest of the country knows Omaha for in June. Too big to build whole: a 1:1 infield with a slice of the bowl and one light tower, ~110 x 110, or just the light towers and a scoreboard on the horizon. Source: Wikipedia.
5. **First National Bank Tower (and the skyline behind the Mutual tower).** 193 m, 45 storeys, finished 2002 by Leo A Daly, granite facade, a central tapering shaft with an upward-curving base on its east side; OSM plan ~51 x 33 m. Until 2026 it was the tallest building in Nebraska, so the old skyline and the new one stand side by side. Add **WoodmenLife Tower** (146 m, 30 storeys, 1969, white, OSM ~40 x 32 m, "WoodmenLife" lit sign on top) and the **Union Pacific Center** (93 m, 19 levels, OSM ~80 x 84 m, the UP shield on the facade, visible in the August 2026 photo) as cheap `volume()` blocks from `city.js`. At V = 0.45: FNB 87, Woodmen 66, UP Center 42 blocks.
6. **Joslyn Art Museum.** Opened 1931, art deco with Egyptian and Nebraska Capitol motifs, clad in **Georgia pink marble**, at 2200 Dodge St; Norman Foster's 1994 wing used the same marble; Snøhetta's cloud-like Hawks Pavilion (42,000 sq ft) opened September 2024. OSM complex ~154 x 98 m. Pink marble is rare enough in Omaha that one block of `pink_terracotta`/`polished_granite` deco front reads instantly. ~900 m west of the Mutual tower, so it can sit on the west edge of downtown. Source: Wikipedia.

Recommendation: 1, 2 and 5 are near-free (they share the downtown plot and use `city.js`). Add 3 if an interior is wanted, 4 only as skyline props. 6 is the lowest priority.

---

## 7. Compressed district layout

### Real geography (OSM, straight-line from Millard North)

| landmark | E of MNHS | N of MNHS |
|---|---|---|
| Boys Town water tower | 0.6 km | 0.9 km |
| Millard water tower | 0.1 km | **-5.1 km** |
| expressway viaduct (west end / east end) | 3.1 km / 5.1 km | 1.4 km |
| Mutual tower | 17.2 km | 0.9 km |
| Desert Dome | 17.8 km | -2.8 km (3.6 km south of the Mutual tower) |
| Bob Kerrey bridge, west pylon | 18.2 km | 1.7 km (1 km NE of the Mutual tower) |

The zoo is south of downtown, not between Millard and downtown. The collage below still puts it between the expressway and downtown so the walk stays a single west-to-east line, which is the brief. A sign or AI Evan line should not say the zoo is "on the way downtown".

### Proposal: one strip, 768 x 288 blocks, west to east

Engine reminder: **+x is WEST**, so the west end of Omaha is high x. +z is south. The visitor arrives at Millard North (as today) and walks east (toward x = 0).

```
 x: 767                      568   470      370   290        120          0
    |  ZONE A  Millard        | B  |  C     | D   |   E downtown |  F river |
    |  North HS (existing     |expr| zoo    |     |  Mutual twr  |  bridge  |
    |  build, 200 x 268)      |way |  dome  |Old  |  + mall      |  + river |
    |  + water tower (SW)     |    |        |Mkt  |  + skyline   |  + Iowa  |
    +---------------------------------------------------------------------+
```

| zone | x range (width) | contents | notes |
|---|---|---|---|
| A Millard | 568..767 (200) | the existing Millard North build unchanged, dropped in at x offset 568, z 0..267 (its street, 144th St, lands at x 568..577 on its east side). The **MILLARD water tower** (~20 x 20) in the SW corner beyond the turf stadium, x ~700, z ~255 | the module's own `build(s)` can be called with a sub-stamper; spawn stays on 144th St |
| B West Dodge | 470..567 (98) | two elevated decks 15 wide at y 12, running E-W along z ~40..90, three spans on octagon-column hammerhead piers at 40 spacing; ramps come down at both ends; at-grade Dodge and frontage roads underneath | the visitor's path east: climb the west ramp from 144th St, ride the deck, come down at the zoo |
| C Zoo | 370..469 (100) | Desert Dome 1:1 (70 dia, 42 tall) on its stone drum at z ~100..170, Kingdoms of the Night room below; zoo gate and a few jungle trees standing in for the Lied Jungle to the south | dome is the tallest thing west of downtown; visible from the expressway deck |
| D Old Market | 290..369 (80) | Howard St: two facing rows of 3 to 6-storey brick warehouses, brick road, iron canopies, ~80 long | the transition into downtown |
| E Downtown | 120..289 (170) | Mutual tower: podium 81 x 86, shaft ~35 x 70, compressed to 92 tall, facing east onto Gene Leahy Mall (lawn ~60 x 100 with the twin slides). FNB Tower, WoodmenLife and UP Center as `city.js` volumes behind (west and north). Optional Durham Great Hall as a building at the south edge | heights at V = 0.45; same trick as `sf-city.js` |
| F River | 0..119 | RiverFront lawn and the Omaha end of the bridge only; the river and main span do not fit in 120 | see the two options below |

The bridge does not fit at 1:1 inside 120 blocks. Two options:

- **Option 1 (recommended): widen the plot to 900 x 288.** Zone F becomes x 0..251 (252 wide): Omaha bank and hook ramp x 200..251, west pylon at x 200, river x 30..200 (170 wide), east pylon at x 46, Iowa bank and a short bend down to a lawn at x 0..45. Main span 154 at 1:1, masts 61, deck 16 over water.
- **Option 2: keep 768 and run the bridge north-south** along the east edge (the real bridge runs E-W, so this rotates it; only do it if the plot size is a hard limit).

### Size check

Plot 900 x 288 is ~259,000 columns, about 4.8 times today's Omaha plot (200 x 268) and ~4.3 times Bilibili (306 x 195), the largest current POI. Most of it is lawn, road and water, which is cheap, and the heavy parts (Millard North, the Mutual tower, the dome) already exist or are single volumes. If load time is a problem, split it into two POIs that share a travel sign: **`omaha-west`** (Millard North, water tower, expressway; ~470 x 288) and **`omaha-downtown`** (zoo, Old Market, Mutual tower, mall, river and bridge; ~430 x 288). The expressway's east ramp would end at a travel sign.

### Height budget (ceiling ground + 96)

| thing | blocks |
|---|---|
| Mutual tower | 92 (compressed) |
| First National Bank Tower | 87 (compressed) |
| WoodmenLife Tower | 66 (compressed) |
| bridge masts | 61 (1:1) |
| Desert Dome | 42 (1:1) |
| Union Pacific Center | 42 (compressed) |
| water tower | ~36 (estimate) |
| expressway deck | 12 (1:1) |
| Millard North | 11 (1:1) |

Mixing 1:1 and compressed heights is the same compromise the SF POI made. The visible order (Mutual > FNB > Woodmen) stays right.

---

## Not verified / open questions

- "Omadong" as a nickname: only a reader comment. Not used officially or by the press.
- Mutual tower: exact plan dimensions (OSM is a rough rectangle), the crown lighting colour, the plaza design, the podium storey count, terrace floors (16 to 18 or 16 to 20).
- Desert Dome: frame material and colour, the actual four panel tints, Kingdoms of the Night depth.
- Bob Kerrey bridge: deck width (OSM says ~5 m), exact cable count (80 is from a travel site), mast section dimensions, state line marker position and design, lighting colours.
- West Dodge Expressway: the three coating colours, barrier and light pole details, whether "40 ft" or "45 ft" is the real height (varies along the 6 % grade anyway).
- Millard water tower: height, capacity, build year, number of legs (photo suggests about six). Total height in this doc is an estimate.
- Durham Museum exterior material and colour.
- Gene Leahy Mall slide length.
- AISC/NSBA, Modern Steel, Dezeen, SAH Archipedia and Structurae pages returned 403 to the fetcher; facts attributed to them come from search snippets.
