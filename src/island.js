/*
 * The world: a square patch, one dimension at a time. 256 blocks on a side
 * for the overworld, 128 for the Nether and the archive, 256 for the mountains.
 *
 * THIS FILE HAS BEEN THREE THINGS. It built an 80x80 island out of noise
 * functions; then it looked up a 128x128 cut of REAL Minecraft 1.21.8
 * terrain (seed 12345, shipped as public/terrain/terrain.bin); and now it
 * does BOTH, because the overworld is generated again and the Nether is
 * still that import.
 *
 * Through all three, one thing did not move: `getVoxelID(x, y, z, ids)`.
 * noa's chunk callback, respawn.js, the barrier, and thirteen spec files are
 * written against that signature and none of them has ever had to know where
 * the answer comes from. That is the whole reason a change this large is a
 * change to two files.
 *
 * ------------------------------------------------------------------------
 * TWO KINDS OF DIMENSION, AND THE ONE PLACE THEY DIFFER
 *
 *   overworld -- GENERATED, by src/flatworld.js, at boot, from a preset.
 *                No asset, no fetch, no network. See flatworld.js for the
 *                licence and bundle-size arguments that made this worth
 *                doing rather than merely possible.
 *   nether    -- IMPORTED, still: public/terrain/nether.bin, decoded by
 *                src/terrainFormat.js, verified by scripts/terrain/verify.mjs
 *                against the region files it came from.
 *
 * They differ in exactly one place: which function puts the world into
 * `patches`. `generateTerrain` compiles it; `loadTerrain` fetches and decodes
 * it. src/dimensions.js decides which, by whether a dimension row carries a
 * `generate` thunk or an `asset` URL. Below that line there is one world
 * representation and one lookup -- flatworld.js emits precisely the object
 * `decode` emits -- so nothing else in this file, or downstream of it,
 * branches on the distinction at all.
 *
 * REJECTED -- keeping loadTerrain as the single entry point and giving it a
 * `file://`-ish special case, or a null URL meaning "generate". It is one
 * function doing two unrelated things, and it drags the async/network shape
 * onto the generated path, which is the thing being removed.
 *
 * WHICH MEANS THE BOOT GATE MOVED. main.js used to hard-gate the Engine on a
 * fetch that could 404, and THROW rather than degrade. That gate still exists
 * and still throws -- but it now applies only to a dimension that actually
 * needs an asset, which today is the Nether and which is entered on demand,
 * not at boot. Booting the overworld cannot 404 any more.
 * ------------------------------------------------------------------------
 *
 * PURITY, restated, because it keeps needing restating. "Pure" here means:
 * for a given (x, y, z) the answer is always the same. A lookup into
 * immutable data satisfies that exactly as a noise function does -- noa may
 * ask for chunks in any order, twice, or on a worker, and every answer still
 * agrees with every other. What would break it is a lookup that returns air
 * before the data has arrived and stone afterwards, which is why an asset
 * dimension is a hard gate rather than a best effort. A generated dimension
 * simply cannot be in that state, which is one fewer way to be wrong.
 *
 * HOW BIG, AND WHY IT STOPPED BEING ONE NUMBER: this used to be an argument
 * about download size and it has not been one since flatworld.js started
 * generating the ground. What decides it now is what has to fit. 128 was
 * "enough that the far side is a walk rather than a glance", which was true
 * of an empty field and false of six plots on alternating sides of a
 * winding path -- see the overworld row below for the arithmetic. The
 * barrier, the chunk callback and every spec read the size out of WORLDS, so
 * the number is a row in a table rather than a constant in a comment.
 */
import { decode } from './terrainFormat.js'
/* Plot geometry only -- a plain data module with no imports of its own, which
 * is why island.js may read it and scripts/terrain/verify.mjs still runs in
 * node. src/builds/index.js, which pulls in blocks.js and Babylon with it, is
 * imported by src/flatworld.js instead. See the note at the top of that file. */
import { SPAWN_PATCH_X, SPAWN_PATCH_Z, ORIGIN_X, ORIGIN_Z } from './builds/plots.js'
import { HUB, POIS, poiGeometry, dimensionOf } from './poi.js'

