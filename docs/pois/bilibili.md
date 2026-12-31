# POI: bilibili — Evan's Bilibili channel

Status: research complete for the platform look and the HQ. This POI is not a single real building: the channel lives on a screen. The recommendation is a stylised studio-and-screen set with a nod to the new Shanghai HQ's rounded "bili" forms. Evan's content subject, studio setup and channel name are not in any source; see questions.

## Sources

- Wikipedia, Bilibili: https://en.wikipedia.org/wiki/Bilibili (Shanghai HQ; founded 2009; danmu "bullet comments" scroll across the video; ACG origins; membership exam until 2017)
- Ennead Architects, bilibili Shanghai Headquarters: https://www.ennead.com/work/bili (Yangpu Riverside, intersection of Yangshupu Rd and Pingding Rd; 31 acres across four plots; 773,645 m²; completion listed 2027; "bilibili Way" east-west spine with an HQ tower at the west end, four HQ buildings in the centre and two expansion office buildings east, joined by a multi-level glass sky bridge; ACG Cultural Hub, a glass pavilion linking restored historic factory buildings, with a sunken court; Riverfront Village of rounded boxes; the defining form is the "bili", a top-heavy volume with filleted corners tapering to a supporting stem, with communal space around the stems)
- The Paper (澎湃) on the Yangpu campus groundbreaking: https://m.thepaper.cn/newsDetail_forward_16135014 (新世代产业园, ~785,000 m², one office tower plus 10+ standalone office buildings; four Yangpu riverside plots bought 22 Jan 2021); a July 2026 report via search summary says staff move-in begins from October 2026.
- Bilibili design tokens as read from bilibili.com CSS, compiled at https://www.oppadu.com/tools/design-systems-site/brand/bilibili.html (brand_pink #FF6699, legacy pink #FB7299 still on the upload button, brand_blue #00AEEC, text #18191C, backgrounds #FFFFFF / #F6F7F8; danmaku drawn as bold white text with a thin black outline; HarmonyOS Sans SC)
- logos.fandom.com/wiki/Bilibili and logotyp.us/logo/bilibili for the logo history (the small TV-with-two-antennae icon; new international wordmark Sept 2023). The logo is a registered trademark: draw the generic TV shape, not the logo.
- Prior session notes: `src/builds/ch3-bilibili.js` header (TV set, follower chart with one block per 10,000 followers, easter eggs).

## Facts the build can show (from the corpus, public on Evan's resume)

- Channel started early 2025.
- Target 100k followers, reached in **72 days**.
- **280k followers and just under 20 million views** as of September 2026.
- Evan frames it as an experiment: test whether audience growth is a solved problem if you iterate against data with taste. He picked a market his content fit.
- He posts every couple of months now.

## What makes "Bilibili" recognisable without copying anything

1. **Pink and sky blue together**, on white. That pairing is the brand.
2. **The little TV with two antennae** as a shape (rounded rectangle screen, two diagonal antennae, two short legs). Generic CRT TVs have antennae too, so a blocky TV is fair use of an idea, not the mark.
3. **Danmu**: lines of white text scrolling right-to-left across a video. This is the single most Bilibili thing there is, and it is a mechanic, not art.
4. **The play-count UI**: a progress bar along the bottom of a screen, a "like / coin / favourite" triple (三连) of three round buttons. Render as three round pads, not icons.
5. **22 and 33**: the platform's two mascot sisters. Reference them ONLY abstractly: the numbers "22" and "33" as block digits on two stools or two lockers, or two chairs in pink and blue. No faces, hair, outfits or silhouettes.
6. **The HQ's "bili" forms**: top-heavy rounded volumes on narrow stems, a glass sky bridge. This is the architectural flavour if the POI gets a building.

## Palette (real hex to Minecraft 1.21)

| real | hex | block | MC hex (approx) |
|---|---|---|---|
| brand pink | #FF6699 / legacy #FB7299 | `pink_concrete` (main), `pink_wool` for lighter tint, `pink_glazed_terracotta` NO (busy pattern) | #D5658F / #ED8DAC |
| pink thin / bg | #FFECF1 | `pink_stained_glass` over white, or `white_wool` + pink trim | |
| brand blue | #00AEEC | `light_blue_concrete` | #24A0D6 |
| blue thin | #DFF6FD | `light_blue_stained_glass` | |
| text black | #18191C | `black_concrete` | #080A0F |
| white bg | #FFFFFF | `white_concrete`, `smooth_quartz` | |
| grey UI | #F1F2F3 / #9499A0 | `light_gray_concrete` / `gray_concrete` | |
| pay yellow (coins) | #FFB027 | `yellow_concrete` or `gold_block` | |
| screen glow | — | `sea_lantern` behind `white_stained_glass` for a backlit screen; `black_concrete` for "off" | |
| HQ glass | — | `light_gray_stained_glass` curtain wall, `white_concrete` filleted corners | |

