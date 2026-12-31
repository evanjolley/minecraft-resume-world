# POI: omaha — Millard North High School, Omaha NE

Status: research complete as far as public sources go. Footprint MEASURED from OpenStreetMap (way 170703707, traced from Bing imagery, so it may predate the 2016 entry addition). No floor plan exists publicly; interiors are defaults. See QUESTIONS-FOR-EVAN.md.

Interiors (2026-12-31 room pass): every room has a door off a hall and is furnished and lit, built from the helpers in `src/builds/poi/millard-rooms.js`. The layout behind the wings is generic, not the real plan: gym, natatorium and auditorium where they were, then a cafeteria and kitchen, library, locker rooms, labs, art, band and choir rooms, weight rooms and an aux gym in the south tail. Each wing has a stairwell at its far end. `node scripts/room-audit.mjs omaha` reports no issues and spec 198 holds it there.

## Sources

- OpenStreetMap way 170703707 (building=school, 1010 South 144th Street), geometry via Overpass API 2026-12-28: https://www.openstreetmap.org/way/170703707
- Wikipedia, Millard North High School: https://en.wikipedia.org/wiki/Millard_North_High_School (address 1010 S. 144th St., 41°15′00″N 96°08′28″W; opened 1978 for grades 9-10, phase two 1981, expansion 2007, renovation finished 2016; Mustangs; blue, silver and green)
- BCDM Architects, "Main Entry / Office Addition & Renovation" (2016, $9,754,000): https://bcdm.net/portfolio/millard-north-high-school (large two-storey building; two adjacent old main entrances replaced by one new entrance "that connects the two stories"; double-height commons with "tall glass panels"; new admin offices; 212-seat, three-way divisible testing centre; connects both wings; five phases over two years with the school open)
- Lund-Ross Constructors (GC for the BCDM job): https://www.lundross.com/education/millard-north-high-school (one-storey admin building razed; new two-storey, 36,000 sq ft connector between the north and south parts of the building, holding admin, nurse, counselling, career centre, the "Mustang Mart" store and three large lecture hall/testing rooms; single secure entry)
- Schemmer (earlier phase, probably the 2007 expansion): https://www.schemmer.com/portfolio/millard-north-high-school/ (24,000 sq ft addition with a cafeteria, six classrooms, two chemistry labs, new parking; renovation of 22 restrooms, all classrooms, the auditorium, a FCS lab, three interior stairwells)
- ConstructConnect project listings for the building (natatorium dehumidification unit, gymnasium bleacher replacement, west loading dock): https://projects.constructconnect.com/details/6729870-mps-nhs-hvac-upgrades-phase-ii-natatorium-dehumidification-unit&find_loc=nebraska-68154 , https://projects.constructconnect.com/details/5213030-gymnasium-bleacher-replacement&find_loc=NE-68154 . So the building has a pool and a main gym with bleachers.
- MPS calendar entries name "MNHS Lecture Hall A", "Lecture Hall B" and "MNHS Turf Stadium": https://mnhs.mpsomaha.org/about/announcements
- Prior session notes: `src/builds/ch1-millard-north.js` header, drawn from four photographs Evan supplied (dusk three-quarter of the entry, elevated wide shot, head-on of the entry, thumbnail). Those photo observations are reused below and marked [photos].

## What is known about the building

| fact | value | source |
|---|---|---|
| storeys | 2 (plus a double-height commons at the entry) | BCDM |
| entry orientation | faces east onto S. 144th St. | ch1 notes, address |
| frontage visible in photos | roughly 420 ft (~128 m) of entry block plus two flanking wings | ch1 notes [photos] |
| wing parapet | about 30 ft (~9 m) | ch1 notes [photos], estimated |
| connector addition | 36,000 sq ft over two storeys, so ~1,670 m² per floor; at a plausible 30 m depth that is ~55 m long | Lund-Ross, depth assumed |
| footprint (OSM) | **153 m E-W x 269 m N-S bounding box, 24,443 m² ground coverage** (~263,000 sq ft on the ground floor alone; with partial second storeys the ~400,000 sq ft in the ch1 notes is plausible but still unpublished) | OSM |
| other spaces | natatorium, main gym with bleachers, auditorium, cafeteria, lecture halls A and B, turf stadium | ConstructConnect, Schemmer, MPS calendar |

