import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder'
import { Mesh } from '@babylonjs/core/Meshes/mesh'
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData'
import { Texture } from '@babylonjs/core/Materials/Textures/texture'
import { Color3 } from '@babylonjs/core/Maths/math.color'
import { MC } from './physics.js'
import { setEntityLight, setSunLight, keepMaterialLive } from './entityLight.js'
import { setTerrainLight, MC_FACE_SHADE } from './blockLight.js'
import {
  celestialAngle, sunDirection, skyColor, fogColor, sunriseColor, starBrightness,
  skyDarken, cloudColor, moonPhase,
} from './celestial.js'
import { installSkyDome } from './skyDome.js'

/*
 * FACE SHADING, and why the light points straight down.
 *
 * Reported: "the east edge of blocks has weirdly more lighting than the rest,
 * even at night. Isnt dynamic but should be I guess."
 *
 * The premise is backwards, and worth stating because it sends you at the
 * wrong fix. Minecraft's face shading is NOT dynamic and never has been. From
 * `BlockModelRenderer.EnumNeighborInfo` in the decompiled client, every face
 * carries a constant multiplier:
 *
 *     UP    1.0      NORTH  0.8      WEST  0.6      DOWN  0.5
 *                    SOUTH  0.8      EAST  0.6
 *
 * Those numbers scale the light level, so at night the whole table gets
 * darker together and the ordering never moves. The sun's position does not
 * enter into it. Chasing "make it follow the sun" would have produced
 * something less like Minecraft, not more.
 *
 * WHAT IS ACTUALLY WRONG is that the table is SYMMETRIC -- east and west are
 * both 0.6, north and south are both 0.8 -- and a Lambertian directional
 * light cannot be. `max(0, dot(n, -L))` is antisymmetric by construction: any
 * L with a horizontal component lights one side of every block and leaves the
 * opposite side on the ambient term alone. With the old [0.6, -1, -0.4] one
 * vertical face came out at ~0.99 of the top face and the one facing it at
 * ~0.5. Opposite faces of the same block differing 2:1 is a thing that never
 * happens in Minecraft, and it is what got reported.
 *
 * So the fix is to take the horizontal component OUT. Straight down means all
 * four side faces land on the same value and the asymmetry is gone.
 *
 * WHAT THIS DOES NOT BUY, honestly: N/S 0.8 vs E/W 0.6. One directional light
 * plus one scene-wide ambient term can express exactly two numbers -- "faces
 * the light" and "does not" -- so the four sides collapse to one value, and
 * the bottom collapses into it too. SIDE_SHADE is the mean of 0.8 and 0.6
 * rather than a taste knob. Getting the real five-value table needs per-face
 * shading in the terrain fragment shader; that is scoped in docs/lighting.md
 * alongside block light, because it is the same hook.
 *
 * Rejected: five directional lights, one per face direction, which does
 * express the table exactly. Babylon lights are scene-wide, so they would
 * also land on every entity -- and entity shading is a tuned model that lives
 * in entityLight.js and was explicitly not to be disturbed. Per-mesh
 * exclusion lists over dynamically created chunk meshes is a worse problem
 * than the one being solved.
 */

/*
 * The table MOVED, and this is the only line of it left here.
 *
 * Everything above is still true and is still the reason report #6 happened,
 * but the conclusion it reaches -- "getting the real five-value table needs
 * per-face shading in the terrain fragment shader" -- has since been done.
 * blockLight.js owns MC_FACE_SHADE and applies it from `vNormalW`, terrain
 * reads no Babylon light at all any more.
 */

/**
 * What a vertical face gets here. The mean of vanilla's 0.8 and 0.6, because
 * one ambient term cannot tell a north wall from an east one.
 */
const SIDE_SHADE = (MC_FACE_SHADE.north + MC_FACE_SHADE.east) / 2

/**
 * Straight down. Not "roughly down" -- any horizontal component at all is the
 * bug above. main.js hands this to noa so the first frame is already right;
 * the tick below keeps it there.
 */
export const LIGHT_VECTOR = [0, -1, 0]


/*
 * Clouds, sun and moon, and the way the sky answers the weather.
 *
 * The clouds are GEOMETRY, not a texture. A first attempt tiled the pack's
 * cloud image across one big plane and produced a flat white ceiling over the
 * entire sky -- because that image is a solid fill tile. Minetest and
 * Minecraft both build clouds out of blocks, and the cloud shapes come from
 * which cells exist, not from anything painted into the image.
 *
 * MINECRAFT HAS TWO CLOUD MODES, and this file used to build the wrong one.
 * "Fast" is one flat quad per cell: a paper ceiling from below, and edge-on
 * invisible from the side. "Fancy" is a BOX per cell -- 12x12 blocks across,
 * 4 blocks deep, its sides and its underside shaded darker than its top. That
 * box is the entire difference between clouds you fly through and a decal
 * stuck on the sky, so this builds Fancy.
 *
 * A grid of cells, each present or absent, with every EXPOSED face of every
 * present cell written into ONE mesh. One mesh matters: a few thousand boxes
 * would cost a draw call each and wreck the frame rate. Skipping the faces
 * between two neighbouring cells matters for a second reason beyond the vertex
 * count -- the clouds are translucent, so an interior face left in would be
 * visible THROUGH the cloud as a darker seam.
 *
 * The layer sits at a fixed world altitude and recenters horizontally on the
 * player, so it never rises and falls as you jump. The sun and moon are
 * likewise positioned in world space rather than parented to the camera.
 *
 * DAY/NIGHT runs on Minecraft's clock: 24000 ticks per full cycle at 20 ticks
 * per second, so 20 real minutes. t=0 is sunrise, 6000 noon, 12000 sunset,
 * 18000 midnight. Everything else -- sun and moon elevation, sky colour,
 * directional light, cloud brightness -- is derived from the sun's elevation,
 * which keeps them impossible to desync from each other.
 *
 * WEATHER arrives as three numbers pushed in by weather.js -- rain, thunder
 * and the lightning flash, each 0..1 -- and what they DO is owned here. Sky
 * colour, light level and cloud colour are already derived in one place from
 * one source; a second module writing them every frame would spend its life
 * fighting this one. weather.js owns when they change, sky.js owns what they
 * look like.
 */

