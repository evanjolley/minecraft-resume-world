import {
  advanceStride, attachCape, createPlayerModel, createSkinMaterial, poseModel, poseSwimTilt,
} from './playerModel.js'
import { bindEntityLight } from './entityLight.js'
import { createNametag } from './nametag.js'
import { createAgentSession, createToolRegistry } from './agent.js'
import { MC, landSpeed } from './physics.js'
import { spawnFor, currentDimension, getVoxelID } from './island.js'
import { BLOCK_TYPES } from './blocks.js'

/*
 * A CHARACTER IN THE WORLD THAT ISN'T YOU.
 *
 * Generic on purpose. "AI Evan" is this file plus the tools and backend in
 * aiEvan.js plus a position, and none of the three is named in here -- because
 * the next thing that needs a model, a nametag and a chat voice is a remote
 * player (docs/FUTURE.md 2b), and that is this file with the agent left out.
 *
 * IT HAS A BODY NOW, and this file used to say at length that it must not.
 * The old paragraph was: no noa entity, no physics body, no collision, it
 * stands where it is put -- on the grounds that a body is the first step
 * toward needing a pathfinder (docs/FUTURE.md section 2).
 *
 * That held until the terrain asset stopped being mirrored in X, his column
 * moved out from under him, and he spent a while standing in a treetop. A
 * character nothing simulates has nothing to catch a bad position: the fix
 * was a ground scan in main.js, and a scan is a guess that has to be right
 * the first time. A body is not -- he is DROPPED into the world and the
 * collision solver decides where he stops, so "Evan is inside a tree" stops
 * being a class of bug rather than being fixed once.
 *
 * So: a real noa entity with a `physics` body and a `movement` component --
 * the SAME two components the player has, driven by the same solver with the
 * same calibrated jump impulse, rather than a hand-rolled integrator. The
 * road not taken is itemEntity.js's: it reimplements Minecraft's eight-line
 * ItemEntity tick because a drop is not a player and the player solver would
 * be wrong for it. Evan is 0.6 x 1.8 and walks, so for him the player solver
 * is exactly right and reproducing it would be the error.
 *
 * What is still NOT here, deliberately: a pathfinder. `walkTo` steers at a
 * point and hops over what is in the way. It does not search. docs/FUTURE.md
 * settles that the tour's navigation is A* with jump-aware movement rules,
 * and this is the body that A* would eventually drive, not a down payment on
 * one.
 */

/** How close you have to get before he says anything. */
const GREET_RADIUS = 3.5
/*
 * And how far you have to get for the conversation to end. Wider than
 * GREET_RADIUS on purpose: with one threshold, standing exactly on the line
 * re-greets you every time the walk bob crosses it.
 */
const LEAVE_RADIUS = 7
/* Further than this in one tick is a jump (a trip, a respawn, a /tp), not a walk. */
const JUMP_BLOCKS = 4

/*
 * HOW TALL A CHARACTER IS, as a multiple of the player's 1.8.
 *
 * Minecraft's player box is 1.8 blocks and the game's own scale treats that
 * as a six-foot person -- the model is 32 model units at the 0.9375 renderer
 * scale, and every door, ceiling and two-block gap in the game is built
 * against it. Evan is 6'2", so the multiplier is not picked, it is 74 inches
 * over 72: 1.0277..., which puts him at 1.85 blocks.
 *
 * That is deliberately a SMALL number. Two blocks would be 6'8" and reads as
 * a giant standing next to you; anything under about 1.83 is inside the
 * noise of the walk bob and you cannot see it at all. 1.85 is the band where
 * you notice he is looking slightly down at you and nothing else changes.
 *
 * NOT IN physics.js, and that is the point. MC.PLAYER_HEIGHT is a fact about
 * MINECRAFT and is calibrated -- the jump apex, the sneak eye drop and the
 * one-block step are all measured against it, and the player must stay 1.8.
 * This is a fact about a CHARACTER IN THIS WORLD, so it lives with the
 * characters and is expressed as a ratio, which is what keeps the two from
 * drifting if Minecraft's number ever moved.
 *
 * Rejected: scaling only Y, which gets the height for free and gives him a
 * stretched head. Everything below scales UNIFORMLY -- he is 2.8% taller and
 * 2.8% broader, which is what a taller person is.
 */
/*
 * ONE REPLY, SEVERAL CHAT LINES. chat.js holds every line to Minecraft's 256
 * characters, which is the right cap for what a player types and the wrong
 * one for a model's answer: the first live run cut replies off mid-word
 * ("answer ques"). A server talking in vanilla sends a long message as
 * several lines, so this splits on paragraphs, then whole sentences, and
 * only breaks a sentence (at a word) when it is longer than a line.
 */
const CHAT_LINE_MAX = 256
/*
 * HOW FAST A PERSON TYPES IN MINECRAFT CHAT. docs/ai-evan/06-pacing.md has
 * the reasoning behind every number. In short: he reads your line, then
 * types his at a fast typist's 7 characters a second (about 84 wpm), and
 * vanilla chat shows a line WHOLE when it is sent, never letter by letter.
 * A long reply goes out as several sentence-sized lines, each typed after
 * the one before was sent. The model's own latency counts as typing time:
 * a line shows at max(when its text arrived, when a person could have sent
 * it), so a slow model is never slowed down further. Caps keep it from
 * being a chore to wait for.
 */
const PACE = {
  readBaseMs: 400,   // noticing your message and starting to answer
  readMsPerChar: 25, // reading it: 40 chars a second, a skim
  readMaxMs: 1500,
  charsPerSec: 7,    // ~84 wpm at 5 characters a word
  shortChars: 12,    // "yeah", "lol", "sure thing": typed in one burst...
  shortCharsPerSec: 10, // ...a little faster
  jitter: 0.15,      // +-15% per line, so no two lines take the same time
  lineMinMs: 350,
  lineMaxMs: 5000,   // the longest any one line keeps you waiting
  gapMs: 300,        // Enter, then T to open chat again
  totalMaxMs: 12000, // from your Enter to his last line, give or take a gap
  softChars: 100,    // sentences are grouped into lines up to about this
}

/** How long he takes to read a message of `len` characters. */
const readMs = (len) =>
  Math.min(PACE.readMaxMs, PACE.readBaseMs + PACE.readMsPerChar * Math.max(0, len))

/** How long he takes to type one chat line, jittered. */
function typeMs(text, random = Math.random) {
  const n = String(text).length
  const cps = n <= PACE.shortChars ? PACE.shortCharsPerSec : PACE.charsPerSec
  const ms = (n / cps) * 1000 * (1 + PACE.jitter * (2 * random() - 1))
  return Math.min(PACE.lineMaxMs, Math.max(PACE.lineMinMs, ms))
}

/**
 * When a person could have SENT this line. `heardAt` is when you hit Enter
 * (and `heardLen` how long your line was), `lastSentAt` when his previous
 * line went out. The first line of a reply starts after he has read yours;
 * every later one starts when the one before it was sent. Past the total
 * cap, the lines that are left come at the gap plus a minimal type time.
 * The caller shows the line at max(now, this).
 */
function humanSendAt({ text, heardAt, heardLen = 0, lastSentAt = -Infinity, random = Math.random }) {
  const first = lastSentAt < heardAt
  const start = first ? heardAt + readMs(heardLen) : lastSentAt + PACE.gapMs
  const at = start + typeMs(text, random)
  const cap = Math.max(heardAt + PACE.totalMaxMs, start + PACE.lineMinMs)
  return Math.min(at, cap)
}

/* `?typing=off` posts lines at once. For the specs, which assert on what he
 * says, not on how fast; test/helpers/world.js boots every spec with it, and
 * `aiEvan._setPacing(true)` turns it back on for the spec that checks pace. */
const TYPING_OFF = typeof location !== 'undefined'
  && new URLSearchParams(location.search).get('typing') === 'off'
/**
 * One reply as chat lines. `max` is chat's hard 256; `soft` is how long a
 * line he would send gets before the next sentence starts a new one. A
 * sentence never joins a line it would push past `soft`, and only a single
 * sentence longer than `max` is broken, at words.
 *
 * GREEDY ON PURPOSE: adding text to the end only ever changes the LAST part,
 * so while a reply streams every part but the last is final and can be sent.
 */
function chatParts(text, max = CHAT_LINE_MAX, soft = max) {
  const out = []
  const push = (line) => { if (line.trim()) out.push(line.trim()) }
  for (const para of String(text ?? '').split(/\n+/).map((p) => p.trim()).filter(Boolean)) {
    let line = ''
    for (const sentence of para.match(/[^.!?]+[.!?]*\s*/g) ?? [para]) {
      /* Whole sentences first: a line break in the middle of a sentence
       * reads as two messages ("...something specific" / "you're curious
       * about?"). Only a sentence longer than a line is split, at words. */
      if ((line + sentence).trimEnd().length <= (line ? soft : max)) { line += sentence; continue }
      push(line)
      line = ''
      if (sentence.trimEnd().length <= max) { line = sentence; continue }
      for (const word of sentence.split(/(?<=\s)/)) {
        if ((line + word).trimEnd().length <= max) { line += word; continue }
        push(line)
        line = word.length > max ? word.slice(0, max) : word
      }
    }
    push(line)
  }
  return out
}

const NPC_HEIGHT_SCALE = 74 / 72

/** ...and what that is in blocks. 1.85. */
const NPC_HEIGHT = MC.PLAYER_HEIGHT * NPC_HEIGHT_SCALE

/*
 * WHERE HIS HEAD POINTS, vanilla Java 1.21 mob semantics rather than a turret.
 * The old rule aimed his head at the visitor every tick, including while he
 * walked away from them, which read as a head on a swivel (Evan, from play).
 *
 * - LookControl: the head turns at most 10 degrees a tick in yaw and 40 in
 *   pitch toward whatever is wanted, and with nothing wanted it returns to
 *   the body.
 * - BodyRotationControl: Mob.getMaxHeadYRot() is 75 degrees. Walking, the
 *   body faces travel and the head is clamped to it; standing, the body is
 *   dragged along once the head passes 75.
 * - LookAtPlayerGoal: within 8 blocks, a 0.02 chance per tick to start, then
 *   40 + random(40) ticks of looking, stopping early if the visitor leaves.
 * - RandomLookAroundGoal: a 0.02 chance per tick when standing, a random
 *   direction for 20 + random(20) ticks.
 *
 * Walking, a look at something more than 75 degrees off his travel heading
 * is dropped, so a visitor behind him gets no over-the-shoulder stare, and an
 * unprompted glance at the visitor lasts at most GLANCE_MAX_S. In conversation
 * (you just spoke, or he is typing or just sent a line) he keeps looking at
 * you, and lets go a second or three after it goes quiet.
 */