/*
 * WHERE EVERY WORLD SITS, in one table.
 *
 * This used to be four module constants -- PATCH_SIZE, PATCH_ORIGIN_X,
 * PATCH_ORIGIN_Z, SURFACE_Y -- and the comment above PATCH_SIZE said "the
 * barrier maths below assumes one number rather than one per world". That
 * assumption held exactly as long as both worlds were 128-block cuts of the
 * same seed pinned to the same corner. The mountain patch is 256 wide, cut
 * from a different seed, and its ground is at y=111; every one of those four
 * numbers had to become three numbers.
 *
 * A TABLE HERE rather than in src/dimensions.js, even though dimensions.js is
 * the registry the switch reads. Two reasons, and the second is the real one:
 *
 *   - This is geometry -- where the patch is, how wide, how high the floor.
 *     dimensions.js's rows are about PRESENTATION and SOURCE: sky, fog, an
 *     asset URL, a generate thunk. Those are different questions and they
 *     have different readers.
 *   - scripts/terrain/verify.mjs imports this file, in node, to check that
 *     an asset's spawn column is the column the game builds its origin from.
 *     dimensions.js pulls in blocks.js, flatworld.js and portals.js, which
 *     pull in Babylon. A verifier that cannot run without a WebGL context is
 *     a verifier that stops being run.
 *
 * `size`             the patch is square; this is its side, in blocks.
 * `originX/originZ`  the ASSET COLUMN that world coordinate 0 sits on, so
 *                    world x = assetX - originX. Every world puts its spawn
 *                    at (0, 0) horizontally, which is what makes "look at the
 *                    block under your feet" mean the same thing in all three.
 * `surfaceY`         the y a player's feet are at when they arrive.
 * `drop`             how far above that they are released. The overworld's 2
 *                    is inherited from the old SPAWN constant and is asserted
 *                    by specs that watch the landing; 1 everywhere else, which
 *                    is what the Nether has always used. Data rather than a
 *                    branch in spawnFor, because "why is one world different"
 *                    is a question you should be able to answer by reading the
 *                    row.
 * `spawnX/spawnZ`    the WORLD coordinate a visitor arrives at, as a block
 *                    index; spawnFor adds the half that centres them in it.
 *                    Absent means the origin column, which is what every
 *                    world did before there was anything to arrive AT.
 *
 * THE OVERWORLD'S SPAWN IS THE ORIGIN AGAIN, and the reason is the reason
 * this table grew a fourth row.
 *
 * For one day the overworld WAS the timeline -- eight stages down one road,
 * spawn at the south end of it -- and this comment argued for that at length.
 * The owner looked at the built world, said it was interesting but not what
 * he was going to go with, and asked for it to be kept under a name while the
 * default went back to bare superflat he can build on himself. So the road,
 * the eight stages and the spawn that faces up them all moved together into
 * `claude-opus-5-1`, and the overworld is a blank 128x128 field.
 *
 * Which means the spawn question has to be re-answered rather than inherited:
 *
 *   claude-opus-5-1  the SOUTH END OF THE ROAD, under the arch, with the
 *                    timeline running away north in front of you. Unchanged,
 *                    because it is a property of the road and the road did
 *                    not move -- the numbers still come from
 *                    src/builds/plots.js rather than being written here, and
 *                    what stays here is the translation from patch indices
 *                    (0..127) to world coordinates.
 *   overworld        THE ORIGIN. Rejected: the patch centre, patch (64, 64),
 *                    which is the obvious answer for an empty square and is
 *                    worse for a reason that has nothing to do with taste.
 *                    "Spawn is horizontal (0, 0) in every world" is a real
 *                    invariant that most of this suite is written against --
 *                    test/08-death.spec.js asserts you respawn at x=0.5,
 *                    z=0.5, test/51-worlds.spec.js asserts the property
 *                    itself, and every "look at the block under your feet"
 *                    spec reads getBlock(0, SURFACE_Y - 1, 0). On flat ground
 *                    every column is the same column, so centring would buy
 *                    literally nothing and cost that invariant a second time.
 *
 * THE NETHER'S ROW IS THE OLD CONSTANTS, UNCHANGED, and deliberately still
 * shares the overworld's origin. src/dimensions.js argues at length for the
 * 1:1 portal mapping that pinning buys, and the mountain world is outside
 * that argument -- it is a different seed with a different shape, it has no
 * portal relationship with anything, and pinning it to 87/56 would only mean
 * its spawn landed somewhere arbitrary.
 */