const TICKS_PER_DAY = 24000
// Minecraft starts a new world at ~1000, just after sunrise.
const START_TIME = 1000

const clamp01 = v => v < 0 ? 0 : v > 1 ? 1 : v
/*
 * The weather tint (rain and thunder greying the sky and clouds toward their
 * own luminance) moved to src/celestial.js with the rest of vanilla's sky
 * arithmetic.
 */

/*
 * The sky's colors used to be three hand-picked swatches blended by sun
 * elevation, with the whole sky turning orange at sunset. They are vanilla's
 * functions now, in src/celestial.js, drawn as a gradient by src/skyDome.js.
 */

/* ------------------------------------------------------------------ *
 * Clouds
 * ------------------------------------------------------------------ *
 *
 * Every number here is Minecraft's, read off the renderer rather than tuned
 * by eye:
 *
 *   192    the Overworld's cloud level. It was 128 until 1.18 -- 1.17 shipped
 *          with 128 despite a snapshot that said otherwise.
 *   0.33   and the slab is actually drawn at cloudHeight + 0.33, so it spans
 *          192.33 to 196.33. Copied because it is free, and because sitting
 *          off the block grid is what stops a cloud z-fighting anything built
 *          at that altitude.
 *   12     blocks per cell -- CELL_SIZE_IN_BLOCKS in 1.21's CloudRenderer.
 *          One pixel of clouds.png IS a 12x12 block cell. (The wiki says
 *          16x16 for Fancy. The wiki is wrong.)
 *   4      blocks thick, the height of a Fancy cloud box.
 *   0.8    alpha, on every cloud vertex in every version since 1.11.
 *   0.6    blocks per second of drift -- 0.03 per tick -- and it travels WEST.
 *          The offset is added to the X texture COORDINATE, so the pattern
 *          moves the opposite way to the number going up.
 *
 *          West is +X HERE, which is the opposite of Minecraft and is not a
 *          choice this file gets to make: Babylon's scene is left-handed, so
 *          facing +Z puts +X on your right, and Minecraft facing south puts
 *          west on your right. The long version is the compass note in
 *          debugScreen.js. See CLOUD_DRIFT below.
 *
 * Face shading is Minecraft's too, and it is the tell that a cloud is solid:
 * top 1.0, underside 0.7, north and south 0.8, east and west 0.9. Those last
 * two are the way round that reads wrong -- the shader's faceColors array in
 * 1.21.6 says north/south 0.8, west/east 0.9 -- and flat-shading them all
 * alike turns the box straight back into a silhouette.
 */
const CLOUD_HEIGHT = 192.33
const CLOUD_CELL = 12
const CLOUD_DEPTH = 4
const CLOUD_ALPHA = 0.8
/*
 * Positive X, because clouds always float west and west is +X here.
 *
 * It was -0.6 until the terrain asset stopped being mirrored in X
 * (scripts/terrain/extract.mjs, MIRROR_X). That is worth being precise about,
 * because the sign was not wrong before and is not a typo now: while the
 * terrain was a mirror image of the save it came from, Minecraft's west WAS
 * -X in this world, and the clouds drifted over the ground correctly. The flip
 * corrected the ground and left the sky behind, so the sky follows.
 */
const CLOUD_DRIFT = 0.6

const SHADE_TOP = 1.0
const SHADE_BOTTOM = 0.7
const SHADE_NS = 0.8
const SHADE_EW = 0.9

/*
 * How far the layer reaches, in cells. 96 cells of 12 blocks is 1152 blocks
 * across, and the field is clipped to a ROUND shape inside that -- which is
 * what 1.21.6 does (`x*x + z*z <= r*r` over a radius of cloudRange chunks,
 * 128 by default, so 2048 blocks). Ours is half vanilla's radius and a fifth
 * of its cell count, because 2048 blocks of cloud is 30k quads to cover sky
 * this world's 80x80 island cannot see past anyway.
 *
 * The radius is the number that decides whether the altitude reads right.
 * At 576 blocks the furthest cloud sits about 12 degrees above the horizon,
 * so the layer recedes to a vanishing point like a real ceiling. The previous
 * 168-block layer stopped 37 degrees up, which reads as a small disc hanging
 * directly overhead -- and THAT, not the altitude, is what made 192 look too
 * high.
 */
