import { test, expect, devices } from '@playwright/test'
import { BOOT_URL, waitForWorld, waitTicks, waitFrames, usePad, armApexSampler, readApex, useGamemode, PAD_X0, PAD_Y, PAD_Z } from './helpers/world.js'

// Touch controls on emulated phones (Pixel 7 Chromium, iPhone 15 WebKit, landscape), in their own context since install needs pointer: coarse.
// Chromium gets real CDP touches; WebKit has no CDP, so TouchEvent-shaped events are dispatched on the touch layer.

const DEVICE = {
  chromium: devices['Pixel 7 landscape'],
  webkit: devices['iPhone 15 landscape'],
}

let page, cdp, ctx
const active = new Map() // id -> {x, y}

async function send(type, changed) {
  for (const p of changed) {
    if (type === 'touchend' || type === 'touchcancel') active.delete(p.id)
    else active.set(p.id, { x: p.x, y: p.y })
  }
  if (cdp) {
    const map = { touchstart: 'touchStart', touchmove: 'touchMove', touchend: 'touchEnd', touchcancel: 'touchCancel' }
    await cdp.send('Input.dispatchTouchEvent', {
      type: map[type],
      touchPoints: [...active].map(([id, p]) => ({ x: p.x, y: p.y, id })),
    })
    return
  }
  await page.evaluate(([t, pts]) => {
    const ev = new Event(t, { bubbles: true, cancelable: true })
    const list = pts.map(p => ({ identifier: p.id, clientX: p.x, clientY: p.y }))
    Object.defineProperty(ev, 'changedTouches', { value: list })
    document.getElementById('touch-ui').dispatchEvent(ev)
  }, [type, changed])
}
const down = (id, x, y) => send('touchstart', [{ id, x, y }])
const move = (id, x, y) => send('touchmove', [{ id, x, y }])
const up = (id, x, y) => send('touchend', [{ id, x, y }])
async function drag(id, x0, y0, x1, y1, steps = 8) {
  for (let i = 1; i <= steps; i++) await move(id, x0 + (x1 - x0) * i / steps, y0 + (y1 - y0) * i / steps)
}
async function tapAt(x, y) { await down(9, x, y); await page.waitForTimeout(60); await up(9, x, y) }

/**
 * A release and the next press, the press queued while the release's handler still runs. Chromium:
 * both CDP touches sent at once. WebKit has no input protocol, so both events are built before the
 * first is dispatched, which stamps the press before a long release handler, as a device would.
 */
async function upThenDown(id, x, y) {
  if (cdp) { await Promise.all([up(id, x, y), down(id, x, y)]); return }
  await page.evaluate(([i, px, py]) => {
    const touch = (t) => {
      const ev = new Event(t, { bubbles: true, cancelable: true })
      Object.defineProperty(ev, 'changedTouches', { value: [{ identifier: i, clientX: px, clientY: py }] })
      return ev
    }
    const layer = document.querySelector('#touch-ui')
    const evs = [touch('touchend'), touch('touchstart')]
    for (const ev of evs) layer.dispatchEvent(ev)
  }, [id, x, y])
  active.set(id, { x, y })
}

/**
 * Touches sent at planned times, each without waiting for the page to handle the one before, as a
 * finger does. Chromium stamps a CDP touch when it arrives, so a slow frame delays only its handler.
 * steps: [[fn, ms after the first], ...]
 */
async function timeline(steps) {
  await Promise.all(steps.map(async ([fn, at]) => {
    await new Promise((r) => setTimeout(r, at))
    await fn()
  }))
}

const centre = (sel) => page.evaluate((s) => {
  const r = document.querySelector(s).getBoundingClientRect()
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
}, sel)

