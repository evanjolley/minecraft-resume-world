import { test, expect } from './fixtures.js'
import {
  ID, SURFACE_Y, OP_PASSPHRASE, chatCommand, visibleCommands, isOperator,
  gamemode, grantOp, getBlock, position, waitTicks, reloadWorld, playerName,
  settleOnGround, PAD_X0, PAD_Y, PAD_Z,
} from './helpers/world.js'

// Vanilla's rejection: a refused command looks like a typo.
const REFUSED = 'Unknown or incomplete command, see below for error'

/** Every OP command, with arguments that would work if opped. y=200 is open sky, so the refused /setblock check is meaningful. */
const OP_COMMANDS = [
  '/gamemode creative',
  '/tp 5 200 5',
  '/give planks 5',
  '/setblock 4 200 4 stone',
  '/fill 4 200 4 5 200 5 stone',
  '/gamerule doDaylightCycle false',
  '/weather rain',
  '/deop',
]

const invCount = (page, id) => page.evaluate((want) => window.game.inventory.slots
  .filter(s => s && s.id === want)
  .reduce((n, s) => n + s.count, 0), id)

const skyBlue = (page) => page.evaluate(() =>
  window.noa.rendering.getScene().clearColor.asArray()[2])

const errorsIn = (lines) => lines.filter(l => l.kind === 'error').map(l => l.text)
const systemIn = (lines) => lines.filter(l => l.kind === 'system').map(l => l.text)

test.describe('the command line', () => {
  test('an unknown command gets Minecraft\'s two-line parse failure',
    async ({ page }) => {
      const out = await chatCommand(page, '/notacommand')
      expect(errorsIn(out)).toEqual([REFUSED, '/notacommand<--[HERE]'])
    })

  test('/help lists only what the caller may actually run', async ({ page }) => {
    const out = await chatCommand(page, '/help')
    const listed = systemIn(out).map(t => t.split(' ')[0])

    expect(listed).toContain('/help')
    expect(listed).toContain('/kill')
    expect(listed).toContain('/op')
    expect(listed).not.toContain('/gamemode')
    expect(listed).not.toContain('/setblock')
    expect(listed).not.toContain('/fill')

    // The dispatcher and /help share one predicate.
    expect(await visibleCommands(page)).toEqual(['help', 'op', 'kill', 'time', 'hub', 'spawn', 'pois', 'tp', 'bug', 'privacy', 'credits', 'nick'])
  })

  test('/kill is open to everyone and kills only the caller', async ({ page }) => {
    const out = await chatCommand(page, '/kill')
    // Two lines, as vanilla: a death broadcast and the "Killed X" feedback. Exact list on purpose.
    const who = await playerName(page)
    expect(systemIn(out)).toEqual([`${who} was killed`, `Killed ${who}`])
    expect(await page.evaluate(() => window.game.survival.dead)).toBe(true)
    await expect(page.locator('#death')).toBeVisible()
  })
})

test('/time works without OP: set with names and numbers, add, query, and autocomplete', async ({ page }) => {
  expect(await isOperator(page)).toBe(false)
  expect(systemIn(await chatCommand(page, '/time set 6000'))).toEqual(['Set the time to 6000'])
  expect(systemIn(await chatCommand(page, '/time set noon'))).toEqual(['Set the time to 6000'])
  expect(systemIn(await chatCommand(page, '/time set 0.5d'))).toEqual(['Set the time to 12000'])
  await chatCommand(page, '/time set 1000')
  const added = Number(systemIn(await chatCommand(page, '/time add 100'))[0].match(/(\d+)/)[1])
  expect(added).toBeGreaterThanOrEqual(1100)
  expect(added).toBeLessThan(1300)
  expect(systemIn(await chatCommand(page, '/time query day'))[0]).toMatch(/^The time is \d+$/)
  expect(errorsIn(await chatCommand(page, '/time set soon'))).toEqual(['Invalid time: soon'])
  await page.keyboard.press('Slash')
  await page.keyboard.type('time ')
  expect(await page.evaluate(() => window.game.chat.suggestions)).toEqual(['set', 'add', 'query'])
  await page.keyboard.type('set ')
  expect(await page.evaluate(() => window.game.chat.suggestions)).toEqual(['day', 'noon', 'night', 'midnight'])
  await page.keyboard.type('mi')
  await page.keyboard.press('Tab')
  expect(await page.inputValue('#chat-input')).toBe('/time set midnight')
  await page.keyboard.press('Escape')
})

