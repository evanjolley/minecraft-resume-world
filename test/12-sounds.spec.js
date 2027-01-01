import { test, expect } from './fixtures.js'
import {
  ID, SURFACE_Y, aim, getBlock, setBlock, teleport, settleOnGround, waitTicks,
  useGamemode, DROP_X, DROP_Z, standOnBedrock, waitForDeath,
} from './helpers/world.js'
import { armAudio } from './helpers/audio.js'

// Sound is asserted on the audio graph (source started, sample, gain, rate); headless has no audio device. See helpers/audio.js.
const HURT_GAIN = 0.85
const FALL_GAIN = 0.7
const UI_GAIN = 0.25    // SimpleSoundInstance.forUI
const HIT_GAIN = 0.25    // the mining tick: (stone's 1.0 + 1) / 8
const HIT_RATE = 0.5

const isHurtSample = (name) => /^damage\/hit[123]$/.test(name)

// Mirrors island.js: below the world floor at y=-64.
const VOID_Y = -70

// noa clamps just short of a right angle.
const DOWN = Math.PI / 2

const damage = (page, amount, cause = 'generic') =>
  page.evaluate(([a, c]) => window.game.survival.damage(a, c), [amount, cause])

const stepDigPairs = (family) => [1, 2, 3, 4].map(n => `step/${family}${n}|dig/${family}${n}`)

const lastPlayed = (page) => page.evaluate(() => window.game.sounds.lastPlayed)

