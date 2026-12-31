import { BLOCK_TYPES } from './blocks.js'
import { POIS, POI_BY_ID } from './poi.js'
import { ITEMS } from './items.js'
import { GAMEMODE_NAMES } from './gamemode.js'
import { GAMERULES } from './authority.js'
import { WEATHER_KINDS } from './weather.js'

// Commands use vanilla syntax and en_us.json wording. Each parses, asks authority.js and prints the result.

// `key` is this world's block namespace (blocks.js), not Mojang's ids.
const BLOCK_BY_KEY = new Map(BLOCK_TYPES.map(b => [b.key, b]))

// /give takes items; /setblock and /fill keep the block map so naming a non-placing item is an error.
const ITEM_BY_KEY = new Map(ITEMS.map(i => [i.key, i]))

const NAMED_TIMES = { day: 1000, noon: 6000, night: 13000, midnight: 18000 }

// Vanilla time argument: bare ticks, or d/s/t suffixes.
function ticksFrom(token, min = 1) {
  const m = /^(\d+(?:\.\d+)?|\.\d+)([dst]?)$/.exec(token ?? '')
  if (!m) return null
  const n = Number(m[1])
  const scale = m[2] === 'd' ? 24000 : m[2] === 's' ? 20 : 1
  // TimeArgument rounds: /time set 0.5d is 12000.
  const ticks = Math.round(n * scale)
  return ticks >= min ? ticks : null
}

// Vec3Argument: a bare integer x or z is the block centre (centerCorrect); y never is.
function vecCoord(token, base, center) {
  if (token === undefined) return null
  if (token.startsWith('~')) {
    const offset = token.length === 1 ? 0 : Number(token.slice(1))
    return Number.isFinite(offset) ? base + offset : null
  }
  const n = Number(token)
  if (!Number.isFinite(n)) return null
  return center && /^-?\d+$/.test(token) ? n + 0.5 : n
}

/**
 * Tilde notation: `~` is here, `~5` is five along.
 * @returns {number|null} null if the token is not a number at all.
 */
function coord(token, base) {
  if (token === undefined) return null
  if (token.startsWith('~')) {
    const offset = token.length === 1 ? 0 : Number(token.slice(1))
    return Number.isFinite(offset) ? base + offset : null
  }
  const n = Number(token)
  return Number.isFinite(n) ? n : null
}

