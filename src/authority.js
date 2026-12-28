import { EFFECT_BY_KEY } from './effects.js'
import { GAMEMODES, DEFAULT_GAMEMODE } from './gamemode.js'
import { createEmitter } from './emitter.js'

/*
 * The trust boundary. One module decides what the player is allowed to do;
 * everything else asks it and reacts to the answer.
 *
 * This world is going to be multiplayer (docs/FUTURE.md: a Cloudflare Durable
 * Object fronting a WebSocket room). The moment that lands, "may I break this
 * block" stops being a question the browser can answer, because the browser is
 * the thing you cannot trust. So it is written that way NOW: no command
 * assigns state, no call site calls noa.setBlock behind this module's back,
 * and no caller assumes the answer arrives in the same turn it asked.
 *
 * The split that makes the server swap cheap is DECIDE vs APPLY:
 *
 *   decide -- the request* methods below. Today they check isOperator() and
 *             the gamemode table locally. Tomorrow they post to the room and
 *             await its verdict. This half is what gets replaced.
 *   apply  -- the `world` adapter passed in by main.js: setBlock, teleport,
 *             give, applyGamemode. Untouched by the swap, because a confirmed
 *             change has to be applied locally either way -- the difference is
 *             only whether the confirmation came from here or from the room.
 *
 * WHY PROMISES rather than a request/confirm callback pair: `await` reads the
 * same whether the answer is a local branch or a round trip, so no call site
 * has to be rewritten when one becomes the other, and a refusal has exactly
 * one shape (`{ ok: false, error }`) instead of two paths that drift apart.
 * The cost is that a locally-granted request now lands one microtask late,
 * which is why interact.js clears its own mining state before awaiting rather
 * than after -- see the comment there.
 *
 * Deliberately NOT here: any netcode. No socket, no protocol, no
 * reconnection, no prediction. That is a separate job; this is the seam it
 * plugs into.
 */

/* ------------------------------------------------------------------ *
 * Operator status
 * ------------------------------------------------------------------ */

/*
 * THE PASSPHRASE, AND WHY IT IS NOT SECURITY.
 *
 * This string ships in the JavaScript bundle. Anyone can read it out of
 * devtools in about ten seconds, and anyone who cannot be bothered can skip
 * the passphrase entirely and set the localStorage key below by hand. This is
 * obfuscation. It is not authentication, and it must never be described as
 * authentication anywhere in this repo.
 *
 * That is tolerable today for one reason and one reason only: nothing is
 * shared. There is no server and no persistence, so a visitor who grants
 * themselves creative mode is redecorating a world that exists inside their
 * own tab and dies with it. There is nothing to protect.
 *
 * It stops being tolerable the moment multiplayer and persistence land,
 * because then one griefer with creative can damage a world every other
 * visitor sees. At that point the fix is not a longer passphrase or a hash --
 * both are equally readable in the bundle. The fix is that the Durable Object
 * holds a real secret, `requestOp` posts to it, and it returns a signed token
 * this module stores instead of the boolean below. Every request* method then
 * carries that token and the SERVER decides. No command changes.
 *
 * The architecture above already assumes an untrusted client. This constant
 * is the one place that currently does not.
 */
export const OP_PASSPHRASE = 'diamond-pickaxe'

/** Where OP survives a reload. Also, obviously, where a visitor forges it. */
const OP_STORAGE_KEY = 'world.operator'

/* ------------------------------------------------------------------ *
 * Game rules
 * ------------------------------------------------------------------ *
 *
 * Vanilla game rules are SERVER state, which is why they live here and not
 * next to the systems that read them. Three real ones, each actually wired to
 * something: a rule that reports a value nobody consults is a lie with a nice
 * error message.
 */
export const GAMERULES = {
  doDaylightCycle: { type: 'boolean', value: true },
  fallDamage: { type: 'boolean', value: true },
  naturalRegeneration: { type: 'boolean', value: true },
}

/* Minecraft's /fill volume cap. Vanilla refuses rather than freezing. */
const FILL_LIMIT = 32768

const allow = (message = null) => ({ ok: true, message })
const deny = (error) => ({ ok: false, error })

/*
 * Vanilla does not tell you a command exists if you may not run it -- the
 * dispatcher never registers it for you, so /gamemode as a non-op gives the
 * ordinary parse failure. Refusals therefore reuse that exact wording rather
 * than inventing a "no permission" line, and /help hides the same commands for
 * the same reason.
 */
