import {
  advanceStride, attachCape, createPlayerModel, createSkinMaterial, poseModel, poseSwimTilt,
} from './playerModel.js'
import { bindEntityLight } from './entityLight.js'
import { createNametag } from './nametag.js'
import { createAgentSession, createToolRegistry } from './agent.js'
import { MC, landSpeed } from './physics.js'
import { spawnFor, currentDimension, getVoxelID } from './island.js'
import { BLOCK_TYPES } from './blocks.js'

// A generic character with a real noa physics body, driven by the player's solver. No pathfinder here (see src/evanMind).

const GREET_RADIUS = 3.5
// Wider than GREET_RADIUS so standing on the line does not re-greet every walk bob.
const LEAVE_RADIUS = 7
const JUMP_BLOCKS = 4

// Evan is 6'2", so characters are 74/72 of the player's 1.8 blocks (1.85), scaled uniformly.
// chat.js caps lines at 256, so long replies split into several lines, sentences first.
const CHAT_LINE_MAX = 256
// Typing pace, reasoning in docs/ai-evan/06-pacing.md. Model latency counts as typing time.
const PACE = {
  readBaseMs: 400,
  readMsPerChar: 25,
  readMaxMs: 1500,
  charsPerSec: 7, // ~84 wpm
  shortChars: 12,
  shortCharsPerSec: 10,
  jitter: 0.15,
  lineMinMs: 350,
  lineMaxMs: 5000,
  gapMs: 300,
  totalMaxMs: 12000,
  softChars: 100,
}

const readMs = (len) =>
  Math.min(PACE.readMaxMs, PACE.readBaseMs + PACE.readMsPerChar * Math.max(0, len))

function typeMs(text, random = Math.random) {
  const n = String(text).length
  const cps = n <= PACE.shortChars ? PACE.shortCharsPerSec : PACE.charsPerSec
  const ms = (n / cps) * 1000 * (1 + PACE.jitter * (2 * random() - 1))
  return Math.min(PACE.lineMaxMs, Math.max(PACE.lineMinMs, ms))
}

function humanSendAt({ text, heardAt, heardLen = 0, lastSentAt = -Infinity, random = Math.random }) {
  const first = lastSentAt < heardAt
  const start = first ? heardAt + readMs(heardLen) : lastSentAt + PACE.gapMs
  const at = start + typeMs(text, random)
  const cap = Math.max(heardAt + PACE.totalMaxMs, start + PACE.lineMinMs)
  return Math.min(at, cap)
}

// `?typing=off` posts lines at once (specs boot with it).
const TYPING_OFF = typeof location !== 'undefined'
  && new URLSearchParams(location.search).get('typing') === 'off'
