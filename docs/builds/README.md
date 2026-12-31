# Building a place

The world is hub and spoke. Every visitor lands on the spawn hub (Atlas,
`docs/hub-redesign.md`): a U of quartz gates round a plaza with a block
globe floating behind it, one per place, each with a travel sign in its alcove, a
miniature of the place on its roof and a beacon beam in its colour. Each sign
(or `/tp <poi>`) takes them to one place in Evan's life. Each place is its own small generated
world, built the first time somebody goes there. This is how you build one.

Read this, then `docs/pois/<id>.md` for the place you are building (the
research and every number it uses), then the build itself in
`src/builds/poi/<id>.js`.

## How a place gets into the world

1. **A row in `src/poi.js`** (`POIS`). It gives the place its `id` (what
   `/tp` takes), the `name` and `label` on its hub sign, the build plot
   `size` as `{ w, d }`, the `biome` of the land around it, a `load()` that
   dynamically imports the build module, and the `spawn` point in plot local
   x, z with a `facing` in degrees (0 looks south, toward the build). Adding
   a place is adding a row. The hub sign, `/tp` autocomplete, `/pois`, the
   visited list and AI Evan's travel tool all read this table.
2. **A dimension per place.** `dimensionOf(id)` is `poi:<id>`, registered in
   `src/dimensions.js`. Each place is centred at x = slot × 2048 so no two
   share a world coordinate, because sign text, paintings and block light are
   keyed by world coordinate and not by world name.
3. **Terrain, then the build.** `src/builds/poiWorld.js` asks
   `src/builds/terrain.js` for vanilla looking land in the row's biome,
   with the plot (plus two blocks) flattened to ground and the spawn point
   kept clear. Then it hands the build module's `build(s)` a stamper bound to
   the plot. If the module's `SIZE` is bigger than the row's `size` it throws
   and tells you to grow the row.
4. **Travel.** `src/travel.js` swaps `noa.worldName` to the place's dimension
   and drops the visitor at its spawn. The hub's signs are drawn by
   `src/builds/hub.js` from `POIS`, in table order, under a window onto
   that place framed in its colour (`HUB_MARKS`).

The hub is the same shape. It is a 128 × 128 space (`HUB` in `src/poi.js`)
built by `src/builds/hub.js` on terrain from the same generator. Gates fill
`SLOTS` in `POIS` order and the table has layouts for one to nine places, so
a new row gets a gate without moving the globe. A new place also wants a
`HUB_MARKS` row (colour, glass, beam), a `PLACES` row (its spot on the
globe), a roof miniature in `MINIATURES` and a window picture: add its id
to the `hub_` rows in `src/paintings.js`, then run `npm run build:deploy`,
`NO_GL_FLAGS=1 node scripts/hub-previews.mjs <id>` and `npm run paintings
-- --custom`. Re-run the last two whenever a place's arrival view changes. Beams are drawn by `src/beam.js`
from the beacons the hub records; they are not light sources.

## The three minute version

```js
// src/builds/poi/<id>.js
export const SIZE = { w: 90, d: 80 }

export function build(s) {
  s.rect([0, 0], [89, 79], -1, 'polished_andesite')        // pave the plot
  s.hollow([10, 0, 4], [20, 5, 14], {                      // a room you can walk into
    walls: 'stone_bricks', floor: 'planks', ceiling: 'planks', inside: 'air',
  })
  s.clear([20, 1, 9], [20, 3, 9])                          // a doorway
  s.set(15, 4, 9, 'glowstone')                             // light it
}
```

`s` is a stamper bound to your plot. Every coordinate is plot local. `(0, 0, 0)`
is the plot's north west corner at ground level, `+z` runs south, `y = 0` is
the air above the ground and `y = -1` is the ground. Ground is world y = 136
(`POI_GROUND_Y`). **In this engine `+x` is WEST**, so the east side of a real
building sits at low x. Write outside your plot and it throws.

## The stamper API

Everything is on `s`, everything is plot local, and everything returns `s` so
calls chain. The code is `src/builds/stamp.js`.

| call | what it does |
|------|--------------|
| `s.set(x, y, z, key)` | one block |
| `s.box([x1,y1,z1], [x2,y2,z2], key)` | a solid box, inclusive, corners in any order |
| `s.clear(a, b)` | the same box, filled with air |
| `s.hollow(a, b, { walls, floor, ceiling, inside })` | a room. Each part is a block key or omitted. `inside: 'air'` carves the volume out |
| `s.line([x1,y1,z1], [x2,y2,z2], key)` | an axis aligned run. Throws on a diagonal |
| `s.pillar(x, z, yFrom, yTo, key)` | a vertical run |
| `s.rect([x1,z1], [x2,z2], y, key)` | a flat horizontal rectangle at one height |
| `s.pattern({ at, plane, legend, rows })` | a 2D drawing, see below |
| `s.at(dx, dy, dz, name)` | the same plot with the origin moved |
| `s.toWorld(x, y, z)` | world coordinates of a plot local point, what `/tp` takes |
| `s.placed` | how many blocks you have written |
| `s.plot` | your bounds |