test.describe('operator authentication', () => {
  test('/op with the wrong passphrase is refused and grants nothing',
    async ({ page }) => {
      const out = await chatCommand(page, '/op hunter2')
      expect(errorsIn(out)).toEqual(['Could not op player: wrong passphrase'])
      expect(await isOperator(page)).toBe(false)
      expect(await visibleCommands(page)).not.toContain('gamemode')
    })

  test('/op with the right passphrase opens the operator command set',
    async ({ page }) => {
      const out = await chatCommand(page, `/op ${OP_PASSPHRASE}`)
      expect(systemIn(out)).toEqual(['Opped yourself'])
      expect(await isOperator(page)).toBe(true)

      const listed = (await chatCommand(page, '/help')).map(l => l.text.split(' ')[0])
      expect(listed).toContain('/gamemode')
      expect(listed).toContain('/fill')
    })

  test('operator status survives a reload', async ({ page }) => {
    await chatCommand(page, `/op ${OP_PASSPHRASE}`)
    expect(await isOperator(page)).toBe(true)

    await reloadWorld(page)

    expect(await isOperator(page), 'OP did not survive the reload').toBe(true)
    // The mode does not persist; only the privilege does.
    expect(await gamemode(page)).toBe('adventure')
  })

  test('/deop drops the privilege and the powers it granted', async ({ page }) => {
    await chatCommand(page, `/op ${OP_PASSPHRASE}`)
    await chatCommand(page, '/gamemode creative')
    expect(await gamemode(page)).toBe('creative')

    const out = await chatCommand(page, '/deop')
    expect(systemIn(out)).toEqual(['De-opped yourself'])
    expect(await isOperator(page)).toBe(false)
    expect(await gamemode(page)).toBe('adventure')
  })
})

test.describe('operator commands are refused without OP', () => {
  test('every one of them fails, and none of them has any effect',
    async ({ page, terrain }) => {
      await terrain.keep([4, 200, 4], [5, 200, 5])
      const [x0, y0, z0] = await position(page)

      for (const cmd of OP_COMMANDS) {
        const out = await chatCommand(page, cmd)
        expect(errorsIn(out), `${cmd} was not refused`)
          .toEqual([REFUSED, `${cmd}<--[HERE]`])
      }

      expect(await gamemode(page)).toBe('adventure')
      expect(await getBlock(page, 4, 200, 4)).toBe(ID.air)
      expect(await invCount(page, ID.planks)).toBe(0)
      expect(await page.evaluate(() => window.game.authority.gamerule('doDaylightCycle')))
        .toBe(true)
      const [x1, y1, z1] = await position(page)
      expect(Math.hypot(x1 - x0, y1 - y0, z1 - z0), '/tp moved a non-operator')
        .toBeLessThan(0.5)
    })
})