## Recommended form and scale

Two parts, both at **1 block = 1 m** for anything a person walks through, and free scale for the screen:

1. **The studio** (walk-in): a single creator's room at real size, 8 x 10 x 4. Desk, chair, camera on a tripod, ring light, a shelf, a window. Evan's real setup is unknown, so keep it generic.
2. **The giant TV** (the set piece, read from far away): a blocky TV 48 wide x 30 tall screen, rounded corners, two antennae ~20 long, two legs, in white with a pink rim and blue base. The studio room sits INSIDE the screen frame, as if the visitor walks into the video.
3. **The chart** (already designed in ch3): bars, 1 block of height = 10,000 followers, 1 block along = 2 days. Day 72 bar is 10 tall; the "today" tower is 28 tall (280,000). Keep this; it is the best fact-display in the world.
4. **Danmu** across the screen: rows of 1-block-tall white text (use signs or block glyphs) moving right to left if the engine can animate blocks; otherwise static rows at staggered offsets. Content must be generic ("233333", "前方高能", "哈哈哈", "awsl", "第一!") or Evan's own lines. NOTE: "233" is classic Bilibili laughter slang and also nods to 22 and 33.

Optional backdrop: an abstract "bili" tower on the horizon (top-heavy rounded block on a stem, ~60 tall) with a glass bridge, in white/grey glass, standing for the Yangpu HQ. Its real height is not published; do not label it as a measured model.

Space needed: about 90 x 70.

## Plan view

```
 x0                                                         x89
 +-----------------------------------------------------------+ z0
 |   (horizon) abstract "bili" HQ tower + glass sky bridge    |
 |                                                            |
 |      /\  antennae                    /\                    |
 |   +==========================================+             | z15
 |   |  GIANT TV FRAME (48 x 30 screen, 3 thick)|  <- danmu    |
 |   |   +------------------------+             |     rows     |
 |   |   | STUDIO ROOM 10 x 8     |  desk, cam  |     scroll   |
 |   |   | walk in through screen |  ring light |     across   |
 |   |   +------------------------+             |              |
 |   +==========================================+             | z25
 |        legs          blue base, 3 round "triple" pads       |
 |                                                            |
 |  FOLLOWER CHART  |..|...|....|.....|  ...  |##| today 28   | z45..60
 |  day 0 -------------------------------------> day ~600     |
 |  marker at day 72 (10 tall, pink), 2233 stools by chart    |
 +-----------------------------------------------------------+ z69
```

## Block-by-block

### Giant TV (faces the arrival)

- Frame: outer 54 wide x 36 tall, 3 deep. Corners filleted with a 3-step radius (remove the corner block, then stairs `quartz_stairs` on the next two). Rim `white_concrete`, inner bevel `pink_concrete` 1 wide all round.
- Screen: 48 x 30, recessed 1. Back layer `sea_lantern`, front layer `white_stained_glass` (so it glows) or `black_concrete` if the studio is meant to be seen through an "open" screen.
- Antennae: from the top centre, two lines of `end_rod` or `chain` at 45 degrees, 20 long, each tipped with a `pink_concrete` 2x2 ball.
- Legs: two 3 x 3 `light_blue_concrete` stubs, 4 tall, at x 8 and x 45 of the frame.
- Bottom bar: a progress bar across the screen's foot, `pink_concrete` from left to 3/4, `light_gray_concrete` rest, a `white_concrete` 2x2 knob.
- Triple pads (like / coin / favourite): three 3x3 round pads (plus shape) on the ground in front, `pink_concrete`, `yellow_concrete`, `pink_concrete`. Pressure plates on them could fire a sound.

### Studio room (inside the screen)

- 10 x 8, ceiling 4. Floor `birch_planks`, walls `white_concrete`, one wall `light_blue_concrete` accent.
- Desk `spruce_slab` on `spruce_fence`, monitor `black_concrete` 2 x 1 with `glass_pane`, chair `pink_wool` seat on `spruce_fence`.
- Camera: `black_concrete` 1x1 on a `chain` tripod; ring light: `end_rod` circle or `sea_lantern` ring 3x3 hollow.
- Shelf with books and a small potted plant; acoustic panels as `gray_wool` squares.