## Measured footprint (OSM, 6 m per character, north up, 144th St. on the right/east)

```
   ........#####.............      <- north tail (~32 x 20 m)
   ........#####......######.
   #################..######.
   #########################.      <- NORTH BLOCK: ~153 m E-W x ~95 m N-S,
   #########################.         the main two-storey mass; the east face
   #########################.         (x=152 m, along 144th St.) is where the
   #########################.         entry is
   #########################.
   #########################.
   .########################.
   .#################.#######      <- diagonal SE edge (the angled corner)
   .###############..........
   .#############............      <- SOUTH TAIL: ~55-80 m wide, ~190 m long,
   .############.............         stepping narrower to the south (gym,
   ...##########.............         natatorium, auditorium and athletics
   ...##########.............         are the likely tenants; not confirmed)
   ..#############...........
   ..######..................      <- south stub (~33 x 27 m)
```

Key vertices (metres from the SW corner of the bounding box, E then N): north block 0..152 x 157..250; north tails 48..80 x 249..269 and 105..152 x 242..250; south tail 7..89 x 27..157 tapering; south stub 13..46 x 0..54. The angled SE corner runs from (85, 137) to (114, 160).

Which part of the long east face is the 2016 entry pavilion is not certain from OSM. Lund-Ross says the 36,000 sq ft connector joins "the north and south areas of the building", which fits the waist where the north block meets the south tail, around N 140..160 on the east side. Default the entry there.

## Signature features (what makes it read as Millard North)

From [photos] and BCDM:
1. The entry pavilion: a tall block with a flat canopy cantilevering over the doors, carried on two square columns.
2. The two-storey glass curtain wall of the commons behind it ("tall glass panels").
3. Red brick piers framing the glazing.
4. Long, low, two-storey wings either side: tan precast panels over a red brick base, horizontal ribbon windows.
5. A dead-flat roofline (flat roofs, rooftop units) and the strong horizontal of the whole elevation.
6. Mustang blue, silver and green as accent colours (signage, doors, banners).

## Materials to Minecraft 1.21 blocks