export const WORLDS = {
  /*
   * THE OVERWORLD IS 256 NOW, and the arithmetic is the whole argument.
   *
   * The owner asked for a winding path through a living landscape with seven
   * plots on alternating sides, "more space between them than previously",
   * and explicitly "less cramped than the previous build". Seven plots at
   * roughly the old 56x28 is ~10,200 blocks of reserved ground. A 128 patch
   * is 16,384 columns TOTAL, so the plots alone would be 62% of the world
   * before one block of path, river, verge or tree. The old world fit eight
   * plots into 128 by making the gap between them zero -- which is exactly
   * the cramped feeling being complained about. There is no layout that
   * satisfies the brief at 128; the size is the brief.
   *
   * 256 IS FOUR TIMES THE GROUND for no download (flatworld.js generates it)
   * and no new machinery: `mountains` has been a 256 row in this table since
   * the day it landed, so every consumer of `size` already handles it.
   *
   * THE ORIGIN MOVED, and it is not arbitrary. Two fixed points had to hold:
   *
   *   - Spawn is horizontal (0, 0) in EVERY world. test/51-worlds.spec.js
   *     asserts the property, test/08-death.spec.js asserts you respawn at
   *     x=0.5/z=0.5, and every "look at the block under your feet" spec reads
   *     getBlock(0, SURFACE_Y - 1, 0). Moving spawn to the middle of the new
   *     map would cost that invariant for nothing.
   *   - The walk has to START at spawn and run the length of the map. A
   *     timeline whose first chapter is 120 blocks behind you is not a walk.
   *
   * Both hold if world (0, 0) sits near ONE END of the patch: originX 128
   * centres the map on x (world x runs -128..127, so the path may wander
   * either side of you) and originZ 16 puts spawn sixteen blocks in from the
   * north edge, so the path runs away SOUTH (+z) in front of you and z counts
   * UP as you walk forward through the years. World z runs -16..239.
   *
   * REJECTED -- keeping originZ at 56 and letting the map run -56..199. It
   * costs nothing technically and it puts spawn 56 blocks into the landscape,
   * which is 56 blocks of scenery behind the visitor that no chapter uses.
   * REJECTED -- spawning in the middle and running the timeline both ways.
   * Chronology has one direction; a fork at spawn means half the visitors
   * walk the life backwards.
   *
   * NORTH IS STILL -z. What changed is which way the visitor faces: the old
   * world spawned at the south end and walked north, this one spawns at the
   * north end and walks south. See src/builds/land.js for the survey.
   */
  overworld: {
    /* No spawnX/spawnZ: the origin, which is what `?? 0` in spawnFor means.
     * `drop: 2` is inherited from the old SPAWN constant and is asserted by
     * specs that watch the landing. */
    /*
     * 288 x 400 since Sprint 1 grew the chapters to 74 x 76: the first world
     * that is not square, so it says `sizeX` and `sizeZ` instead of `size`.
     * See LAND_W / LAND_D in src/builds/plots.js for why those two numbers.
     * Every reader below goes through `extent()`, which treats `size` as the
     * square case. World x runs -144..143, world z -16..383.
     */
    /* THE HUB, since the hub-and-spoke world (docs/GOAL.md section 4). The
     * dimension keeps the name `overworld` because every default in the
     * engine (island.js `current`, dimensions.js `active`, persistence)
     * starts there; the geometry lives in src/poi.js next to the POIs. */
    sizeX: HUB.sizeX, sizeZ: HUB.sizeZ, originX: HUB.originX, originZ: HUB.originZ,
    surfaceY: HUB.surfaceY, drop: HUB.drop, spawnX: HUB.spawnX, spawnZ: HUB.spawnZ,
  },
  /*
   * THE BUILT WORLD, AND THE NAMING CONVENTION -- read this before adding the
   * next one.
   *
   *     claude-<model>-<n>
   *
   * `claude-opus-5` is the model that built it; the trailing `-1` is a SERIES
   * NUMBER, not a version of the model. It is 1 because it is the first world
   * this model built. The next world Opus 5 builds is `claude-opus-5-2`
   * whether or not it resembles this one; the first one a different model
   * builds starts its own count at 1 (`claude-sonnet-5-1`). The suffix exists
   * precisely so that "build me another one" never has to overwrite the last
   * one, and so nobody has to guess whether -2 means "second attempt" or
   * "version 2 of the same place". It means the second world.
   *
   * IT WAS GEOMETRICALLY IDENTICAL TO THE OVERWORLD AND IT IS NOT ANY MORE,
   * and this row is where that divorce is recorded.
   *
   * Every number below is unchanged -- 128 patch, origin column 87/56, ground
   * at 136 -- and it is unchanged ON PURPOSE. src/builds/plots.js is written
   * in patch indices against a 128x128 patch with its ground at GROUND_Y and
   * stampBuilds throws if handed anything else, so this row IS the archive's
   * contract. The overworld grew to 256 around it; this world did not move a
   * block, which is the test of whether the geometry was ever really shared
   * or merely coincident. It was coincident.
   *
   * The consequence to know: `PATCH_SIZE` below is the OVERWORLD's size and
   * is now 256, so nothing may size this world from it. src/dimensions.js
   * reads WORLDS['claude-opus-5-1'].size instead, and test/70-builds.spec.js
   * asserts the census of this world is what it was.
   */
  'claude-opus-5-1': {
    size: 128, originX: 87, originZ: 56, surfaceY: 136, drop: 2,
    spawnX: SPAWN_PATCH_X - ORIGIN_X, spawnZ: SPAWN_PATCH_Z - ORIGIN_Z,
  },
  nether: { size: 128, originX: 87, originZ: 56, surfaceY: 75, drop: 1 },
  /*
   * Seed 434533485056755, patch corner (-112, 0), 256 blocks square.
   *
   * The origin is the spawn column from public/terrain/mountains.json: a snow
   * block on a jagged peak at Minecraft (-32, 116), y=198.
   *
   * HOW IT WAS CHOSEN, and the third instrument it took.
   *
   *   1. NOT the window scorer. docs/seed-434533485056755.md shows scan.mjs's
   *      favourite column on this seed sitting under a closed canopy, 37 of 81
   *      columns roofed -- the same failure that put seed 12345's spawn under
   *      dark oak, and therefore structural rather than a 12345 accident.
   *   2. NOT the ray test alone either, which is the part that was learned
   *      here. seed-view.mjs scored (-48, 48) a perfect 100 -- open sky, eight
   *      biomes in line of sight, 143 blocks of relief -- and the screenshot
   *      from it is a wall of dirt two blocks from your face. Its `longView`
   *      term rewards the MEAN of 180 sight lines, so half a compass of
   *      near-wall is bought back by the other half being 200 blocks clear.
   *   3. AND THE RENDER DISTANCE IS THE MISSING TERM. noa's chunkAddDistance
   *      is [4, 3] -- four chunks of 32, so 128 blocks. The vista the scout
   *      loved at (16, -56) looks at mountains 180 blocks away, and this
   *      engine does not draw them. A viewpoint metric with no range limit is
   *      measuring a world nobody is rendering.
   *
   * So the search that produced this column asked for: no log within 24
   * blocks, nothing more than 3 blocks higher within 10, nothing more than 25
   * higher between 12 and 45, and the tallest possible rise between 50 and 110
   * -- INSIDE what gets drawn. It answers +56 at 95 blocks, with 83% of the
   * ring at eye level or below. Then it was screenshotted, because that is
   * the only instrument that is not a model.
   *
   * surfaceY 199 is that snow block plus one. Checked by
   * scripts/terrain/verify.mjs check 4 rather than trusted, for the same
   * reason the Nether's 75 is.
   */
  mountains: { size: 256, originX: 175, originZ: 116, surfaceY: 199, drop: 1 },
  /* One row per POI in src/poi.js, each its own small world. */
  ...Object.fromEntries(POIS.map(p => [dimensionOf(p.id), poiGeometry(p)])),
}