const CLOUD_GRID = 96
const CLOUD_RADIUS = CLOUD_GRID / 2   // 48 cells, 576 blocks

/*
 * THE FIELD REPEATS ALONG X EVERY 48 CELLS, and that is not decoration.
 *
 * The drift offset has to be bounded or the layer walks off the player at 0.6
 * blocks/sec -- 2160 blocks an hour, four times the radius. Bounding it means
 * subtracting some whole number of blocks from the offset at some point, and
 * the ONLY subtraction a rigid mesh can absorb without the sky visibly
 * teleporting is one that maps the cloud field exactly onto itself. So the
 * field is built periodic in X, and the drift wraps by exactly that period.
 *
 * The old code assumed the field was periodic every ONE cell -- it wrapped the
 * drift at CLOUD_CELL and snapped the recentering to whole cells -- and it is
 * not: value noise on an 8-cell and a 3-cell lattice repeats at neither. Both
 * "wraps" therefore slid the entire sky sideways by 12 blocks. That was the
 * bug: every cell boundary you crossed, and every 20 seconds regardless, the
 * clouds jumped a cell backwards. Measured at 11.98 blocks a jump, six of them
 * in nine seconds of sprint-jumping.
 *
 * 48 cells because both octave periods have to divide it (48/8, 48/3) and
 * because the repeat distance is then 576 blocks, the same as the radius: two
 * copies of the pattern across the visible sky, which at this altitude and
 * this alpha is not something the eye picks out. Smaller repeats sooner and
 * reads as wallpaper; larger costs quads, because of DRIFT_SLACK below.
 *
 * Periodic in X ONLY. The drift is X-only, so Z needs nothing, and leaving Z
 * alone halves how much repetition there is to notice.
 */
const CLOUD_PERIOD = 48
const CLOUD_PERIOD_BLOCKS = CLOUD_PERIOD * CLOUD_CELL

/*
 * Extra cells built onto each end of the layer in X, so the wrapped drift
 * offset never drags the rim into view.
 *
 * The layer is centred on the player plus the drift, and the drift wraps
 * within +/- half a period, so the mesh centre sits up to 24 cells off the
 * player. Without this slack the near rim would close from 576 blocks to 288 --
 * 33 degrees above the horizon, which the radius comment above explains is
 * exactly what makes a cloud layer read as a disc hanging overhead rather
 * than as a ceiling.
 *
 * The shape that results is a capsule rather than a circle: a circle of radius
 * 48 cells swept along X. Whatever the drift offset, the player has a full
 * 576 blocks of cloud in every direction.
 */
const DRIFT_SLACK = CLOUD_PERIOD / 2

/*
 * Deterministic value hash. Math.random would reshuffle the sky on every page
 * load and, worse, on every rebuild of the layer.
 */
function hash01(i, j) {
  let h = Math.imul(i * 374761393 + j * 668265263, 1274126177)
  h = (h ^ (h >>> 13)) >>> 0
  return (h % 1000) / 1000
}

const smoothstep = t => t * t * (3 - 2 * t)
const lerp = (a, b, t) => a + (b - a) * t

/* Value noise: the hash sampled on a coarse lattice and smoothly interpolated
 * between lattice points, which is what turns isolated random cells into
 * connected shapes.
 *
 * The lattice COLUMN index wraps at CLOUD_PERIOD/period, which is what makes
 * the finished field repeat every CLOUD_PERIOD cells along X. Wrapping the
 * lattice rather than the sample coordinate matters: the interpolation still
 * runs between two adjacent lattice points at the seam, so the repeat is
 * seamless instead of showing a hard edge every 576 blocks. */
function valueNoise(i, j, period) {
  const x = i / period, z = j / period
  const x0 = Math.floor(x), z0 = Math.floor(z)
  const fx = smoothstep(x - x0), fz = smoothstep(z - z0)
  const columns = CLOUD_PERIOD / period
  const xa = ((x0 % columns) + columns) % columns
  const xb = (xa + 1) % columns
  return lerp(
    lerp(hash01(xa, z0), hash01(xb, z0), fx),
    lerp(hash01(xa, z0 + 1), hash01(xb, z0 + 1), fx),
    fz)
}

/*
 * Which cells are cloud.
 *
 * Rejected: a flat 42% random fill, which is what this was. It is invisible in
 * Fast mode -- a flat quad either side of a gap reads as one ragged sheet --
 * and it falls apart the moment the cells have sides, because scattered
 * single cells become a field of floating dice. Minecraft's clouds.png is
 * hand-drawn BLOBS, dozens of cells across with holes punched in them, so the
 * field has to be spatially correlated. Two octaves of value noise at periods
 * 8 and 3, thresholded, covers 38.6% of the sky in blobs of roughly the right
 * size -- measured over a 200x200 sample, not guessed.
 *
 * BOTH OCTAVE PERIODS MUST DIVIDE CLOUD_PERIOD, or the field stops repeating
 * at the distance the drift wraps by and the wrap becomes visible again. 8 and
 * 3 both divide 48. The day/night spec checks the repeat rather than trusting
 * this comment.
 */
function cellFilled(i, j) {
  return valueNoise(i, j, 8) * 0.7 + valueNoise(i, j, 3) * 0.3 > 0.55
}