test.describe('sounds', () => {
  let audio

  // Armed once per file: the patch is on a prototype shared by the worker page, and the fingerprint table is 61 decodes.
  test.beforeAll(async ({ world }) => { audio = await armAudio(world.page) })
  test.afterAll(async () => { await audio.dispose() })

  // resetWorld lands the player, which is itself a landing sound.
  test.beforeEach(async ({ page }) => { await audio.clear() })

  test('a sample the manifest promises but never decodes plays as silence',
    async ({ page }) => {
      const names = await audio.names()
      const state = await page.evaluate(() => ({
        decoded: window.game.sounds.decoded,
        errors: window.game.sounds.decodeErrors,
        sets: Object.keys(window.game.sounds.manifest.sets ?? {}).sort(),
      }))

      expect(state.errors).toEqual([])
      expect(state.decoded, 'the manifest lists samples the client never decoded')
        .toBe(names.length)
      // arrayContaining so new sound families do not fail this test.
      expect(state.sets).toEqual(
        expect.arrayContaining(['fallBig', 'fallSmall', 'hurt', 'pickup', 'uiClick']))
    })

  test('two samples sharing a fingerprint would make every name below a guess',
    async ({ page }) => {
      // Vanilla ships step/snowN and dig/snowN (and wool as cloth) as bit-identical PCM, so they collide.
      // The free set (CI, deploy) reuses one file for snow step and dig on purpose and has no cloth
      // family at all (build-sounds.mjs: vanilla only), so the expected list follows the built groups.
      // Any collision outside these known pairs still fails, whatever the set.
      const groups = await page.evaluate(() => Object.keys(window.game.sounds.manifest.groups ?? {}))
      expect(await audio.collisions()).toEqual(
        ['snow', 'cloth'].filter(f => groups.includes(f)).flatMap((f) => stepDigPairs(f)))
    })

  test('taking damage is silent', async ({ page }) => {
    await damage(page, 2)
    const rec = await audio.drain()

    expect(rec, 'nothing started when the player was hurt').toHaveLength(1)
    expect(rec[0].name).toMatch(/^damage\/hit[123]$/)
    expect(rec[0].gain).toBeCloseTo(HURT_GAIN, 5)
    expect(await lastPlayed(page)).toMatchObject({ event: 'hurt', set: 'hurt' })
  })

  test('three hurt samples in a row sound like a three-note loop',
    async ({ page }) => {
      // Minecraft's getVoicePitch: (rand - rand) * 0.2 + 1.0, applied per play.
      // Without it the same sample is the same sound every time, which is what
      // makes repeated damage read as a metronome.
      const rates = []
      for (let i = 0; i < 6; i++) {
        await damage(page, 1)
        rates.push((await audio.drain())[0].rate)
      }

      expect(new Set(rates).size, `every hurt played at rate ${rates[0]}`)
        .toBeGreaterThan(1)
      for (const r of rates) {
        expect(r).toBeGreaterThan(0.8)
        expect(r).toBeLessThan(1.2)
      }
    })

  test('the killing blow plays a second hurt on top of the death sound',
    async ({ page }) => {
      // Vanilla LivingEntity.hurt: the lethal hit gets only the death sound.
      await damage(page, 20)
      const rec = await audio.drain()

      expect(rec, 'dying played both hurt and death').toHaveLength(1)
      expect(await lastPlayed(page)).toMatchObject({ event: 'death' })
      expect(await page.evaluate(() => window.game.survival.dead)).toBe(true)
    })

  test('dying is indistinguishable from being hurt', async ({ page }) => {
    await damage(page, 1)
    const hurt = await lastPlayed(page)
    await damage(page, 20)
    const death = await lastPlayed(page)

    expect(hurt.event).toBe('hurt')
    expect(death.event).toBe('death')
    // Same samples as hurt, as in vanilla.
    expect(death.set).toBe(hurt.set)
    expect(isHurtSample(death.name)).toBe(true)
  })

  test('falling into the void is a silent death', async ({ page }) => {
    // Void death runs onVoidFall(), not damage().
    await teleport(page, 0.5, VOID_Y + 4, 0.5)
    await audio.clear()
    await waitForDeath(page)
    const rec = await audio.drain()

    expect(rec.filter(r => isHurtSample(r.name)),
      'the void killed the player without a sound').toHaveLength(1)
    expect(await lastPlayed(page)).toMatchObject({ event: 'death' })
  })

  test('a damaging fall only thuds against the block, never against you',
    async ({ page }) => {
      // floor(30 - 3) = 27 half hearts: lethal, and over the 4 that picks the big thump.
      await teleport(page, DROP_X, SURFACE_Y + 30, DROP_Z)
      await audio.clear()
      await waitForDeath(page)
      await waitTicks(page, 2)

      const rec = await audio.drain()
      const names = rec.map(r => r.name)

      expect(names, 'the fall itself made no sound').toContain('damage/fallbig')
      expect(rec.find(r => r.name === 'damage/fallbig').gain).toBeCloseTo(FALL_GAIN, 5)
      // The landing thud is the block hit, whether or not the fall hurt.
      expect(names.some(n => n.startsWith('step/')),
        'the block was not thudded').toBe(true)
      expect(names.filter(isHurtSample)).toHaveLength(1)
    })

  test('a survivable fall uses the big thump meant for a lethal one',
    async ({ page, terrain }) => {
      // Fall damage rounds up (1.21 calculateFallDamage): 7.4 blocks bills 5 (big); 7 bills 4 (small). The boundary is the test.
      const [dx, dz] = [Math.floor(DROP_X), Math.floor(DROP_Z)]
      await terrain.keep([dx - 1, SURFACE_Y - 1, dz - 1], [dx + 1, SURFACE_Y + 9, dz + 1])
      await page.evaluate(([x0, z0, y, stone]) => {
        for (let x = x0 - 1; x <= x0 + 1; x++) {
          for (let z = z0 - 1; z <= z0 + 1; z++) {
            window.noa.setBlock(stone, x, y - 1, z)
            for (let yy = y; yy <= y + 9; yy++) window.noa.setBlock(0, x, yy, z)
          }
        }
      }, [dx, dz, SURFACE_Y, ID.stone])
      await teleport(page, DROP_X, SURFACE_Y + 7, DROP_Z)
      await audio.clear()
      await settleOnGround(page)
      await waitTicks(page, 2)

      const rec = await audio.drain()
      const names = rec.map(r => r.name)
      const taken = await page.evaluate(() => 20 - window.game.survival.health)

      expect(taken, `a 7-block fall billed ${taken} half hearts`).toBe(4)
      expect(names).toContain('damage/fallsmall')
      expect(names, 'a 4-damage fall took the big thump').not.toContain('damage/fallbig')
      expect(names.filter(isHurtSample)).toHaveLength(1)
    })

  test('punching bedrock is silent', async ({ page, terrain }) => {
    // Vanilla keeps ticking the hit sound on unbreakable blocks.
    await useGamemode(page, 'survival')
    const floor = await standOnBedrock(page, terrain)
    await aim(page, { pitch: DOWN })

    // The bottom layer differs per world; see worldFloor in the helper.
    expect(await page.evaluate(f => window.noa.getBlock(0, f, 0), floor)).toBe(ID.bedrock)

    await audio.clear()
    await page.mouse.down({ button: 'left' })
    // Hit sound every 4 ticks, so about 5 a second.
    await page.waitForTimeout(1000)
    await page.mouse.up({ button: 'left' })
    await waitTicks(page, 2)

    const hits = (await audio.drain()).filter(r => Math.abs(r.rate - HIT_RATE) < 1e-6)

    expect(hits.length, 'punching bedrock started no sound at all')
      .toBeGreaterThanOrEqual(3)
    // Bedrock is SoundType.STONE; the mining tick is the step sample pitched down.
    expect(hits.every(h => h.name.startsWith('step/stone'))).toBe(true)
    expect(hits[0].gain).toBeCloseTo(HIT_GAIN, 5)
    expect(await page.evaluate(f => window.noa.getBlock(0, f, 0), floor)).toBe(ID.bedrock)
  })

  test('every block in the world sounds like stone', async ({ page }) => {
    // Asserts the table covers the whole palette by construction.
    expect(await page.evaluate(() => window.game.sounds.unmapped())).toEqual([])
  })

  test('leaves are classified as stone, like every other surprise',
    async ({ page }) => {
      // Vanilla surprises: leaves are GRASS, dirt and clay are GRAVEL, ices are GLASS (steps on stone samples).
      const group = (key) => page.evaluate(k => window.game.sounds.ruleForKey(k)?.group, key)

      expect(await group('oak_leaves')).toBe('grass')
      expect(await group('dark_oak_leaves')).toBe('grass')
      expect(await group('clay')).toBe('gravel')
      expect(await group('dirt')).toBe('gravel')
      expect(await group('packed_ice')).toBe('glass')
      expect(await group('deepslate_diamond_ore')).toBe('deepslate')
      expect(await group('moss_block')).toBe('moss')
      expect(await group('white_wool')).toBe('cloth')
      // Generated families: blocks.js makes ten stair rows from one cube.
      expect(await group('cherry_stairs_north_top')).toBe('cherry_wood')
      expect(await group('deepslate_brick_slab')).toBe('deepslate')
    })

  test('landing on leaves thuds like landing on rock', async ({ page }) => {
    // Real fall onto leaves on the shared drop column; two blocks beats LAND_MIN_SPEED.
    const leaves = await page.evaluate(() => window.game.itemId('oak_leaves'))
    const ground = [Math.floor(DROP_X), SURFACE_Y - 1, Math.floor(DROP_Z)]
    const was = await getBlock(page, ...ground)
    await setBlock(page, leaves, ...ground)

    try {
      // Cleared before the teleport, not after: teleport waits two ticks, and a slow runner's
      // catch-up ticks could finish the two block fall inside them, so clearing then lost the landing.
      await audio.clear()
      await teleport(page, DROP_X, SURFACE_Y + 2, DROP_Z)
      await settleOnGround(page)
      await waitTicks(page, 2)

      const rec = await audio.drain()
      const names = rec.map(r => r.name)

      expect(names.some(n => n.startsWith('step/grass')),
        `landing on leaves played ${names.join(', ') || 'nothing'}`).toBe(true)
      expect(names.some(n => n.startsWith('step/stone'))).toBe(false)
      // playBlockFallSound: GRASS 1.0 x 0.5.
      expect(rec.find(r => r.name.startsWith('step/grass')).gain)
        .toBeCloseTo(0.5, 5)
    } finally {
      await setBlock(page, was, ...ground)
    }
  })

  test('an iron block breaks at the same pitch as a stone one', async ({ page }) => {
    // METAL reuses stone samples; only its 1.5 pitch makes it ring.
    const [iron, stone] = await page.evaluate(() =>
      [window.game.itemId('iron_block'), window.game.itemId('stone')])

    await page.evaluate(id => window.game.sounds.play('break', id, [0, 0, 0]), iron)
    await page.evaluate(id => window.game.sounds.play('break', id, [0, 0, 0]), stone)
    const [metal, rock] = await audio.drain()

    expect(metal.name).toMatch(/^dig\/stone[0-9]$/)
    expect(rock.name).toMatch(/^dig\/stone[0-9]$/)
    expect(metal.rate).toBeCloseTo(0.8 * 1.5, 5)
    expect(rock.rate).toBeCloseTo(0.8, 5)
  })

  test('clicking a GUI button gives no feedback', async ({ page }) => {
    // menu.js builds buttons at runtime, so sounds.js delegates off the document.
    await damage(page, 20)
    await expect(page.locator('#respawn-btn')).toBeVisible()

    await audio.clear()
    await page.locator('#respawn-btn').click()
    const rec = await audio.drain()

    const click = rec.find(r => r.name === 'random/click_stereo')
    expect(click, 'the respawn button was silent').toBeTruthy()
    expect(click.gain).toBeCloseTo(UI_GAIN, 5)
  })

  test('the pause menu buttons give no feedback', async ({ page }) => {
    // The listener keys on .mc-button, which menu.js must keep adding.
    await page.evaluate(() => window.game.menu.open())
    const button = page.getByRole('button', { name: 'Options...' })
    await expect(button).toBeVisible()

    await audio.clear()
    await button.click()
    const click = (await audio.drain()).find(r => r.name === 'random/click_stereo')

    expect(click, 'a pause-menu button was silent').toBeTruthy()
    expect(click.gain).toBeCloseTo(UI_GAIN, 5)

    await page.evaluate(() => window.game.menu.close())
  })

  test('the click waits for the button to come back up', async ({ page }) => {
    // Vanilla plays the click on press (AbstractWidget.mouseClicked), not on mouseup.
    await page.evaluate(() => window.game.menu.open())
    const box = await page.getByRole('button', { name: 'Options...' }).boundingBox()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)

    await audio.clear()
    await page.mouse.down()
    const onPress = (await audio.drain()).map(r => r.name)
    await page.mouse.up()

    expect(onPress, 'nothing played until the button came back up')
      .toContain('random/click_stereo')

    await page.evaluate(() => window.game.menu.close())
  })
})

// Separate describe: Playwright runs the first afterAll before this, the only place teardown of the shared prototype patch can be checked.
test.describe('after the sound harness is done with it', () => {
  test('the patched audio prototype outlives this file', async ({ page }) => {
    expect(await page.evaluate(() => ({
      handle: !!window.__audio,
      start: AudioBufferSourceNode.prototype.start.toString().includes('[native code]'),
      connect: AudioBufferSourceNode.prototype.connect.toString().includes('[native code]'),
    }))).toEqual({ handle: false, start: true, connect: true })
  })
})