/** The overworld's width, and READ THE SECOND SENTENCE. It is
 *  WORLDS.overworld.size -- 256 since the landscape landed -- and nothing
 *  else may assume it describes the world you are standing in. It very nearly
 *  did: src/dimensions.js sized BOTH generated worlds from this constant back
 *  when they were both 128, which would have silently regenerated the
 *  archive at 256 the moment this number changed. Both rows now name their
 *  own world's size. */
export const PATCH_SIZE = WORLDS.overworld.sizeX

/** [width on x, depth on z] of a WORLDS row. A row says `size` when it is
 *  square and `sizeX` / `sizeZ` when it is not; this is the one place that
 *  knows both spellings. */
export function extent(g) {
  return [g.sizeX ?? g.size, g.sizeZ ?? g.size]
}

/*
 * Where the patch sits in world coordinates.
 *
 * The patch's own indices run 0..127; world coordinates are those minus this
 * origin, so the world runs -87..40 on x and -56..71 on z. Deliberately NOT
 * symmetric, and the asymmetry is asserted in test/25-orientation.spec.js
 * because a symmetric-island mental model is what gets this wrong.
 *
 * THESE NUMBERS ARE NOW INHERITED RATHER THAN DERIVED, and that is worth
 * being honest about. They came from scripts/terrain/scan.mjs, which scored
 * every column of the imported overworld and picked the best spawn -- grass,
 * two blocks of headroom, 40 blocks clear of every edge, four biomes and a
 * peak visible from it -- and then extract.mjs's X mirror moved it from index
 * 40 to index 87. None of that reasoning survives into a flat world, where
 * every column is the same column.
 *
 * KEPT ANYWAY, on purpose. The Nether is still that same imported patch and
 * is still pinned to this origin, so moving it would put the two dimensions
 * out of register and break the 1:1 portal mapping src/dimensions.js argues
 * for at length. And every "look at the block under your feet" test in the
 * suite is written around spawn being (0, 0), which is a property this
 * preserves for free. A generated world could be centred -- MIN_X = -64,
 * MAX_X = 63 -- and the only thing that would buy is tidier numbers.
 */