const NOT_ALLOWED = deny('Unknown or incomplete command, see below for error')

/**
 * @param {object} world  the APPLY half: how a granted change reaches the game.
 * @param {Storage} storage  injectable so a test can run without localStorage.
 */
/*
 * Roman numerals, for effect levels only, and capped where vanilla caps them.
 *
 * Minecraft's en_us.json has `enchantment.level.1` through `.10` and nothing
 * beyond, so an amplifier past 9 is printed as a bare number in game rather
 * than as a heroic pile of X's. A general int-to-roman converter is ten lines
 * and would be wrong for exactly the range this needs.
 */
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X']
const effectLabel = (def, amplifier) => {
  // Level I is printed WITHOUT a numeral, which is vanilla: "Applied effect
  // Speed", not "Speed I". The numeral appears from II up.
  if (amplifier <= 0) return def.name
  return `${def.name} ${ROMAN[amplifier] ?? amplifier + 1}`
}

export function createAuthority({ world, storage = globalThis.localStorage } = {}) {
  let operator = false
  try {
    operator = storage?.getItem(OP_STORAGE_KEY) === '1'
  } catch {
    // Safari in private mode throws on localStorage access. Not being an
    // operator is the correct thing to fall back to.
  }

  /*
   * THE SEAM. Everything that gates on privilege calls this and nothing else.
   *
   * Server version, in full:
   *   const isOperator = () => token !== null && token.exp > Date.now()
   * with `token` set by a /op that round-tripped through the Durable Object.
   * Nothing outside this file learns that it changed.
   */
  const isOperator = () => operator

  const setOperator = (next) => {
    operator = next
    try {
      if (next) storage?.setItem(OP_STORAGE_KEY, '1')
      else storage?.removeItem(OP_STORAGE_KEY)
    } catch { /* see above */ }
  }

  /* ---- gamemode is GRANTED, not assigned ---- */

  let gamemode = DEFAULT_GAMEMODE

  /**
   * The one question every gate asks about the world's current rules.
   * Read-only on purpose: a caller that wants a different mode must request one.
   */
  const caps = () => GAMEMODES[gamemode].caps

  /* ------------------------------------------------------------------ *
   * "A block was destroyed here."
   * ------------------------------------------------------------------ *
   *
   * WHY IT IS IN THIS FILE. A block that holds something -- a furnace today, a
   * chest and a dispenser later -- keeps that something in a side table keyed
   * by coordinate, because a voxel in this engine is an integer with nowhere
   * to hang a tile entity. Side tables like that go stale the instant the
   * block under them changes, and the failure is silent and delightful: break
   * a furnace with eight iron in it, put a fresh one back in the hole, and the
   * iron is still in there.
   *
   * So somebody has to say "the block at 4,70,-3 is gone". The only place that
   * can honestly say it is the place every block change already passes
   * through, which is requestBlockChange -- mining, placing, /setblock and
   * /fill all end up here, and nothing else in the codebase calls
   * noa.setBlock. A hook anywhere else is a hook with holes in it.
   *
   * REJECTED: a furnace-shaped branch in here (`if (FURNACE_BLOCKS.has(was))`
   * ...), which would have been six lines instead of twenty. The authority
   * would then have to import furnace.js, know what a smelting slot is, and
   * grow another branch per container -- and the trust boundary is the last
   * file that should know what a chest is. It announces a COORDINATE and an
   * id; whoever cared about that coordinate does the caring.
   *
   * ALSO REJECTED: hanging it off interact.js's existing blockBreak event,
   * which already exists and already fires on a break. It fires on a PLAYER
   * break only -- /setblock over a furnace, a future explosion, and a server
   * telling us someone else mined it all go around it.
   *
   * `cause` rides along because the subscriber needs it and this module
   * already knows it: vanilla drops a container's contents when the block is
   * BROKEN and silently voids them when /setblock replaces it, which is one
   * `if` at the subscriber and no extra events here.
   */
  const destroyed = createEmitter()

  /**
   * Emit for a change that actually removed something.
   *
   * The `was !== next` guard is what stops the event firing when a block is
   * written over itself -- /fill'ing a stone box with stone destroys nothing,
   * and a furnace re-placed at its own coordinate by an orientation swap must
   * not lose its contents.
   */
  const announceDestroyed = (was, next, position, cause) => {
    if (!was || was === next) return
    destroyed.emit({ id: was, position, cause })
  }

  const api = {
    isOperator,
    /**
     * A block stopped existing at this coordinate.
     * @param fn ({ id, position, cause }) => void  `id` is the block that was
     *   there, never the one that replaced it -- by the time this fires the
     *   world already says otherwise.
     */
    onBlockDestroyed: destroyed.on,
    get gamemode() { return gamemode },
    caps,
    gamerule: (name) => GAMERULES[name]?.value,

    /**
     * Every rule name that currently exists, live.
     *
     * The table is NOT static: weather.js:101 adds `doWeatherCycle` at install
     * time, so anything that hardcodes the list is wrong the moment a module
     * registers a rule. The test suite's resetWorld used to carry its own
     * copy of the names and therefore never restored doWeatherCycle -- a
     * weather spec that failed between disabling and re-enabling it left a
     * frozen weather clock in every spec that ran afterwards.
     *
     * Read-only on purpose: the names, not the values, and no way to write.
     * `gamerule(name)` above is still the only way to read one.
     */
    gameruleNames: () => Object.keys(GAMERULES),

    /**
     * Become an operator. Open to everyone by necessity -- it is the door.
     * @returns {Promise<{ok: boolean, message?: string, error?: string}>}
     */
    async requestOp(passphrase) {
      if (passphrase !== OP_PASSPHRASE) {
        // Vanilla's wording for a player it cannot op.
        return deny('Could not op player: wrong passphrase')
      }
      setOperator(true)
      return allow('Opped yourself')
    },

    async requestDeop() {
      if (!isOperator()) return NOT_ALLOWED
      setOperator(false)
      // Dropping op must drop the powers op granted, or a deopped visitor
      // keeps flying around in creative with no command left to fix it.
      if (gamemode !== DEFAULT_GAMEMODE) {
        gamemode = DEFAULT_GAMEMODE
        world.applyGamemode(gamemode)
      }
      return allow('De-opped yourself')
    },

    async requestGamemode(mode) {
      if (!isOperator()) return NOT_ALLOWED
      if (!GAMEMODES[mode]) return deny(`Unknown game mode: ${mode}`)
      if (mode === gamemode) return deny('Nothing changed. That player already had that game mode')
      gamemode = mode
      world.applyGamemode(mode)
      return allow(`Set own game mode to ${GAMEMODES[mode].label}`)
    },

    /**
     * THE one path by which a block ever changes. Mining, placing, /setblock.
     *
     * Adventure mode's refusal lives here rather than at the three call sites
     * because it is an authority question, not a UI one -- and because a
     * server will validate exactly this function, so anything it does not see
     * is a hole. interact.js still checks the same capability before starting
     * a break, but only so the crack overlay doesn't animate a break that is
     * going to be refused.
     *
     * @param {{id: number, position: number[], cause: 'break'|'place'|'command'}} req
     */
    async requestBlockChange({ id, position, cause }) {
      const c = caps()
      if (cause === 'break' && !c.mayBreak) return deny('You cannot break blocks in this game mode')
      if (cause === 'place' && !c.mayBuild) return deny('You cannot place blocks in this game mode')
      if (cause === 'command' && !isOperator()) return NOT_ALLOWED
      /*
       * NOTHING GETS BUILT INSIDE SOMEBODY.
       *
       * Vanilla's rule, and it is a rule about the WORLD rather than about
       * the player: `BlockItem.placeBlock` asks `Level.isUnobstructed`, which
       * tests the candidate block's shape against every entity box that
       * overlaps it. Your own box is in that set, which is why you cannot
       * seal yourself into the floor by aiming down -- the check that stops
       * you entombing yourself and the check that stops you building through
       * Evan are not two features, they are one sentence.
       *
       * WHY IT MOVED HERE. interact.js had half of it: eight lines of inline
       * arithmetic against `noa.ents.getPositionData(noa.playerEntity)`,
       * which is the player and only ever the player. Evan now has a real
       * body, so a player-shaped check had become a bug with a comment on it,
       * and the fix is the one onBlockDestroyed took a pass earlier -- put
       * the general question at the boundary every block change already
       * crosses, rather than a second entity-shaped branch at one call site.
       * Right-click is not the only way a block appears.
       *
       * COMMANDS ARE EXEMPT, which is also vanilla: /setblock and /fill write
       * the world and do not consult entities, and an operator who wants a
       * block where somebody is standing is allowed to have one. That is why
       * this sits under the cause checks instead of above them.
       *
       * QUIETLY, with no message. Vanilla does not tell you why the block did
       * not appear; it simply does not appear, and the item is not spent.
       * `deny` carries a string because the shape demands one and /setblock
       * would want it -- for a 'place' nothing renders it, because
       * interact.js returns on `!ok` before it consumes the stack.
       *
       * AND ONLY BLOCKS THAT WOULD ACTUALLY COLLIDE, which is the clause that
       * stops this being a regression in two other callers. `isUnobstructed`
       * is `state.getCollisionShape().isEmpty() || noCollision(...)` -- an
       * empty shape is unobstructed by definition, which is why vanilla lets
       * you pour water over your own feet, walk into a torch you just placed,
       * and stand in a portal while it lights. bucket.js and portals.js both
       * come through here with `cause: 'place'`, and both would have started
       * silently failing against the body doing the asking.
       *
       * So the question is solidity, asked of the registry through the same
       * read-only window as getBlock. Fluids and the portal are non-solid;
       * blocks.js also registers the non-cube shapes non-solid and hands
       * their collision to blockMeshes.js, so a slab may be placed inside you
       * where vanilla would refuse. That is the one place this diverges, it
       * is the cheap direction to be wrong in, and it stays honest as long as
       * "solid" keeps meaning "a whole cube that stops you".
       *
       * Neither adapter call is optional-chained, and that is a departure
       * from the `world.getBlock?.() ?? 0` two lines down. That one is
       * decorating an announcement and a missing reader costs an event. This
       * is a RULE, and a rule that quietly switches itself off when its
       * adapter is incomplete is the worst version of itself -- so an
       * incomplete `world` throws here, at the first placement, instead of
       * letting blocks through for the rest of the session.
       */
      if (cause === 'place' && world.blockIsSolid(id)) {
        const [bx, by, bz] = position
        const inTheWay = world.entitiesInBox(
          [bx, by, bz], [bx + 1, by + 1, bz + 1])
        if (inTheWay.length) return deny('There is something in the way')
      }
      const was = world.getBlock?.(position[0], position[1], position[2]) ?? 0
      world.setBlock(id, position[0], position[1], position[2], { defaultState: cause === 'command' })
      announceDestroyed(was, id, position, cause)
      return allow()
    },

    /**
     * Separate from requestBlockChange rather than a loop over it, because a
     * server has to validate a volume as ONE request -- 32768 round trips to
     * fill a modest box is not a thing that can be made to work later.
     */
    async requestFill({ from, to, id }) {
      if (!isOperator()) return NOT_ALLOWED
      const min = from.map((v, i) => Math.min(v, to[i]))
      const max = from.map((v, i) => Math.max(v, to[i]))
      const count = (max[0] - min[0] + 1) * (max[1] - min[1] + 1) * (max[2] - min[2] + 1)
      if (count > FILL_LIMIT) {
        return deny(`Too many blocks in the specified area (maximum ${FILL_LIMIT}, specified ${count})`)
      }
      for (let x = min[0]; x <= max[0]; x++) {
        for (let y = min[1]; y <= max[1]; y++) {
          for (let z = min[2]; z <= max[2]; z++) {
            const was = world.getBlock?.(x, y, z) ?? 0
            world.setBlock(id, x, y, z, { defaultState: true })
            // /fill destroys tile entities too. It is the same announcement,
            // with the same `cause`, which is the whole point of putting it
            // here rather than in interact.js -- see the note above.
            announceDestroyed(was, id, [x, y, z], 'command')
          }
        }
      }
      return allow(`Successfully filled ${count} block${count === 1 ? '' : 's'}`)
    },

    /*
     * Vanilla's TimeCommand. `set` reports the number it was given (so
     * `/time set 30000` says 30000), `add` reports the resulting time of day,
     * and `query` reads daytime, gametime or day without changing anything.
     */
    async requestTime({ set = null, add = null, query = null }) {
      // Not operator-gated: the visitor's own private clock (commands.js /time).
      const dayTime = () => world.getDayTime?.() ?? world.getTime()
      if (query) {
        const n = query === 'gametime' ? (world.getGameTime?.() ?? 0)
          : query === 'day' ? Math.floor(dayTime() / 24000)
            : Math.floor(world.getTime())
        return allow(`The time is ${n}`)
      }
      if (set !== null) {
        world.setTime(set)
        return allow(`Set the time to ${set}`)
      }
      world.setTime(dayTime() + add)
      return allow(`Set the time to ${Math.floor(world.getTime())}`)
    },

    async requestTeleport(x, y, z) {
      if (!isOperator()) return NOT_ALLOWED
      world.teleport(x, y, z)
      // Java's %f, which is how TeleportCommand prints the position.
      const f = (v) => v.toFixed(6)
      return allow(`Teleported ${world.playerName} to ${f(x)}, ${f(y)}, ${f(z)}`)
    },

    async requestGive(id, count) {
      if (!isOperator()) return NOT_ALLOWED
      // GiveCommand's cap: 100 stacks of the item in one command.
      const max = (world.stackMax?.(id) ?? 64) * 100
      if (count > max) return deny(`Can't give more than ${max} of [${world.blockName(id)}]`)
      // Whatever does not fit is dropped at the player's feet, not refused.
      world.give(id, count)
      return allow(`Gave ${count} [${world.blockName(id)}] to ${world.playerName}`)
    },

    async requestGamerule(name, raw) {
      const rule = GAMERULES[name]
      if (!rule) return deny(`Unknown game rule: ${name}`)
      if (raw === undefined) {
        return allow(`Gamerule ${name} is currently set to: ${rule.value}`)
      }
      if (!isOperator()) return NOT_ALLOWED
      if (raw !== 'true' && raw !== 'false') {
        return deny(`Invalid boolean for game rule ${name}: ${raw}`)
      }
      rule.value = raw === 'true'
      return allow(`Gamerule ${name} is now set to: ${rule.value}`)
    },

    /**
     * /kill. Open to everyone because it only ever targets the caller -- there
     * is no player-argument form, deliberately: the day this becomes
     * multiplayer, a stranger being able to kill other visitors is a griefing
     * tool with no upside.
     */
    async requestKill() {
      world.kill()
      return allow(`Killed ${world.playerName}`)
    },

    /*
     * /effect, and it is a CHEAT COMMAND in vanilla -- permission level 2, the
     * same tier as /give and /gamerule, which are both op-gated here already.
     * Gating it is not caution about griefing (it only ever targets you); it
     * is that handing a visitor Speed II and Jump Boost III by typing is the
     * same category of thing as handing them a diamond pickaxe, and that
     * decision was already made for /give.
     *
     * VANILLA'S WORDING, including the roman numeral, because a command that
     * reports success in its own words is the tell that this is a
     * Minecraft-flavoured web page rather than Minecraft. Vanilla's string is
     * commands.effect.give.success.single: "Applied effect %s to %s".
     */
    async requestEffect(key, seconds, amplifier, hidden) {
      if (!isOperator()) return NOT_ALLOWED
      const def = EFFECT_BY_KEY.get(key)
      if (!def) return deny(`Unknown effect '${key}'`)
      const entity = world.playerEntity()
      if (!world.giveEffect(entity, key, seconds, amplifier, hidden)) {
        // Vanilla's commands.effect.give.failed: the target already has
        // something at least as good, so nothing happened. Reported rather
        // than swallowed -- a command that prints success and changes nothing
        // is worse than one that says why.
        return deny("Unable to apply this effect (target is either immune to effects, or has something stronger)")
      }
      return allow(`Applied effect ${effectLabel(def, amplifier)} to ${world.playerName}`)
    },

    async requestEffectClear(key = null) {
      if (!isOperator()) return NOT_ALLOWED
      const def = key === null ? null : EFFECT_BY_KEY.get(key)
      if (key !== null && !def) return deny(`Unknown effect '${key}'`)
      const entity = world.playerEntity()
      const removed = world.clearEffect(entity, key)
      if (removed === 0) {
        return deny(def
          ? `Target has no ${def.name} effect to remove`
          : `Target has no effects to remove`)
      }
      return allow(def
        ? `Removed effect ${def.name} from ${world.playerName}`
        : `Removed every effect from ${world.playerName}`)
    },
  }

  return api
}
