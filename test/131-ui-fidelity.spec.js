import { test, expect } from './fixtures.js'
import { waitTicks, chatCommand, OP_PASSPHRASE } from './helpers/world.js'
import { shot } from './helpers/shots.js'

/*
 * The Sounds, Menus and HUD rows of docs/fidelity/CHECKLIST.md, each pinned
 * to a vanilla 1.21 number: sounds.json and the callers' playSound
 * arguments for the mix, PauseScreen / OptionsScreen / DeathScreen geometry
 * in GUI pixels, Gui.java timers for the HUD. Numbers are written out here
 * rather than imported so a retune fails this file.
 */

const resetOptions = (page) => page.evaluate(async () => {
  const { settings } = await window.__src('settings.js')
  settings.reset()
})

test.describe('sound mix against vanilla', () => {
  test('block events use the vanilla volume formulas', async ({ page }) => {
    const m = await page.evaluate(() => {
      const s = window.game.sounds
      return ['step', 'hit', 'land', 'break', 'place'].map(e => [e, s.mixFor(e, 'stone'), s.mixFor(e, 'packed_mud')])
    })
    const byEvent = Object.fromEntries(m.map(([e, stone, mud]) => [e, { stone, mud }]))
    // step v * 0.15, hit (v+1)/8, land v * 0.5, break/place (v+1)/2
    expect(byEvent.step.stone.volume).toBeCloseTo(0.15, 6)
    expect(byEvent.step.mud.volume).toBeCloseTo(0.3 * 0.15, 6)
    expect(byEvent.hit.stone.volume).toBeCloseTo(0.25, 6)
    expect(byEvent.hit.mud.volume).toBeCloseTo(1.3 / 8, 6)
    expect(byEvent.land.stone.volume).toBeCloseTo(0.5, 6)
    expect(byEvent.break.stone.volume).toBeCloseTo(1.0, 6)
    expect(byEvent.place.mud.volume).toBeCloseTo(0.65, 6)
    expect(byEvent.break.stone.pitch).toBeCloseTo(0.8, 6)
    expect(byEvent.hit.stone.pitch).toBeCloseTo(0.5, 6)
    expect(byEvent.land.stone.pitch).toBeCloseTo(0.75, 6)
    expect(byEvent.step.mud.pitch).toBeCloseTo(0.95, 6)
    // No randomisation on block events, as Entity.playStepSound.
    for (const e of Object.values(byEvent)) expect(e.stone.vary).toBe(0)
    // GRASS is (1.0, 1.0), not the old 0.6.
    expect(await page.evaluate(() => window.game.sounds.mixFor('step', 'grass').volume)).toBeCloseTo(0.15, 6)
  })

  test('vanilla event names resolve, with the callers\' volume and pitch', async ({ page }) => {
    const rows = await page.evaluate(() => {
      const s = window.game.sounds
      return Object.fromEntries([
        'ui.button.click', 'entity.generic.eat', 'entity.player.burp', 'ambient.cave',
        'block.wooden_door.open', 'block.wooden_door.close', 'block.chest.open',
        'block.wooden_button.click_on', 'block.wooden_button.click_off', 'block.lever.click',
        'block.wooden_pressure_plate.click_on', 'block.wooden_trapdoor.open', 'block.fence_gate.close',
        'entity.player.hurt', 'entity.generic.splash',
      ].map(n => [n, s.mixFor(n)]))
    })
    expect(rows['ui.button.click']).toMatchObject({ volume: 0.25, pitch: 1 })
    expect(rows['entity.generic.eat']).toMatchObject({ cat: 'players', vary: 0.2 })
    expect(rows['entity.player.burp']).toMatchObject({ volume: 0.5, cat: 'players' })
    expect(rows['ambient.cave']).toMatchObject({ volume: 1, pitch: 1, cat: 'ambient' })
    expect(rows['block.wooden_door.open']).toMatchObject({ volume: 0.9, cat: 'blocks' })
    expect(rows['block.wooden_door.open'].pitch).toBeCloseTo(0.95, 6)   // rand*0.1+0.9
    expect(rows['block.wooden_door.close'].volume).toBe(0.9)
    expect(rows['block.chest.open']).toMatchObject({ volume: 0.5 })
    expect(rows['block.wooden_button.click_on']).toMatchObject({ volume: 0.3, pitch: 0.6 })
    expect(rows['block.wooden_button.click_off']).toMatchObject({ volume: 0.3, pitch: 0.5 })
    expect(rows['block.lever.click']).toMatchObject({ volume: 0.3, pitch: 0.6 })
    expect(rows['block.wooden_pressure_plate.click_on']).toMatchObject({ volume: 0.3, pitch: 0.8 })
    expect(rows['block.wooden_trapdoor.open'].volume).toBe(0.9)
    expect(rows['block.fence_gate.close'].volume).toBe(0.9)
    expect(rows['entity.player.hurt']).toMatchObject({ cat: 'players', vary: 0.2 })
    expect(rows['entity.generic.splash'].cat).toBe('players')
  })

  test('eating chews every 4 ticks after the 7th, then once more and a burp', async ({ page }) => {
    const events = await page.evaluate(async () => {
      const { itemId } = await window.__src('items.js')
      const g = window.game
      const log = []
      const orig = g.sounds.play
      g.sounds.play = (e, ...rest) => { log.push(e); return orig(e, ...rest) }
      g.inventory.slots[g.inventory.selected] = { id: itemId('cooked_beef'), count: 2 }
      g.inventory.emitChange()
      g.survival.food = 10
      window.noa.inputs.state['alt-fire'] = true
      window.noa.inputs.down.emit('alt-fire')
      await new Promise(r => setTimeout(r, 2100))
      window.noa.inputs.state['alt-fire'] = false
      g.sounds.play = orig
      return log
    })
    // Use ticks 8, 12, 16, 20, 24, 28 of 32, then the completion chew.
    expect(events.filter(e => e === 'eat')).toHaveLength(7)
    expect(events.filter(e => e === 'burp')).toHaveLength(1)
    expect(events.at(-1)).toBe('burp')
  })

  test('the cave mood fills in the dark, drains in daylight, and resets when it plays', async ({ page }) => {
    const r = await page.evaluate(() => {
      const s = window.game.sounds
      const real = window.blockLight
      const out = {}
      window.blockLight = { getSkyLight: () => 0, getBlockLight: () => 0 }
      s.mood = 0
      for (let i = 0; i < 600; i++) s.moodTick()
      out.dark = s.mood                       // 600 / 6000
      s.mood = 0.99999
      s.moodTick()
      out.afterPlay = s.mood                  // crossed 1, played, reset
      window.blockLight = { getSkyLight: () => 15, getBlockLight: () => 0 }
      s.mood = 0.5
      s.moodTick()
      out.daylight = s.mood                   // -15/15 * 0.001
      window.blockLight = { getSkyLight: () => 0, getBlockLight: () => 14 }
      s.mood = 0.5
      s.moodTick()
      out.torch = s.mood                      // -(14-1)/6000
      window.blockLight = real
      s.mood = 0
      return out
    })
    expect(r.dark).toBeCloseTo(0.1, 6)
    expect(r.afterPlay).toBe(0)
    expect(r.daylight).toBeCloseTo(0.499, 6)
    expect(r.torch).toBeCloseTo(0.5 - 13 / 6000, 6)
  })

  test('the Music & Sounds sliders scale their category', async ({ page }) => {
    const v = await page.evaluate(async () => {
      const { settings } = await window.__src('settings.js')
      settings.setVolume('blocks', 0.4)
      settings.setVolume('weather', 0.5)
      return { vols: window.game.sounds.volumes, weather: window.game.sounds.categoryVolume('weather') }
    })
    expect(v.vols.blocks).toBeCloseTo(0.4, 6)
    expect(v.weather).toBeCloseTo(0.5, 6)
    await resetOptions(page)
  })
})