/**
 * The y a player stands on: topmost terrain block at SURFACE_Y - 1, feet at
 * SURFACE_Y. On a flat world that is true EVERYWHERE, not just at spawn --
 * which is the whole request.
 *
 * WHY STILL 136, when generated terrain could stand at any height and there
 * is no longer a dark-forest floor to match. Twelve spec files IMPORT this
 * rather than hardcoding a number, which is the single reason swapping the
 * world out is a day and not a week -- but the suite is not the argument,
 * because those twelve would follow any value. The argument is the things
 * that would NOT follow: test/helpers/world.js keeps its own copy (it is a
 * separate module graph from src/), and several specs that carry literal
 * y-coordinates in a comment or a fixture. Keeping 136 makes all of that a
 * no-op.
 *
 * Nothing about 136 is load-bearing beyond that. It is high enough that the
 * four blocks below it are comfortably above the void, and low enough that
 * the build ceiling (see CEILING_Y in src/dimensions.js) is inside noa's
 * vertical chunk range from the ground.
 */
export const SURFACE_Y = WORLDS.overworld.surfaceY

/** Where main.js releases the player at boot. Derived from the same row
 *  spawnFor reads rather than rebuilt from constants, because the two
 *  disagreeing is a bug whose symptom is "sometimes you start in a wall". */
export const SPAWN = spawnFor('overworld')

/*
 * The Nether's spawn height, as chosen by scripts/terrain/nether.mjs's own
 * rule -- the lowest standable floor above the bedrock slab, six blocks of
 * headroom, no lava within three. That rule is written out in full there and
 * is not repeated here; what matters at this end is that the answer is a
 * CONSTANT and not a scan.
 *
 * Hardcoded rather than read from nether.json, and that is a real trade. The
 * manifest is fetched by nobody at runtime -- loadTerrain reads .bin only --
 * and adding a second fetch to the boot path to learn one integer would put
 * a network round trip in front of the world appearing. The integer is
 * checked instead: scripts/terrain/verify.mjs's check 4 asserts the asset has
 * a solid floor under this y and six blocks of air above it, so the constant
 * going stale fails a verify rather than dropping a visitor inside a rock.
 *
 * X and Z are 0.5 in both dimensions because both patches are pinned to the
 * same origin -- see the patch corner note in scripts/terrain/nether.mjs. So
 * going to the Nether moves you in y alone, which is as close to a portal as
 * a command gets.
 */
export const NETHER_SURFACE_Y = WORLDS.nether.surfaceY

export const NETHER_SPAWN = [0.5, NETHER_SURFACE_Y + 1, 0.5]

/*
 * Void death.
 *
 * The old island floated in open void and this sat just under its bedrock at
 * y=-60, so walking off an edge killed you. The imported patch had bedrock at
 * y=-64 running up to y=-60 and BARRIER walls on all four sides, so it moved
 * to -70: still real, still exercised by /tp, no longer reachable on foot.
 *
 * NOT MOVED for the superflat world, even though the overworld's floor is now
 * the bedrock layer just under SURFACE_Y and -70 is two hundred blocks below
 * that. It is tempting to derive this from the floor so a /tp into the void
 * kills promptly instead of after a long silent fall -- and it is wrong,
 * because VOID_Y is ONE constant for ALL dimensions and the Nether's encoded
 * range is y=0..127. Any value tied to the overworld's floor at 132 sits
 * INSIDE the Nether, so flying near its roof would kill you. A per-dimension
 * void floor is the real fix and it belongs to whoever next owns respawn.js.
 */
export const VOID_Y = -70

/* ---------------- the data ---------------- */

/*
 * Module state, deliberately. The alternative -- threading a `patch` argument
 * through getVoxelID -- would have changed the signature that noa's chunk
 * callback, respawn.js and thirteen spec files are written against, to express
 * something that is true exactly once per page load.
 */
let patch = null

/*
 * Every loaded dimension, by name, and which one getVoxelID currently answers
 * for. `patch` above is a cache of `patches.get(current)` rather than a
 * second source of truth: it is read on every voxel of every chunk -- six
 * million lookups for one world -- and a Map.get in that path is a cost paid
 * for nothing, since it can only change when setDimension is called.
 *
 * WHY A SECOND SLOT AT ALL, when the file's own header argues for one.
 *
 * The header's argument was against threading a `patch` ARGUMENT through
 * getVoxelID, and it still stands: the signature is what noa's chunk
 * callback, respawn.js and thirteen spec files are written against. This
 * keeps that signature exactly. What changed is the claim underneath it --
 * "something that is true exactly once per page load" -- which a second
 * dimension makes false.
 *
 * PURITY, restated a third time, because this is the line where it could
 * have been lost. getVoxelID is no longer pure in the plain sense: the same
 * (x, y, z) answers netherrack after setDimension('nether') and grass before
 * it. What it is instead is pure PER DIMENSION, and that is the property noa
 * actually needs -- because noa keys its chunk cache on `noa.worldName` and
 * throws away in-flight chunk data whose worldName no longer matches (see
 * lib/world.js setChunkData). So the contract is: whoever moves this slot
 * must move noa.worldName in the same breath, and src/dimensions.js is the
 * only caller that does. Call setDimension from anywhere else and you get a
 * chunk of the Nether cached under the overworld's name, which is exactly the
 * failure the old comment was guarding against.
 */