/** Where a world point is on screen, through the same camera math src/touch aims with. */
const project = (p) => page.evaluate((P) => {
  const cam = window.noa.camera
  const eye = [...cam.getTargetPosition()]
  const d = [P[0] - eye[0], P[1] - eye[1], P[2] - eye[2]]
  const h = cam.heading, pt = cam.pitch
  const f = [Math.sin(h) * Math.cos(pt), -Math.sin(pt), Math.cos(h) * Math.cos(pt)]
  const r = [Math.cos(h), 0, -Math.sin(h)]
  const u = [Math.sin(h) * Math.sin(pt), Math.cos(pt), Math.cos(h) * Math.sin(pt)]
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
  const z = dot(d, f)
  const R = window.noa.container.canvas.getBoundingClientRect()
  const t = Math.tan(window.noa.rendering.camera.fov / 2)
  const nx = dot(d, r) / z / (t * R.width / R.height), ny = dot(d, u) / z / t
  return { x: R.left + (nx + 1) / 2 * R.width, y: R.top + (1 - ny) / 2 * R.height }
}, p)

const pos = () => page.evaluate(() => [...window.noa.ents.getPositionData(window.noa.playerEntity).position])
const block = (x, y, z) => page.evaluate(([a, b, c]) => window.noa.getBlock(a, b, c), [x, y, z])
async function look(heading, pitch) {
  await page.evaluate(([h, p]) => {
    window.noa.inputs.pointerState.dx = window.noa.inputs.pointerState.dy = 0
    window.noa.camera.heading = h
    window.noa.camera.pitch = p
  }, [heading, pitch])
  await waitFrames(page, 2)
  await waitTicks(page, 2)
}
async function stand(x, y, z) {
  await page.evaluate(([a, b, c]) => {
    window.noa.ents.setPosition(window.noa.playerEntity, [a, b, c])
    const body = window.noa.ents.getPhysics(window.noa.playerEntity).body
    body.velocity[0] = body.velocity[1] = body.velocity[2] = 0
  }, [x, y, z])
  await waitTicks(page, 3)
  await page.waitForFunction(() => window.noa.ents.getPhysics(window.noa.playerEntity).body.atRestY() < 0,
    null, { timeout: 10_000 })
}

test.describe.configure({ mode: 'serial' })
test.setTimeout(120_000)

