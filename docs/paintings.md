# Paintings

Two kinds hang on the walls of this world, and they differ in almost every way
that matters — resolution, where the art comes from, whether it is committed,
and whether it survives a deploy.

|                | vanilla                          | custom                        |
| -------------- | -------------------------------- | ----------------------------- |
| art            | Mojang's 51 variants             | Evan's images, one per chapter |
| resolution     | 16 px per block                  | 128 px per block               |
| source         | a local Minecraft install        | `paintings-src/`              |
| committed?     | **no** (`public/paintings/vanilla/` is gitignored) | **yes** (`public/paintings/*.png`) |
| in a deploy?   | no — draws a placeholder         | yes                           |
| how to get one | click a wall with a painting item | `hangPainting()` from a build file |

## Adding the next one

Three steps, and only the first is a decision.

1. Put the image in `paintings-src/`.
2. Add a row to `CUSTOM_PAINTINGS` in `src/paintings.js` — a name, the
   filename, and how many blocks wide and high it hangs.
3. `npm run paintings`.

Then hang it from a build file:

```js
import { hangPainting } from '../paintingArt.js'

// s is the stamper. [12, 4, 0] is PLOT-LOCAL, and it is the BOTTOM-LEFT cell
// of the painting as a VIEWER sees it -- the rectangle grows up, and to the
// viewer's right. 'south' is the direction the picture LOOKS, so this one is
// read by somebody standing south of it.
hangPainting(s, [12, 4, 0], 'south', 'millard_north')
```

It takes the stamper because it writes **both halves** — the six blocks of
frame *and* the art registration — from one set of numbers. `setSignText` does
not, and a sign gets away with it because a sign is one block. Typing a 3×2
painting's corner twice is how you get a picture one cell left of its frame.

Every block behind the whole rectangle must be **solid**, or `installAttachment`
pops the painting off on the next tick. That is vanilla's rule, checked per
cell.

The size is an **aspect ratio decision** and it is the step that goes wrong.
The source is centre-cropped to `w:h`, never squashed, so a landscape photo in
a portrait frame loses its ends. The build refuses a crop more than 15% off
and tells you both ratios — a 2000×1276 landscape photo into a 2×3 frame
fails with "135% off", which is the check doing its job rather than an
obstacle to route around. Pick the orientation that matches the photo.

Vanilla, for reference, has no 2×3 **or** 3×2 variant. Its sizes are 1×1, 1×2,
2×1, 2×2, 3×3, 3×4, 4×2, 4×3 and 4×4. Custom paintings are not restricted to
that table, which is most of the point of having them.

## Slots waiting for art

Four POIs have a framed, lit wall section for a picture. Bilibili's holds
one of Evan's own video frames. Harvard, Patronus and No Logo hold a photo of
the real building, so a visitor can compare it with the build. Omaha has its
own freestanding photo wall on the school lawn (`millard_north`, hung
directly by `src/builds/poi/millard-north.js`, not through `paintingSlot()`), which
holds a photo of the Millard water tower. All four photos are
freely licensed Wikimedia Commons photos, credited in
`paintings-src/credits.json` (see "Third-party photos" below), and any of
them can be swapped for Evan's own picture. Never a stock photo or anything
without a clear free licence. The frame and its lamps are always built. The picture and its caption are hung by `paintingSlot()` in
`src/builds/kit.js`, and only when a row with the slot's name is in
`CUSTOM_PAINTINGS`. With no row, nothing hangs and nothing breaks.

To fill one, drop the image in `paintings-src/`, add a row with the name and
size below, and run `npm run paintings`. The row's `title` becomes the caption
sign under the picture (wrapped to 15 characters a line). If the row's size
does not match the slot, the build throws and says so.

| POI | name | size (w x h) | aspect | where |
| --- | --- | --- | --- | --- |
| bilibili | `bilibili_video` (hung) | 5 x 3 | 5:3, a 16:9 frame crops 6% | studio, on the accent wall above the desk, pink frame, seen through the screen opening from the walk in |
| harvard | `harvard_science_center` (hung, photo) | 5 x 3 | 5:3 landscape | lecture hall, as the slide on the projection screen behind the stage; caption on the chalkboard |
| nologo-ny | `nologo_ny` (hung, photo, swappable) | 3 x 2 | 3:2 landscape | office floor (y 15), north brick wall between the benching desks, dark oak frame |
| patronus-sf | `patronus_sf` (hung, photo) | 3 x 2 | 3:2 landscape | office, east wall facing into the room between the two desk rows, oak frame |
| omaha | `millard_north` (hung, photo, "Millard, Omaha") | 3 x 2 | 3:2 landscape | freestanding brick wall on the lawn north of the drop-off loop, facing the street; sign under it reads "Millard, / Omaha" |

The hub and the-climb have no slot. The climb had a short cobblestone wall
for one by the walk in; it was taken out rather than left as an empty frame,
because the course and its name plaque are the whole of that POI.

The hub has no slot. Its signs and paths are the whole of it, and a picture
there would compete with the arrival view.