const patches = new Map()
let current = 'overworld'

/*
 * Palette index -> engine block id, rebuilt whenever a different `ids` table
 * is passed in. There is only ever one in practice; the cache key exists so
 * that a second Engine in the same page (tests have done this) can't silently
 * read the first one's ids.
 */
let idTable = null
let idTableFor = null

/**
 * Keys in the patch palette with no block in blocks.js. Should stay empty.
 *
 * It genuinely cannot be non-empty for a generated world -- flatworld.js
 * writes BLOCK_TYPES keys directly -- but it is still checked for one,
 * because a preset with a typo in it is exactly the mistake that would
 * otherwise render as a hole in the ground rather than as an error.
 */
const missing = new Set()

/*
 * Registering a world, shared by both entry points below.
 *
 * LOADING IS NOT ENTERING. A second dimension is prepared while you are
 * standing in the first one, and swapping the world out from under noa at the
 * moment a fetch resolves would be a change nobody asked for at a time nobody
 * chose. setDimension is the only thing that moves the slot -- the sole
 * exception being the dimension you are already in, which is how the
 * overworld gets installed at boot without a second call.
 */
function install(name, world, source) {
  /*
   * The geometry is stamped ONTO the world object, not looked up on every
   * voxel. getVoxelID runs 21 million times to build this patch once; a
   * WORLDS[current] lookup in there is a property chain walked for nothing,
   * since the answer can only change when setDimension does.
   *
   * A world with no row is a hard error rather than a default, because the
   * failure it prevents is silent: an unknown world would fall back to the
   * overworld's origin, render a perfectly plausible landscape, and put spawn
   * 87 blocks from where the manifest says it is.
   */
  const g = WORLDS[name]
  if (!g) throw new Error(`no geometry for world ${JSON.stringify(name)} -- add a row to WORLDS`)
  const [gw, gd] = extent(g)
  if (world.width !== gw || world.depth !== gd) {
    throw new Error(`world ${name} is ${world.width}x${world.depth}, `
      + `but WORLDS says ${gw}x${gd}`)
  }
  world.source = source
  world.minX = -g.originX
  world.minZ = -g.originZ
  patches.set(name, world)
  if (name === current) { patch = world; idTable = null; idTableFor = null }
  return world
}

/**
 * Fetch and decode an asset dimension, and make it available.
 *
 * THE HARD GATE. This throws rather than degrading, and must complete before
 * any chunk of this dimension is requested. noa asks for chunks within a tick
 * of a worldName change and a chunk answered once is cached forever, so there
 * is no "load it later" that does not also mean "invalidate and re-mesh
 * everything" -- and, worse, an answer of air-now-stone-later is exactly the
 * purity violation the header argues everything else rests on.
 *
 * ONLY THE NETHER TAKES THIS PATH NOW. It used to be the boot path for the
 * whole game, which is why main.js's top-level await was written around it.
 * A failed fetch here is now a failed `/dimension nether`, reported to the
 * player by src/dimensions.js, rather than a blank page.
 */
export async function loadTerrain(url, name) {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`terrain: ${res.status} ${res.statusText} for ${url}`)
  return install(name, decode(new Uint8Array(await res.arrayBuffer())), 'imported')
}

/**
 * Build a generated dimension, and make it available.
 *
 * @param build a zero-argument thunk returning a world in decode()'s shape --
 *   in practice `() => flatPatch({...})` from a row in src/dimensions.js.
 *
 * SYNCHRONOUS, and that is the entire difference that matters. There is no
 * promise to await, nothing to 404, and no window in which getVoxelID could
 * answer air for a world that is about to be stone. The thunk is called HERE
 * rather than in dimensions.js so that a dimension row stays data -- it names
 * how to build the world, it does not build it, and it is never called for a
 * dimension nobody visits.
 */
export function generateTerrain(build, name) {
  return install(name, build(), 'generated')
}

/** Has this dimension's asset been fetched yet? */
export const isLoaded = (name) => patches.has(name)