test.describe('menus against vanilla layout', () => {
  test.afterEach(async ({ page }) => {
    await page.evaluate(() => window.game.menu.close())
    await resetOptions(page)
  })

  test('the pause grid is PauseScreen\'s 204 / 98 / 20 with 8 and 4 gaps', async ({ page }) => {
    await page.evaluate(() => window.game.menu.open())
    const g = await page.evaluate(() => {
      const r = (el) => el.getBoundingClientRect()
      const rows = [...document.querySelectorAll('#pause-buttons > .button-row')]
      const back = r(rows[0].querySelector('.mc-button'))
      const [a, b] = [...rows[1].querySelectorAll('.mc-button')].map(r)
      const next = r(rows[2].querySelector('.mc-button'))
      return { back, a, b, next, labels: rows.map(x => x.textContent) }
    })
    const gui = g.back.height / 20
    expect(g.back.width / gui).toBeCloseTo(204, 0)
    expect(g.a.width / gui).toBeCloseTo(98, 0)
    expect((g.b.left - g.a.right) / gui).toBeCloseTo(8, 0)
    expect((g.next.top - g.a.bottom) / gui).toBeCloseTo(4, 0)
    expect(g.labels[0]).toBe('Back to Game')
    expect(g.labels.at(-1)).toBe('Save and Quit to Title')
    // Options... in vanilla's slot: the left half of the third pair.
    expect(g.labels[3].startsWith('Options...')).toBe(true)
    await shot(page, 'ui-pause')
  })

  test('Options holds the 1.21 list and its live settings reach the world', async ({ page }) => {
    await page.evaluate(() => window.game.menu.open())
    await page.getByRole('button', { name: 'Options...' }).click()
    const labels = await page.locator('#options .mc-button, #options .mc-slider').allTextContents()
    for (const want of ['FOV: Normal', 'Music & Sounds...', 'Video Settings...', 'Controls...',
      'Skin Customization...', 'Language...', 'Chat Settings...', 'Resource Packs...',
      'Accessibility Settings...', 'Telemetry Data...', 'Credits & Attribution...', 'Done']) {
      expect(labels).toContain(want)
    }
    const widths = await page.evaluate(() => {
      const done = document.querySelector('#options .opt-footer .mc-button').getBoundingClientRect()
      const fov = document.getElementById('opt-fov').getBoundingClientRect()
      return { done: done.width / (done.height / 20), fov: fov.width / (fov.height / 20) }
    })
    expect(widths.done).toBeCloseTo(200, 0)
    expect(widths.fov).toBeCloseTo(150, 0)
    await shot(page, 'ui-options')

    // FOV: the slider value is the camera's vertical FOV in degrees.
    await page.evaluate(() => document.getElementById('opt-fov').setValue(90))
    await waitTicks(page, 30)
    expect(await page.evaluate(() => window.noa.rendering.camera.fov * 180 / Math.PI)).toBeCloseTo(90, 0)

    // Video: render distance and GUI scale.
    await page.getByRole('button', { name: 'Video Settings...' }).click()
    await shot(page, 'ui-video')
    // 10 vanilla chunks = 160 blocks = 5 of this world's 32-block chunks.
    await page.evaluate(() => document.getElementById('opt-render-distance').setValue(10))
    expect(await page.evaluate(() => window.noa.world._chunkAddDistance[0])).toBe(5)
    await page.evaluate(() => document.getElementById('opt-gui-scale').setValue(3))
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--gui-zoom').trim()))
      .toBe('1.5')
    await page.evaluate(() => document.getElementById('opt-gui-scale').setValue(0))
    // Auto at 1280 x 720 is 3: 1280/3 >= 320 and 720/3 >= 240, 4 fails the height.
    expect(await page.evaluate(() => document.documentElement.dataset.guiScale)).toBe('3')
    await page.getByRole('button', { name: /^View Bobbing/ }).click()
    expect(await page.evaluate(async () => (await window.__src('settings.js')).settings.get('viewBobbing'))).toBe(false)

    // Escape steps back one screen, as vanilla's onClose returns to the parent.
    await page.keyboard.press('Escape')
    expect(await page.evaluate(() => window.game.menu.screen)).toBe('options')

    // Controls > Mouse Settings: sensitivity and invert.
    await page.getByRole('button', { name: 'Controls...' }).click()
    await page.getByRole('button', { name: 'Mouse Settings...' }).click()
    const before = await page.evaluate(async () => {
      const { settings } = await window.__src('settings.js')
      settings.set('sensitivity', 1)
      window.game.menu.close()
      return window.noa.camera.sensitivityMult
    })
    // ((1 * 0.6 + 0.2) / 0.5)^3 = 4.096 times the default
    const base = await page.evaluate(async () => {
      const { settings } = await window.__src('settings.js')
      settings.set('sensitivity', 0.5)
      return window.noa.camera.sensitivityMult
    })
    expect(before / base).toBeCloseTo(4.096, 3)
    await page.evaluate(async () => (await window.__src('settings.js')).settings.set('invertMouse', true))
    expect(await page.evaluate(() => window.noa.camera.inverseY)).toBe(true)
  })

  test('Key Binds rebinds noa inputs and greys the fixed ones', async ({ page }) => {
    await page.evaluate(() => window.game.menu.openOptions('controls'))
    await page.getByRole('button', { name: 'Key Binds...' }).click()
    await shot(page, 'ui-keybinds')
    const forward = page.locator('#options .mc-button[data-action="forward"]')
    await expect(forward).toHaveText('W')
    await forward.click()
    await page.keyboard.press('KeyI')
    await expect(forward).toHaveText('I')
    expect(await page.evaluate(() => window.noa.inputs.getBindings().forward)).toEqual(['KeyI'])
    // Drop Selected Item is listened for directly, so it is shown, not rebindable.
    const fixed = page.locator('#options .keybind-row', { hasText: 'Drop Selected Item' }).locator('.mc-button').first()
    await expect(fixed).toBeDisabled()
    await page.getByRole('button', { name: 'Reset Keys' }).click()
    expect(await page.evaluate(() => window.noa.inputs.getBindings().forward)).toEqual(['KeyW', 'ArrowUp'])
  })

  test('the Music & Sounds screen lists every SoundSource', async ({ page }) => {
    await page.evaluate(() => window.game.menu.openOptions('sounds'))
    const labels = await page.locator('#options .mc-slider').allTextContents()
    expect(labels).toEqual(['Master Volume: 100%', 'Music: 100%', 'Jukebox/Note Blocks: 100%',
      'Weather: 100%', 'Blocks: 100%', 'Hostile Creatures: 100%', 'Friendly Creatures: 100%',
      'Players: 100%', 'Ambient/Environment: 100%', 'Voice/Speech: 100%'])
    await shot(page, 'ui-sounds')
  })
})