### Chart

Reuse ch3's design: one column per 2 days, height = followers / 10,000. Day 13 (first 10k) gets a lit floor marker; day 72 is a pink column labelled "100k". Today's column 28 tall with a stair around it to the top, where the whole TV and chart are in view.

## Evan's role here

He started the channel in early 2025 as an experiment in whether audience growth is a solved problem, hit 100k followers in 72 days, and was at 280k followers and just under 20 million views by September 2026. He posts every couple of months now. The corpus does not say what the videos are about, what language they are in, or what his recording setup looks like.

## Verified (real GPU, 2026-12-28)

Shots: `shots/bilibili-*.png`, taken with ANGLE Metal by `test/99-poi-verify-shots.spec.js` (four high corners, arrival, studio, chart).

Matches the research:
- Brand pairing: white TV body, pink (`pink_concrete`) bevel round the screen, sky blue (`light_blue_concrete`) base and legs, BILIBILI plaque in blue.
- Generic TV shape with two antennae tipped pink; the walk-in studio sits inside the screen.
- Danmu rows across the screen; like / coin / favourite pads (pink, yellow, pink) in the forecourt.
- Follower chart at 1 block per 10,000: the day-72 column is 10 tall (100k), today's tower 28 tall (280k).
- Two "bili" HQ towers (top-heavy volumes on stems) with a glass sky bridge behind the TV, unlabelled.

Fixed in this pass:
- "AWSL" danmu read as "AHSL" on the real screen (a 3-wide W looks like H). Replaced with "2233" (the 22 and 33 nod the research suggests) and "HHHH" (laughter).

Intentional simplifications: no logo and no mascot art; danmu is static block text.

## Neighbours and skyline (rebuild pass, 2026-12-30)

The set is not a real place, so nothing here is measured. What changed for
"no flat buildings": the BILIBILI plaque is now a solid block three deep
with a pink cap and end posts, lit from the ground; the TV's back is two
thick behind the studio; the chart's walk, bridge and spiral stair are two
blocks wide instead of one; the two HQ towers have scattered lit rooms
behind their glass bands at night.

## The Bund, Lujiazui and the Great Wall (2026-12-31)

Built from `docs/pois/bilibili-additions.md` ranks 1 to 7, in `src/builds/poi/bilibili-skyline.js`.
The plot grew to 192 x 116, symmetrically about the old 90 x 80 set (`PAD = { x: 51, z: 18 }`),
so every old block keeps its world coordinate and saved positions still land where they were
(spec 194 checks three landmarks).

- Scales: Pudong towers at height x 0.138 (Shanghai Tower 87, SWFC 68, Pearl 64, Jin Mao 58),
  plans about 1.4x that, spacing hand-compressed. River 15 wide, promenade raised 3.
- Load radius: noa adds chunks inside a sphere of 4 chunks, so the towers stop at local y 87
  and sit within one chunk row of the arrival's. Spec 194 checks every tower is meshed from the arrival and the
  promenade, and logs the chart top (all meshed there too when measured).
- The Great Wall is a collage: Mutianyu's ridge profile and section, on the true bearing
  (NNW) but not the true distance. No sign. The walkway is the ridge smoothed to half a block a
  row (slab, block), flat through the four watchtowers, so it walks end to end without a jump
  (spec 194 walks it breadth first). It rides high over the saddle as a result. Ranked item 8 (Bund facades, Nanjing Road) is not built.

**Composition over accuracy (Evan, 2026-12-31).** Positions are chosen to look good, not to be real: the four icons are spread with clear gaps and staggered in depth (SWFC set back), and the fillers flank them or stand low behind the gaps.

**The towers may move to the vista.** From the promenade the skyline is crowded and close (25 to 45
blocks), because noa's chunk sphere caps how far voxels load. Once the 3D far-landmark system
(`src/vista.ts`, branch `vista`) lands, move the Pudong towers into it at true distance across a
wide river, and give the freed strip back to the Bund (ranked item 8).

## Room pass

The studio has a pink rug under the host chair, pink and blue acoustic panels, an editing station with two screens and a mic, and guest seats on a blue rug. Each Great Wall watchtower has rugs, stores and two lanterns on chains.
