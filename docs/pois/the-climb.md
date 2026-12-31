# POI: the-climb — a parkour climb through Evan's other interests

Status: design complete. This is not a real place, so the "research" is the corpus (what Evan actually likes), the physical references each stage borrows from, and the jump physics already measured in this engine. Stage art stays abstract: team colours and shapes, never logos or crests.

## Sources

- Corpus (private, summarised): Minecraft since 2011 (username in the private corpus); returns to Cornhusker Boys State to volunteer every year; Boys Nation; podcasts; cycled all over New York on Citi Bikes; looking forward to hiking; Arsenal, Nebraska college football, the Chiefs, the Warriors; a few years of piano, quit, regrets it; the Iowa rivalry as a running joke.
- Cornhusker Boys State: https://cornhuskerboysstate.org (American Legion programme since 1938, held at the University of Nebraska-Lincoln; eight towns named Bunker Hill, Valley Forge, Yorktown, Gettysburg, Alamo, Manila Bay, Bataan, Belleau Wood; elections for governor; a visit to the state capitol)
- Nebraska State Capitol (Bertram Goodhue, 1922-32): https://en.wikipedia.org/wiki/Nebraska_State_Capitol (a 400 ft / ~122 m tower on a low square base, a gold-tiled dome topped by the bronze "Sower" statue)
- Memorial Stadium, Lincoln: https://en.wikipedia.org/wiki/Memorial_Stadium_(Lincoln) (opened 1923; sellout streak since 1962)
- University of Nebraska official colours: https://ucomm.unl.edu/brand/colors (scarlet #D00000, cream #F5F1E7)
- Citi Bike: https://en.wikipedia.org/wiki/Citi_Bike (launched 27 May 2013; the bikes and docks are Citi blue; docks are a long rail of kiosks)
- Golden State Warriors: their logo features the San Francisco-Oakland Bay Bridge (https://en.wikipedia.org/wiki/Golden_State_Warriors); colours royal blue and gold.
- Kansas City Chiefs: red and gold, arrowhead motif (https://en.wikipedia.org/wiki/Kansas_City_Chiefs).
- Arsenal: red with white sleeves, cannon emblem (https://en.wikipedia.org/wiki/Arsenal_F.C.). Use red and white only.
- Minecraft history: Evan started in 2011, the year of Beta 1.3-1.8 and the 1.0 release (18 Nov 2011): https://minecraft.wiki/w/Java_Edition_1.0.0
- Jump physics: measured in this engine and recorded in `src/builds/ch6-the-climb.js` (walking: flat gap 2, up-one gap 1; sprinting: flat gap 3 safe (4 lands 0.19 past the lip, too tight), up-one gap 2). The rules below follow it exactly.

## Design rules (fair, measured)

| tier | allowed | why |
|---|---|---|
| stages 1-2 | walking jumps only: flat gaps <= 2, rising gaps <= 1 | anyone who has never pressed sprint gets started |
| stages 3-8 | sprint: flat gaps <= 3, rising gaps <= 2 | the real Minecraft parkour feel |
| everywhere | no 4-gaps, no neo/ladder tricks, no blind jumps | fair to first-time visitors |
| checkpoint | at the end of every stage, a lit landing with a respawn anchor in its floor | in easy mode, falling never costs more than one stage |
| height | 7 blocks per stage, 9 stages, summit at y ~63 | inside the 64-block air budget (ground 136, ceiling 200) |

## Easy and hard (src/climbRun.js)

Evan, 2026-12-30: choose easy or hard at the start; no catcher blocks under the sections in either mode.

- **Choosing.** Two standing oak signs on the gravel just in front of the start pad, reading Easy and Hard, facing the walk in. Right-click one to start a run in that mode; the checkpoint goes back to the start. Clicking a sign again later starts over, which is also how you switch. A trip into the climb (hub sign, /tp, AI Evan) clears the run, so every visit starts at the signs. Before any choice the course behaves as hard.
- **Checkpoints (easy).** Every landing (the lit square a stage ends on) has a respawn anchor set flush into its floor, so it never blocks a jump. Right-click it and it becomes your checkpoint: the action bar says "Checkpoint set", with the anchor's place sound and a puff of its particles. In hard mode the anchor only says "No checkpoints in Hard mode".
- **Falls.** The route never goes down, so a body in the air more than two blocks under the last block it stood on has missed. It is put back on its checkpoint (easy) or the start pad (hard), in the middle of the pad, velocity zeroed, facing the stage's first jump. That happens before fall damage could start, so a miss costs time and never health, in adventure and survival alike. Falls from ground level (walking into the moat) do not count. Creative, spectator and flying players are left alone.
- **No catchers.** The water nets dug into each island under the route are gone, and so is the pool under stage 1. The moat at ground level stays: it is the landscape and the dive pool under the summit's board. Once you stand on the summit the run is done and falls are free, so the dive works; landing back on the ground starts a fresh attempt in the same mode.
- **No teleport bugs.** The reset is the same in-world move /tp uses (src/main.js movePlayer: same dimension, fall tracking cleared, floor hold), not a trip, so it never fades, never changes world, never tells AI Evan you travelled. It does nothing during a trip's fade, while the floor hold has you, or while dead. A reload mid-run saves your checkpoint (or the start) as your position, so you come back on it even if you were mid-air. test/192-climb-modes.spec.js proves all of this.

Shots (real GPU): `shots/climb-mode-signs.png` (the signs from the walk in) and `shots/climb-checkpoint-anchor.png` (an anchor just after it was set).

## Recommended scale and form

1 block = 1 m for the platforms (that is what jump physics is calibrated to). A spiral round a central mast, about 40 x 40 at the base, as ch6 already does; each stage occupies a quarter turn. The mast carries a colour band per stage so the whole climb reads from the hub as a striped tower of Evan's interests.

```
plan view, 40 x 40, spiral climbs counter-clockwise
   +--------------------------------------+
   |   S3 citi bike rail      S4 piano    |
   |        \___________________/         |
   |   S2   |                  |    S5    |
   |  boys  |     MAST         |  podcast |
   | state  |  (colour bands)  |   mic    |
   |   S1___|__________________|___S6     |
   |  2011        S8 teams   S7 hike      |
   |  start   S9 SUMMIT on top of the mast|
   +--------------------------------------+
```

## Stages, bottom to top

### Stage 1 (y 0..7): Since 2011 — the start, walking only

- Old-school Minecraft: `cobblestone`, `oak_planks`, `gravel`, `grass_block`, `oak_log`, a `crafting_table` at the start and a dirt hut. No modern blocks on this stage at all, as a nod to playing since 2011.
- Jumps: 2-block flat gaps and 1-block rises, eight jumps.
- A sign at the start: "since 2011", plus his Minecraft username only if Evan approves (see questions).

### Stage 2 (y 7..14): Boys State — walking only

- A miniature of the **Nebraska State Capitol** tower as the stage's backdrop: square base in `smooth_sandstone` (Indiana limestone look), tower 4 x 4 rising to a `gold_block` dome with a tiny `gold_block` figure on top for the Sower. 14 blocks tall.
- Platforms are eight small "town" pads, each with a banner pole: Bunker Hill, Valley Forge, Yorktown, Gettysburg, Alamo, Manila Bay, Bataan, Belleau Wood (signs, not art). The path visits all eight.
- Palette `smooth_sandstone`, `white_concrete`, `blue_concrete` (American Legion blue), `gold_block` accents.

### Stage 3 (y 14..21): Citi Bike — sprint begins

- A long, narrow **dock rail** as a balance beam: 1-wide `light_blue_concrete` run, with "dock" posts (`blue_concrete` 1x1x2) every 2 blocks to weave between.
- Jumps between parked "bikes": each bike a 1 x 3 platform of `blue_concrete` with `iron_bars` handlebars and `black_concrete` wheels at either end.
- A kiosk at the checkpoint (`blue_concrete` pillar with a `glass_pane` screen).

### Stage 4 (y 21..28): Piano

- A keyboard laid out as a staircase: white keys `white_concrete` slabs 1 x 3, black keys `black_concrete` raised 1, alternating in the real 2-then-3 grouping.
- If the engine supports `note_block` sounds on landing, each key plays its note so a clean run up the stairs plays a scale. If not, `note_block` blocks as decoration only.
- A gentle stage: mostly 1-block rises with 1-2 gaps. Evan quit piano and regrets it; this stage is short on purpose and can carry a sign like "practise" only if Evan signs off on the wording.

### Stage 5 (y 28..35): Podcasts

- A giant studio **microphone**: a 3x3 `gray_concrete` grille head (`iron_bars` faces) on a `polished_blackstone` stand, with a pop-filter disc (`black_stained_glass` ring). Platforms spiral round the stand.
- A **headphone arch** to jump through: a 1-wide `black_concrete` arc spanning 9 with `gray_wool` ear cups as landing pads.
- An "ON AIR" light (`redstone_lamp` or `red_concrete` + `sea_lantern`) at the checkpoint.

### Stage 6 (y 35..42): Hiking

- A rocky trail: `stone`, `andesite`, `coarse_dirt`, `moss_block`, with a few cypress-like trees (`spruce` narrow) and fog if the engine has it. SF-flavoured: Monterey cypress shapes, golden grass (`hay_block` tufts is too blocky; use `dead_bush` / `short_grass` on `coarse_dirt`).
- Jumps over boulders and up switchback ledges, 2-rises with 1-gaps.
- A trail marker post (`oak_fence` with a `spruce_sign`) at the checkpoint.

### Stage 7 (y 42..49): Football Saturdays — Nebraska and Chiefs

- Nebraska half: `red_concrete` (scarlet) and `white_terracotta`/`smooth_sandstone` (cream) platforms shaped like stadium tiers, a bit of turf (`moss_block`) and white yard lines, a goalpost (`yellow_concrete` H) to jump through.
- Chiefs half: `red_concrete` and `yellow_concrete`/`gold_block`; an arrowhead-shaped landing (a 5-block triangle pointing up the course). No logos.
- Iowa easter egg (optional, Evan's own joke): a single `yellow_concrete` and `black_concrete` platform off to the side marked "Iowa" that is a dead end. Ask before building.

### Stage 8 (y 49..56): Arsenal and the Warriors

- Arsenal: red-and-white platforms (`red_concrete` with `white_concrete` sleeves on the edges), a small "pitch" landing (`moss_block` with white lines). No cannon.
- Warriors: a short **suspension-bridge span** (nod to the Bay Bridge in the Warriors' logo) in `blue_concrete` deck with `yellow_concrete` (gold) cables made of `chain` and two small towers. The run across the deck is the stage's sprint finale.

### Stage 9 (y 56..63): The summit

- A 5x5 platform on top of the mast with a `beacon` (or `sea_lantern` column) visible from the hub.
- A view back to the hub and every POI.
- A reward: a sign or AI Evan line congratulating the climber. Use Evan's voice only from the corpus or his approval.

## Mast colour bands (from the hub, bottom to top)

| y | stage | band block |
|---|---|---|
| 0..7 | 2011 | `cobblestone` |
| 7..14 | Boys State | `smooth_sandstone` + `blue_concrete` stripe |
| 14..21 | Citi Bike | `light_blue_concrete` |
| 21..28 | piano | `white_concrete` / `black_concrete` keys pattern |
| 28..35 | podcasts | `gray_concrete` |
| 35..42 | hiking | `moss_block` |
| 42..49 | Nebraska + Chiefs | `red_concrete` |
| 49..56 | Arsenal + Warriors | `blue_concrete` / `yellow_concrete` |
| 56..63 | summit | `gold_block` |

## Evan's role

All of these are from the corpus: Minecraft since 2011; volunteers at Cornhusker Boys State every year, and a Boys Nation counsellor is who talked him into applying to Harvard; podcasts; Citi Bike all over New York; hiking ahead in SF; Arsenal, Nebraska, the Chiefs, the Warriors; a few years of piano. What he does at Boys State, which podcasts, and which hikes are not in the corpus.