test.describe('HUD against Gui.java', () => {
  test('/title shows a title, subtitle and action bar on vanilla timings', async ({ page }) => {
    await chatCommand(page, `/op ${OP_PASSPHRASE}`)
    const out = await chatCommand(page, '/title @s subtitle {"text":"Resume","color":"gold"}')
    expect(out.some(l => l.text.startsWith('Showing new subtitle for '))).toBe(true)
    await chatCommand(page, '/title @s title Welcome')
    await waitTicks(page, 15)
    const t = await page.evaluate(() => ({
      title: window.game.titles.title, subtitle: window.game.titles.subtitle,
      opacity: +getComputedStyle(document.getElementById('title-overlay')).opacity,
      color: getComputedStyle(document.getElementById('subtitle-text')).color,
    }))
    expect(t.title).toBe('Welcome')
    expect(t.subtitle).toBe('Resume')
    expect(t.color).toBe('rgb(255, 170, 0)')
    expect(t.opacity).toBeGreaterThan(0.5)
    await shot(page, 'ui-title')

    const a = await page.evaluate(() => {
      const f = window.game.titles.titleAlpha
      const s = { fadeIn: 10, stay: 70, fadeOut: 20 }
      return [f(0, s), f(5, s), f(10, s), f(80, s), f(90, s), f(100, s)]
    })
    expect(a).toEqual([0, 0.5, 1, 1, 0.5, 0])

    await chatCommand(page, '/title @s actionbar Press E')
    expect(await page.evaluate(() => window.game.titles.actionBar)).toBe('Press E')
    const times = await chatCommand(page, '/title @s times 1s 2s 10')
    expect(times[0].kind).not.toBe('error')
    expect(await page.evaluate(() => window.game.titles.times)).toEqual({ fadeIn: 20, stay: 40, fadeOut: 10 })
    await chatCommand(page, '/title @s reset')
    expect(await page.evaluate(() => window.game.titles.times)).toEqual({ fadeIn: 10, stay: 70, fadeOut: 20 })
    await chatCommand(page, '/deop')
  })

  test('the held item name holds 1.5 s then fades over 0.5 s, and only on an item change', async ({ page }) => {
    const opacityAt = async (ms) => {
      await page.waitForTimeout(ms)
      return page.evaluate(() => +document.getElementById('held-name').style.opacity)
    }
    await page.evaluate(() => {
      const inv = window.game.inventory
      inv.slots[0] = { id: 4, count: 5 }
      inv.slots[1] = { id: 4, count: 7 }
      inv.slots[2] = { id: 5, count: 1 }
      inv.selected = 0
      inv.emitChange()
      inv.selected = 2
      inv.emitChange()
    })
    expect(await opacityAt(1000)).toBe(1)
    const fading = await opacityAt(800)
    expect(fading).toBeGreaterThan(0)
    expect(fading).toBeLessThan(1)
    expect(await opacityAt(500)).toBe(0)
    // Same item in another slot: vanilla does not re-show it.
    await page.evaluate(() => {
      const inv = window.game.inventory
      inv.selected = 0; inv.emitChange()
    })
    await waitTicks(page, 2)
    await page.evaluate(() => { const inv = window.game.inventory; inv.selected = 1; inv.emitChange() })
    await page.waitForTimeout(2200)
    expect(await opacityAt(0)).toBe(0)
  })

  test('poison, wither, regeneration and hunger change the bars', async ({ page }) => {
    const give = (k) => page.evaluate((key) => window.game.effects.give(window.noa.playerEntity, key, 10, 0), k)
    const clear = () => page.evaluate(() => window.game.effects.clearAll())
    const heartFilter = () => page.evaluate(() => document.querySelector('#hearts .fill').style.filter)

    await page.evaluate(() => window.game.survival.damage(4))
    await give('poison')
    await waitTicks(page, 2)
    expect(await heartFilter()).toContain('hue-rotate')
    await shot(page, 'ui-hearts-poison')
    await clear()
    await give('wither')
    await waitTicks(page, 2)
    expect(await heartFilter()).toContain('grayscale')
    await clear()

    await give('regeneration')
    const lifted = await page.evaluate(async () => {
      let seen = 0
      for (let i = 0; i < 30; i++) {
        await new Promise(r => requestAnimationFrame(r))
        const tops = [...document.querySelectorAll('#hearts .icon-slot')].map(e => parseFloat(e.style.top))
        if (tops.some(t => t === -4)) seen++
      }
      return seen
    })
    expect(lifted, 'no heart bobbed 2 GUI px under regeneration').toBeGreaterThan(0)
    await clear()

    await give('hunger')
    await waitTicks(page, 2)
    expect(await page.evaluate(() => document.querySelector('#hunger .fill').style.filter)).toContain('hue-rotate')
    await clear()
  })

  test('the crosshair is 15 GUI pixels and inverts what is behind it', async ({ page }) => {
    const c = await page.evaluate(() => {
      const el = document.getElementById('crosshair')
      return { w: el.getBoundingClientRect().width, blend: getComputedStyle(el).mixBlendMode }
    })
    expect(c.w).toBeCloseTo(15 * 2, 0)
    expect(c.blend).toBe('difference')
  })

  test('the death screen is DeathScreen\'s layout', async ({ page }) => {
    await page.evaluate(() => window.game.survival.damage(1000))
    await page.waitForFunction(() => window.game.survival.dead)
    const d = await page.evaluate(() => {
      const r = (id) => document.getElementById(id).getBoundingClientRect()
      return {
        respawn: r('respawn-btn'), title: r('death-title-btn'),
        score: document.getElementById('death-score').textContent,
        titleDisabled: document.getElementById('death-title-btn').disabled,
        h: innerHeight,
      }
    })
    const gui = d.respawn.height / 20
    expect(d.respawn.width / gui).toBeCloseTo(200, 0)
    expect(d.respawn.top / gui).toBeCloseTo(d.h / gui / 4 + 72, 0)
    expect((d.title.top - d.respawn.top) / gui).toBeCloseTo(24, 0)
    expect(d.score).toMatch(/^Score: \d+$/)
    expect(d.titleDisabled).toBe(true)
    await shot(page, 'ui-death')
    await page.locator('#respawn-btn').click()
  })
})