test.describe('touch controls', () => {
  let restorePad = null

  test.beforeAll(async ({ browser, browserName }) => {
    test.setTimeout(150_000)
    const dev = DEVICE[browserName]
    test.skip(!dev, 'touch emulation is chromium and webkit only')
    ctx = await browser.newContext({ ...dev, deviceScaleFactor: 1 })
    page = await ctx.newPage()
    if (browserName === 'chromium') cdp = await ctx.newCDPSession(page)
    await page.routeWebSocket(/^wss?:\/\/localhost:\d+\//, () => {})
    await page.goto(BOOT_URL, { waitUntil: 'domcontentloaded' })
    await waitForWorld(page)
    await page.waitForFunction(() => !!window.game.touch, null, { timeout: 15_000 })
    restorePad = await usePad(page, { length: 20 })
    // The hub boots in adventure; breaking and placing need survival.
    await useGamemode(page, 'survival')
  })

  test.afterAll(async () => {
    if (restorePad) await restorePad().catch(() => {})
    await ctx?.close()
  })

  test.afterEach(async () => {
    for (const [id, p] of [...active]) await up(id, p.x, p.y)
  })

  test('installs on a touch device: layer up, no pointer lock, no crosshair', async () => {
    expect(await page.evaluate(() => document.documentElement.classList.contains('touch'))).toBe(true)
    await expect(page.locator('#touch-ui')).toBeVisible()
    await expect(page.locator('#crosshair')).toBeHidden()
    // Pointer lock is a no-op on phones (mobileUi.js): asking changes nothing.
    await page.evaluate(() => window.noa.container.setPointerLock(true))
    expect(await page.evaluate(() => !!document.pointerLockElement)).toBe(false)
    expect(await page.evaluate(() => getComputedStyle(document.getElementById('touch-ui')).touchAction)).toBe('none')
  })

  test('d-pad forward walks at walking speed', async () => {
    await stand(PAD_X0 + 1.5, PAD_Y, PAD_Z + 0.5)
    // Heading pi/2 faces +x, along the pad.
    await look(Math.PI / 2, 0)
    const up_ = await centre('.tc-dpad .tc-btn:nth-child(2)')
    await down(1, up_.x, up_.y)
    await page.waitForTimeout(600) // reach speed
    const a = await pos()
    const ticks = await page.evaluate(() => new Promise((res) => {
      let n = 0
      const fn = () => { if (++n >= 30) { window.noa.off('tick', fn); res(n) } }
      window.noa.on('tick', fn)
    }))
    const b = await pos()
    await up(1, up_.x, up_.y)
    const speed = (b[0] - a[0]) / (ticks / 30)
    expect(speed).toBeGreaterThan(4.317 * 0.9)
    expect(speed).toBeLessThan(4.317 * 1.1)
    expect(Math.abs(b[2] - a[2])).toBeLessThan(0.2)
    expect(await page.evaluate(() => window.game.touch.held)).toEqual([])
  })

  test('dragging on the right half turns the camera by the drag', async () => {
    await look(0, 0)
    const vp = page.viewportSize()
    const x0 = vp.width * 0.6, y0 = vp.height * 0.4
    await down(2, x0, y0)
    await drag(2, x0, y0, x0 + 120, y0 + 40)
    await up(2, x0 + 120, y0 + 40)
    await waitFrames(page, 2)
    const { heading, pitch } = await page.evaluate(() => ({ heading: window.noa.camera.heading, pitch: window.noa.camera.pitch }))
    const want = 0.25 * Math.PI / 180
    expect(heading).toBeCloseTo(120 * want, 2)
    expect(pitch).toBeCloseTo(40 * want, 2)
  })

  test('the jump button jumps', async () => {
    await stand(PAD_X0 + 3.5, PAD_Y, PAD_Z + 0.5)
    const j = await centre('.tc-right .tc-btn')
    await armApexSampler(page)
    await down(3, j.x, j.y)
    await page.waitForTimeout(80)
    await up(3, j.x, j.y)
    const apex = await readApex(page)
    // Vanilla's 1.2522, as test/02-physics measures it from the keyboard.
    expect(apex).toBeGreaterThan(1.2522 * 0.97)
    expect(apex).toBeLessThan(1.2522 * 1.03)
  })

  test('holding on a block breaks it, with crack progress', async () => {
    await stand(PAD_X0 + 1.5, PAD_Y, PAD_Z + 0.5)
    await look(Math.PI / 2, 0.3)
    const bx = PAD_X0 + 3, by = PAD_Y, bz = PAD_Z
    await page.evaluate(([x, y, z]) => window.noa.setBlock(window.game.ids.dirt, x, y, z), [bx, by, bz])
    await waitTicks(page, 2)
    // Off the screen centre on purpose: touch aim acts where the finger is.
    const s = await project([bx + 0.5, by + 0.5, bz + 0.5])
    const vp = page.viewportSize()
    expect(Math.abs(s.x - vp.width / 2) + Math.abs(s.y - vp.height / 2)).toBeGreaterThan(20)
    await page.evaluate(() => {
      window.__maxFrac = 0
      window.game.interaction.onBreakProgress(({ frac }) => { window.__maxFrac = Math.max(window.__maxFrac, frac) })
    })
    await down(4, s.x, s.y)
    await expect.poll(() => block(bx, by, bz), { timeout: 5000 }).toBe(0)
    await up(4, s.x, s.y)
    const frac = await page.evaluate(() => window.__maxFrac)
    expect(frac).toBeGreaterThan(0.5)
    expect(await page.evaluate(() => window.game.touch.aiming)).toBe(false)
  })

  test('tapping a block face places the held block there', async () => {
    await stand(PAD_X0 + 1.5, PAD_Y, PAD_Z + 0.5)
    await look(Math.PI / 2, 0.5)
    const bx = PAD_X0 + 4, by = PAD_Y - 1, bz = PAD_Z
    await page.evaluate((id) => { window.game.inventory.add(id, 8) }, await page.evaluate(() => window.game.ids.cobblestone))
    // Hotbar taps are mobileUi's (test/151); select the slot directly.
    const slot = await page.evaluate((id) => window.game.inventory.slots.findIndex(s => s && s.id === id),
      await page.evaluate(() => window.game.ids.cobblestone))
    expect(slot).toBeGreaterThanOrEqual(0)
    expect(slot).toBeLessThan(9)
    await page.evaluate((i) => window.game.inventory.select(i), slot)
    // The top face of the pad block 4 ahead.
    const s = await project([bx + 0.5, by + 1, bz + 0.5])
    expect(await block(bx, by + 1, bz)).toBe(0)
    await tapAt(s.x, s.y)
    await expect.poll(() => block(bx, by + 1, bz), { timeout: 3000 })
      .toBe(await page.evaluate(() => window.game.ids.cobblestone))
    await page.evaluate(([x, y, z]) => window.noa.setBlock(0, x, y, z), [bx, by + 1, bz])
  })

  test('two fingers: walk and look at the same time', async () => {
    await stand(PAD_X0 + 1.5, PAD_Y, PAD_Z + 0.5)
    await look(Math.PI / 2, 0)
    const up_ = await centre('.tc-dpad .tc-btn:nth-child(2)')
    const vp = page.viewportSize()
    const a = await pos()
    await down(5, up_.x, up_.y)
    const x0 = vp.width * 0.65, y0 = vp.height * 0.5
    await down(6, x0, y0)
    await drag(6, x0, y0, x0 + 80, y0, 6)
    const j = await centre('.tc-right .tc-btn')
    await down(7, j.x, j.y)
    await waitTicks(page, 2)
    const jumped = await page.evaluate(() => window.noa.inputs.state.jump)
    await up(7, j.x, j.y)
    await page.waitForTimeout(700)
    await up(6, x0 + 80, y0)
    await up(5, up_.x, up_.y)
    const b = await pos()
    const heading = await page.evaluate(() => window.noa.camera.heading)
    expect(jumped).toBe(true)
    expect(heading - Math.PI / 2).toBeCloseTo(80 * 0.25 * Math.PI / 180, 2)
    expect(Math.hypot(b[0] - a[0], b[2] - a[2])).toBeGreaterThan(1)
    expect(await page.evaluate(() => window.game.touch.held)).toEqual([])
  })

  test('joystick layout: pushing the stick walks, the knob follows, release stops', async () => {
    await page.evaluate(() => window.game.touch.setOption('layout', 'joystick'))
    try {
      await expect(page.locator('.tc-stick')).toBeVisible()
      await expect(page.locator('.tc-dpad')).toBeHidden()
      await stand(PAD_X0 + 1.5, PAD_Y, PAD_Z + 0.5)
      await look(Math.PI / 2, 0)
      const c = await centre('.tc-stick')
      const a = await pos()
      await down(11, c.x, c.y)
      await drag(11, c.x, c.y, c.x, c.y - 40, 4)
      expect(await page.evaluate(() => window.game.touch.held)).toContain('forward')
      expect(await page.evaluate(() => document.querySelector('.tc-knob').style.transform)).toMatch(/translate/)
      await page.waitForTimeout(600)
      await up(11, c.x, c.y - 40)
      const b = await pos()
      expect(b[0] - a[0]).toBeGreaterThan(1)
      expect(await page.evaluate(() => window.game.touch.held)).toEqual([])
      expect(await page.evaluate(() => document.querySelector('.tc-knob').style.transform)).toBe('')
    } finally {
      await page.evaluate(() => window.game.touch.setOption('layout', 'dpad'))
    }
  })

  test('holding a hotbar slot drops what is in it', async () => {
    const id = await page.evaluate(() => window.game.ids.cobblestone)
    await page.evaluate((i) => window.game.inventory.add(i, 4), id)
    const slot = await page.evaluate((i) => window.game.inventory.slots.findIndex(s => s && s.id === i), id)
    expect(slot).toBeGreaterThanOrEqual(0)
    expect(slot).toBeLessThan(9)
    await page.evaluate((i) => window.game.inventory.select(i), slot)
    const count = () => page.evaluate((i) => window.game.inventory.slots[i]?.count ?? 0, slot)
    const before = await count()
    const r = await page.evaluate((i) => {
      // mobileUi.js's hotbar geometry: 182 GUI px wide, 1 px inset, 20 px a slot.
      const b = document.getElementById('hotbar').getBoundingClientRect()
      return { x: b.left + (1 + i * 20 + 10) / 182 * b.width, y: b.top + b.height / 2 }
    }, slot)
    // A quick tap selects only; a hold drops one.
    await page.evaluate(([x, y]) => {
      const t = document.elementFromPoint(x, y)
      const fire = (type) => {
        const ev = new Event(type, { bubbles: true, cancelable: true })
        Object.defineProperty(ev, 'changedTouches', { value: [{ identifier: 21, clientX: x, clientY: y }] })
        Object.defineProperty(ev, 'touches', { value: type === 'touchend' ? [] : [{ identifier: 21, clientX: x, clientY: y }] })
        t.dispatchEvent(ev)
      }
      window.__hb = fire
      fire('touchstart')
    }, [r.x, r.y])
    await page.waitForTimeout(700)
    await page.evaluate(() => window.__hb('touchend'))
    await expect.poll(count, { timeout: 3000 }).toBe(before - 1)
  })

  test('a long frame between the two jump taps still takes off', async () => {
    // physics.js times the double tap by the key event's timeStamp; the touch layer stamps its
    // synthetic key with the touch's own time, not the time its handler ran. The first release
    // blocks the page for 700 ms, the way a long frame does, and the second tap is sent right
    // behind it, so it goes down at once and waits for the page to be free.
    await useGamemode(page, 'creative')
    try {
      await stand(PAD_X0 + 1.5, PAD_Y, PAD_Z + 0.5)
      await expect.poll(() => page.evaluate(() => window.game.flight.flying)).toBe(false)
      const j = await centre('.tc-right .tc-btn')
      await page.evaluate(() => {
        addEventListener('touchend', () => {
          const t0 = performance.now()
          while (performance.now() - t0 < 700) { /* a long frame */ }
        }, { capture: true, once: true })
      })
      await down(12, j.x, j.y)
      await upThenDown(12, j.x, j.y)
      await up(12, j.x, j.y)
      await expect.poll(() => page.evaluate(() => window.game.flight.flying)).toBe(true)
    } finally {
      await useGamemode(page, 'survival')
    }
  })

  test('creative flight: double-tap jump takes off, the fly buttons climb and sink', async () => {
    await useGamemode(page, 'creative')
    try {
      await stand(PAD_X0 + 1.5, PAD_Y, PAD_Z + 0.5)
      const j = await centre('.tc-right .tc-btn')
      await timeline([[() => down(12, j.x, j.y), 0], [() => up(12, j.x, j.y), 50],
        [() => down(12, j.x, j.y), 130], [() => up(12, j.x, j.y), 180]])
      await expect.poll(() => page.evaluate(() => window.game.flight.flying)).toBe(true)
      await expect(page.locator('.tc-right .tc-btn:not(.hidden)')).toHaveCount(2)
      const upB = await page.locator('.tc-right .tc-btn').nth(1).boundingBox()
      const dnB = await page.locator('.tc-right .tc-btn').nth(2).boundingBox()
      const y0 = (await pos())[1]
      await down(13, upB.x + upB.width / 2, upB.y + upB.height / 2)
      await page.waitForTimeout(500)
      await up(13, upB.x + upB.width / 2, upB.y + upB.height / 2)
      const y1 = (await pos())[1]
      expect(y1 - y0).toBeGreaterThan(1)
      await down(14, dnB.x + dnB.width / 2, dnB.y + dnB.height / 2)
      await page.waitForTimeout(300)
      await up(14, dnB.x + dnB.width / 2, dnB.y + dnB.height / 2)
      const y2 = (await pos())[1]
      expect(y2).toBeLessThan(y1 - 0.3)
      expect(await page.evaluate(() => window.game.touch.held)).toEqual([])
    } finally {
      await useGamemode(page, 'survival')
    }
  })
  test('tapping AI Evan opens chat with him', async () => {
    // Bring him onto the pad, four blocks ahead, so the scene is known.
    await stand(PAD_X0 + 1.5, PAD_Y, PAD_Z + 0.5)
    await page.evaluate(([x, y, z]) => window.game.aiEvan.relocate([x, y, z]), [PAD_X0 + 5.5, PAD_Y, PAD_Z + 0.5])
    await page.waitForFunction(() => window.game.aiEvan.onGround, null, { timeout: 5000 })
    const ev = await page.evaluate(() => [...window.game.EVAN_POS])
    const me = await page.evaluate(() => [...window.noa.camera.getTargetPosition()])
    // Look a little away from him: the tap, not the crosshair, has to find him.
    await look(Math.atan2(ev[0] - me[0], ev[2] - me[2]) + 0.2, 0.05)
    const s = await project([ev[0], ev[1] + 1.2, ev[2]])
    await tapAt(s.x, s.y)
    await expect.poll(() => page.evaluate(() => window.game.chat.isOpen), { timeout: 3000 }).toBe(true)
    // While a screen is up the controls step aside for mobileUi's close button.
    await expect(page.locator('#touch-ui')).toBeHidden()
    const back = await centre('#m-close')
    await page.touchscreen.tap(back.x, back.y)
    await expect.poll(() => page.evaluate(() => window.game.chat.isOpen)).toBe(false)
    await expect.poll(() => page.evaluate(() => window.game.inputLock.locked)).toBe(false)
    await page.evaluate(() => window.game.aiEvan.relocate(window.game.EVAN_DROP))
  })

  test('tapping a hub travel sign travels', async () => {
    const sign = await page.evaluate(() => {
      const s = window.game.travel.signs().find(t => t.id === 'harvard')
      return s && { ...s, key: window.game.blockKey(window.noa.getBlock(...s.at)) }
    })
    expect(sign, 'the hub has a harvard travel sign').toBeTruthy()
    const [sx, sy, sz] = sign.at
    // A wall sign is a thin board on one side of its cell. Find a spot to
    // stand from which some point of the board is the first thing a targeting
    // ray meets, the same test noa's own targeting applies.
    const found = await page.evaluate(([x, y, z]) => {
      const noa = window.noa
      const g = (a, b, c) => noa.getBlock(a, b, c)
      const F = [0.5, 0.35, 0.65, 0.15, 0.85]
      for (const [fx, fz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (const dist of [2, 3]) for (let dy = -2; dy <= 1; dy++) {
        const X = x + fx * dist, Y = y + dy, Z = z + fz * dist
        if (!g(X, Y - 1, Z) || g(X, Y, Z) || g(X, Y + 1, Z)) continue
        const eye = [X + 0.5, Y + 1.62, Z + 0.5]
        for (const a of F) for (const b of F) for (const c of F) {
          const P = [x + a, y + b, z + c]
          const hit = noa.pick(eye, [P[0] - eye[0], P[1] - eye[1], P[2] - eye[2]], 6, noa.blockTargetIdCheck)
          if (!hit) continue
          const cell = hit.position.map(Math.floor)
          const struck = [cell[0] - hit.normal[0], cell[1] - hit.normal[1], cell[2] - hit.normal[2]]
          if (struck[0] === x && struck[1] === y && struck[2] === z) return { stand: [X + 0.5, Y, Z + 0.5], P }
        }
      }
      return null
    }, [sx, sy, sz])
    expect(found, 'somewhere to see the sign from').not.toBeNull()
    await page.evaluate((p) => window.noa.ents.setPosition(window.noa.playerEntity, p), found.stand)
    await waitTicks(page, 10)
    const board = found.P
    const me = await page.evaluate(() => [...window.noa.camera.getTargetPosition()])
    const h = Math.atan2(board[0] - me[0], board[2] - me[2])
    const p = -Math.atan2(board[1] - me[1], Math.hypot(board[0] - me[0], board[2] - me[2]))
    await look(h + 0.15, p) // a little to one side: the tap, not the crosshair, aims
    const s = await project(board)
    await tapAt(s.x, s.y)
    await expect.poll(() => page.evaluate(() => window.game.travel.currentPlace()), { timeout: 10_000 }).toBe('harvard')
    await page.waitForFunction(() => !window.game.travel.busy, null, { timeout: 10_000 })
    await page.evaluate(() => window.game.travel.teleportToHub())
    await page.waitForFunction(() => !window.game.travel.busy && window.game.travel.currentPlace() === 'hub', null, { timeout: 15_000 })
  })
})