function buildCloudLayer(noa, scene) {
  const mat = noa.rendering.makeStandardMaterial('cloud-mat')
  mat.disableLighting = true
  /*
   * White here; the tick loop rewrites it with the time-of-day and weather
   * colour. With lighting off, StandardMaterial multiplies emissiveColor into
   * the vertex colour below rather than adding to it (see the long note in
   * particles.js), so this one uniform dims every face and the per-face shades
   * keep their ratios.
   */
  mat.emissiveColor = new Color3(1, 1, 1)
  /*
   * LIVE, or the line above is the only colour the clouds ever get. noa's
   * performancePriority makes Babylon freeze every material after its first
   * ready check, and a frozen StandardMaterial stops uploading emissiveColor,
   * so the tick's midnight (0.1, 0.1, 0.15) stayed in JavaScript and the
   * clouds drew white all night (77-torch-flame probe). See keepMaterialLive.
   */
  keepMaterialLive(mat)
  mat.specularColor = new Color3(0, 0, 0)
  // noa leaves ambientColor white and Babylon adds that term even with
  // lighting disabled, which blows flat white out to a glaring sheet.
  mat.ambientColor = new Color3(0, 0, 0)
  mat.alpha = CLOUD_ALPHA
  // Real boxes now, so the back faces are the insides and culling them is
  // both correct and half the fill. Fast mode needed them; Fancy does not.
  mat.backFaceCulling = true
  /*
   * DO NOT set needDepthPrePass here, however tempting it looks. Vanilla does
   * render clouds twice -- colour mask off to lay down depth, then again to
   * draw -- and that flag is Babylon's name for the same trick, but under
   * swiftshader it renders the layer SOLID BLACK: the prepass draw ignores the
   * colour mask, and the real draw is then rejected by its own depth. Babylon
   * writes depth for alpha-blended meshes anyway, which gets the part that
   * mattered (the nearest cloud face wins; no double-blended dark seams).
   */

  const positions = []
  const colors = []
  const indices = []

  /*
   * Corners counter-clockwise as seen from OUTSIDE the box -- and then the
   * indices are emitted backwards, because Babylon's front face is the
   * CLOCKWISE one. That is not a guess: a known-good box (blockMeshes' slab)
   * has every face's right-hand cross product pointing INTO the solid. Get it
   * backwards and the layer still draws, wrong side out: from below you see
   * the top face's shading on the underside, which is a very quiet bug.
   */
  const quad = (shade, ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz) => {
    const v = positions.length / 3
    positions.push(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz)
    for (let k = 0; k < 4; k++) colors.push(shade, shade, shade, 1)
    indices.push(v, v + 2, v + 1, v, v + 3, v + 2)
  }

  const R = CLOUD_RADIUS
  /*
   * Clipped to a CAPSULE -- a circle of radius R swept along X by the drift
   * slack, which for a zero offset is exactly the circle 1.21.6+ clips its own
   * layer to (`x*x + z*z <= r*r`). The clip matters for the same reason it
   * does in vanilla: the corners of a square reach 40% further than its edges,
   * and the only thing a player can tell from that is that the sky ends in a
   * straight line over there.
   *
   * Anything outside the capsule counts as EMPTY rather than as absent, which
   * is what keeps the rim's side faces: testing cellFilled alone would cull
   * each edge face against a neighbour that is never drawn and leave the rim
   * open, so the layer would be a ring of doorless rooms seen from below.
   * Cells outside the loop bounds fall out of the same test, so the edges of
   * the grid need no special case.
   */
  const filled = (i, j) => {
    const ci = Math.max(0, Math.abs(i + 0.5) - DRIFT_SLACK), cj = j + 0.5
    if (ci * ci + cj * cj > R * R) return false
    return cellFilled(i, j)
  }

  // Cells are indexed from the middle of the layer, not from a corner, because
  // the drift offset is measured from the middle and one of the two has to
  // carry the half-width otherwise.
  const RX = R + DRIFT_SLACK
  let cells = 0
  for (let i = -RX; i < RX; i++) {
    for (let j = -R; j < R; j++) {
      if (!filled(i, j)) continue
      cells++
      const x0 = i * CLOUD_CELL, x1 = x0 + CLOUD_CELL
      const z0 = j * CLOUD_CELL, z1 = z0 + CLOUD_CELL
      const y0 = 0, y1 = CLOUD_DEPTH

      quad(SHADE_TOP, x0, y1, z0, x0, y1, z1, x1, y1, z1, x1, y1, z0)
      quad(SHADE_BOTTOM, x0, y0, z0, x1, y0, z0, x1, y0, z1, x0, y0, z1)
      if (!filled(i - 1, j)) quad(SHADE_EW, x0, y0, z0, x0, y0, z1, x0, y1, z1, x0, y1, z0)
      if (!filled(i + 1, j)) quad(SHADE_EW, x1, y0, z0, x1, y1, z0, x1, y1, z1, x1, y0, z1)
      if (!filled(i, j - 1)) quad(SHADE_NS, x0, y0, z0, x0, y1, z0, x1, y1, z0, x1, y0, z0)
      if (!filled(i, j + 1)) quad(SHADE_NS, x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1)
    }
  }

  const layer = new Mesh('clouds', scene)
  const vd = new VertexData()
  vd.positions = new Float32Array(positions)
  vd.colors = new Float32Array(colors)
  /*
   * 32-bit indices, because ~6800 quads is 27k vertices and a 16-bit index
   * buffer tops out at 65k -- one CLOUD_GRID bump away from a layer that
   * silently folds in on itself. Babylon picks the width from the array type.
   */
  vd.indices = new Uint32Array(indices)
  vd.applyToMesh(layer, false)
  layer.material = mat
  layer.isPickable = false
  // The layer is always overhead and always larger than the view; the octree's
  // culling test can only ever answer "yes".
  layer.alwaysSelectAsActiveMesh = true

  // REQUIRED. noa installs its own selection octree, so Babylon picks what to
  // render from that rather than from scene.meshes. A mesh built directly in
  // the scene and never registered here is silently never drawn.
  noa.rendering.addMeshToScene(layer)
  return { mesh: layer, mat, cells, quads: indices.length / 6 }
}