`src/builds/kit.js` has the shared helpers (`wallSign`, `tree`) and
`src/builds/lettering.js` draws block letters and digits (`wordRows`).

### `pattern`

It is how detail gets authored so the source looks like the thing it builds.

```js
s.pattern({
  at: [10, 0, 4],
  plane: 'zy',
  legend: { '#': 'white_concrete', 'W': 'glass', 'D': 'dark_oak_planks', 'B': 'bricks' },
  rows: [
    '#WW##WW##WW###',
    '#WW###.D.##WW#',
    'BBBBBBBDBBBBBB',
  ],
})
```

- `plane: 'xz'` is a floor plan seen from above. Characters run along `+x`,
  rows run south (`+z`).
- `plane: 'xy'` is a wall facing north or south. Characters run along `+x`
  and rows stack up the page, so the **last** row sits at `at`'s y.
- `plane: 'zy'` is a wall facing east or west. Characters run south, rows
  stack as in `xy`.
- `' '` and `'.'` leave whatever is there alone unless your legend says
  otherwise. A character in neither throws, with its row and column.
- Ragged rows are fine. A short row just stops.

### Text comes out mirrored

Babylon is left handed and `+x` is west, so for a reader standing in front of
a wall the characters of a row can run right to left. Nothing about a pattern
of bricks shows it. Anything readable does. Harvard once shipped `2024` as
`4202` on a `zy` wall, and Patronus shipped a year and a growth chart
backwards on an `xy` wall. Both were found by looking. The fix was to reverse
each row (`wordRows(text, true)`), and which walls need it depends on which way
they face, so do not memorise a rule. **Draw it, screenshot it, read it.**

### `at`

```js
function build(s) {
  house(s.at(30, 0, 4, 'harvard/house'))
}
```

The house is written at its own corner in small numbers and moves by editing
one line. The child shares the parent's block counter and copy on write
bookkeeping.

## Lighting

- **Light falls one level per block and stops at a solid block.** A lamp in
  the next room lights the next room. Every aisle between two shelf runs is
  its own room as far as light is concerned.
- **A sign, a chart or a plaque has to be its own light**, or it photographs
  grey.
- **A glowstone at `y = 1` or `y = 2` is at eye level.** Stand where the
  visitor stands before you pick a height.

## House rules

**Fail loudly.** An unknown block key throws. A write outside your plot throws.
A pattern character that is not in the legend throws. A silently missing wall
is worse than a blank screen.

**Block keys are `src/blocks.js` keys, not Minecraft ids.** Oak planks are
`planks`, not `oak_planks`. Stairs and slabs carry their orientation in the key
(`oak_stairs_east_bottom`, `stone_slab_top`). If you are not sure which way one
faces, use full blocks.

**Builds are static geometry.** You write palette keys into columns before the
world is installed. There is no runtime, no entities and no per tick behaviour.

**Give a floor its own block at `y = -1`** so the inside of a building is level
with the ground outside it.

**Interiors matter**, and every build needs an easter egg under, behind or on
top of something.

**Screenshot it from the spawn point, at eye level, before you believe it.**
The spawn in the `POIS` row is where every visitor's first frame is taken, so
put the legible thing in that view.

**Nothing factual is invented.** A build takes licence in how a fact is drawn,
never in what the fact is. When research runs out, make a reasonable call and
add the question to `docs/QUESTIONS-FOR-EVAN.md` under the place.

## The trap nobody would guess

A generated world can hand many columns the same `Uint16Array`. The stamper
clones a column the first time it writes to it. If you ever touch `world.cols`
directly, one careless write moves the ground under the whole map.
`test/70-builds.spec.js` has the tripwire.

## Before you commit

```
npm run build
npm run smoke
npx playwright test -c test/playwright.config.js test/76-hub.spec.js test/99-poi-rows.spec.js
```

Add `test/70-builds.spec.js` if you touched the stamper, and take the place's
screenshots with `npm run test:shots`.

## Archive: the road world

The old overworld, eight plots along one road in a 128 × 128 patch, is
archived as `/world claude-opus-5-1` and loads on demand. Its code is
`src/builds/01-omaha.js` to `08-parkour-sf.js`, `src/builds/index.js`,
`road.js`, `plots.js` and `src/flatworld.js`. Nothing in the live world reads
it, and it is kept until Evan decides to delete it.
