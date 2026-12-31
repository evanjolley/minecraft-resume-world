# Vista: far landmarks

Chunks load about 128 blocks out and builds stop about 96 blocks up, so a
POI's big far landmarks (the Golden Gate from One Post) can't be blocks.
`src/vista.ts` draws them as real 3D meshes past the chunks. Nothing is 2D:
no billboards or silhouettes, every part is a closed solid.

## Adding a vista to a POI

1. Write `src/vistas/<id>.ts` exporting a `VistaDef` as default.
2. Add `vista: () => import('./vistas/<id>.ts')` to the POI's row in `src/poi.js`.

```ts
{
  anchor: { x, z },                 // full plot coords the bearings start from
  haze: { near, far, max },         // per-vertex fog mix by distance from anchor
  landmarks: [{
    id, bearing, distance,          // compass degrees, drawn blocks
    realDistance?,                  // metres, docs only
    scale?, stretch?, yaw?, y?,     // blocks per unit, vertical stretch, degrees, base height
    build(kit, ctx) => Part[],
  }],
}
```

The kit makes parts, a discriminated union on `kind`:

- `box(x, y, z, w, h, d, color)` and `prism(x, z, y0, y1, r, sides, color)` are lofts
- `loft(x, z, rings, sides, color)`: stacked n-gon rings (hills, tapering towers)
- `tube(a, b, r, color, sides?)`: a bar between two points (cables, decks, struts)
- `light(x, y, z, size, color, kind, phase?)`, kind `steady | blink | wave | flash`

`ctx.rand` is a seeded random per landmark, so the scene is the same each load.

Placement is composition, not geography: put each landmark where it makes the
best picture from the POI's viewing spot (Evan, 2026-12-31). Keep it past
chunk range (about 200 blocks or more from the anchor).

Orientation: +x is west, +z is south. Bearing b points along (-sin b, -cos b).
`yaw` turns local +x toward world (cos yaw, sin yaw).

## How it draws

All landmarks of a POI merge into two meshes, so two draw calls:

- `vista-solid`: a ShaderMaterial. Face shade (top 1, sides 0.6 to 0.8, bottom 0.5)
  is baked per vertex, multiplied by `skyDarken`, then mixed to `fogColor` by the
  per-vertex haze. Air fog is 0 in this world, so the haze is baked.
- `vista-lights`: small solid cubes, dim by day, emissive at night, animated in
  the shader (blink, the Bay Lights wave, Alcatraz's flash).

One tick listener watches `dimensions.active` (a resumed session enters a POI
with no trip), builds on entry and disposes both meshes and materials on leave.
Meshes go in with `addMeshToScene(mesh, false, anchor)`, so noa's origin rebase
moves them and the octree culls them.

Depth: `camera.minZ` is 0.01, so precision at 1000 blocks is several blocks.
Keep parts of one landmark apart by more than that, and avoid coplanar faces.

## Patronus SF

The anchor is the lookout deck on 33 New Montgomery's roof (`meta.places.lookout`
in src/builds/poi/patronus-sf.js), reached by the lit pad in the lane between it
and the Palace Hotel. The skyline walls off the west and north from the deck, so
the bay is composed into its open arc, north-east round to south: Golden Gate,
Alcatraz, Coit Tower, the Bay Bridge, Marin and the East Bay. Shots:
docs/pois/shots/vista/ (test/99-vista-shots.spec.js).

## Debug

`game.vista.state()` gives the dimension, mesh count and vertex count.
`game.vista.landmarks()` gives each drawn centre relative to the anchor, with
its bearing and distance. test/197-vista.spec.js checks both.

## Not done

The Salesforce Tower top (above the 96-block ceiling) is still voxels only. A mesh
top from y 96 to 179 needs the LED crown moved out of the voxels into the mesh.