/** Which dimension getVoxelID is currently answering for. */
export const currentDimension = () => current

/**
 * Point the world at a different loaded dimension.
 *
 * Callers MUST set noa.worldName to the same string, or noa will serve cached
 * chunks of the old world beside fresh chunks of the new one. See the note on
 * `patches` above; src/dimensions.js does both together and is the only place
 * that should.
 */
/*
 * HOW MANY POI WORLDS STAY IN MEMORY: the one you are in and the one you came
 * from. A POI patch is generated (pure, 80 to 230 ms to rebuild) and holds
 * several megabytes of columns, and six visits used to keep all six forever:
 * used heap 98 MB at boot, 190 MB after the sixth POI, never coming back.
 * Only `poi:` worlds are dropped; the hub and fetched assets stay.
 */
const KEEP_POIS = 2
const recentPois = []

function evictOldPois(name) {
  if (!name.startsWith('poi:')) return
  const i = recentPois.indexOf(name)
  if (i >= 0) recentPois.splice(i, 1)
  recentPois.push(name)
  while (recentPois.length > KEEP_POIS) patches.delete(recentPois.shift())
}

export function setDimension(name) {
  const next = patches.get(name)
  if (!next) throw new Error(`setDimension(${JSON.stringify(name)}): not loaded`)
  current = name
  patch = next
  evictOldPois(name)
  // The palette is per-dimension, so the cached palette-index -> block-id
  // table is too. Forgetting this is the subtle version of the bug: index 2
  // is netherrack in one patch and deepslate in the other, so the world would
  // render as plausible garbage rather than as an error.
  idTable = null
  idTableFor = null
  return next
}

/** For tests and the console: what got loaded, or null. */
export function terrainInfo() {
  if (!patch) return null
  return {
    dimension: current,
    /* 'generated' or 'imported'. Reported because it is the one thing about
     * this world you cannot tell by looking at the numbers, and because it is
     * the answer to "does this build ship Mojang generator output". */
    source: patch.source,
    width: patch.width, depth: patch.depth,
    yMin: patch.yMin, yTop: patch.yTop,
    palette: patch.palette.length,
    originX: -patch.minX, originZ: -patch.minZ,
    missing: [...missing],
  }
}

/* ---------------- the edges ---------------- */

/**
 * World bounds, in world coordinates, for any world -- loaded or not.
 *
 * A FUNCTION OF A NAME now, where it used to be four exported constants
 * (MIN_X, MAX_X, MIN_Z, MAX_Z). Those constants described the overworld and
 * were read as describing "the world", which was the same sentence until the
 * mountain patch made it two. Nothing outside this file and
 * scripts/terrain/verify.mjs imported them, which is why this is a rename
 * rather than a migration.
 *
 * Takes a NAME rather than reading the current patch, because the verifier's
 * job is to check an asset that is not loaded and never will be -- it runs in
 * node with no fetch and no Engine. Defaulting to the current world keeps the
 * in-game caller honest at the same time.
 *
 * @param name a key of WORLDS; defaults to the world getVoxelID answers for.
 */
export function bounds(name = current) {
  const g = WORLDS[name]
  if (!g) throw new Error(`unknown world ${JSON.stringify(name)}`)
  return {
    minX: -g.originX, maxX: extent(g)[0] - g.originX - 1,
    minZ: -g.originZ, maxZ: extent(g)[1] - g.originZ - 1,
  }
}

/** Where a world puts you when you arrive in it. Centre of the spawn column,
 *  feet on its floor -- so it is (0.5, _, 0.5) in every world by construction,
 *  because every world's origin IS its spawn column. */
/* A function DECLARATION, where this was an arrow constant. SPAWN above is
 * defined two hundred lines earlier and calls it; only a declaration hoists.
 * The alternative -- moving SPAWN down here -- reorders a file whose reading
 * order is deliberate. */
export function spawnFor(name) {
  const g = WORLDS[name]
  if (!g) throw new Error(`unknown world ${JSON.stringify(name)}`)
  /* `?? 0` and not a required field: the Nether and the mountains genuinely
   * do arrive at their origin, and a row that says so by staying silent is
   * easier to read than three rows that all say `spawnX: 0`. */
  return [(g.spawnX ?? 0) + 0.5, g.surfaceY + g.drop, (g.spawnZ ?? 0) + 0.5]
}

