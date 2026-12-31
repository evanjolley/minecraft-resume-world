import { GAMEMODES, DEFAULT_GAMEMODE } from './gamemode.js'
import { createEmitter } from './emitter.js'

// The trust boundary. request* methods DECIDE (locally today, a server later); the `world` adapter from
// main.js APPLIES. Everything is a promise so the swap to a round trip changes no call site. No netcode here.

// Ships in the bundle: obfuscation, not authentication. Tolerable only while nothing is shared;
// with multiplayer the server must hold the secret and issue a token.
export const OP_PASSPHRASE = 'diamond-pickaxe'

const OP_STORAGE_KEY = 'world.operator'

// Game rules are server state. Only rules that are actually wired are listed.
export const GAMERULES = {
  doDaylightCycle: { type: 'boolean', value: true },
  fallDamage: { type: 'boolean', value: true },
  naturalRegeneration: { type: 'boolean', value: true },
}

const FILL_LIMIT = 32768

const allow = (message = null) => ({ ok: true, message })
const deny = (error) => ({ ok: false, error })

// Vanilla hides commands you may not run, so refusals reuse the parse-failure wording.
const NOT_ALLOWED = deny('Unknown or incomplete command, see below for error')

/**
 * @param {object} world  the APPLY half: how a granted change reaches the game.
 * @param {Storage} storage  injectable so a test can run without localStorage.
 */
export function createAuthority({ world, storage = globalThis.localStorage } = {}) {
  let operator = false
  try {
    operator = storage?.getItem(OP_STORAGE_KEY) === '1'
  } catch {
    // Safari private mode throws on localStorage; fall back to non-operator.
  }

  // The seam every privilege gate calls. A server version would check a signed token.
  const isOperator = () => operator

  const setOperator = (next) => {
    operator = next
    try {
      if (next) storage?.setItem(OP_STORAGE_KEY, '1')
      else storage?.removeItem(OP_STORAGE_KEY)
    } catch { /* see above */ }
  }

  let gamemode = DEFAULT_GAMEMODE

  const caps = () => GAMEMODES[gamemode].caps

  // Containers keep contents in side tables keyed by coordinate, which go stale when the block changes.
  // Every block change passes through here (nothing else calls noa.setBlock), so this announces the coordinate
  // and id; subscribers do the caring. `cause` lets them drop contents on break and void them on /setblock.
  const destroyed = createEmitter()

  /** Emit only when the block actually changed; an orientation swap must not lose contents. */
  const announceDestroyed = (was, next, position, cause) => {
    if (!was || was === next) return
    destroyed.emit({ id: was, position, cause })
  }

  const api = {
    isOperator,
    /**
     * A block stopped existing at this coordinate.
     * @param fn ({ id, position, cause }) => void  `id` is the block that was there.
     */
    onBlockDestroyed: destroyed.on,
    get gamemode() { return gamemode },
    caps,
    gamerule: (name) => GAMERULES[name]?.value,

    /** Live rule names; weather.js adds doWeatherCycle at install, so never hardcode the list. */
    gameruleNames: () => Object.keys(GAMERULES),

    /**
     * Become an operator. Open to everyone by necessity -- it is the door.
     * @returns {Promise<{ok: boolean, message?: string, error?: string}>}
     */
    async requestOp(passphrase) {
      if (passphrase !== OP_PASSPHRASE) {
        return deny('Could not op player: wrong passphrase')
      }
      setOperator(true)
      return allow('Opped yourself')
    },

    async requestDeop() {
      if (!isOperator()) return NOT_ALLOWED
      setOperator(false)
      // Dropping op drops its powers, or a deopped visitor stays in creative.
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
     * The one path by which a block ever changes. A server will validate exactly this, so adventure mode's
     * refusal lives here.
     *
     * @param {{id: number, position: number[], cause: 'break'|'place'|'command'}} req
     */
    async requestBlockChange({ id, position, cause }) {
      const c = caps()
      if (cause === 'break' && !c.mayBreak) return deny('You cannot break blocks in this game mode')
      if (cause === 'place' && !c.mayBuild) return deny('You cannot place blocks in this game mode')
      if (cause === 'command' && !isOperator()) return NOT_ALLOWED
      // Vanilla Level.isUnobstructed: a solid block cannot be placed inside any entity box (player or Evan).
      // Commands are exempt; non-solid blocks (fluids, portal, non-cube shapes) pass. Refused silently.
      // Not optional-chained: a rule must throw on an incomplete adapter rather than switch itself off.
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

    /** One request for the whole volume, so a server can validate it at once. */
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
            announceDestroyed(was, id, [x, y, z], 'command')
          }
        }
      }
      return allow(`Successfully filled ${count} block${count === 1 ? '' : 's'}`)
    },

    // Vanilla TimeCommand: `set` reports the given number, `add` the resulting time of day, `query` reads only.
    async requestTime({ set = null, add = null, query = null }) {
      // Not operator-gated: the visitor's own clock.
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
      // Java's %f, as TeleportCommand prints.
      const f = (v) => v.toFixed(6)
      return allow(`Teleported ${world.playerName} to ${f(x)}, ${f(y)}, ${f(z)}`)
    },

    async requestGive(id, count) {
      if (!isOperator()) return NOT_ALLOWED
      // GiveCommand caps at 100 stacks.
      const max = (world.stackMax?.(id) ?? 64) * 100
      if (count > max) return deny(`Can't give more than ${max} of [${world.blockName(id)}]`)
      // Overflow drops at the player's feet.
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

    /** /kill targets only the caller, so it is open to everyone. */
    async requestKill() {
      world.kill()
      return allow(`Killed ${world.playerName}`)
    },

  }

  return api
}