test.describe('operator commands, opped', () => {
  test.beforeEach(async ({ page }) => { await grantOp(page) })

  test('/gamemode switches mode and reports it in Minecraft\'s words',
    async ({ page }) => {
      const out = await chatCommand(page, '/gamemode creative')
      expect(systemIn(out)).toEqual(['Set own game mode to Creative Mode'])
      expect(await gamemode(page)).toBe('creative')

      const bad = await chatCommand(page, '/gamemode wizard')
      expect(errorsIn(bad)).toEqual(['Unknown game mode: wizard'])
      expect(await gamemode(page)).toBe('creative')
    })

  test('/time set night moves the clock and darkens the sky', async ({ page }) => {
    const out = await chatCommand(page, '/time set night')
    expect(systemIn(out)).toEqual(['Set the time to 13000'])
    expect(await page.evaluate(() => window.game.sky.getTime()))
      .toBeGreaterThanOrEqual(13000)

    await chatCommand(page, '/time set midnight')
    await waitTicks(page, 3)
    // Checks the whole lighting chain, not just the clock.
    expect(await skyBlue(page), 'the sky did not darken').toBeLessThan(0.2)
  })

  test('/time add advances the clock from wherever it is', async ({ page }) => {
    await chatCommand(page, '/time set 1000')
    const out = await chatCommand(page, '/time add 5000')
    // The clock is live, so a window, not equality.
    const reported = Number(systemIn(out)[0].match(/(\d+)/)[1])
    expect(reported).toBeGreaterThanOrEqual(6000)
    expect(reported).toBeLessThan(6200)
  })

  test('/tp moves the player', async ({ page }) => {
    // A bare integer x or z is the block centre (Vec3Argument); the message prints Java's %f. Ground here is y=138.
    const out = await chatCommand(page, '/tp 6 160 -6')
    expect(systemIn(out)).toEqual(
      [`Teleported ${await playerName(page)} to 6.500000, 160.000000, -5.500000`])
    const [x, y, z] = await position(page)
    expect(x).toBeCloseTo(6.5, 1)
    expect(z).toBeCloseTo(-5.5, 1)
    expect(y).toBeLessThanOrEqual(160)
    expect(y).toBeGreaterThan(SURFACE_Y - 1)
  })

  test('/tp understands tilde coordinates', async ({ page }) => {
    const [x0, , z0] = await position(page)
    await chatCommand(page, '/tp ~3 ~ ~')
    const [x1, , z1] = await position(page)
    expect(x1 - x0).toBeCloseTo(3, 1)
    expect(z1 - z0).toBeCloseTo(0, 1)
  })

  test('/give fills a slot, and rejects an item that does not exist',
    async ({ page }) => {
      const out = await chatCommand(page, '/give diamond_ore 7')
      expect(systemIn(out)).toEqual([`Gave 7 [Diamond Ore] to ${await playerName(page)}`])
      expect(await invCount(page, 16)).toBe(7)

      const bad = await chatCommand(page, '/give unobtainium 1')
      expect(errorsIn(bad)).toEqual(["Unknown item 'unobtainium'"])
    })

  // /give resolves items, not blocks.
  test('/give works for an item that is not a block', async ({ page }) => {
    const out = await chatCommand(page, '/give iron_pickaxe 1')
    expect(systemIn(out)).toEqual([`Gave 1 [Iron Pickaxe] to ${await playerName(page)}`])
  })

  test('/setblock and /fill change the world', async ({ page, terrain }) => {
    await terrain.keep([6, 70, 6], [8, 71, 8])

    const one = await chatCommand(page, '/setblock 6 70 6 stone')
    expect(systemIn(one)).toEqual(['Changed the block at 6, 70, 6'])
    expect(await getBlock(page, 6, 70, 6)).toBe(ID.stone)

    const many = await chatCommand(page, '/fill 7 70 7 8 71 8 planks')
    expect(systemIn(many)).toEqual(['Successfully filled 8 blocks'])
    expect(await getBlock(page, 7, 70, 7)).toBe(ID.planks)
    expect(await getBlock(page, 8, 71, 8)).toBe(ID.planks)
  })

  test('/gamerule doDaylightCycle false actually stops the clock',
    async ({ page }) => {
      const out = await chatCommand(page, '/gamerule doDaylightCycle false')
      expect(systemIn(out)).toEqual(['Gamerule doDaylightCycle is now set to: false'])

      const t0 = await page.evaluate(() => window.game.sky.getTime())
      await waitTicks(page, 30)
      expect(await page.evaluate(() => window.game.sky.getTime()),
        'the clock kept running with doDaylightCycle off').toBe(t0)

      await chatCommand(page, '/gamerule doDaylightCycle true')
      await waitTicks(page, 30)
      expect(await page.evaluate(() => window.game.sky.getTime()))
        .toBeGreaterThan(t0)
    })

  test('/gamerule fallDamage false is wired to real damage',
    async ({ page, flatGround }) => {
      // Drop the player onto the pad: a rule nothing reads would pass a flag check.
      await flatGround.build()
      await chatCommand(page, '/gamerule fallDamage false')

      // 10.5 blocks: damage ceil(d - 3) = 8. Off the integer boundary since sampling only loses height (08-death).
      const drop = () => chatCommand(page,
        `/tp ${PAD_X0 + 0.5} ${PAD_Y + 10.5} ${PAD_Z + 0.5}`)
      await drop()
      await settleOnGround(page)
      expect(await page.evaluate(() => window.game.survival.health),
        'the fall hurt with fallDamage off').toBe(20)

      // The control arm: with the rule on, the same drop hurts.
      await chatCommand(page, '/gamerule fallDamage true')
      await drop()
      await settleOnGround(page)
      expect(await page.evaluate(() => window.game.survival.health),
        'the same fall was free with fallDamage back on').toBe(12)
    })

  test('/gamerule with no value queries it instead of setting it',
    async ({ page }) => {
      const out = await chatCommand(page, '/gamerule naturalRegeneration')
      expect(systemIn(out)).toEqual(['Gamerule naturalRegeneration is currently set to: true'])

      const bad = await chatCommand(page, '/gamerule doTileDrops')
      expect(errorsIn(bad)).toEqual(['Unknown game rule: doTileDrops'])
    })

  // Ends with /weather clear: rain changes light and frame rate for later specs.
  test('/weather sets the weather and parses like vanilla', async ({ page }) => {
    const out = await chatCommand(page, '/weather rain')
    expect(systemIn(out)).toEqual(['Set the weather to rain'])
    expect(await page.evaluate(() => window.game.weather.kind)).toBe('rain')

    const bad = await chatCommand(page, '/weather sideways')
    expect(errorsIn(bad)).toEqual([REFUSED, '/weather sideways<--[HERE]'])
    await chatCommand(page, '/weather clear')
  })
})