const DEG = Math.PI / 180
const HEAD_MAX_YAW = 75 * DEG
const HEAD_YAW_STEP = 10 * DEG
const HEAD_PITCH_STEP = 40 * DEG
const LOOK_PLAYER_RANGE = 8
const LOOK_CHANCE = 0.02
const GLANCE_MAX_S = 0.75
/** How long after your line or his he counts as in conversation. */
const ENGAGED_MS = 3000
/** Conversation partners are looked at from further than a passing glance. */
const ENGAGED_RANGE = 16
/*
 * HE STANDS STILL TO TALK. A Minecraft player who is typing has the chat
 * screen open: no walking, no mouse look, so the body and the head stay
 * exactly where they were when the screen opened. AI Evan used to wander and
 * glance about with a reply in flight and say it mid-stride (Evan, from
 * play). So while a reply is on its way (the agent session is busy), while
 * any of his lines is queued or being typed, and for TALK_BEAT_MS after the
 * last one is sent, he is busyTalking: the mind's legs and its look targets
 * are ignored, the random look-around is off, and he turns once toward the
 * visitor and holds that heading. A tool walk (walk_to, a tour leg) still
 * moves him: that is the reply doing what it said, like "follow me".
 */
const TALK_BEAT_MS = 1500

/*
 * How far above the given position he is dropped in.
 *
 * The caller hands over a column, not a height. 2.5 blocks is chosen against
 * Minecraft's own number rather than picked: fall damage starts after three
 * (MC.FALL_SAFE_BLOCKS), so this is the tallest drop that is unambiguously
 * harmless, and it is far enough that you can SEE him land if you happen to
 * be looking. Rejected: dropping him from the sky, which proves the same
 * thing and makes his arrival a twenty-block plummet nobody asked for.
 */
const SPAWN_DROP = 2.5

/*
 * LEAVES ARE NOT A FLOOR, restated here because he can now be put down in a
 * world main.js never scanned.
 *
 * Same blind spot main.js writes up for the boot placement and
 * scripts/build-terrain.mjs writes up for pickSpawn: the first solid block
 * from the top of a forested column is a leaf, so "highest solid" stands him
 * twenty blocks up in a canopy. main.js reads its ids off registerBlocks's
 * return value; BLOCK_TYPES carries the same ids and is importable without a
 * second registration, which is how dimensions.js gets obsidian's.
 */
const LEAF_IDS = new Set(
  BLOCK_TYPES.filter(b => b.key?.endsWith('_leaves')).map(b => b.id))

/*
 * The key -> id table getVoxelID wants, built once from the same rows
 * registerBlocks assigns from.
 *
 * NOT the object main.js holds. getVoxelID caches its palette translation
 * against the IDENTITY of whatever it was last handed, so a second object
 * makes it rebuild -- a `patch.palette.forEach` over a few dozen entries,
 * twice a tick in the only window this is ever called in. Cheaper than the
 * alternative, which is main.js exporting its `ids` and this file importing
 * the module it is installed by.
 */
const BLOCK_IDS = Object.fromEntries(BLOCK_TYPES.map(b => [b.key, b.id]))

/*
 * How far up and down the home column to look for the ground of a world he
 * has just been moved into.
 *
 * It is a band rather than a single voxel because the arrival y is the
 * WORLD'S spawn height, not his column's: the mountains spawn on a snow peak
 * at y=199 and the column five blocks west of it can be thirty blocks lower.
 * 64 down covers the drop from any peak in the imported patch to the valley
 * beside it; 8 up covers the reverse, a column that is higher than spawn.
 */
const GROUND_SCAN_UP = 8
const GROUND_SCAN_DOWN = 64

/** Close enough to a `walkTo` target to call it arrived. Half a block: he is
 *  0.6 wide, so anything tighter is a target he can stand on and still miss. */
const ARRIVE_RADIUS = 0.5

/*
 * How long he may make no progress before `walkTo` gives up.
 *
 * This is the whole obstacle story, and it is deliberately the cheap half.
 * He steers at the point and hops a one-block step; anything else -- a wall,
 * a two-block ledge, a target inside a hill -- shows up as not getting any
 * closer, and the tool says so and the model gets to pick somewhere else.
 * The alternative is A* (docs/FUTURE.md settles that it is the right answer
 * for the tour) and a search that is started and not finished is worse than
 * a straight walk that reports failure honestly.
 */
const STALL_SECONDS = 1.5

/** Progress smaller than this over STALL_SECONDS is not progress. */
const PROGRESS_EPSILON = 0.05

/** A hard ceiling so a walk always terminates, sized off Minecraft's walking
 *  speed plus generous slack for the hopping and the turning. */
const walkBudgetSeconds = (distance) => 5 + (distance / MC.WALK_SPEED) * 3

/** How far in front of his own box to look for something to hop over. */
const STEP_PROBE = MC.PLAYER_WIDTH / 2 + 0.35

function angleDelta(a, b) {
  let d = (b - a) % (Math.PI * 2)
  if (d > Math.PI) d -= Math.PI * 2
  if (d < -Math.PI) d += Math.PI * 2
  return d
}

/**
 * @param {object} opts
 * @param {object} opts.roster        identity.js
 * @param {string} opts.id            roster id for this character
 * @param {[number,number,number]} opts.position  where he is DROPPED IN, feet
 *   coordinates. The y is a hint at the ground, not an assertion about it --
 *   he is released a little above it and the collision solver picks the
 *   altitude he actually ends up at. Read `npc.position` for where he IS.
 * @param {string} opts.skin          skin png url
 * @param {string} [opts.cape]        cape png url -- omit for no cape
 * @param {object} opts.chat          chat.js api
 * @param {function} opts.caps        `authority.caps` -- the CURRENT game
 *   mode's capability flags, read fresh every tick. Only `noClip` is used,
 *   and the gate below is the whole reason it is here. Defaulted rather than
 *   required so a caller with no game modes at all still gets an NPC; the
 *   cost of forgetting it is that spectator sinks him, which is the bug the
 *   gate's second paragraph describes.
 * @param {object} [opts.agent]       { backend, tools } -- omit for a mute NPC
 * @param {object} [opts.script]      { greet }  what to say on approach
 * @param {number} [opts.height]      how tall he is, in blocks. Defaults to
 *   NPC_HEIGHT because Evan is the only character in the world today; it is a
 *   parameter rather than a constant read inside because the next thing this
 *   file builds is a remote player (docs/FUTURE.md 2b) and a remote player is
 *   1.8. WIDTH is deliberately not a parameter: 0.6 is what STEP_PROBE and
 *   ARRIVE_RADIUS are sized against, and nothing has asked for a wide one.
 */