// Greedy, so while a reply streams every part but the last is final.
function chatParts(text, max = CHAT_LINE_MAX, soft = max) {
  const out = []
  const push = (line) => { if (line.trim()) out.push(line.trim()) }
  for (const para of String(text ?? '').split(/\n+/).map((p) => p.trim()).filter(Boolean)) {
    let line = ''
    for (const sentence of para.match(/[^.!?]+[.!?]*\s*/g) ?? [para]) {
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

const NPC_HEIGHT = MC.PLAYER_HEIGHT * NPC_HEIGHT_SCALE

// Vanilla 1.21 LookControl, BodyRotationControl (75 degree head clamp), LookAtPlayerGoal and RandomLookAroundGoal.
const DEG = Math.PI / 180
const HEAD_MAX_YAW = 75 * DEG
const HEAD_YAW_STEP = 10 * DEG
const HEAD_PITCH_STEP = 40 * DEG
const LOOK_PLAYER_RANGE = 8
const LOOK_CHANCE = 0.02
const GLANCE_MAX_S = 0.75
const ENGAGED_MS = 3000
const ENGAGED_RANGE = 16
// While a reply is in flight or being typed he stands still and faces the visitor, like a player with chat open.
const TALK_BEAT_MS = 1500

// Under MC.FALL_SAFE_BLOCKS (3), so the drop is harmless.
const SPAWN_DROP = 2.5

// Leaves are not a floor (same rule as main.js and pickSpawn).
const LEAF_IDS = new Set(
  BLOCK_TYPES.filter(b => b.key?.endsWith('_leaves')).map(b => b.id))

// A separate object from main.js's ids; getVoxelID caches its palette by object identity.
const BLOCK_IDS = Object.fromEntries(BLOCK_TYPES.map(b => [b.key, b.id]))

// A band around the world's arrival height: his column can be far below a spawn peak.
const GROUND_SCAN_UP = 8
const GROUND_SCAN_DOWN = 64

const ARRIVE_RADIUS = 0.5

const STALL_SECONDS = 1.5

const PROGRESS_EPSILON = 0.05

const walkBudgetSeconds = (distance) => 5 + (distance / MC.WALK_SPEED) * 3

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
 * @param {[number,number,number]} opts.position  feet column he is dropped into; the solver picks y
 * @param {string} opts.skin          skin png url
 * @param {string} [opts.cape]        cape png url
 * @param {object} opts.chat          chat.js api
 * @param {function} opts.caps        `authority.caps`, read each tick for `noClip`
 * @param {object} [opts.agent]       { backend, tools }, omit for a mute NPC
 * @param {object} [opts.script]      { greet }
 * @param {number} [opts.height]      blocks, defaults to NPC_HEIGHT
 */
export function installNPC(noa, {
  roster, id, position, skin, cape = null, chat, caps = () => ({ noClip: false }),
  agent = null, script = {}, height = NPC_HEIGHT,
  random = Math.random,
}) {
  const entry = roster.get(id)
  if (!entry) throw new Error(`installNPC: no roster entry ${id}`)

  const eyeHeight = MC.EYE_HEIGHT * (height / MC.PLAYER_HEIGHT)

  const material = createSkinMaterial(noa, skin, `skin-${id}`)
  const model = createPlayerModel(noa, material, height / MC.PLAYER_HEIGHT)
  if (cape) attachCape(noa, model, cape, `cape-${id}`)

  // Placed on render from _renderPosition, not by a mesh component (ticks are slower than frames).
  const drop = [position[0], position[1] + SPAWN_DROP, position[2]]
  const entity = noa.entities.add(
    drop, MC.PLAYER_WIDTH, height,
    null, null, /* doPhysics */ true, /* shadow */ true)

  const body = noa.ents.getPhysics(entity).body

  // Frozen until chunks arrive: unloaded chunks read as air and he would fall through.
  body.gravityMultiplier = 0

  // Copied from the player's movement so the calibrated jumpImpulse has one source.
  const playerMove = noa.ents.getMovement(noa.playerEntity)
  noa.ents.addComponent(entity, noa.ents.names.movement, {
    maxSpeed: landSpeed(noa, body, playerMove, MC.WALK_SPEED),
    moveForce: playerMove.moveForce,
    responsiveness: playerMove.responsiveness,
    standingFriction: playerMove.standingFriction,
    runningFriction: playerMove.runningFriction,
    airMoveMult: playerMove.airMoveMult,
    jumpImpulse: playerMove.jumpImpulse,
    jumpForce: 0,
    jumpTime: 0,
    airJumps: 0,
  })
  const move = noa.ents.getMovement(entity)

  const at = () => noa.ents.getPosition(entity)
  // Block light probes his position, not the player's.
  bindEntityLight(material, at)

  const home = [position[0], position[1], position[2]]
  let floorX = Math.floor(home[0])
  let floorZ = Math.floor(home[2])

  const spawnOffset = (() => {
    const [sx, , sz] = spawnFor(currentDimension())
    return [position[0] - sx, position[2] - sz]
  })()

  // Polled like noa's own _prevWorldName. currentDimension(), because noa.worldName starts as 'default'.
  let seenWorld = currentDimension()

  let lastRest = null

  // On a trip he is set straight onto verified floor instead of dropped in view.
  let settleOnRelease = false

  // Name only: [Admin] is a chat rank (identity.js).
  const nametag = createNametag(noa, {
    text: roster.displayName(entry), height, name: `nametag-${id}`,
  })
  roster.onChange((changed) => {
    if (changed.id === id) nametag.setText(roster.displayName(changed))
  })

  const tools = createToolRegistry()
  // A tool waits until earlier lines are on screen, so "follow me" shows before he walks.
  const QUIET_MAX_MS = 15000
  const NO_WAIT = new Set(['get_player_state'])
  const afterQuiet = (name, run) => async (input, ctx) => {
    if (!NO_WAIT.has(name)) {
      let timer
      await Promise.race([whenQuiet(), new Promise((r) => { timer = setTimeout(r, QUIET_MAX_MS) })])
      clearTimeout(timer)
    }
    if (ctx?.signal?.aborted) throw Object.assign(new Error('the conversation ended'), { name: 'AbortError' })
    return run(input, ctx)
  }
  if (agent) for (const [def, run] of agent.tools) tools.register(def, afterQuiet(def.name, run))
  const session = agent
    ? createAgentSession({ backend: agent.backend, tools, system: agent.system, announce: agent.announce })
    : null

  let heardAt = -Infinity
  let heardLen = 0
  let lastSentAt = -Infinity
  let paced = !TYPING_OFF

  let composing = false
  const TYPING_NOD = 0.3 // radians
  const HEAD_PITCH_MAX = Math.PI / 2
  let typingNod = 0

  // One queue for everything he says; timing comes from lastSentAt only.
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
  const busyTalking = () => !gone && (!!session?.busy || composing || !!running || queue.length > 0
    || performance.now() - lastSentAt < TALK_BEAT_MS)
  const whenQuiet = () => (running || queue.length
    ? new Promise((r) => idleWaiters.push(r)) : Promise.resolve())

  const post = (text) => {
    lastSentAt = performance.now()
    composing = false
    return chat.addMessage({ text, from: entry })
  }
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

  let live = null // the stream deltas are arriving into
  const pump = (l) => {
    clearTimeout(l.timer)
    l.timer = null
    if (l.retracted || !l.started) return
    const parts = splitLines(l.target)
    const ready = l.done ? parts.length : parts.length - 1
    if (l.sent >= ready) {
      if (l.done) { l.finish(); return }
      if (paced && parts.length) composing = true
      return
    }
    const text = parts[l.sent]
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
    if (/[.!?]$/.test(live.target) && /^[A-Z"'(]/.test(text)) live.target += ' '
    live.target += text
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
  const hush = () => {
    const jobs = running ? [running, ...queue] : [...queue]
    queue.length = 0
    running = null
    live = null
    for (const job of jobs) job.cancel?.()
    runNext()
  }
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
    else if (ev.type === 'tool_use') console.log(`[${id}] tool_use`, ev.name, ev.input)
    else if (ev.type === 'tool_result') console.log(`[${id}] tool_result`, ev.name, ev.content)
    else if (ev.type === 'error') console.warn(`[${id}] ${ev.text}`)
  }

  let talking = false
  let remote = false
  let greeted = false
  let lastNear = null

  // Gone hides and freezes the entity rather than deleting it, so held getters stay valid.
  let gone = false

  const hear = (text) => {
    if (gone || !session) return false
    heardAt = performance.now()
    heardLen = String(text).length
    // Chat is server-wide, so he hears you out of range too.
    if (!talking) { talking = true; remote = true }
    session.send(text, handle)
    return true
  }

  // No input lock: talking to him never traps the visitor.
  const playerPos = () => noa.ents.getPosition(noa.playerEntity)

  const distanceTo = () => {
    const [x, , z] = playerPos()
    const here = at()
    return Math.hypot(x - here[0], z - here[2])
  }

  let walk = null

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
   * @param {[number, number]} target  x and z. The ground picks the y.
   * @param {{ radius?: number }} [opts]  how close counts as arrived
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
    endWalk(new Error('interrupted by a new destination'))
    const here = at()
    walk = {
      x, z, resolve, reject, radius: Math.max(ARRIVE_RADIUS, Number(radius) || ARRIVE_RADIUS),
      elapsed: 0,
      budget: walkBudgetSeconds(Math.hypot(x - here[0], z - here[2])),
      best: Math.hypot(x - here[0], z - here[2]),
      stalled: 0,
    }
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

  const stepIsHoppable = (here, heading) => {
    const ax = Math.floor(here[0] + Math.sin(heading) * STEP_PROBE)
    const az = Math.floor(here[2] + Math.cos(heading) * STEP_PROBE)
    // +0.1 so a body resting on a voxel boundary does not floor into the block below.
    const fy = Math.floor(here[1] + 0.1)
    const solid = (y) => noa.registry.getBlockSolidity(noa.getBlock(ax, y, az))
    return solid(fy) && !solid(fy + 1) && !solid(fy + 2)
  }

  // src/evanMind drives the legs each tick; a tool walk still wins while it runs.
  let drive = null
  let jumpBoosted = false
  let frozen = false
  let talkLook = null
  const pose = { crouching: false, swimming: false, swimAmount: 0, attack: 1, lookAt: null }
  const inFluid = () => {
    const p = at()
    return !!body.inFluid
      || !!noa.registry.getBlockFluidity(noa.getBlock(Math.floor(p[0]), Math.floor(p[1] + 0.2), Math.floor(p[2])))
  }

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
    pose.swimming = !c.crouch && !!c.sprint && !!c.running && inFluid()
    if (move.jumping && c.sprint && c.running && !jumpBoosted) {
      body.velocity[0] += Math.sin(move.heading) * MC.SPRINT_JUMP_BOOST * 0.5
      body.velocity[2] += Math.cos(move.heading) * MC.SPRINT_JUMP_BOOST * 0.5
      jumpBoosted = true
    }
    if (grounded && !move.jumping) jumpBoosted = false
    // noa has no swim controller; a capped upward velocity approximates vanilla's 0.04 b/t^2.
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

  // Reads island.js's patch, not noa's chunk cache, which still holds the old world on the switch tick.
  const groundInColumn = (from) => {
    for (let y = Math.round(from) + GROUND_SCAN_UP; y > from - GROUND_SCAN_DOWN; y--) {
      const id = getVoxelID(floorX, y, floorZ, BLOCK_IDS)
      if (id !== 0 && !LEAF_IDS.has(id) && noa.registry.getBlockSolidity(id)) return y
    }
    return null
  }

  /**
   * Put him down in a column and let the solver settle him, as at boot.
   * @param {[number, number, number]} column  feet coordinates; y is a hint at the ground
   */
  const relocate = ([x, y, z], { settle = false } = {}) => {
    settleOnRelease = settle
    endWalk(new Error('the world changed underneath the walk'))
    home[0] = x; home[2] = z
    floorX = Math.floor(x)
    floorZ = Math.floor(z)
    const ground = groundInColumn(y)
    home[1] = ground === null ? y : ground + 1
    body.velocity[0] = body.velocity[1] = body.velocity[2] = 0
    // Moving a body does not take a step, so clear `resting` or `grounded` stays true.
    body.resting[0] = body.resting[1] = body.resting[2] = 0
    body.gravityMultiplier = 0
    lastRest = null
    noa.ents.setPosition(entity, x, home[1] + SPAWN_DROP, z)
  }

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
      // Record the landing: a body set down without velocity sleeps and never writes `resting`.
      lastRest = [x, yy + 1, z]
      return
    }
  }

  const columnIn = (name) => {
    const [sx, sy, sz] = spawnFor(name)
    return [sx + spawnOffset[0], sy, sz + spawnOffset[1]]
  }

  let bodyYaw = 0
  let headYaw = 0
  let headPitch = 0
  let lookRandom = random
  const look = { playerS: 0, aroundS: 0, aroundYaw: 0, engaged: false, release: 0 }
  const stride = { swing: 0, amount: 0 }

  // Vanilla rates are per 20 Hz tick, scaled because noa ticks at 30 Hz.
  function stepLook(secs, speed) {
    const here = at()
    const pp = playerPos()
    const mcTicks = secs * MC.TICKS_PER_SECOND
    const chance = (p) => lookRandom() < 1 - Math.pow(1 - p, mcTicks)
    const moving = speed > 0.1
    const travel = moving ? Math.atan2(body.velocity[0], body.velocity[2]) : bodyYaw
    if (moving) bodyYaw += angleDelta(bodyYaw, travel) * Math.min(1, secs * 12)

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
      if (look.playerS <= 0 && playerFlat < LOOK_PLAYER_RANGE && chance(LOOK_CHANCE)) {
        look.playerS = (40 + Math.floor(lookRandom() * 40)) / MC.TICKS_PER_SECOND
        look.aroundS = 0
      }
      if (playerFlat >= LOOK_PLAYER_RANGE) look.playerS = 0
      if (moving) look.playerS = Math.min(look.playerS, GLANCE_MAX_S)
      if (!moving && look.playerS <= 0 && look.aroundS <= 0 && chance(LOOK_CHANCE)) {
        look.aroundS = (20 + Math.floor(lookRandom() * 20)) / MC.TICKS_PER_SECOND
        look.aroundYaw = lookRandom() * Math.PI * 2
      }
      if (moving) look.aroundS = 0
    }
    look.playerS = Math.max(0, look.playerS - secs)
    look.aroundS = Math.max(0, look.aroundS - secs)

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

    const yawTo = want ? want.yaw : bodyYaw
    const pitchTo = want ? want.pitch : 0
    const yStep = HEAD_YAW_STEP * mcTicks
    const pStep = HEAD_PITCH_STEP * mcTicks
    headYaw += Math.max(-yStep, Math.min(yStep, angleDelta(headYaw, yawTo)))
    headPitch += Math.max(-pStep, Math.min(pStep, pitchTo - headPitch))

    const rel = angleDelta(bodyYaw, headYaw)
    if (Math.abs(rel) > HEAD_MAX_YAW) {
      if (moving) headYaw = bodyYaw + Math.sign(rel) * HEAD_MAX_YAW
      else bodyYaw += rel - Math.sign(rel) * HEAD_MAX_YAW
    }
  }

  noa.on('tick', (dt) => {
    if (gone) return
    const secs = dt / 1000

    // Checked before the gate so the switch tick also freezes him.
    if (currentDimension() !== seenWorld) {
      seenWorld = currentDimension()
      if (talking) remote = true
      relocate(columnIn(seenWorld), { settle: true })
    }

    // The gate holds him only at boot (lastRest null) or under noclip. A mined floor still drops him.
    // testSolid takes offset (rebased) coordinates, not world ones.
    const offset = noa.worldOriginOffset
    const floorUnderHome = noa.physics.testSolid(
      floorX - offset[0], home[1] - 1 - offset[1], floorZ - offset[2])
    // Also freeze when his chunk was evicted (asked as residency, not solidity).
    const standing = at()
    const chunkUnder = noa.world._getChunkByCoords?.(
      Math.floor(standing[0]), Math.floor(standing[1]) - 1, Math.floor(standing[2]))
    const unloaded = !chunkUnder || chunkUnder.isDisposed
    if ((!floorUnderHome && (caps().noClip || lastRest === null)) || unloaded) {
      body.gravityMultiplier = 0
      body.velocity[0] = body.velocity[1] = body.velocity[2] = 0
      move.running = false
      move.jumping = false
      // Freezing is a tick late, so reset to lastRest; otherwise his feet start inside the block.
      if (lastRest) noa.ents.setPosition(entity, lastRest[0], lastRest[1], lastRest[2])
      return
    }
    if (settleOnRelease) { settleOnRelease = false; if (lastRest === null) settleDown() }
    body.gravityMultiplier = 1
    if (body.atRestY() < 0) lastRest = [...at()]

    frozen = busyTalking() && !walk
    steer(secs)
    const near = distanceTo()
    // A jump of the visitor (trip, respawn, /tp) makes the conversation remote instead of ending it.
    if (talking && lastNear != null && Math.abs(near - lastNear) > JUMP_BLOCKS) remote = true
    lastNear = near
    if (remote && near < GREET_RADIUS) remote = false
    if (!talking && near < GREET_RADIUS && !document.body.classList.contains('title-open')) {
      talking = true
      const fresh = !greeted && !(session?.transcript?.length > 0)
      heardAt = performance.now()
      heardLen = 0
      if (script.greet && fresh) { greeted = true; say(script.greet) }
    } else if (talking && !remote && near > LEAVE_RADIUS && !walk && !session?.busy
      && !composing && !running && queue.length === 0) {
      talking = false
      endConversation()
    }

    // Stride from the body's actual speed, so he stops animating when blocked.
    const speed = Math.hypot(body.velocity[0], body.velocity[2])
    advanceStride(stride, speed, secs)

    if (pose.attack < 1) pose.attack = Math.min(1, pose.attack + secs / 0.3)
    stepLook(secs, speed)

    if (pose.swimming && !inFluid()) pose.swimming = false
    pose.swimAmount = pose.swimming
      ? Math.min(1, pose.swimAmount + MC.SWIM_AMOUNT_STEP * secs * MC.TICKS_PER_SECOND)
      : Math.max(0, pose.swimAmount - MC.SWIM_AMOUNT_STEP * secs * MC.TICKS_PER_SECOND)
    typingNod += ((composing ? TYPING_NOD : 0) - typingNod) * Math.min(1, secs * 8)
    poseSwimTilt(model, {
      swimAmount: pose.swimAmount, visuallySwimming: pose.swimming, inWater: inFluid(), pitch: 0,
    })
    poseModel(model.parts, {
      limbSwing: stride.swing, limbSwingAmount: stride.amount, crouching: pose.crouching,
      attack: pose.attack, swimAmount: pose.swimAmount, visuallySwimming: pose.swimming,
      // Positive pitch is down. Entity.setXRot clamps to +-90 degrees.
      headPitch: Math.max(-HEAD_PITCH_MAX, Math.min(HEAD_PITCH_MAX, headPitch + typingNod)),
      headYaw: angleDelta(bodyYaw, headYaw),
    })
    model.root.rotation.y = bodyYaw
  })

  // On render from _renderPosition: noa rebases the origin, and ticks are slower than frames.
  noa.on('beforeRender', () => {
    if (gone) return
    const rpos = noa.ents.getPositionData(entity)._renderPosition
    model.root.position.set(rpos[0], rpos[1], rpos[2])
    nametag.update(rpos)
  })

  return {
    id, entry, model, nametag, hear, entity, walkTo,
    useMotor(m) { walkMotor = m && typeof m.go === 'function' ? m : null },
    get visitorPosition() { return playerPos() },
    setDrive(fn) { drive = typeof fn === 'function' ? fn : null; if (!drive) { move.running = false; move.jumping = false; move.maxSpeed = MC.WALK_SPEED; pose.crouching = false } },
    lookAt(p) { pose.lookAt = p ? [p[0], p[1], p[2]] : null },
    get look() {
      return {
        headYaw: angleDelta(bodyYaw, headYaw), worldHeadYaw: headYaw, bodyYaw, headPitch,
        atPlayer: look.playerS > 0, around: look.aroundS > 0, engaged: look.engaged,
      }
    },
    _setLookRandom(fn) { lookRandom = typeof fn === 'function' ? fn : Math.random },
    swing() { pose.attack = 0 },
    get crouching() { return pose.crouching },
    get swimAmount() { return pose.swimAmount },
    setSwimming(on) { pose.swimming = !!on },
    get inWater() { return inFluid() },
    get onGround() { return body.atRestY() < 0 },
    get velocity() { return [...body.velocity] },
    get talking() { return talking },
    get gone() { return gone },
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
    get position() { return at() },
    get walking() { return walk !== null },
    get stride() { return { ...stride } },
    get home() { return [...home] },
    get height() { return height },
    get eyeHeight() { return eyeHeight },
    // voxel-physics-engine sleeps resting bodies, so `resting` goes stale; check the voxel below directly.
    get grounded() {
      if (body.atRestY() < 0) return true
      if (body.velocity[1] !== 0 || body.gravityMultiplier === 0) return false
      const o = noa.worldOriginOffset
      const p = at()
      return !!noa.physics.testSolid(
        Math.floor(p[0]) - o[0], Math.floor(p[1]) - 1 - o[1], Math.floor(p[2]) - o[2])
    },
    get toolSchemas() { return tools.schemas },
    _setTalking(v) { talking = !!v; remote = false; if (!v) { greeted = false; endConversation() } },
    _setGreeted(v) { greeted = !!v },
    _speak(ev) { handle(ev) },
    _setPacing(on) { paced = !!on },
    _markHeard(text = '') { heardAt = performance.now(); heardLen = String(text).length },
    afterSaid(fn) {
      let fired = false
      const go = () => { if (!fired) { fired = true; fn() } }
      enqueue({ start(done) { try { go() } finally { done() } }, cancel: go })
      setTimeout(go, QUIET_MAX_MS)
    },
    get composing() { return composing },
    get busyTalking() { return busyTalking() },
    get frozen() { return frozen },
    relocate,
    _reset() {
      endWalk(new Error('reset'))
      body.velocity[0] = 0
      body.velocity[1] = 0
      body.velocity[2] = 0
      body.resting[0] = body.resting[1] = body.resting[2] = 0
      lastRest = null
      // His original column re-scanned in this world; `home` may point at a torn-down arena.
      relocate(columnIn(currentDimension()))
    },
  }
}