| real | block(s) |
|---|---|
| red brick piers and wing base | `bricks` (accent course `red_terracotta` or `granite` is too pink; stay with `bricks`) |
| tan precast panels upper wings | `smooth_sandstone`, joint lines in `sandstone` or `cut_sandstone` every 4 blocks |
| precast coping / parapet cap | `smooth_stone_slab` |
| curtain wall glass | `light_gray_stained_glass_pane` in a grid of `iron_bars` is too busy; use `glass_pane` panels with `light_gray_concrete` mullions every 2 blocks, transoms every 3 |
| canopy | `smooth_quartz_slab` underside lit by `sea_lantern` set flush; fascia `white_concrete` |
| canopy columns | `light_gray_concrete` 1x1 (or 2x2 at 1:1) |
| aluminium storefront doors | `iron_door` pairs |
| commons floor | `polished_diorite` with `blue_terracotta` and `lime_terracotta` inlay bands (school colours) |
| corridor floor | `white_terracotta` checker with `light_gray_terracotta` (VCT tile) |
| lockers | `blue_concrete` wall with `iron_trapdoor` faces |
| gym floor | `stripped_birch_log` / `birch_planks`, court lines `white_carpet` is wrong (carpet sits on top); use `smooth_quartz` inlay lines |
| pool | water over `light_blue_concrete`, lane lines `blue_concrete` |
| turf stadium | `green_concrete` is too saturated; use `moss_block` field with `white_concrete` yard lines, `red_terracotta`/`brick` running track is wrong for a turf stadium with no confirmed track colour, so use `brown_terracotta` track as the neutral default |
| parking | NOT BUILT (Evan's earlier instruction, ch1 header: "dont rebuild the parking lot") |
| drop-off loop | `gray_concrete` with `white_concrete` kerb paint, `smooth_stone` sidewalks |
| lawn and trees | grass, `oak` and `birch` saplings grown as vanilla-shape trees; honey locust is typical of Omaha schools but is not a Minecraft tree, so use small oaks |

## Recommended scale

1 block = 1 m. Reasoning: the earlier build compressed plan 2.8:1 against elevation to fit a 66 x 63 plot. As a standalone POI the space is no longer the constraint, and 1:1 keeps doors, corridors and the commons walkable without stretching. Storey height 4.5 m in real life rounds to 5 blocks per storey (4 air + 1 slab), so the wings top out at 10 + 1 parapet = 11 blocks and the commons glass runs 10 blocks tall.

The full footprint at 1:1 is 153 x 269, about 24,000 ground columns plus a second storey: buildable, but most of it is gym and classroom box nobody photographs. Recommended: build the **north block and the entry waist at full 1:1 size (153 x ~120)**, with a real interior only in the commons, one corridor each way and the gym; stop the south tail as a solid shell ~60 blocks long that dissolves into trees. If the budget allows, build the whole outline as shell.

Space needed: about 190 x 180 blocks including lawn, the drop-off loop on 144th St. and the edge of the turf stadium.

## Site plan (plan view, north up, real orientation; entry faces EAST)

```
                N
   +------------------------------------------------------------+
   |   lawn / trees                                             |
   |  +---------------------------------+                       |
   |  |   NORTH WING (2 st, 60 x 22)    |                       |
   |  |   classrooms over brick base    |-----+                 |
   |  +---------------------------------+     |                 |
   |  [gym + bleachers]  [natatorium]   | ENTRY|  canopy   drop-|
   |  (behind, 40x30)    (behind,30x25) | PAVI-|=====>    off   | S. 144th St
   |                                    | LION |  columns  loop |  (east edge)
   |  +---------------------------------+ +COM-|                |
   |  |   SOUTH WING (2 st, 60 x 22)    | MONS |-----+          |
   |  +---------------------------------+     |                 |
   |   turf stadium edge (light poles only, south)              |
   +------------------------------------------------------------+
```

The visitor should arrive from the east (144th St. side) so the first view is the real one. If the hub forces a different arrival direction, rotate the whole site, do not re-face the building.

## Block-by-block plan

Coordinates: x runs south to north along the front (0..127), z runs east to west into the building (0 = street kerb), y = 0 is ground.

### Front (east) elevation, read left (south) to right (north)

```
y11  ======= south wing parapet =======|  PAVILION  |======= north wing parapet =======
y10  sss sss sss sss sss sss sss sss sss|  ######### |sss sss sss sss sss sss sss sss sss
y8   ggg ggg ggg ggg ggg ggg ggg ggg ggg|B gggggggg B|ggg ggg ggg ggg ggg ggg ggg ggg ggg
y6   sss sss sss sss sss sss sss sss sss|B gggggggg B|sss sss sss sss sss sss sss sss sss
y5   bbb bbb bbb bbb bbb bbb bbb bbb bbb|B gggggggg B|bbb bbb bbb bbb bbb bbb bbb bbb bbb
y3   ggg ggg ggg ggg ggg ggg ggg ggg ggg|B ==CANOPY= B|ggg ggg ggg ggg ggg ggg ggg ggg ggg
y0   bbb bbb bbb bbb bbb bbb bbb bbb bbb|B  C DD  C  B|bbb bbb bbb bbb bbb bbb bbb bbb bbb
     x0 ............................ x53 54 ...... 73 x74 ........................... x127
s = smooth_sandstone panel, b = bricks, g = glass_pane ribbon (2 tall), B = brick pier (2 wide),
C = canopy column, D = iron_door pair, # = pavilion parapet (white_concrete band, y 12..13)
```

- Wings: x 0..53 and x 74..127, depth z 4..26 (22 deep). Brick base y 0..1, ribbon window y 2..3, brick spandrel y 4..5, upper ribbon y 6..8 (windows 3 tall), sandstone y 9..10, slab cap y 11. Window bays every 4 blocks: 3 glass + 1 `smooth_sandstone` mullion.
- Pavilion: x 54..73 (20 wide), pushed forward to z 0..2 beyond the wings, height to y 13 (two storeys plus the commons volume). Brick piers 2 wide at x 54..55 and 72..73 full height. Between them, curtain wall: `glass_pane` with `light_gray_concrete` mullions every 3 blocks and transoms at y 4 and y 9.
- Canopy: slab at y 4, x 56..71, cantilevering out to z -6, on two 1x1 `light_gray_concrete` columns at x 59 and x 68, z -5. Underside `smooth_quartz_slab` (top half), `sea_lantern` at x 60, 64, 67 flush in the soffit.
- Doors: two `iron_door` pairs at x 61..62 and 65..66, z 2, buttons both sides.
- Name: the school name in block letters on the pavilion parapet band, `blue_concrete` letters on `white_concrete`, y 11..13 (mind the mirror warning in docs/builds/README.md; signs are safer).

### Commons (interior, behind the pavilion)

```
  z0  glass curtain wall --------------------------------
  z3  | entry vestibule (2 sets of doors)               |
  z6  |                                                  |
      |   DOUBLE-HEIGHT COMMONS (20 x 18, open to y 12)  |
      |   tables (oak fence + oak pressure plate)        |
      |   stair up to a balcony on the south side -----> |  balcony y 5, glass rail
  z24 | admin office (W of commons)  | testing centre    |
      | front desk: polished_andesite counter            |  (3 rooms, 212 seats, foldable walls
      +---------------------------------------------------+   = oak trapdoors as partitions)
  north wing corridor <--- links at y0 and y5 ---> south wing corridor
```

- Floor `polished_diorite`, inlay bands in `blue_terracotta` + `lime_terracotta` + `light_gray_terracotta` (blue, green, silver).
- Balcony on the second floor at y 5 wraps the west and south sides, `glass_pane` rail, so the two storeys connect visually (the BCDM brief).
- Lighting: `sea_lantern` grid in the ceiling at y 12, every 5 blocks.
- Mustang Mart: a small shop window off the commons (a `barrel`-lined counter).

### Wings interior (default, not from a plan)

Double-loaded corridor 4 wide along the wing, classrooms 8 x 9 either side, doors every 9 blocks. Lockers on corridor walls. One classroom on the north wing kept as the "IB room". Gym (40 x 30, 10 tall, bleachers of `oak_stairs`) and natatorium (30 x 25) behind the wings, reachable but plain.

## Omaha touch (optional)

One small vignette on the approach, not a second building: a short stretch of Old Market streetscape (red `bricks` 3-storey warehouse front, `iron_bars` cast-iron canopy over the sidewalk, `cobblestone` road, `lantern` on `iron_bars` posts), or the Henry Doorly Zoo Desert Dome as a glass geodesic hemisphere on the horizon (`glass` with `white_concrete` struts, radius ~16). The Old Market is cheaper and reads instantly as "Omaha" to anyone who has been. Pick one.

## Evan's role here

He grew up in Omaha and went to Millard North High (Millard Public Schools all the way through). He was headed to the University of Nebraska until the summer before senior year, when a Boys Nation counsellor talked him into applying to Harvard. First business in high school was a pet-sitting company to raise $3k for a soccer trip to Italy. Nothing else about what the school was like for him is in the corpus.

## Verified (real GPU, 2026-12-28)

Shots: `shots/omaha-*.png`, taken with ANGLE Metal by `test/99-poi-verify-shots.spec.js` (four high corners, arrival, canopy, commons, gym, stadium).

Matches the research:
- Entry faces east onto S. 144th St.; the visitor arrives on the street looking west at it.
- 2016 entry pavilion with the flat canopy on two square columns, two-storey glass commons behind it, brick piers framing the glazing.
- The connector at the waist joins the north block and the south wing; both wings are two storeys, brick base under tan precast with ribbon windows, dead-flat roofline with rooftop units.
- Gym with bleachers and a natatorium (pool with lane lines) behind the north wing, auditorium further back, turf stadium to the south, no parking lot.

Fixed in this pass:
- The gym photographed black: its lamps were flush in a 14-high ceiling, which leaves block light 1 on the floor. Gym and natatorium lights now hang low on rods.

Intentional simplifications: the south tail is a shell; interiors past the commons are defaults (no public floor plan).

## Neighbours and skyline (rebuild pass, 2026-12-30)

The stadium scoreboard was a one-block sheet on two posts. It is now a
cabinet three deep, with two lit digit panels and a lamp row that read at
night. No new facts about the school were added.