export function installCommands(chat, authority, { noa, playerName, mobs = null, travel = null }) {
  const say = (text) => chat.addMessage({ text, kind: 'system' })
  const fail = (text) => chat.addMessage({ text, kind: 'error' })

  const report = (res) => {
    if (res.ok) { if (res.message) say(res.message) }
    else fail(res.error)
  }

  const opOnly = { permission: () => authority.isOperator() }

  const playerPos = () => noa.ents.getPositionData(noa.playerEntity).position

  const coords3 = (args, at = 0) => {
    const p = playerPos()
    const out = [
      coord(args[at], p[0]),
      coord(args[at + 1], p[1]),
      coord(args[at + 2], p[2]),
    ]
    return out.every(v => v !== null) ? out : null
  }

  const bare = (name) => name?.replace(/^minecraft:/, '')

  const lookupBlock = (name) => (name ? BLOCK_BY_KEY.get(bare(name)) ?? null : null)
  const lookupItem = (name) => (name ? ITEM_BY_KEY.get(bare(name)) ?? null : null)

  // Single player: every player selector and the player's name mean the player.
  const SELF = new Set(['@s', '@p', '@a', '@r', '@e', '@n'])
  const isTarget = (token) => token !== undefined
    && (SELF.has(token.split('[')[0]) || token.toLowerCase() === String(playerName()).toLowerCase())
  const NO_ENTITY = 'No entity was found'

  // Absolute, `~` relative, or `^` local (left, up, forward); `^` cannot mix with the others.
  const position3 = (args, at = 0) => {
    const t = args.slice(at, at + 3)
    if (t.length < 3 || t.some(v => v === undefined)) return null
    const p = playerPos()
    const local = t.filter(v => v.startsWith('^')).length
    if (local === 0) {
      const out = [vecCoord(t[0], p[0], true), vecCoord(t[1], p[1], false), vecCoord(t[2], p[2], true)]
      return out.every(v => v !== null) ? out : null
    }
    if (local !== 3) return null
    const n = t.map(v => (v.length === 1 ? 0 : Number(v.slice(1))))
    if (!n.every(Number.isFinite)) return null
    // LocalCoordinates.getPosition. Minecraft's +x is east and this world's +X is west, so x flips.
    const yaw = noa.camera.heading
    const pitch = noa.camera.pitch
    const f = Math.cos(yaw + Math.PI / 2), g = Math.sin(yaw + Math.PI / 2)
    const h = Math.cos(-pitch), i = Math.sin(-pitch)
    const j = Math.cos(-pitch + Math.PI / 2), k = Math.sin(-pitch + Math.PI / 2)
    const fwd = [f * h, i, g * h]
    const up = [f * j, k, g * j]
    // left = -(forward x up)
    const left = [
      -(fwd[1] * up[2] - fwd[2] * up[1]),
      -(fwd[2] * up[0] - fwd[0] * up[2]),
      -(fwd[0] * up[1] - fwd[1] * up[0]),
    ]
    const mc = [0, 1, 2].map(a => fwd[a] * n[2] + up[a] * n[1] + left[a] * n[0])
    return [p[0] - mc[0], p[1] + mc[1], p[2] + mc[2]]
  }

  // /op cannot itself be op-gated. See OP_PASSPHRASE in authority.js.
  chat.command('op', 'Grants yourself operator status', async ([passphrase]) => {
    if (!passphrase) return chat.parseError('/op')
    report(await authority.requestOp(passphrase))
  }, { args: [{ name: 'passphrase' }] })

  chat.command('deop', 'Gives up your operator status', async () => {
    report(await authority.requestDeop())
  }, opOnly)

  // Self only; no /kill <player>.
  chat.command('kill', 'Kills yourself, or the mobs an @e selector names (operators)', async ([target]) => {
    // Unlike vanilla, @e here excludes the player.
    if (target?.startsWith('@e')) {
      if (!authority.isOperator() || !mobs) return chat.parseError(`/kill ${target}`)
      const m = /type=(?:minecraft:)?([a-z_]+)/.exec(target)
      const hit = mobs.list.filter(x => !m || x.kind === m[1])
      if (hit.length === 0) return fail(NO_ENTITY)
      for (const x of hit) mobs.remove(x)
      return say(hit.length === 1
        ? `Killed ${mobs.SPECIES[hit[0].kind] ? hit[0].kind[0].toUpperCase() + hit[0].kind.slice(1) : hit[0].kind}`
        : `Killed ${hit.length} entities`)
    }
    if (target !== undefined && !isTarget(target)) return fail(NO_ENTITY)
    report(await authority.requestKill())
  })

  if (mobs) {
    chat.command('summon', `Summons a mob: ${Object.keys(mobs.SPECIES).join(', ')} [x y z]`,
      async (args) => {
        const kind = bare(args[0])
        if (!kind || !mobs.SPECIES[kind]) return fail('Unable to summon entity')
        const p = playerPos()
        const at = args.length >= 4 ? position3(args, 1) : [p[0], p[1], p[2]]
        if (!at) return chat.parseError(`/summon ${args.join(' ')}`)
        mobs.summon(kind, at[0], at[1], at[2])
        say(`Summoned new ${kind[0].toUpperCase()}${kind.slice(1)}`)
      }, { ...opOnly, args: [
        { name: 'entity', options: () => Object.keys(mobs.SPECIES) },
        { name: 'pos', optional: true },
      ] })
  }

  chat.command('gamemode', `Sets your game mode: ${GAMEMODE_NAMES.join(', ')}`,
    async ([mode]) => {
      if (!mode) return chat.parseError('/gamemode')
      report(await authority.requestGamemode(mode))
    }, { ...opOnly, args: [{ name: 'gamemode', options: () => GAMEMODE_NAMES }] })

  chat.command('time', 'Sets, adds to or queries the time: set <day|noon|night|midnight|time>, add <time>, query <daytime|gametime|day>',
    async ([verb, arg]) => {
      if (verb === 'set') {
        const t = arg in NAMED_TIMES ? NAMED_TIMES[arg] : ticksFrom(arg, 0)
        if (t === null) return fail(`Invalid time: ${arg ?? ''}`)
        return report(await authority.requestTime({ set: t }))
      }
      if (verb === 'add') {
        const t = ticksFrom(arg, 0)
        if (t === null) return fail(`Invalid time: ${arg ?? ''}`)
        return report(await authority.requestTime({ add: t }))
      }
      if (verb === 'query' && ['daytime', 'gametime', 'day'].includes(arg)) {
        return report(await authority.requestTime({ query: arg }))
      }
      chat.parseError(`/time ${[verb, arg].filter(Boolean).join(' ')}`.trimEnd())
    }, {
      // Open to everyone: each world is private and the clock is cosmetic.
      args: [
        { name: 'set|add|query', literal: true, options: () => ['set', 'add', 'query'] },
        {
          name: 'time',
          literal: (done) => done[0] === 'query',
          options: (done) => (done[0] === 'set' ? Object.keys(NAMED_TIMES)
            : done[0] === 'query' ? ['daytime', 'gametime', 'day'] : []),
        },
      ],
    })

  // /tp with one POI argument is open hub travel (src/travel.js); every other form is vanilla's op-only teleport.
  const poiIds = () => POIS.map(p => p.id)
  const travelReport = (res) => { if (!res.ok) fail(res.error) }
  if (travel) {
    const toHub = async () => travelReport(await travel.teleportToHub())
    chat.command('hub', 'Takes you back to the spawn hub', toHub)
    chat.command('spawn', 'Takes you back to the spawn hub', toHub)
    chat.command('pois', 'Lists the places you can /tp to', () => {
      const seen = new Set(travel.visitedPois())
      for (const p of POIS) say(`${p.id} - ${p.name}, ${p.label}${seen.has(p.id) ? ' (visited)' : ''}`)
    })
  }
  chat.command('tp', 'Teleports you: /tp <place>, or /tp [target] <x y z> [yaw pitch] (operators)', async (args) => {
    const typed = `/tp ${args.join(' ')}`.trimEnd()
    if (travel && args.length === 1 && POI_BY_ID[args[0].toLowerCase()]) {
      return travelReport(await travel.teleportToPoi(args[0].toLowerCase()))
    }
    if (travel && args.length === 1 && args[0].toLowerCase() === 'hub') {
      return travelReport(await travel.teleportToHub())
    }
    if (!authority.isOperator()) {
      if (args.length === 1 && /^[a-z][a-z0-9-]*$/i.test(args[0])) {
        return fail(`Unknown place '${args[0]}'. Try one of: ${poiIds().join(', ')}`)
      }
      return chat.parseError(typed)
    }
    let rest = args
    if (isTarget(rest[0])) rest = rest.slice(1)
    else if (rest.length === 1 || (rest[0] && !/^[~^\-.\d]/.test(rest[0]))) {
      return fail(NO_ENTITY)
    }
    if (rest.length === 0) {
      const p = playerPos()
      return report(await authority.requestTeleport(p[0], p[1], p[2]))
    }
    const hats = rest.slice(0, 3).filter(v => v.startsWith('^')).length
    if (hats > 0 && hats < 3) {
      return fail('Cannot mix world & local coordinates (everything must either use ^ or not)')
    }
    const at = position3(rest)
    if (!at || (rest.length !== 3 && rest.length !== 5)) return chat.parseError(typed)
    let rot = null
    if (rest.length === 5) {
      const yaw = coord(rest[3], noa.camera.heading * 180 / Math.PI)
      const pitch = coord(rest[4], noa.camera.pitch * 180 / Math.PI)
      if (yaw === null || pitch === null) return chat.parseError(typed)
      rot = [yaw, Math.max(-90, Math.min(90, pitch))]
    }
    const res = await authority.requestTeleport(at[0], at[1], at[2])
    if (res.ok && rot) {
      noa.camera.heading = rot[0] * Math.PI / 180
      noa.camera.pitch = rot[1] * Math.PI / 180
    }
    report(res)
  }, {
    args: [{
      name: 'place',
      options: (done) => (done.length === 0 ? [...poiIds(), 'hub'] : []),
      describe: (id) => (id === 'hub' ? 'Spawn hub' : `${POI_BY_ID[id].name}, ${POI_BY_ID[id].label}`),
    }],
    // Prewarm the named POI so Enter finds it built.
    preview: (args) => { if (travel && args.length === 1) travel.prewarm(args[0]) },
  })

  // Vanilla caps /give at 100 stacks; overflow drops at your feet.
  chat.command('give', 'Gives you an item: /give [target] <item> [count]', async (args) => {
    let [name, rawCount] = args
    if (isTarget(args[0]) && args[1] !== undefined && !/^\d+$/.test(args[1])) {
      [, name, rawCount] = args
    } else if (args.length >= 2 && !/^\d+$/.test(args[1]) && lookupItem(args[1])) {
      return fail('No player was found')
    }
    const def = lookupItem(name)
    if (!def) return fail(`Unknown item '${name ?? ''}'`)
    const count = rawCount === undefined ? 1 : Number(rawCount)
    if (!Number.isInteger(count) || count < 1) return fail(`Invalid count: ${rawCount}`)
    report(await authority.requestGive(def.id, count))
  }, { ...opOnly, args: [{ name: 'item' }, { name: 'count', optional: true }] })

  chat.command('setblock', 'Sets one block: /setblock <x> <y> <z> <block>', async (args) => {
    const at = coords3(args)
    const def = lookupBlock(args[3])
    if (!at) return chat.parseError(`/setblock ${args.join(' ')}`.trimEnd())
    if (!def) return fail(`Unknown block type '${args[3] ?? ''}'`)
    const res = await authority.requestBlockChange({
      id: def.id, position: at, cause: 'command',
    })
    if (!res.ok) return fail(res.error)
    say(`Changed the block at ${at[0]}, ${at[1]}, ${at[2]}`)
  }, { ...opOnly, args: ['x', 'y', 'z', 'block'].map(name => ({ name })) })

  chat.command('fill', 'Fills a box: /fill <x1> <y1> <z1> <x2> <y2> <z2> <block>',
    async (args) => {
      const from = coords3(args, 0)
      const to = coords3(args, 3)
      const def = lookupBlock(args[6])
      if (!from || !to) return chat.parseError(`/fill ${args.join(' ')}`.trimEnd())
      if (!def) return fail(`Unknown block type '${args[6] ?? ''}'`)
      report(await authority.requestFill({
        from: from.map(Math.floor), to: to.map(Math.floor), id: def.id,
      }))
    }, { ...opOnly, args: ['x1', 'y1', 'z1', 'x2', 'y2', 'z2', 'block'].map(name => ({ name })) })

  chat.command('gamerule', `Sets a game rule: ${Object.keys(GAMERULES).join(', ')}`,
    async ([rule, value]) => {
      if (!rule) return chat.parseError('/gamerule')
      report(await authority.requestGamerule(rule, value))
    }, { ...opOnly, args: [
      { name: 'rule', options: () => Object.keys(GAMERULES) },
      { name: 'value', optional: true },
    ] })

  // Without a duration, samples the natural cycle's random length as vanilla does. Refuses if weather.js is not wired.
  chat.command('weather', `Sets the weather: ${WEATHER_KINDS.join(', ')} [duration]`,
    async ([wkind, rawDuration]) => {
      if (!WEATHER_KINDS.includes(wkind)) {
        return chat.parseError(`/weather ${wkind ?? ''}`.trimEnd())
      }
      if (!authority.requestWeather) {
        fail('Weather is not implemented in this world: the sky has a day/night')
        fail('cycle and no precipitation. Nothing was changed.')
        return
      }
      let duration = null
      if (rawDuration !== undefined) {
        duration = ticksFrom(rawDuration, 1)
        if (duration === null) return fail(`Invalid time: ${rawDuration}`)
      }
      report(await authority.requestWeather(wkind, duration))
    }, { ...opOnly, args: [
      { name: 'weather', options: () => WEATHER_KINDS },
      { name: 'duration', optional: true },
    ] })

  /*
   * /dimension and its alias /world are not vanilla (vanilla uses /execute in ... run tp). Op-only because
   * test/11-commands.spec.js pins the guest command list to help, op and kill. `mountains` is an overworld,
   * hence the /world name.
   */
  if (authority.requestDimension) {
    const go = async ([name], typed) => {
      if (name === undefined) return chat.parseError(typed)
      report(await authority.requestDimension(name))
    }
    const list = authority.dimensionNames.join(', ')
    const worldArgs = [{ name: 'world', options: () => authority.dimensionNames }]
    chat.command('world', `Moves you to another world: ${list}`,
      async (args) => go(args, '/world'), { ...opOnly, args: worldArgs })
    chat.command('dimension', `Moves you to another dimension: ${list}`,
      async (args) => go(args, '/dimension'), { ...opOnly, args: worldArgs })
  }

  return {
    get names() { return chat.visibleCommands },
  }
}