Plot-local cells, bottom-left as the viewer sees it, for anyone moving one:
bilibili `[46, 10, 11]` south, harvard `[125 + 106, 8, 42]` west (Science
Center frame + DX), nologo-ny `[51, 16, 13]` south, patronus-sf `[74 + 20, 31, 37 + 48]`
west (the build's old local frame + PAD).

## Source formats are a mess, on purpose

`millardnorth4.jpg` is an AVIF file. Nothing in its name says so, a browser
would refuse it, and it would have shipped as a broken texture. So the build
probes every source for its **real** format and says when the extension lies:

```
! millardnorth4.jpg is actually HEIF, not JPG. Decoded anyway; rename it so
  the next reader is not misled.
```

A warning rather than an error, because sharp decodes it correctly either way.
The three things that *do* stop the build are a missing source, an undecodable
source, and a crop that would destroy the picture — each names the file.

## Hub windows

The six `hub_<id>` rows are the hub gates' portal windows: our own renders of
each place's arrival view, made by `scripts/hub-previews.mjs` from the deploy
build (free textures, so no Mojang art) and committed in `paintings-src/`.
They need no credit. They use the row's `px` knob at 48 pixels a block, as
they are only ever seen from across the plaza.

## Room art

The `portrait_<n>` and `poster_<name>` rows are wall art for the room passes:
Annenberg's portraits (fictional sitters, nobody's likeness) and the posters
in Millard North's back classrooms and the Harvard dorms. `scripts/room-art.mjs`
draws them as pixel art (24 x 48 portraits, 48 x 48 posters) and writes them
to `paintings-src/` already scaled up, nearest-neighbour, to the rows' 96 px
a block, because custom art is sampled trilinear and would blur otherwise.
Our own work, so no credit. To change one, edit the script, then
`node scripts/room-art.mjs && npm run paintings -- --custom`. Millard's front
wings keep pennant banners: test/88 keeps the street's 60 blocks for the
hometown photograph alone.

## Third-party photos

The four photos come from Wikimedia Commons, and each licence was
checked on its file page. `paintings-src/credits.json` has one entry per
photo (author, licence, file page, what was changed), and `src/credits.js`
turns it into the "Paintings" lines on the title screen's Credits panel,
Options > Credits & Attribution and `/credits`.

| painting | file page | author | licence | changes |
| --- | --- | --- | --- | --- |
| `harvard_science_center` | [Harvard Science Center (54941166095).jpg](https://commons.wikimedia.org/wiki/File:Harvard_Science_Center_(54941166095).jpg) | Ajay Suresh | CC BY 4.0 | cropped to 5:3, scaled |
| `patronus_sf` | [McKesson Plaza 2021.jpg](https://commons.wikimedia.org/wiki/File:McKesson_Plaza_2021.jpg) | Dead.rabbit | CC BY-SA 4.0 | cropped from portrait to the tower's base at 3:2, scaled |
| `nologo_ny` | [Cable Building May 2022.jpg](https://commons.wikimedia.org/wiki/File:Cable_Building_May_2022.jpg) | Kidfly182 | CC BY-SA 4.0 | cropped to 3:2, scaled |
| `millard_north` | [Millard water tower cropped.jpg](https://commons.wikimedia.org/wiki/File:Millard_water_tower_cropped.jpg) | Dmartin969 | public domain (PD-self) | cropped from 1695×1017 to 1526×1017 (3:2), not scaled |

McKesson Plaza is the old name of One Post Street; the crop keeps the "One
Post" lettering and the Montgomery / Post street sign. The two CC BY-SA
photos make their painting textures (`public/paintings/patronus_sf.png`,
`nologo_ny.png`) CC BY-SA 4.0 as well, and the credit line says so. The
sources were re-encoded without EXIF, which drops the phones' GPS tags.
A public-domain entry has no `modified` field; the credit line then reads
just "Millard water tower photo by Dmartin969, public domain".

To swap one: replace the file, update its `credits.json` entry (or delete
the entry if the new picture is Evan's own), run `npm run paintings`.

## Licensing

**The Millard North photo was replaced (2026-12-31).** The Omaha photo wall
first held `paintings-src/millardnorth2.webp`, a professional photograph of
Millard North High School with no licence anyone could point to. The repo is
public and `npm run build:deploy` serves the paintings built from it, so it was
being redistributed without permission. It was removed from `paintings-src/`
and `public/paintings/millard_north.png` was rebuilt from a public-domain
photo of the Millard water tower by Commons user Dmartin969 (own work,
PD-self, checked on the file page). The frame keeps its name,
`millard_north`, and now reads "Millard, Omaha": a hometown picture rather
than the school, so the build-versus-real comparison is gone for Omaha until
a freely licensed photo of the school turns up. The old file is still in git
history.

The rule now is the one under "Slots waiting for art": Evan's own picture,
or a photo with a clear free licence credited in `paintings-src/credits.json`.
Never a stock or press photo.

`scripts/check-deploy-assets.mjs` does not police custom painting art: the
script asks "which source built this atlas", and a photograph has no source
marker to read. So the licence check is a human one, per image, at the time
it is added.

- Vanilla painting art is Mojang's and is **already handled** — gitignored,
  never deployed, and a deployed build has none of it.
- Custom painting art is **whatever is in `paintings-src/`**, and each image
  must be Evan's or credited.

If the answer for some future image is "no", leave it out of
`CUSTOM_PAINTINGS` and it is neither built nor served.

### Mojang's painting art and the deploy gate

Adding `public/paintings/` opened a redistribution hole and closed it in the
same change, which is worth recording because the hole is a repeat of one this
repo already knew about.

`public/paintings/vanilla/` is gitignored — and **gitignore governs git, not
vite**. `vite build` copies `public/` into `dist/` wholesale, so a build on the
machine that ran the extraction shipped all 51 Mojang textures with nothing to
notice: a `.source` marker describes a *build*, and this directory is a *copy*.
`check-deploy-assets.mjs` already warned about exactly this shape of mistake
("Gitignoring a file has never once kept it out of a deploy in this repo") —
about the cape.

So `paintings/vanilla` is now in that script's `FORBIDDEN` list, and
`build:deploy` removes it the way it removes `dist/terrain`. The rule is a
**directory** rule, not a marker: the question is not "which source built
this" but "is this here at all", and a path answers that.

The custom paintings are deliberately *not* covered. They are meant to ship.