export function installNPC(noa, {
  roster, id, position, skin, cape = null, chat, caps = () => ({ noClip: false }),
  agent = null, script = {}, height = NPC_HEIGHT,
  /*
   * What his gravity should be when he is NOT frozen. Injected rather than
   * imported so npc.js keeps knowing nothing about status effects -- it asks
   * "what multiplier now", and effects.js is what answers. Defaults to normal
   * gravity, which is what this module means on its own.
   */
  gravityFor = () => 1,
  /* Drives the look goals. Injectable so a spec can seed it (_setLookRandom). */
  random = Math.random,
}) {
  const entry = roster.get(id)
  if (!entry) throw new Error(`installNPC: no roster entry ${id}`)

  /*
   * Its own skin material, not the player's. One line, and it is the
   * difference between "the NPC is Evan" and "the NPC is whoever you are" --
   * playerModel.js already takes the material as an argument precisely so
   * this is a parameter rather than a fork.
   */
  /** His eyes, at the same fraction of his height that 1.62 is of 1.8. */
  const eyeHeight = MC.EYE_HEIGHT * (height / MC.PLAYER_HEIGHT)

  const material = createSkinMaterial(noa, skin, `skin-${id}`)
  /*
   * THE MODEL IS SCALED, not just the box. A taller hitbox with a 1.8-sized
   * model is a man standing in a coffin that is too big for him: nothing
   * renders differently and the only symptom is that his nametag floats and
   * you cannot build in the block above his head.
   *
   * The scale is a RATIO against the player's height rather than a second
   * tuned number, so the model and the body cannot disagree -- and it is
   * uniform, so the skin's proportions are untouched. createPlayerModel's
   * own 0.9375/16 stays where it is; this multiplies it.
   */
  const model = createPlayerModel(noa, material, height / MC.PLAYER_HEIGHT)
  // Optional, and optional at the DEPLOY level too -- a build that ships no
  // cape image leaves this attached but textureless, so attachCape removes
  // itself when the image 404s. See playerModel.js.
  if (cape) attachCape(noa, model, cape, `cape-${id}`)

  /* ---- the body ---- */

  /*
   * A noa entity with the player's two components: `physics` (a rigid body in
   * voxel-physics-engine, which is what makes gravity and terrain collision
   * happen to him) and `movement` (noa's own walk/jump controller, which is
   * what turns a heading into a force).
   *
   * No mesh component. noa would happily parent the model to the entity and
   * keep it there, and that is the obvious thing to do -- it is rejected
   * because the mesh component places on the TICK and this model is placed on
   * the RENDER, off `_renderPosition`, for the reason perspective.js writes
   * up: ticks are slower than frames, so a tick-placed model steps forward in
   * visible jumps while the camera glides. Same reason the player's model is
   * not a mesh component either.
   *
   * He is DROPPED. The y he was handed is a column, not an altitude; the
   * solver picks the altitude.
   */
  /*
   * Height does NOT change where he lands. noa's position is the bottom
   * centre of the box, so a taller body grows UPWARD from the feet and the
   * solver stops those feet on the same voxel face either way. Worth stating
   * because the opposite is easy to assume and would mean SPAWN_DROP had to
   * scale with him.
   */
  /*
   * HE GETS A SHADOW, and it used to be `false` -- not by decision, but
   * because nothing chose. The line arrived in 19f974b, the commit that gave
   * him a body, as the last positional argument of a seven-argument call, and
   * neither that commit's message nor any comment ever mentioned it.
   *
   * Vanilla draws a shadow under every entity it renders. The only reason you
   * never see your OWN is that the renderer skips the camera's entity in
   * first person (see perspective.js), and Evan is never the camera. With his
   * off and the player's now hidden in first person, this world had NO
   * shadows in the view you spend all your time in -- which is further from
   * Minecraft than where it started, not closer.
   *
   * Honest about what he gets: noa's disc is a flat 30-gon at a fixed 50%
   * black, snapped to a rounded Y. It is not vanilla's per-block quad and it
   * does not fade with light or camera distance (78-shadow.spec.js pins
   * both). On the flat ground he stands on it reads correctly and it grounds
   * him; over a step it would hang. Rejected the alternative of writing a
   * real terrain-conforming shadow first: that is a renderer, and a man
   * standing on flat grass does not need one to stop looking pasted on.
   */
  const drop = [position[0], position[1] + SPAWN_DROP, position[2]]
  const entity = noa.entities.add(
    drop, MC.PLAYER_WIDTH, height,
    null, null, /* doPhysics */ true, /* shadow */ true)

  const body = noa.ents.getPhysics(entity).body

  /*
   * FROZEN UNTIL THERE IS A WORLD TO LAND ON.
   *
   * This is the trap, and it is invisible until it bites. Chunks are meshed
   * asynchronously, installNPC runs during boot, and voxel-physics-engine
   * reads terrain through noa's live voxel arrays -- which answer AIR for
   * every chunk that has not arrived yet. Release him at construction and he
   * falls through the island and keeps going, at 32 b/s^2, while the ground
   * he was supposed to land on loads in above him.
   *
   * gravityMultiplier 0 rather than removing the physics component: the body
   * stays in the simulation, so a rebase or a collision still moves it
   * correctly, it simply is not pulled down. The gate is in the tick handler.
   */
  body.gravityMultiplier = 0

  /*
   * The movement tuning is COPIED FROM THE PLAYER rather than restated.
   *
   * physics.js owns these numbers and `jumpImpulse` in particular is 9.585 --
   * a figure binary-searched in a browser until the apex came out at
   * Minecraft's 1.2522, because noa applies the impulse and a full step of
   * gravity in the same frame and the closed form is wrong by that much. A
   * second copy of a calibrated constant is a second copy that silently stops
   * matching. Reading it off the player's own component at install time is
   * the cheapest way to have exactly one.
   *
   * Rejected: exporting JUMP_IMPULSE from physics.js. Better, and physics.js
   * is not this pass's file to change.
   *
   * maxSpeed is the one thing set rather than copied, because the player's is
   * mutated at runtime by sprint and sneak and an NPC who walks should walk.
   */
  const playerMove = noa.ents.getMovement(noa.playerEntity)
  noa.ents.addComponent(entity, noa.ents.names.movement, {
    maxSpeed: landSpeed(noa, body, playerMove, MC.WALK_SPEED),
    moveForce: playerMove.moveForce,
    responsiveness: playerMove.responsiveness,
    standingFriction: playerMove.standingFriction,
    runningFriction: playerMove.runningFriction,
    airMoveMult: playerMove.airMoveMult,
    jumpImpulse: playerMove.jumpImpulse,
    // One jump, from the ground, no hold-to-go-higher. Minecraft's rules, and
    // the same three lines installPhysics writes for the player.
    jumpForce: 0,
    jumpTime: 0,
    airJumps: 0,
  })
  const move = noa.ents.getMovement(entity)

  /** Where he actually is, live, in world coordinates. Everything that used to
   *  read the `position` argument reads this -- it is the same array noa keeps
   *  up to date, so a caller holding it sees him walk. */
  const at = () => noa.ents.getPosition(entity)
  /*
   * Block light follows HIM, not the player. createSkinMaterial defaults the
   * probe to the player's feet because that is right for the three materials
   * the player wears; this is the one caller for whom it is not. Done here
   * rather than at construction because the material is built before the
   * entity exists -- see bindEntityLight.
   */
  bindEntityLight(material, at)

  /** The column he was dropped into, kept so a test (or a lost NPC) can be
   *  put back without re-deriving the ground scan in main.js. */
  const home = [position[0], position[1], position[2]]
  let floorX = Math.floor(home[0])
  let floorZ = Math.floor(home[2])

  /*
   * WHERE HE STANDS RELATIVE TO WHERE YOU ARRIVE.
   *
   * Captured once, against the world he was installed in, and it is the only
   * thing that survives a world change. The alternative -- keeping his
   * absolute x/z -- is what the bug was: -4.5, 0.5 is a spot on the superflat
   * island and an arbitrary point inside a mountain in the imported patch.
   * Spawn is the one landmark all three worlds agree on the meaning of ("the
   * y a player's feet are at when they arrive", island.js), so his placement
   * is expressed against it: five blocks to one side of wherever you turn up.
   */
  const spawnOffset = (() => {
    const [sx, , sz] = spawnFor(currentDimension())
    return [position[0] - sx, position[2] - sz]
  })()

  /*
   * The world he is currently standing in, watched rather than subscribed to.
   *
   * WATCHED, because a world change is a property assignment and not an
   * event: dimensions.js's whole argument is that `setIslandDimension(name)`
   * and `noa.worldName = name` moving together IS the swap API, and noa's own
   * lib/world.js tick watches its half of that pair with this exact
   * `_prevWorldName` shape. So polling is the engine's idiom here rather than
   * one invented in this file, and it means npc.js needs nothing injected and
   * dimensions.js needs no call added to it -- every route into a world, the
   * command, a portal, a console assignment, goes through the pair.
   *
   * ISLAND.JS'S HALF, not noa's, and the difference is a crash rather than a
   * preference: `noa.worldName` is noa's own initial `'default'` until the
   * first switch ever happens, and `'default'` is not a row in WORLDS, so
   * `spawnFor` throws on it. `currentDimension()` is one of the three real
   * worlds from boot onward.
   *
   * Rejected: an `onDimensionChange` emitter on dimensions.js and a
   * subscription here. Better decoupling on paper, and it is a second
   * mechanism that has to be remembered by whoever adds the fourth way into a
   * world, next to one that is already universal.
   */
  let seenWorld = currentDimension()

  /** The last position at which he was resting on real ground. See the gate. */
  let lastRest = null

  /*
   * ARRIVE STANDING, NOT FALLING, when he is put down beside a visitor.
   *
   * The 2.5-block release is right for boot and for `_reset` (38-npc-body
   * proves gravity, not the caller, picks his height). It is wrong for a
   * trip: the fade lifts the moment the near chunks mesh, and that is the
   * same moment the gate lets go, so every arrival showed him dropping out
   * of the air beside you, and a tour's joinVisitor did it in full view.
   * So a world change and relocateNear ask for a settle: on the first tick
   * the gate opens, he is set straight down onto the floor the live solver
   * sees, if the island's patch agrees there is ground there and his feet
   * and head cells are clear. Anything doubtful falls back to the drop.
   */
  let settleOnRelease = false

  /*
   * The NAME, with nothing in front of it. `[Admin]` is a chat rank and it
   * belongs to chat.js's line format -- see identity.js for which of
   * Minecraft's two prefix mechanisms this is, and why the composition does
   * not happen in the roster, where both callers could have shared it. The
   * spec asserts the split both ways, because one string serving both is
   * exactly how the rank got above his head the first time.
   */
  const nametag = createNametag(noa, {
    // His height, not the player's -- nametag.js places at bbHeight + 0.5, so
    // this is the one line that makes the tag ride up with him instead of
    // hanging at where a 1.8 head would have been.
    text: roster.displayName(entry), height, name: `nametag-${id}`,
  })
  roster.onChange((changed) => {
    if (changed.id === id) nametag.setText(roster.displayName(changed))
  })

  /* ---- the agent ---- */

  const tools = createToolRegistry()
  /*
   * A TOOL WAITS FOR HIS MOUTH. "Follow me" has to be on screen before he
   * walks off, and with paced lines the agent loop reaches the tool call
   * seconds before the line it said first has been "typed". So each tool
   * starts once every line queued before it is up (or after a long stop
   * gap, so a wedged queue can never freeze him).
   */
  const QUIET_MAX_MS = 15000
  /*
   * LOOKING DOES NOT WAIT. A read-only tool changes nothing anyone can see,
   * so there is nothing for it to wait behind, and waiting cost up to the
   * full 15 s per lookup when the queue was wedged. Anything that moves him
   * or the world still waits.
   */
  const NO_WAIT = new Set(['get_player_state'])
  const afterQuiet = (name, run) => async (input, ctx) => {
    if (!NO_WAIT.has(name)) {
      let timer
      await Promise.race([whenQuiet(), new Promise((r) => { timer = setTimeout(r, QUIET_MAX_MS) })])
      clearTimeout(timer)
    }
    /* The conversation was reset while this waited: the turn is gone. */
    if (ctx?.signal?.aborted) throw Object.assign(new Error('the conversation ended'), { name: 'AbortError' })
    return run(input, ctx)
  }
  if (agent) for (const [def, run] of agent.tools) tools.register(def, afterQuiet(def.name, run))
  const session = agent
    ? createAgentSession({ backend: agent.backend, tools, system: agent.system, announce: agent.announce })
    : null

  /** Everything this character says goes through here, so it always looks the
   *  same in chat. The entry carries his rank; chat.js is what turns an entry
   *  into `[Admin] <Evan> ...`, and this file never formats a name. */
  /*
   * HE TYPES. A reply that lands the instant you hit Enter, or a paragraph
   * 0.6 s after you asked, reads as a bot (Evan, on live runs). So every line
   * waits until a person could have sent it (humanSendAt, PACE above), and
   * shows WHOLE, the way vanilla chat shows a sent message.
   */
  let heardAt = -Infinity
  let heardLen = 0
  let lastSentAt = -Infinity
  let paced = !TYPING_OFF

  /*
   * THE ONE CUE. While he is composing a line, his head drops a little, as
   * if to the keyboard, and comes back up when it is sent. Rejected: a "..."
   * on his nametag or a typing bubble; vanilla has neither, and a nod of the
   * head is something a player's skin could plausibly do.
   */
  let composing = false
  const TYPING_NOD = 0.3 // radians, about 17 degrees
  const HEAD_PITCH_MAX = Math.PI / 2
  let typingNod = 0

  /*
   * ONE MOUTH: everything he says goes through one queue, in order. A said
   * line (an announce, a greeting, a non-streamed reply) and a streamed reply
   * are each a job, and a job starts only when the one before it has
   * finished on screen. Timing is worked out from `lastSentAt` when a line
   * is due, never from a second clock.
   *
   * Rejected: making say() read the live stream's state to push itself back.
   * Two clocks that each try to account for the other was an earlier bug.
   */
  const queue = []
  let running = null
  const idleWaiters = []
  const runNext = () => {
    if (running) return
    const job = queue.shift()
    if (!job) {
      composing = false
      for (const w of idleWaiters.splice(0)) w()
      return
    }
    running = job
    job.start(() => {
      if (running !== job) return
      running = null
      runNext()
    })
  }
  const enqueue = (job) => { queue.push(job); runNext() }
  /** A reply in flight, a line queued or being typed, or the beat after one
   *  was sent. See TALK_BEAT_MS. */
  const busyTalking = () => !gone && (!!session?.busy || composing || !!running || queue.length > 0
    || performance.now() - lastSentAt < TALK_BEAT_MS)
  /** Resolves once every line queued so far is on screen. */
  const whenQuiet = () => (running || queue.length
    ? new Promise((r) => idleWaiters.push(r)) : Promise.resolve())

  const post = (text) => {
    lastSentAt = performance.now()
    composing = false
    return chat.addMessage({ text, from: entry })
  }
  /** When this line may be sent: now if unpaced, else the human time. */
  const dueAt = (text) => (paced ? humanSendAt({ text, heardAt, heardLen, lastSentAt }) : 0)

  const splitLines = (text) => chatParts(text, CHAT_LINE_MAX, PACE.softChars)

  const say = (text) => {
    for (const part of splitLines(text)) {
      let timer = null
      enqueue({
        start(done) {
          const wait = dueAt(part) - performance.now()
          if (wait <= 0) { post(part); done(); return }
          composing = true
          timer = setTimeout(() => { post(part); done() }, wait)
        },
        cancel() { clearTimeout(timer) },
      })
    }
  }

  /*
   * A STREAMED REPLY, SENT A LINE AT A TIME. The words arrive a sentence at
   * a time (agent.js `delta`) and are split exactly as say() splits them.
   * Every part but the last is final (chatParts is greedy), so it can go out
   * as soon as a person could have sent it; the last waits for more words or
   * for `stream_end`, which carries the authoritative text. `retract` takes
   * back whatever this stream already sent. A stream is one job in the queue
   * above: it holds the mouth from its first word until its last line is up.
   */
  let live = null // the stream deltas are arriving into
  const pump = (l) => {
    clearTimeout(l.timer)
    l.timer = null
    if (l.retracted || !l.started) return
    const parts = splitLines(l.target)
    const ready = l.done ? parts.length : parts.length - 1
    if (l.sent >= ready) {
      if (l.done) { l.finish(); return }
      /* Waiting on the model: he is still typing as far as you can tell. */
      if (paced && parts.length) composing = true
      return
    }
    const text = parts[l.sent]
    /* Due time per line is fixed once, so a re-pump on the next delta does
     * not re-roll the jitter. */
    if (l.dueFor !== l.sent) { l.dueFor = l.sent; l.due = dueAt(text) }
    const wait = l.due - performance.now()
    if (wait > 0) {
      composing = true
      l.timer = setTimeout(() => pump(l), wait)
      return
    }
    l.lines.push(post(text))
    l.sent++
    pump(l)
  }
  const streamDelta = (text) => {
    if (!live) {
      const l = { target: '', sent: 0, lines: [], timer: null, done: false, started: false, retracted: false, dueFor: -1, due: 0, finish: () => {} }
      live = l
      enqueue({
        start(done) {
          l.finish = done
          l.started = true
          if (l.retracted) { done(); return }
          pump(l)
        },
        cancel() { l.retracted = true; clearTimeout(l.timer); l.timer = null },
      })
    }
    /* Sentences from the server can arrive without the space between them. */
    if (/[.!?]$/.test(live.target) && /^[A-Z"'(]/.test(text)) live.target += ' '
    live.target += text
    /* Only a line that is not already waiting out its due time needs a kick. */
    if (!live.timer) pump(live)
  }
  const streamRetract = () => {
    const l = live
    if (!l) return
    live = null
    l.retracted = true
    clearTimeout(l.timer)
    l.timer = null
    for (const line of l.lines) line.remove?.()
    l.lines = []
    /* Holding the mouth: let go. Still queued: its start() lets go at once. */
    if (l.started) { composing = false; l.finish() }
  }
  const streamEnd = (text) => {
    const l = live
    if (!l) { if (text) say(text); return }
    if (text) l.target = String(text)
    l.done = true
    live = null
    if (!l.timer) pump(l)
  }
  /*
   * HUSH: the conversation ended (session reset), so every line he has not
   * sent yet is dropped. What is already on screen stays, the way sent chat
   * does. Without this the aborted turn's last lines kept arriving after you
   * had walked away. Waiters are released, and a tool that was waiting
   * checks its turn's abort signal before it runs (afterQuiet).
   */
  const hush = () => {
    const jobs = running ? [running, ...queue] : [...queue]
    queue.length = 0
    running = null
    live = null
    for (const job of jobs) job.cancel?.()
    runNext()
  }
  /*
   * The conversation is over, so is anything it asked his legs to do: a
   * walk_to or a tour leg in flight stops on this tick instead of carrying
   * him on to a place nobody is waiting at. The rejection is an AbortError,
   * which the mind's during() reads as "release the hold after a beat".
   * The tour's own pauses between legs watch the turn's abort signal
   * (tour.js), so it does not start another leg either.
   */
  const endConversation = () => {
    session?.reset()
    hush()
    if (walk) endWalk(Object.assign(new Error('the conversation ended'), { name: 'AbortError' }))
  }
  const handle = (ev) => {
    if (ev.type === 'say') say(ev.text)
    else if (ev.type === 'delta') streamDelta(ev.text)
    else if (ev.type === 'retract') streamRetract()
    else if (ev.type === 'stream_end') streamEnd(ev.text)
    // Tool calls are not shown to the player -- Minecraft has no UI for "the
    // NPC is thinking" and inventing one is the latency problem in
    // docs/FUTURE.md section 2, not this slice. They go to the console so the
    // seam is observable while it is being built.
    else if (ev.type === 'tool_use') console.log(`[${id}] tool_use`, ev.name, ev.input)
    else if (ev.type === 'tool_result') console.log(`[${id}] tool_result`, ev.name, ev.content)
    else if (ev.type === 'error') console.warn(`[${id}] ${ev.text}`)
  }

  let talking = false
  /* Talking because you typed from out of range; see hear(). */
  let remote = false
  /* The approach greeting has been said on this page (see the tick). */
  let greeted = false
  /* Distance to the visitor on the last tick, to tell a jump from a walk. */
  let lastNear = null

  /*
   * GONE: he has left the game (worker/agent/conduct.js). The entity is not
   * deleted, only made absent: hidden, shadowless, frozen, deaf. Deleting it
   * would turn every getter below (position, grounded, the tour guide's
   * `npc.position`) into a read of a dead entity id, and main.js and the
   * specs hold those getters for the life of the page. An absent body that
   * answers questions is the smaller change and the one a spec can undo.
   */
  let gone = false

  /**
   * Say something TO this character. Wired to chat's transport in main.js, so
   * anything you type while in range reaches him.
   *
   * Returns false if he is not listening, which is how main.js knows to leave
   * your message as an ordinary chat line instead.
   */
  const hear = (text) => {
    if (gone || !session) return false
    heardAt = performance.now()
    heardLen = String(text).length
    /*
     * FROM ANYWHERE. Minecraft chat is server-wide: every player hears you,
     * however far apart you are. The first version only listened inside
     * LEAVE_RADIUS, so a visitor who reloaded into a saved world away from
     * him typed "hello" into silence. Out of range he still hears you, and
     * the conversation is marked remote so walking further away does not
     * end it under you; it becomes an ordinary one once you walk up.
     */
    if (!talking) { talking = true; remote = true }
    session.send(text, handle)
    return true
  }

  /* ---- presence ---- */

  /*
   * NO INPUT LOCK. Walking up to him does not open a screen, does not take
   * the mouse, and does not stop you walking away mid-sentence -- you talk to
   * him through the chat box you already have, with T, and Escape still does
   * what it always did. That is a deliberate rejection of the obvious design
   * (a dialogue screen with the world frozen behind it): inputLock.js exists
   * to gate gameplay while a SCREEN is open, and "there is a person near you"
   * is not a screen. A conversation you can be trapped in is the single
   * easiest way to make a walkable world stop being walkable.
   */
  const playerPos = () => noa.ents.getPosition(noa.playerEntity)

  const distanceTo = () => {
    const [x, , z] = playerPos()
    const here = at()
    return Math.hypot(x - here[0], z - here[2])
  }

  /* ---- walking ---- */

  /*
   * ONE PRIMITIVE: go to a point on the ground, and stop.
   *
   * What it does: turns to face the target, walks at Minecraft's walking
   * speed, hops a one-block step that is in the way, arrives, stops, and
   * resolves. What it does NOT do: route around anything. If the straight
   * line is blocked it stops making progress and the promise REJECTS with
   * why, which is the behaviour the tool layer wants -- agent.js turns a
   * throw into `is_error` and the model gets to choose somewhere else.
   *
   * A promise rather than a callback or a fire-and-forget, because the
   * caller that matters is a tool: `run(input)` is awaited and its return
   * value becomes the tool_result the model reads. "I walked there" and "I
   * could not get there" have to be answers to the same call.
   */
  let walk = null

  /* A motor (src/evanMind/motor.js) for tool walks, once main.js hands one
   * over with useMotor(); until then walkTo steers in a straight line. */
  let walkMotor = null

  const endWalk = (err, value) => {
    const pending = walk
    walk = null
    move.running = false
    move.jumping = false
    if (pending?.motor) walkMotor?.stop()
    if (!pending) return
    if (err) pending.reject(err)
    else pending.resolve(value)
  }

  /**
   * @param {[number, number]} target  x and z. The GROUND picks the y.
   * @param {{ radius?: number }} [opts]  how close counts as arrived. The
   *   tour (src/tour.js) passes a looser radius for the checkpoints along a
   *   route, so he walks through them instead of stopping at each one.
   * @returns {Promise<{x:number,z:number,blocks:number}>}
   */
  const walkTo = ([x, z], { radius = ARRIVE_RADIUS } = {}) => new Promise((resolve, reject) => {
    if (gone) {
      reject(new Error('he has left the game'))
      return
    }
    if (!Number.isFinite(x) || !Number.isFinite(z)) {
      reject(new Error('walk target needs a finite x and z'))
      return
    }
    // A second walk replaces the first rather than queueing behind it. He has
    // one pair of legs, and a model that changes its mind mid-walk should not
    // have to wait out the old destination to do it.
    endWalk(new Error('interrupted by a new destination'))
    const here = at()
    walk = {
      x, z, resolve, reject, radius: Math.max(ARRIVE_RADIUS, Number(radius) || ARRIVE_RADIUS),
      elapsed: 0,
      budget: walkBudgetSeconds(Math.hypot(x - here[0], z - here[2])),
      best: Math.hypot(x - here[0], z - here[2]),
      stalled: 0,
    }
    /*
     * WITH THE MOTOR: A* over the voxels and Minecraft movement (hops, sprint
     * jumps, swimming, stuck recovery) instead of a straight line that stops
     * at the first wall. Same promise, same answers: resolves where he ended
     * up, rejects with why. The motor's own stuck ladder decides "stuck", so
     * the straight-line stall check below is skipped; the time budget stays,
     * doubled, as a backstop.
     */
    if (walkMotor) {
      const w = walk
      w.motor = true
      w.budget *= 2
      const far = Math.hypot(x - here[0], z - here[2]) > 24
      walkMotor.go([x, z], { radius: w.radius, sprint: far }).then((r) => {
        if (walk !== w) return
        const h = at()
        if (r.arrived) endWalk(null, { x: h[0], z: h[2], blocks: Math.hypot(x - h[0], z - h[2]) })
        else endWalk(new Error(r.reason === 'no route'
          ? 'there is no way there I can walk'
          : `stuck ${Math.hypot(x - h[0], z - h[2]).toFixed(1)} blocks short (${r.reason})`))
      })
    }
  })

  /** Is the thing one step ahead a single block he can hop onto? */
  const stepIsHoppable = (here, heading) => {
    const ax = Math.floor(here[0] + Math.sin(heading) * STEP_PROBE)
    const az = Math.floor(here[2] + Math.cos(heading) * STEP_PROBE)
    // +0.1 rather than the raw y: resting exactly on a voxel boundary floors
    // to the block BELOW his feet, which is always solid, which would read as
    // "blocked" every single tick and make him hop the whole way there.
    const fy = Math.floor(here[1] + 0.1)
    const solid = (y) => noa.registry.getBlockSolidity(noa.getBlock(ax, y, az))
    // Blocked at shin height, and two blocks of air above it to land in.
    return solid(fy) && !solid(fy + 1) && !solid(fy + 2)
  }

  /*
   * THE DRIVER SEAT. src/evanMind/ is his behaviour layer: it decides every
   * tick which way to face, whether to run, sprint, jump, sneak or swim up,
   * and this file only turns that into forces on the body. A legacy `walk`
   * (a tool call's walk_to) still wins while it runs, so the tool contract
   * is unchanged and the mind simply yields until it resolves.
   *
   * Rejected: having the mind call walkTo for every step. walkTo is a promise
   * per destination with stall detection tuned for tool calls, and a sprint-
   * jump needs a per-tick decision (jump at the edge, not before), which a
   * point-to-point primitive cannot express.
   */
  let drive = null
  let jumpBoosted = false
  /* busyTalking with no tool walk in flight, set once a tick (see TALK_BEAT_MS). */
  let frozen = false
  /* The heading he locked on when he started talking, or null. */
  let talkLook = null
  const pose = { crouching: false, swimming: false, swimAmount: 0, attack: 1, lookAt: null }
  const inFluid = () => {
    const p = at()
    return !!body.inFluid
      || !!noa.registry.getBlockFluidity(noa.getBlock(Math.floor(p[0]), Math.floor(p[1] + 0.2), Math.floor(p[2])))
  }

  /* While he talks the mind still gets its tick (it holds itself, see
   * evanMind tick), but its controls are dropped here too, so nothing the
   * mind returns can move him. */
  const applyDrive = (secs) => {
    const c = drive(secs) || {}
    if (frozen) { move.running = false; move.jumping = false; pose.crouching = false; return }
    applyControls(c)
  }
  const applyControls = (c) => {
    const grounded = body.atRestY() < 0
    move.heading = Number.isFinite(c.heading) ? c.heading : move.heading
    move.running = !!c.running
    move.maxSpeed = c.crouch ? MC.SNEAK_SPEED : c.sprint ? MC.SPRINT_SPEED : MC.WALK_SPEED
    move.jumping = grounded && !!c.jump
    pose.crouching = !!c.crouch
    /* Player.updateSwimming, the same rule the player's pose runs on: a
     * sprint in water lies him down into the swim stroke. */
    pose.swimming = !c.crouch && !!c.sprint && !!c.running && inFluid()
    /* Vanilla's sprint-jump boost, the same number the player gets, applied
     * once per jump on the tick he leaves the ground. */
    if (move.jumping && c.sprint && c.running && !jumpBoosted) {
      body.velocity[0] += Math.sin(move.heading) * MC.SPRINT_JUMP_BOOST * 0.5
      body.velocity[2] += Math.cos(move.heading) * MC.SPRINT_JUMP_BOOST * 0.5
      jumpBoosted = true
    }
    if (grounded && !move.jumping) jumpBoosted = false
    /* Swimming up: holding space in water. noa has no swim controller, so the
     * stroke is a capped upward velocity, about vanilla's 0.04 b/t^2 ascent. */
    if (c.swimUp && inFluid()) body.velocity[1] = Math.max(body.velocity[1], 2.2)
  }

  const steer = (secs) => {
    if (!walk) {
      if (drive) {
        applyDrive(secs)
        return
      }
      move.running = false
      move.jumping = false
      return
    }
    if (walk.motor) {
      walk.elapsed += secs
      if (walk.elapsed > walk.budget) {
        const h = at()
        endWalk(new Error(`ran out of time ${Math.hypot(walk.x - h[0], walk.z - h[2]).toFixed(1)} blocks short`))
        return
      }
      applyControls(walkMotor.tick(secs) ?? { running: false })
      return
    }
    move.maxSpeed = MC.WALK_SPEED
    const here = at()
    const dx = walk.x - here[0]
    const dz = walk.z - here[2]
    const distance = Math.hypot(dx, dz)

    if (distance <= walk.radius) {
      endWalk(null, { x: here[0], z: here[2], blocks: distance })
      return
    }

    const heading = Math.atan2(dx, dz)
    move.heading = heading
    move.running = true
    // Only from the ground. airJumps is 0 so noa would refuse anyway, but
    // asking to jump in mid-air every tick means the frame he lands is spent
    // on a jump he did not decide to make.
    move.jumping = body.atRestY() < 0 && stepIsHoppable(here, heading)

    walk.elapsed += secs
    if (distance < walk.best - PROGRESS_EPSILON) {
      walk.best = distance
      walk.stalled = 0
    } else {
      walk.stalled += secs
    }
    if (walk.stalled > STALL_SECONDS) {
      endWalk(new Error(
        `stuck ${distance.toFixed(1)} blocks short -- something is in the way `
        + 'that is taller than one block'))
    } else if (walk.elapsed > walk.budget) {
      endWalk(new Error(`gave up after ${walk.elapsed.toFixed(0)}s, still `
        + `${distance.toFixed(1)} blocks away`))
    }
  }

  /* ---- being put down in a world ---- */

  /**
   * The highest block in his column he could actually stand on, or null.
   *
   * ISLAND.JS'S PATCH, NOT NOA'S CHUNKS, and this is the one thing in the
   * relocate that has to be got right. `noa.getBlock` reads the meshed chunk
   * cache, which on the tick a world changes still holds the OLD world --
   * noa invalidates on its own tick and re-meshes over the next second. Asked
   * there, the scan for the overworld's ground ran against Nether voxels
   * still in the cache, found the Nether's bedrock roof at y=127, stood him
   * on it, and then the real overworld arrived underneath and he fell out of
   * the bottom of the world. Measured, at -92 and accelerating.
   *
   * getVoxelID has no such window: it reads the patch that
   * `setIslandDimension` has ALREADY swapped -- synchronously, and before
   * `noa.worldName` moves, which dimensions.js documents as the required
   * order -- so by the time this file notices the change the right answer is
   * already sitting there. It is also the same function main.js's boot scan
   * uses, which is the point: one source of truth about where the ground is.
   *
   * The band is anchored at the world's ARRIVAL height rather than at the top
   * of the patch, because the Nether has a bedrock roof at y=127 and a scan
   * from the top would faithfully stand him on it.
   */
  const groundInColumn = (from) => {
    for (let y = Math.round(from) + GROUND_SCAN_UP; y > from - GROUND_SCAN_DOWN; y--) {
      const id = getVoxelID(floorX, y, floorZ, BLOCK_IDS)
      if (id !== 0 && !LEAF_IDS.has(id) && noa.registry.getBlockSolidity(id)) return y
    }
    return null
  }

  /**
   * Put him down in a column, anywhere, and let the world decide the rest.
   *
   * THE PLACEMENT RULE IS NOT SKIPPED, which is the whole point of doing it
   * this way. He is not assigned an altitude: `landing` re-arms the same boot
   * guard that holds him at zero gravity until the solver agrees there is a
   * floor, the ground scan is re-run against the new world's voxels with the
   * same leaf rule main.js uses, and then he is RELEASED above it and the
   * collision solver picks where he stops. A world change costs him exactly
   * the arrival he got at boot.
   *
   * @param {[number, number, number]} column  feet coordinates; the y is a
   *   hint at the ground, as it is for the constructor's `position`.
   */
  const relocate = ([x, y, z], { settle = false } = {}) => {
    settleOnRelease = settle
    endWalk(new Error('the world changed underneath the walk'))
    home[0] = x; home[2] = z
    floorX = Math.floor(x)
    floorZ = Math.floor(z)
    /*
     * The column, resolved NOW. `y` is a hint at the ground the way the
     * constructor's is -- for a world change it is that world's arrival
     * height, which is a fact about spawn and not about this column -- so it
     * is what the scan starts from rather than where he is put. A column with
     * no ground in the band keeps the hint, and the gate below will simply
     * hold him rather than drop him into the void.
     */
    const ground = groundInColumn(y)
    home[1] = ground === null ? y : ground + 1
    body.velocity[0] = body.velocity[1] = body.velocity[2] = 0
    // See _reset: `resting` is what the last physics STEP wrote, and moving a
    // body does not take a step, so `grounded` would answer true all the way
    // through the fall if this were left alone.
    body.resting[0] = body.resting[1] = body.resting[2] = 0
    body.gravityMultiplier = 0
    /*
     * lastRest to null is what re-opens the boot window. It is the same fact
     * the gate already leans on -- "he has never once had ground under him"
     * -- and in a world he has just arrived in it is true again: nothing he
     * rested on in the old one is under him here.
     */
    lastRest = null
    noa.ents.setPosition(entity, x, home[1] + SPAWN_DROP, z)
  }

  /** Set him straight down onto the floor below, if live voxels and the
   *  patch agree on it. See settleOnRelease. */
  const settleDown = () => {
    const o = noa.worldOriginOffset
    const [x, y, z] = at()
    const fx = Math.floor(x), fz = Math.floor(z)
    const live = (yy) => noa.physics.testSolid(fx - o[0], yy - o[1], fz - o[2])
    for (let yy = Math.floor(y); yy >= home[1] - 3; yy--) {
      if (!live(yy)) continue
      const id = getVoxelID(fx, yy, fz, BLOCK_IDS)
      if (id === 0 || !noa.registry.getBlockSolidity(id)) return
      if (live(yy + 1) || live(yy + 2)) return
      body.velocity[0] = body.velocity[1] = body.velocity[2] = 0
      noa.ents.setPosition(entity, x, yy + 1, z)
      /*
       * AND SAY HE HAS LANDED, because the solver never will. Set down with
       * no velocity onto a floor, the body is asleep from its first step, so
       * `resting` is never written and the `atRestY() < 0` line in the tick
       * never records lastRest. With it null, the freeze for an evicted chunk
       * (the visitor in the void, a long /tp) had nothing to put him back on:
       * the one late tick sank him 0.03 into his floor block, and when the
       * chunk came back he fell through it and stood a block down, inside the
       * stone. This spot is verified ground, live and in the patch.
       */
      lastRest = [x, yy + 1, z]
      return
    }
  }

  /** His column in a given world: the same offset from spawn he has always
   *  had, at that world's arrival height. */
  const columnIn = (name) => {
    const [sx, sy, sz] = spawnFor(name)
    return [sx + spawnOffset[0], sy, sz + spawnOffset[1]]
  }

  let bodyYaw = 0
  /** World yaw and pitch of his head (pitch positive is DOWN, like the camera). */
  let headYaw = 0
  let headPitch = 0
  let lookRandom = random
  /** Seconds left on each look goal, and the random-look direction. */
  const look = { playerS: 0, aroundS: 0, aroundYaw: 0, engaged: false, release: 0 }
  /** The stride clock. Distance travelled, not time -- playerModel.js. */
  const stride = { swing: 0, amount: 0 }

  /*
   * One tick of the look goals and the head/body controls (see HEAD_MAX_YAW).
   * Rates and chances are per vanilla tick (20 a second) and scaled to this
   * tick's length, because noa ticks at 30 Hz.
   */
  function stepLook(secs, speed) {
    const here = at()
    const pp = playerPos()
    const mcTicks = secs * MC.TICKS_PER_SECOND
    const chance = (p) => lookRandom() < 1 - Math.pow(1 - p, mcTicks)
    const moving = speed > 0.1
    const travel = moving ? Math.atan2(body.velocity[0], body.velocity[2]) : bodyYaw
    if (moving) bodyYaw += angleDelta(bodyYaw, travel) * Math.min(1, secs * 12)

    /* Eye-to-eye: a point the mind chose is looked at as given, the visitor
     * at their eyes. His own eyes are at his height's fraction of 1.62, so
     * on level ground he looks very slightly down at you. */
    const aim = ([x, y, z], eye) => {
      const flat = Math.hypot(x - here[0], z - here[2])
      const rise = (y + eye) - (here[1] + eyeHeight)
      return { yaw: Math.atan2(x - here[0], z - here[2]), pitch: -Math.atan2(rise, Math.max(flat, 0.001)) }
    }
    const playerFlat = Math.hypot(pp[0] - here[0], pp[2] - here[2])

    const engaged = composing || !!running || queue.length > 0
      || performance.now() - Math.max(heardAt, lastSentAt) < ENGAGED_MS
    if (engaged && !look.engaged) look.release = (20 + Math.floor(lookRandom() * 40)) / MC.TICKS_PER_SECOND
    look.engaged = engaged
    if (engaged && playerFlat < ENGAGED_RANGE) {
      look.playerS = Math.max(look.playerS, look.release)
      look.aroundS = 0
    } else {
      // LookAtPlayerGoal: canUse, then canContinueToUse (in range, time left).
      if (look.playerS <= 0 && playerFlat < LOOK_PLAYER_RANGE && chance(LOOK_CHANCE)) {
        look.playerS = (40 + Math.floor(lookRandom() * 40)) / MC.TICKS_PER_SECOND
        look.aroundS = 0
      }
      if (playerFlat >= LOOK_PLAYER_RANGE) look.playerS = 0
      // A passing glance while walking, never a stare.
      if (moving) look.playerS = Math.min(look.playerS, GLANCE_MAX_S)
      // RandomLookAroundGoal: standing only (it holds the MOVE flag).
      if (!moving && look.playerS <= 0 && look.aroundS <= 0 && chance(LOOK_CHANCE)) {
        look.aroundS = (20 + Math.floor(lookRandom() * 20)) / MC.TICKS_PER_SECOND
        look.aroundYaw = lookRandom() * Math.PI * 2
      }
      if (moving) look.aroundS = 0
    }
    look.playerS = Math.max(0, look.playerS - secs)
    look.aroundS = Math.max(0, look.aroundS - secs)

    /* Talking: one turn toward the visitor, then that heading is held, the
     * way a player's view stays put while the chat screen is open. The body
     * comes round with the head so he faces you square. An explicit lookAt
     * (a spec, the console) is the one thing that still aims him: the mind
     * clears its own when it holds itself for the talk, and its behaviours
     * do not run while held. */
    if (frozen) {
      if (!talkLook || talkLook.src !== pose.lookAt) {
        talkLook = { ...(pose.lookAt ? aim(pose.lookAt, 0) : aim(pp, MC.EYE_HEIGHT)), src: pose.lookAt }
      }
      const yStep = HEAD_YAW_STEP * mcTicks
      const pStep = HEAD_PITCH_STEP * mcTicks
      headYaw += Math.max(-yStep, Math.min(yStep, angleDelta(headYaw, talkLook.yaw)))
      headPitch += Math.max(-pStep, Math.min(pStep, talkLook.pitch - headPitch))
      bodyYaw += Math.max(-yStep, Math.min(yStep, angleDelta(bodyYaw, talkLook.yaw)))
      look.aroundS = 0
      look.playerS = Math.max(look.playerS, look.release)
      return
    }
    talkLook = null

    let want = null
    if (pose.lookAt) want = aim(pose.lookAt, 0)
    else if (look.playerS > 0) want = aim(pp, MC.EYE_HEIGHT)
    else if (look.aroundS > 0) want = { yaw: look.aroundYaw, pitch: 0 }
    if (want && moving && Math.abs(angleDelta(travel, want.yaw)) > HEAD_MAX_YAW) want = null

    // LookControl: rate-limited toward the wanted look, else back to the body.
    const yawTo = want ? want.yaw : bodyYaw
    const pitchTo = want ? want.pitch : 0
    const yStep = HEAD_YAW_STEP * mcTicks
    const pStep = HEAD_PITCH_STEP * mcTicks
    headYaw += Math.max(-yStep, Math.min(yStep, angleDelta(headYaw, yawTo)))
    headPitch += Math.max(-pStep, Math.min(pStep, pitchTo - headPitch))

    // BodyRotationControl: walking clamps the head; standing drags the body.
    const rel = angleDelta(bodyYaw, headYaw)
    if (Math.abs(rel) > HEAD_MAX_YAW) {
      if (moving) headYaw = bodyYaw + Math.sign(rel) * HEAD_MAX_YAW
      else bodyYaw += rel - Math.sign(rel) * HEAD_MAX_YAW
    }
  }

  noa.on('tick', (dt) => {
    if (gone) return
    const secs = dt / 1000

    /*
     * A DIFFERENT WORLD IS UNDER HIM NOW.
     *
     * `/world mountains` does not rebuild anything -- it reassigns
     * noa.worldName and noa re-requests every chunk (dimensions.js). His
     * column was computed once at boot against the superflat's voxels, so
     * without this he keeps the overworld's altitude in a world whose ground
     * is sixty blocks away: buried in a mountain, or standing on nothing.
     *
     * Same class of bug as respawn.js's, which died in the Nether and put you
     * back at the overworld's spawn.
     *
     * Checked before the gate rather than after, so the tick that notices the
     * switch is also the tick that freezes him -- one tick of falling through
     * an unmeshed world is the boot bug all over again.
     */
    if (currentDimension() !== seenWorld) {
      seenWorld = currentDimension()
      /* A world change is a trip, not the visitor walking off. */
      if (talking) remote = true
      relocate(columnIn(seenWorld), { settle: true })
    }

    /*
     * THE GATE: he does not fall while the solver has no floor to stop him.
     *
     * Two situations, and they are the same reading twice.
     *
     *   1. Boot. Chunks mesh asynchronously and installNPC runs during boot,
     *      so terrain that has not arrived reads as AIR. Release him at
     *      construction and he falls through the island at 32 b/s^2 while the
     *      ground he was aimed at loads in above him.
     *   2. Spectator. gamemode.js noclips by replacing `noa.physics.testSolid`
     *      with `() => false` -- GLOBALLY, because voxel-physics-engine has no
     *      per-body override, and physics.js wrote that up as safe on the
     *      grounds that there was exactly one body in the world. There are two
     *      now. Without this, pressing into spectator sinks Evan through the
     *      planet, and leaving it drops him back into whatever he ended up
     *      inside.
     *
     * `testSolid` on his own floor is how both are DETECTED -- the solver's
     * own answer to "would this stop him", which is false for an absent chunk
     * and false under noclip. It is not, on its own, licence to freeze him,
     * and that was the bug: mine the block he is standing on and the reading
     * is false for a third reason, the honest one. The gate fired anyway,
     * zeroed his gravity and teleported him back on top of the hole, so he
     * hung in the air over it -- "just mined blocks below Evan and he doesn't
     * fall lol". The absence of ground cannot tell you WHY there is no
     * ground, so the answer is to stop asking it to.
     *
     * So each situation is now asked its own question, and `testSolid` only
     * says whether there is anything to do about it:
     *
     *   - Noclip is `caps().noClip`, straight off gamemode.js, which is the
     *     module that actually knows. Same seam interact.js and itemEntity.js
     *     read for `mayBreak` and `infiniteResources`; nothing tests a mode
     *     NAME, here or anywhere.
     *   - Boot is `lastRest === null`: he has never once had ground under
     *     him. It is the same fact the put-him-back clause below already
     *     leans on, and it stops being true the instant he lands, which is
     *     exactly when the boot window closes.
     *
     * Anything else -- and a mined floor is the anything else -- falls.
     *
     * It asks about his HOME column rather than about whatever is under his
     * feet right now, and that is on purpose: under his feet is legitimately
     * air whenever he is mid-hop or stepping off a ledge, and freezing him
     * there would be the walk breaking itself. Home is a fixed reference that
     * is always resident, so a `false` from it during boot means the solver
     * has no world at all rather than that he is airborne.
     *
     * Rejected: reading `noa.getBlock` and the registry and comparing it with
     * `testSolid`, so a disagreement means noclip. It works, and it is a
     * roundabout way of asking what the game mode will tell you outright.
     * Rejected too: probing chunk residency through noa's
     * `world._getChunkByCoords` for the boot case. Private, and it answers a
     * question `lastRest` already answers in a field we own.
     *
     * AND THE SLEEPING BODY IS NOT A SECOND BUG, which was worth checking
     * before assuming. voxel-physics-engine puts a resting body to sleep and
     * skips it entirely, so a man who has stood still for a second is not
     * being stepped at all -- but `bodyAsleep` re-decides that every tick by
     * sweeping half a frame of gravity and looking for a collision, so the
     * tick after his floor goes away it finds nothing and steps him. Nothing
     * has to wake him. Rejected on that evidence: subscribing to
     * authority.js's `onBlockDestroyed` to wake him by hand, which would be a
     * second mechanism for something the engine already does, and one that
     * would miss every other way a block can vanish.
     *
     * AND THE TRAP: `testSolid` takes OFFSET coordinates, not world ones. The
     * physics engine runs in noa's rebased frame and noa's own block getter
     * adds `worldOriginOffset` back on before it looks anything up, so a
     * world coordinate passed in here gets the offset applied twice and asks
     * about a voxel 138 blocks away. It does not error; it answers about
     * somewhere else, which is worse.
     */
    /*
     * STILL A SINGLE VOXEL, and it still means what it always meant, because
     * `home` is still the answer to a ground scan. A world change re-runs
     * that scan against the new world's patch before it moves him (see
     * `relocate`), so home[1] - 1 is his column's floor in whatever world he
     * is in -- which is why the gate needed no change at all to cover the
     * second and third worlds, and why relocate resolves the column eagerly
     * rather than leaving the gate to work it out.
     */
    const offset = noa.worldOriginOffset
    const floorUnderHome = noa.physics.testSolid(
      floorX - offset[0], home[1] - 1 - offset[1], floorZ - offset[2])
    /*
     * A THIRD SITUATION, and the note above was wrong to call home "always
     * resident". It is resident while the visitor is near it. Go far enough
     * -- the void, a long /tp -- and noa evicts his chunks; with ground he
     * has rested on before, neither clause above held, so he fell through
     * the absent floor forever (y = -6800 and counting when the visitor came
     * back). Asked as residency, not as solidity, so a mined floor still
     * drops him. mobs.js holds an out-of-range mob still for the same reason.
     */
    const standing = at()
    const chunkUnder = noa.world._getChunkByCoords?.(
      Math.floor(standing[0]), Math.floor(standing[1]) - 1, Math.floor(standing[2]))
    const unloaded = !chunkUnder || chunkUnder.isDisposed
    if ((!floorUnderHome && (caps().noClip || lastRest === null)) || unloaded) {
      body.gravityMultiplier = 0
      body.velocity[0] = body.velocity[1] = body.velocity[2] = 0
      move.running = false
      move.jumping = false
      /*
       * PUT HIM BACK, and this is the part that is not obvious.
       *
       * Freezing is a tick late by construction -- the flag flips outside
       * this handler, so one physics step has already run without a floor and
       * he is 0.035 blocks low. Harmless while frozen, and fatal on the way
       * out: 0.035 low means his feet are INSIDE the block he was standing
       * on, and a sweep that starts inside solid voxels does not stop at
       * them. He fell straight through and landed a block down, every time
       * someone toggled spectator.
       *
       * So he is held at the last place he actually had ground under him
       * rather than wherever the flip left him. Before his first landing
       * there is no such place and nothing is asserted -- that is the boot
       * case, where standing still at the release point is already right.
       */
      if (lastRest) noa.ents.setPosition(entity, lastRest[0], lastRest[1], lastRest[2])
      return
    }
    /*
     * NOT A BARE 1. Slow Falling and Levitation both work by changing a body's
     * gravity multiplier, and this line ran after physics.js had set it --
     * so Evan drank a Slow Falling and fell at full speed, silently, because
     * two systems owned one field and the later writer won.
     *
     * The freeze above still wins over both, which is the right precedence:
     * it exists to stop him falling through an unloaded floor, and a potion
     * must not be able to defeat that.
     */
    if (settleOnRelease) { settleOnRelease = false; if (lastRest === null) settleDown() }
    body.gravityMultiplier = gravityFor(entity)
    if (body.atRestY() < 0) lastRest = [...at()]

    frozen = busyTalking() && !walk
    steer(secs)
    const near = distanceTo()
    /*
     * A JUMP IS NOT WALKING OFF. A trip, a respawn or a /tp moves the visitor
     * (or him, on a world change) further in one tick than anyone walks, and
     * on the live site that ended the conversation mid-reply: the reply's
     * paced lines were hushed, and the approach greeting played again at
     * every stop. A jump makes the conversation remote instead, the same as
     * talking from out of range, so it carries on wherever you land.
     */
    if (talking && lastNear != null && Math.abs(near - lastNear) > JUMP_BLOCKS) remote = true
    lastNear = near
    if (remote && near < GREET_RADIUS) remote = false
    // Not behind the title screen: the visitor would never see the hello.
    if (!talking && near < GREET_RADIUS && !document.body.classList.contains('title-open')) {
      talking = true
      /* ONE HELLO A PAGE, and none once you have said something: walking
       * off and back, or the conversation being reset, does not make you a
       * stranger again. */
      const fresh = !greeted && !(session?.transcript?.length > 0)
      /*
       * The greeting is emitted locally rather than routed through the agent.
       * A model turn to produce "hi" costs a round trip before the player has
       * said anything, and the one thing docs/FUTURE.md is most worried about
       * is a character that pauses before it reacts.
       */
      heardAt = performance.now()
      heardLen = 0
      if (script.greet && fresh) { greeted = true; say(script.greet) }
    } else if (talking && !remote && near > LEAVE_RADIUS && !walk && !session?.busy
      && !composing && !running && queue.length === 0) {
      /* Not while he is walking, and not while a turn is still running --
       * which covers a tour, where he walks ahead and then stands waiting
       * for you at a checkpoint. The gap is HIS doing then, and ending the
       * conversation would reset the very exchange that sent him. This only
       * ends it once the turn is over, every line of it is said (a paced
       * reply is still being typed after the turn returns), and you have
       * actually walked off. */
      talking = false
      endConversation()
    }

    /*
     * THE LEGS. This was the whole of the bug: `limbSwing` was declared here,
     * passed to poseModel, and never incremented, so the full Minecraft walk
     * cycle in playerModel.js has been sitting behind a number that was
     * always zero. It is driven off his ACTUAL speed -- read from the physics
     * body, not from whether `walk` is set -- so he also animates when
     * something else moves him, and stands still the instant he is stopped by
     * a wall rather than pedalling against it.
     *
     * Same cadence as the player's, from the same function, for the reason
     * that function's comment gives: a second stride constant is a second
     * stride constant that drifts.
     */
    const speed = Math.hypot(body.velocity[0], body.velocity[2])
    advanceStride(stride, speed, secs)

    if (pose.attack < 1) pose.attack = Math.min(1, pose.attack + secs / 0.3)
    stepLook(secs, speed)

    // LivingEntity.updateSwimAmount, shared with the player's model.
    if (pose.swimming && !inFluid()) pose.swimming = false
    pose.swimAmount = pose.swimming
      ? Math.min(1, pose.swimAmount + MC.SWIM_AMOUNT_STEP * secs * MC.TICKS_PER_SECOND)
      : Math.max(0, pose.swimAmount - MC.SWIM_AMOUNT_STEP * secs * MC.TICKS_PER_SECOND)
    /* Head eases down while he types a line and back up when it is sent. */
    typingNod += ((composing ? TYPING_NOD : 0) - typingNod) * Math.min(1, secs * 8)
    poseSwimTilt(model, {
      swimAmount: pose.swimAmount, visuallySwimming: pose.swimming, inWater: inFluid(), pitch: 0,
    })
    poseModel(model.parts, {
      limbSwing: stride.swing, limbSwingAmount: stride.amount, crouching: pose.crouching,
      attack: pose.attack, swimAmount: pose.swimAmount, visuallySwimming: pose.swimming,
      // Model pitch shares a sign with camera pitch: positive is DOWN.
      // The typing nod rides on top of the look, inside vanilla's head range
      // (Entity.setXRot clamps to +-90 degrees), so looking down at a visitor
      // below him and typing never tips his head past straight down.
      headPitch: Math.max(-HEAD_PITCH_MAX, Math.min(HEAD_PITCH_MAX, headPitch + typingNod)),
      headYaw: angleDelta(bodyYaw, headYaw),
    })
    model.root.rotation.y = bodyYaw
  })

  /*
   * On render, not tick, and off `_renderPosition`.
   *
   * Two separate reasons, and they used to be one. The old one: noa REBASES
   * the Babylon scene origin as you travel, so a world position placed once
   * at construction put this model 138 blocks up in the air, invisible and
   * perfectly correct according to every assertion that did not involve a
   * camera. The new one, which only arrived with the body: ticks are slower
   * than frames, so a model placed from the tick position steps forward in
   * discrete jumps while the camera glides -- the judder perspective.js
   * writes up for the player.
   *
   * `_renderPosition` answers both at once. It is the entity's position
   * interpolated for THIS frame and already in local coordinates, so the
   * globalToLocal call this used to make is gone with it.
   */
  noa.on('beforeRender', () => {
    if (gone) return
    const rpos = noa.ents.getPositionData(entity)._renderPosition
    model.root.position.set(rpos[0], rpos[1], rpos[2])
    nametag.update(rpos)
  })

  return {
    id, entry, model, nametag, hear, entity, walkTo,
    /** Hand the legs to a per-tick controller (src/evanMind). `fn(secs)`
     *  returns { heading, running, sprint, jump, crouch, swimUp }; null
     *  hands them back. A walkTo in flight still takes priority. */
    /** Tool walks (walkTo) go through this motor: createMotor({ npc: this, ... }). */
    useMotor(m) { walkMotor = m && typeof m.go === 'function' ? m : null },
    /** Where the visitor stands, for the motors' "someone in the way". */
    get visitorPosition() { return playerPos() },
    setDrive(fn) { drive = typeof fn === 'function' ? fn : null; if (!drive) { move.running = false; move.jumping = false; move.maxSpeed = MC.WALK_SPEED; pose.crouching = false } },
    /** Where he looks: [x, y, z] in world space, or null for the visitor. */
    lookAt(p) { pose.lookAt = p ? [p[0], p[1], p[2]] : null },
    /** Head state for specs: yaw relative to body, world yaws, active goals. */
    get look() {
      return {
        headYaw: angleDelta(bodyYaw, headYaw), worldHeadYaw: headYaw, bodyYaw, headPitch,
        atPlayer: look.playerS > 0, around: look.aroundS > 0, engaged: look.engaged,
      }
    },
    /** Seed the look goals' dice (a spec), or null for Math.random. */
    _setLookRandom(fn) { lookRandom = typeof fn === 'function' ? fn : Math.random },
    /** One arm swing, Minecraft's 6-tick punch. */
    swing() { pose.attack = 0 },
    get crouching() { return pose.crouching },
    get swimAmount() { return pose.swimAmount },
    /** Force the swim pose for a spec or the console; the next drive tick re-decides. */
    setSwimming(on) { pose.swimming = !!on },
    get inWater() { return inFluid() },
    get onGround() { return body.atRestY() < 0 },
    get velocity() { return [...body.velocity] },
    get talking() { return talking },
    /** True once he has left the game. See `leave`. */
    get gone() { return gone },
    /**
     * Leave the game, the way a Minecraft player does: the body disappears
     * where it stood, mid-walk or not, and he stops listening. The yellow
     * "left the game" line is the caller's to write (main.js), because chat
     * owns the line format and the roster owns the name, same as join.
     * Returns false if he had already gone, so the line is written once.
     */
    leave() {
      if (gone) return false
      gone = true
      endWalk(new Error('he left the game'))
      talking = false
      endConversation()
      body.velocity[0] = body.velocity[1] = body.velocity[2] = 0
      body.gravityMultiplier = 0
      model.root.setEnabled(false)
      nametag.setEnabled(false)
      if (noa.ents.hasComponent(entity, noa.ents.names.shadow)) {
        noa.ents.removeComponent(entity, noa.ents.names.shadow)
      }
      return true
    },
    /** Undo `leave`, for a spec that has to hand the next spec the world it
     *  found. Not reachable from play: nothing in the game brings him back. */
    _rejoin() {
      if (!gone) return
      gone = false
      model.root.setEnabled(true)
      nametag.setEnabled(true)
      if (!noa.ents.hasComponent(entity, noa.ents.names.shadow)) {
        noa.ents.addComponent(entity, noa.ents.names.shadow, { size: MC.PLAYER_WIDTH })
      }
    },
    get distance() { return distanceTo() },
    get session() { return session },
    /** Live feet position, world coordinates. A getter and not the `position`
     *  argument, because the argument is now only where he was DROPPED. */
    get position() { return at() },
    /** Is he on the way somewhere. */
    get walking() { return walk !== null },
    /** The stride clock, for the console and for a spec that needs to prove
     *  the legs advance with DISTANCE rather than with time -- which is the
     *  one thing a screenshot of a walking model cannot show you. */
    get stride() { return { ...stride } },
    /** The column he was dropped into. */
    get home() { return [...home] },
    /** How tall he is, in blocks. The body, the model and the nametag are all
     *  derived from this one number, so a spec can assert the difference
     *  against the player rather than a literal. */
    get height() { return height },
    /** ...and where his eyes are, which is what the head tracking aims at. */
    get eyeHeight() { return eyeHeight },
    /**
     * Standing on something, as against falling.
     *
     * The body's own answer FIRST, and then a second clause that exists
     * because the body's own answer goes stale. voxel-physics-engine puts a
     * resting body to SLEEP -- it stops stepping it entirely, which means it
     * also stops writing `resting`, which means a man who has been standing
     * still for a second reports exactly what a man in free fall reports.
     * That is the whole of `bodyAsleep` in that library, and it cost an
     * afternoon: spectator was correctly leaving him on the ground and this
     * getter was correctly saying he was not.
     *
     * So the sleeping case is asked directly: nothing moving him vertically,
     * gravity on, and a solid voxel under his feet. Offset coordinates,
     * because `testSolid` runs in noa's rebased frame -- see the gate.
     */
    get grounded() {
      if (body.atRestY() < 0) return true
      if (body.velocity[1] !== 0 || body.gravityMultiplier === 0) return false
      const o = noa.worldOriginOffset
      const p = at()
      return !!noa.physics.testSolid(
        Math.floor(p[0]) - o[0], Math.floor(p[1]) - 1 - o[1], Math.floor(p[2]) - o[2])
    },
    /** The tools he actually has, in Anthropic's format. For the console. */
    get toolSchemas() { return tools.schemas },
    /** Force a conversation from a test or the console, without walking. */
    /* Specs: false also makes him a stranger again, greeting included. */
    _setTalking(v) { talking = !!v; remote = false; if (!v) { greeted = false; endConversation() } },
    /** Specs: count the page's one hello as said, so a walk past the
     *  visitor is not stopped by it (he stands still to talk). */
    _setGreeted(v) { greeted = !!v },
    /** Feed one agent event (say, delta, retract, stream_end) straight to
     *  his mouth, for the spec that checks the line queue keeps order. */
    _speak(ev) { handle(ev) },
    /** Turn the human typing pace on or off (`?typing=off` boots it off). */
    _setPacing(on) { paced = !!on },
    /** Mark a visitor line as heard without sending it to the brain, so a
     *  spec can time _speak() lines against it. */
    _markHeard(text = '') { heardAt = performance.now(); heardLen = String(text).length },
    /**
     * Run `fn` once every line queued so far is on screen (or after the same
     * 15 s cap the tools get). For leaving: "Evan left the game" must not
     * land while a line of his is still being typed, or that line shows up
     * after he is gone.
     */
    afterSaid(fn) {
      let fired = false
      const go = () => { if (!fired) { fired = true; fn() } }
      enqueue({ start(done) { try { go() } finally { done() } }, cancel: go })
      setTimeout(go, QUIET_MAX_MS)
    },
    /** True while he is composing a line that is not on screen yet. */
    get composing() { return composing },
    /** Talking (reply in flight, lines queued, or just sent): he stands
     *  still and faces the visitor. evanMind holds itself on this. */
    get busyTalking() { return busyTalking() },
    /** busyTalking as of the last tick, minus a tool walk in flight. */
    get frozen() { return frozen },
    /**
     * Put him down in a column in whatever world is loaded now.
     *
     * Public because a console, a spec, or a future `/tp Evan` wants it. The
     * WORLD SWITCH does not go through here from outside -- the tick handler
     * watches noa.worldName itself, so dimensions.js needed no call added to
     * it and neither does anything else that changes worlds.
     */
    relocate,
    /** Put him back where he started, and drop him again. For the console and
     *  for a spec that walked him off and has to leave the world as it found
     *  it -- resetWorld restores the player, and he is not the player. */
    _reset() {
      endWalk(new Error('reset'))
      body.velocity[0] = 0
      body.velocity[1] = 0
      body.velocity[2] = 0
      /*
       * SUBTLE, and it cost a confused half hour. `resting` is what the
       * solver wrote on the last step it took, and teleporting a body does
       * not take a step -- so `grounded` goes on answering TRUE for the frame
       * after he is lifted 2.5 blocks into the air, and anything waiting for
       * him to land is told he already has. Clearing it makes the flag mean
       * what its name says: it is set again the moment he actually touches
       * something.
       */
      body.resting[0] = body.resting[1] = body.resting[2] = 0
      lastRest = null
      /*
       * HIS COLUMN IN THIS WORLD, not `home`. `relocate` moves `home` to
       * wherever he was last put (a spec's mid-air arena, a hop to follow the
       * visitor), and that column's floor can be gone by now -- the arena is
       * torn down before the reset. Dropped there with `lastRest` cleared,
       * the boot gate found no floor, held him at zero gravity, and he hung
       * in the air for good: every in-engine test in spec 131 timed out in
       * its teardown waiting for him to land. columnIn is the column he
       * started in, re-scanned against this world's ground.
       */
      relocate(columnIn(currentDimension()))
    },
  }
}