export function installSky(noa) {
  const scene = noa.rendering.getScene()
  const player = noa.playerEntity

  const clouds = buildCloudLayer(noa, scene)

  /* ---- sun and moon ---- */
  const celestial = (name, file, size) => {
    const tex = new Texture(file, scene, true, false, Texture.NEAREST_SAMPLINGMODE)
    tex.hasAlpha = true
    const mat = noa.rendering.makeStandardMaterial(`${name}-mat`)
    /*
     * emissiveTexture for the colour, opacityTexture for the cutout.
     *
     * Minecraft's sun and moon have no alpha channel -- they are discs on
     * solid black, hidden by additive blending. build-textures derives alpha
     * from luminance so plain alpha blending works, and opacityTexture reads
     * that channel explicitly. useAlphaFromDiffuseTexture did not apply here
     * and left a black square around the sun.
     */
    mat.emissiveTexture = tex
    mat.opacityTexture = tex
    mat.diffuseColor = new Color3(0, 0, 0)
    mat.emissiveColor = new Color3(1, 1, 1)
    // noa leaves ambientColor white and Babylon adds that term even with
    // lighting disabled, which lifts the cutout back into a grey box.
    mat.ambientColor = new Color3(0, 0, 0)
    mat.specularColor = new Color3(0, 0, 0)
    mat.disableLighting = true
    mat.backFaceCulling = false

    const mesh = CreatePlane(name, { size }, scene)
    mesh.material = mat
    mesh.isPickable = false
    // Always face the camera, so they stay discs rather than foreshortened
    // rectangles as you turn.
    mesh.billboardMode = 7 // BILLBOARDMODE_ALL
    noa.rendering.addMeshToScene(mesh)
    return { mesh, mat }
  }

  /*
   * Vanilla's quads: the sun is 30 units either side of center at distance
   * 100, the moon 20. Scaled to SKY_DIST so the angle on screen is vanilla's.
   * They were 60 and 40 at 260, about 40% of vanilla's size.
   */
  const SKY_DIST = 260
  const sun = celestial('sun', '/textures/sun.png', 0.6 * SKY_DIST)
  const moon = celestial('moon', '/textures/moon_phases.png', 0.4 * SKY_DIST)
  /*
   * Moon phases: moon_phases.png is vanilla's 4 x 2 sheet, phase 0 (full) at
   * the top left. One cell is shown by scaling and offsetting the UVs.
   */
  const moonTex = moon.mat.emissiveTexture
  moonTex.uScale = 0.25
  moonTex.vScale = 0.5
  let shownPhase = -1
  const showPhase = (phase) => {
    if (phase === shownPhase) return
    shownPhase = phase
    moonTex.uOffset = (phase % 4) * 0.25
    // invertY is false, so v runs down the image: row 0 is the top half.
    moonTex.vOffset = Math.floor(phase / 4) * 0.5
  }
  showPhase(0)

  const dome = installSkyDome(noa)

  const local = [0, 0, 0]
  const global = [0, 0, 0]
  let drift = 0
  let time = START_TIME
  /*
   * Whole days elapsed. `time` wraps at 24000, which the clock specs pin, so
   * the day count vanilla keeps in dayTime lives here: the moon's phase and
   * `/time query day` read it.
   */
  let day = 0
  // Vanilla's gameTime: ticks since the world started, which no command and
  // no gamerule stops. `/time query gametime` reads it.
  let gameTime = 0

  /*
   * THE CLOCK'S OFF SWITCH.
   *
   * This flag is why the doDaylightCycle hack in main.js is gone. That hack
   * let the clock advance and then put it back every tick from outside, and
   * main.js's own comment called it a hack and named this as the honest
   * version. It was right, and it is worth having on its own merits quite
   * apart from the Nether: pinning from outside is correct only as long as
   * this file's tick runs BEFORE main.js's, which is true only because of the
   * order two installers happen to be called in. Registration order is not a
   * contract. Not advancing is.
   *
   * `running` gates the ADVANCE and nothing else. Everything downstream of
   * `time` -- sun position, light, ambient, entity light, cloud colour --
   * still runs every tick with a frozen clock, which is what makes /time set
   * work while the cycle is stopped. A flag that skipped the whole tick would
   * have looked identical for one frame and then left the sun wherever it was
   * when someone typed the command.
   */
  let running = true

  /*
   * THE SKY'S OFF SWITCH, which is a different question and gets a different
   * flag.
   *
   * Non-null means "this dimension has no sky": no sun, no moon, no clouds,
   * and a fixed light level instead of one derived from the clock. It carries
   * the two numbers a skyless dimension still has to supply --
   *
   *   clearColor  what is behind the geometry. In the Nether you never see
   *               it (there is a bedrock roof) but it is the colour of any
   *               gap, and leaving it sky-blue shows through the fog at
   *               distance as a blue haze.
   *   level       the daylight level, 0..1, which is NOT decoration. It is
   *               fed to setEntityLight, and entityLight.js is what every
   *               skin and held-item material reads. Skip it and every player
   *               model in the world freezes at whatever the clock last wrote
   *               -- so walking into the Nether at midnight would leave you
   *               and everyone else pitch black under a lit ceiling.
   *
   * The clock is NOT stopped by this. Vanilla's Nether has no cycle you can
   * see, and it also has a time of day still ticking away in the overworld
   * that you come back to. Freezing it here would mean the sun was where you
   * left it however long you spent below, which is the one observable way to
   * get this wrong.
   */
  let skyless = null
  /* () => [r, g, b] while the camera is under water, else null. Set by
   * main.js from underwater.js; see setUnderwaterFog. */
  let underwaterFog = () => null

  /* Weather, as pushed in by weather.js. Owned there, applied here. */
  let rainLevel = 0
  let thunderLevel = 0
  let flash = 0

  const scene_ = scene
  /*
   * noa's one DirectionalLight. Its job SHRANK this pass and it is worth
   * saying what is left of it.
   *
   * Terrain no longer reads it -- blockLight.js applies vanilla's per-face
   * table in the fragment shader and throws Babylon's lighting away. Entities
   * no longer read it either -- entityLight.js owns a two-light rig of its own
   * and takes every entity mesh off this one. What is left is
   * blockMeshes.js's non-cube meshes: slabs, stairs, fences, torches. They are
   * terrain in every way except that they are thin instances of a hand-built
   * mesh with their own materials, so the terrain plugin's shader hook does
   * not reach them, and they still want the vertical vector for exactly the
   * reason report #6 gave. When they get the face table, this light can go.
   */
  const light = noa.rendering.light
  setSunLight(light)

  const place = (mesh, dx, dy, dz, px, py, pz) => {
    global[0] = px + dx * SKY_DIST
    global[1] = py + dy * SKY_DIST
    global[2] = pz + dz * SKY_DIST
    noa.globalToLocal(global, null, local)
    mesh.position.set(local[0], local[1], local[2])
  }

  /*
   * The skyless tick. Deliberately a hard EARLY RETURN out of the real one
   * rather than a set of `if (skyless)` guards threaded through it.
   *
   * The real tick is a hundred lines of celestial arithmetic -- sun
   * elevation, sky gradient, weather tint, lightning, cloud colour, cloud
   * drift -- and every one of those is a statement about a dimension with a
   * sky. Guarding them individually would have left eleven chances to forget
   * one, and the ones you forget are invisible: a cloud layer you cannot see
   * because it is above a bedrock roof still costs a draw call and still
   * slides around.
   *
   * What it must NOT skip is the three writes the rest of the engine depends
   * on happening every tick -- clearColor, the light, and setEntityLight --
   * so those are restated here rather than shared. Six lines duplicated
   * against a whole function's worth of things that would otherwise apply in
   * a place they make no sense.
   */
  const tickSkyless = () => {
    sun.mesh.setEnabled(false)
    moon.mesh.setEnabled(false)
    clouds.mesh.setEnabled(false)
    dome.setEnabled(false)

    const [r, g, b] = skyless.clearColor
    scene_.clearColor.set(r, g, b, 1)

    const level = skyless.level
    if (light) {
      light.intensity = level
      /*
       * Straight down. The Nether's light comes from lava and glowstone,
       * which this engine has no concept of -- there are no point lights and
       * no propagated block light, only one directional light and an ambient
       * term. Vertical is the honest approximation: it lights floors and tops
       * of things, leaves walls darker, and has no direction you can read a
       * time of day off. It used to carry a -0.15 tilt on z, which was the
       * same opposite-faces-disagree bug as the Overworld's, just quieter.
       */
      light.direction.set(...LIGHT_VECTOR)
    }
    scene_.ambientColor.set(level * SIDE_SHADE, level * SIDE_SHADE, level * SIDE_SHADE)
    setEntityLight(level)
    setTerrainLight(level)
  }

  noa.on('tick', (dt) => {
    const secs = dt / 1000
    const p = noa.ents.getPositionData(player).position

    gameTime += secs * MC.TICKS_PER_SECOND
    if (running) {
      time += secs * MC.TICKS_PER_SECOND
      if (time >= TICKS_PER_DAY) { day += Math.floor(time / TICKS_PER_DAY); time %= TICKS_PER_DAY }
    }

    if (skyless) { tickSkyless(); return }

    /*
     * The sun's direction from vanilla's celestial angle (src/celestial.js),
     * which is not linear in the clock: noon is 6000 and overhead, but the sun
     * crosses the horizon at about 12785 and 23215, not 12000 and 0.
     *
     * East is -X in this engine (Babylon's scene is left-handed, see the
     * compass note in debugScreen.js), so the sun rises at -X and sets at +X.
     */
    const angle = celestialAngle(time)
    const [sunX, elevation] = sunDirection(angle)

    place(sun.mesh, sunX, elevation, 0, p[0], p[1], p[2])
    place(moon.mesh, -sunX, -elevation, 0, p[0], p[1], p[2])
    showPhase(moonPhase(day * TICKS_PER_DAY + time))
    // Hide whichever one is below the horizon so it can't shine through the
    // island from underneath.
    sun.mesh.setEnabled(elevation > -0.15)
    moon.mesh.setEnabled(elevation < 0.15)
    /*
     * Vanilla multiplies the sun and moon's alpha by (1 - rainLevel), so a
     * storm swallows them rather than leaving a disc hanging in an overcast
     * sky. Nothing simulates cloud COVER -- this is the whole of it.
     */
    const celestialAlpha = 1 - rainLevel
    const wet = underwaterFog()
    sun.mat.alpha = wet ? 0 : celestialAlpha
    moon.mat.alpha = wet ? 0 : celestialAlpha

    /*
     * The zenith color is also what clearColor holds. The dome covers the
     * whole background, so clearColor is only ever seen through a gap in it,
     * and "the sky color" is the most useful thing for it to report.
     */
    const sky = skyColor(angle, rainLevel, thunderLevel, flash)
    dome.setEnabled(true)
    dome.update({
      sky,
      fog: fogColor(angle, rainLevel, thunderLevel),
      sunrise: rainLevel < 1 ? sunriseColor(angle) : null,
      sunX,
      angle,
      stars: starBrightness(angle, rainLevel),
    })
    scene_.clearColor.set(sky[0], sky[1], sky[2], 1)
    /*
     * UNDER WATER THE SKY IS FOG. Vanilla still draws the sky with the eyes in
     * water, but through the water fog, whose end (96 blocks at most, 24 on
     * entry) is far short of the sky's distance, so every sky pixel comes out
     * as the fog colour; FogRenderer clears to that colour too. The dome here
     * is unfogged by design (applyFog = false: it is the background, not a
     * thing at a distance), so the honest equivalent is to put the dome,
     * stars, sun and moon away and clear to the fog colour. Without this the
     * translucent water surface showed the sky straight through from below,
     * brighter with the vanilla water texture, whose alpha is lower.
     */
    if (wet) {
      dome.setEnabled(false)
      scene_.clearColor.set(wet[0], wet[1], wet[2], 1)
    }

    /*
     * Level.getSkyDarken: 0.2 at night, 1 at noon, and rain and thunder each
     * take five sixteenths of the daylight part, so a storm reads as dusk
     * without the clock moving. It used to be a hand-fit curve with a 0.18
     * floor that also scaled the floor down in a storm.
     */
    const level = Math.max(skyDarken(angle, rainLevel, thunderLevel), flash)
    if (light) {
      light.intensity = level
      /*
       * Fixed, and vertical. See MC_FACE_SHADE at the top: vanilla's face
       * shading does not rotate with the sun, and a tilted light is what made
       * one side of every block twice as bright as the other. `sunX` still
       * drives the sun MESH and the sky gradient -- the sun visibly crosses
       * the sky, it just does not drag the block shading around with it.
       */
      light.direction.set(...LIGHT_VECTOR)
    }
    scene_.ambientColor.set(level * SIDE_SHADE, level * SIDE_SHADE, level * SIDE_SHADE)
    /*
     * The same number, pushed at every entity material -- player, NPCs, held
     * items. Terrain gets it for free through light.intensity and the scene
     * ambient above; entities do not, because they carry an emissive floor to
     * keep faces turned away from the one directional light off pure black,
     * and a floor that does not move is a model that never gets dark. That is
     * exactly the bug this call fixes. See entityLight.js for why the floor
     * has to exist and why it belongs there rather than as a constant at each
     * material's construction site.
     */
    setEntityLight(level)
    setTerrainLight(level)

    /*
     * Cloud colour, Minecraft's Level.getCloudColor: white, tinted by the
     * weather, then scaled by the time of day -- red and green to 0.9x + 0.1,
     * blue to 0.85x + 0.15. The floors are why midnight clouds are dim blue
     * rather than black, and the blue floor being HIGHER is why they read as
     * cold at night instead of just dark.
     *
     * They are emissive, so without this they would glow at midnight like
     * strip lights.
     */
    const [cr, cg, cb] = cloudColor(angle, rainLevel, thunderLevel)
    clouds.mat.emissiveColor.set(
      Math.min(1, cr + flash * 0.6),
      Math.min(1, cg + flash * 0.6),
      Math.min(1, cb + flash * 0.6))

    /*
     * The layer follows the player EXACTLY, and the drift is the only motion
     * the sky has of its own.
     *
     * The old version snapped the recentering to whole cells, which is where
     * the clouds-jump-backwards bug lived: a snap is invisible only if the
     * field repeats every cell, and this one repeats every 48 (see
     * CLOUD_PERIOD). Crossing a cell boundary moved the layer a whole 12
     * blocks in the direction you were running, so the clouds stepped
     * backwards relative to you -- once every 1.5 seconds at sprint-jump
     * speed.
     *
     * Following exactly is what the snap was reaching for anyway: the reason
     * it existed was to stop the sky sliding around as you walk, and zero
     * parallax does that better than a snap with a jump in it. It costs the
     * one thing vanilla has and this does not -- clouds anchored in world
     * space, so you can walk out from under one -- and that trade is the
     * owner's call, recorded here so the next reader knows it was a choice.
     *
     * The wrap below is the one discontinuity left, and it is invisible by
     * construction: CLOUD_PERIOD_BLOCKS is exactly the distance the field
     * repeats over, so the layer lands on a copy of itself. Only the rim, 576
     * blocks out, has cells that come and go, and it happens once every 16
     * minutes.
     */
    drift += secs * CLOUD_DRIFT
    // Wrapped in both directions rather than only the one CLOUD_DRIFT happens
    // to move today. The sign of the drift changed once already (see
    // CLOUD_DRIFT) and a one-sided wrap is a bug that takes eight minutes of
    // real time to appear.
    if (drift < -CLOUD_PERIOD_BLOCKS / 2) drift += CLOUD_PERIOD_BLOCKS
    if (drift > CLOUD_PERIOD_BLOCKS / 2) drift -= CLOUD_PERIOD_BLOCKS
    global[0] = p[0] + drift
    global[1] = CLOUD_HEIGHT
    global[2] = p[2]
    noa.globalToLocal(global, null, local)
    clouds.mesh.position.set(local[0], local[1], local[2])
  })

  return {
    getTime: () => time,
    /*
     * Any tick count. The time of day wraps to 0..23999 as it always has, and
     * a count past the first day also sets the day number, so `/time set 30000`
     * means day 1 at 6000 the way vanilla's dayTime does.
     */
    setTime: (t) => {
      day = Math.max(0, Math.floor(t / TICKS_PER_DAY))
      time = ((t % TICKS_PER_DAY) + TICKS_PER_DAY) % TICKS_PER_DAY
    },
    /** Whole days elapsed, vanilla's dayTime / 24000. */
    get day() { return day },
    get gameTime() { return Math.floor(gameTime) },
    /** vanilla's dayTime: days and time of day as one count. */
    get dayTime() { return day * TICKS_PER_DAY + Math.floor(time) },
    get celestialAngle() { return celestialAngle(time) },
    get moonPhase() { return moonPhase(day * TICKS_PER_DAY + time) },
    dome,
    TICKS_PER_DAY,

    /**
     * Stop or start the 24000-tick clock. This is what /gamerule
     * doDaylightCycle drives; see the note at `running`.
     */
    setRunning(on) { running = !!on },
    get running() { return running },

    /**
     * Give this dimension a sky, or take it away.
     *
     * `null` restores the normal one. Anything else is `{ clearColor, level }`
     * and means no sun, no moon, no clouds; see the note at `skyless`.
     *
     * The meshes are re-enabled HERE, on the way back, rather than in the
     * normal tick. Putting `setEnabled(true)` in the tick would have been one
     * line shorter and would have fought the sun's own visibility logic three
     * times a second forever, for a transition that happens when someone
     * types a command.
     */
    setSkyless(opts) {
      skyless = opts ? { clearColor: opts.clearColor, level: clamp01(opts.level) } : null
      if (!skyless) {
        sun.mesh.setEnabled(true)
        moon.mesh.setEnabled(true)
        clouds.mesh.setEnabled(true)
      }
    },
    get skyless() { return skyless },

    /** Hand the sky a source for "the camera is under water, in this fog
     *  colour" (`() => [r, g, b] | null`). A getter rather than a push on
     *  entry and exit so the sky tick reads it at its own rate. */
    setUnderwaterFog(fn) { underwaterFog = fn ?? (() => null) },

    /**
     * Weather, pushed in by weather.js. Levels are 0..1 and already ramped --
     * this module does no smoothing of its own, so that "how fast does a storm
     * roll in" lives in exactly one place.
     */
    setWeatherLevels({ rain = 0, thunder = 0, flash: f = 0 } = {}) {
      rainLevel = clamp01(rain)
      thunderLevel = clamp01(thunder)
      flash = clamp01(f)
    },
    get rainLevel() { return rainLevel },
    get thunderLevel() { return thunderLevel },

    /** Cloud altitude and geometry, for the verification script. */
    clouds: {
      get mesh() { return clouds.mesh },
      get cells() { return clouds.cells },
      get quads() { return clouds.quads },
      height: CLOUD_HEIGHT,
      cell: CLOUD_CELL,
      depth: CLOUD_DEPTH,
      /*
       * The drift offset and the period it wraps at, exposed so a test can
       * check the continuity claim above rather than take it on trust. The
       * wrap is 16 minutes apart, which no test is going to sit through, so
       * the test it enables instead is the one that matters: that the field
       * really does repeat at this period, which is what makes the wrap
       * invisible whenever it does come around.
       */
      period: CLOUD_PERIOD_BLOCKS,
      periodCells: CLOUD_PERIOD,
      cellAt: cellFilled,
      get offset() { return drift },
      /*
       * Back to where a fresh page starts. For the test harness's world
       * reset: the drift runs on a clock nothing else resets, so a spec's
       * screenshots used to depend on how long the suite had been running
       * before it -- see test/90-sign-crispness.spec.js's crosshair note.
       */
      resetDrift() { drift = 0 },
    },
  }
}