/*
 * The barrier wall.
 *
 * Minecraft's barrier: solid, unbreakable, invisible. Registered in blocks.js
 * with `opaque: false` and NO material, which is not a detail -- see the long
 * note there. It stands in every column outside the patch, from the world
 * floor up to the top of the encoded range.
 *
 * Why a wall at all, when the old world's whole first experience was falling
 * off the edge: an 80x80 island in void reads as a thing you are standing ON.
 * A 128x128 window cut out of a real world does not -- it has a coastline, a
 * mountain and four biomes running off the edges, and walking to the edge of
 * that and dropping into nothing reads as a bug rather than as a design. The
 * invisible wall is the same lie Minecraft's own world border tells.
 *
 * The top of the wall is the top of the encoded data, not infinity, because
 * creative flight above it should feel like leaving the world rather than
 * scraping along glass.
 *
 * BOTH NUMBERS COME FROM THE PATCH rather than from constants here, and that
 * is now doing real work: the Nether's range is 0..127 and the flat
 * overworld's is 132..200 (see CEILING_Y in src/dimensions.js). When this was
 * written the overworld was an import whose range happened to be -64..185 and
 * deriving the wall changed nothing; the same three lines survived a change
 * of world generator without being looked at, which is the argument.
 *
 * A constant here would have quietly left the flat world with a wall running
 * from -64 -- two hundred blocks of invisible barrier under a floor nobody
 * can reach -- and a gap above 185 you could fly out of.
 */
const barrierBottom = () => patch.yMin
const barrierTop = () => patch.yTop

/* ---------------- the lookup ---------------- */

function buildIdTable(ids) {
  missing.clear()
  idTable = new Uint16Array(patch.palette.length)
  patch.palette.forEach((key, i) => {
    if (key === 'air') { idTable[i] = 0; return }
    const id = ids[key]
    if (id === undefined) { missing.add(key); idTable[i] = 0; return }
    idTable[i] = id
  })
  idTableFor = ids
}

/**
 * @returns the block id at a world coordinate, or 0 for air.
 *
 * Pure: same coordinate, same answer, every time, in any order, on any worker.
 */
export function getVoxelID(x, y, z, ids) {
  // Before a dimension has been installed this would answer air for the whole
  // world, and noa would cache that. Better to be loud: an engine built too
  // early is a bug in boot order, not a transient.
  if (!patch) throw new Error('getVoxelID before the world was built -- see main.js')
  if (ids !== idTableFor) buildIdTable(ids)

  /* patch.minX, not a module constant: the three worlds are 128 and 256
   * blocks wide and pinned to two different corners. Stamped on at install
   * so this stays two subtractions. */
  const px = x - patch.minX
  const pz = z - patch.minZ
  if (px < 0 || px >= patch.width || pz < 0 || pz >= patch.depth) {
    return (y >= barrierBottom() && y <= barrierTop()) ? ids.barrier : 0
  }
  if (y < patch.yMin || y > patch.yTop) return 0

  return idTable[patch.cols[pz * patch.width + px][y - patch.yMin]]
}

/**
 * Fill one noa chunk in place: the same answers as calling getVoxelID for
 * every voxel, written column by column straight into the typed array.
 *
 * WHY: a 32^3 chunk is 32,768 getVoxelID calls plus 32,768 ndarray.set calls,
 * each repeating the bounds and palette checks. Per column those checks are
 * the same, so they run once per column here, and a chunk wholly above the
 * world's top or below its floor returns at once (noa hands over a fresh,
 * zeroed array, and zero is air). Measured in the page on 546 chunks of the
 * hub and of Harvard: 105-114 ms down to 9-10 ms, every chunk identical to
 * the getVoxelID loop.
 *
 * @param data the ndarray noa passes to `worldDataNeeded`
 * @param x, y, z the chunk's world-space corner
 */
export function fillChunk(data, x, y, z, ids) {
  if (!patch) throw new Error('fillChunk before the world was built -- see main.js')
  if (ids !== idTableFor) buildIdTable(ids)
  const [sx, sy, sz] = data.shape
  const lo = Math.max(y, patch.yMin)
  const hi = Math.min(y + sy - 1, patch.yTop)
  if (lo > hi) return data
  const [tx, ty, tz] = data.stride
  const arr = data.data
  const base = data.offset
  const barrier = ids.barrier
  const { minX, minZ, width, depth, cols, yMin } = patch
  for (let i = 0; i < sx; i++) {
    const px = x + i - minX
    for (let k = 0; k < sz; k++) {
      const pz = z + k - minZ
      let at = base + i * tx + k * tz + (lo - y) * ty
      if (px < 0 || px >= width || pz < 0 || pz >= depth) {
        /* Outside the patch: barrier from the floor to the top. */
        if (barrier) for (let yy = lo; yy <= hi; yy++, at += ty) arr[at] = barrier
        continue
      }
      const col = cols[pz * width + px]
      for (let yy = lo; yy <= hi; yy++, at += ty) arr[at] = idTable[col[yy - yMin]]
    }
  }
  return data
}
