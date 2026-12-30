import { test, expect, devices } from '@playwright/test'
import { BOOT_URL, OP_PASSPHRASE, waitForWorld, waitTicks, waitFrames, usePad, useGamemode, PAD_X0, PAD_Y, PAD_Z } from './helpers/world.js'

/*
 * Desktop features, done by touch. test/150 covers the controls themselves
 * and test/151 the GUI layer (inventory, creative, signs, pause); this walks
 * the rest of the desktop feature list on a phone: blocks you use by tapping
 * them, chat commands with tappable completion, AI Evan's conversation and
 * tour while the d-pad is held, sprint-swimming and crawling on the d-pad,
 * options, the account panel and the archive world.
 *
 * Pixel 7 in Chromium (real CDP touches) and iPhone 15 in WebKit (touch
 * events built in the page, as test/150 explains).
 */

const DEVICE = { chromium: devices['Pixel 7 landscape'], webkit: devices['iPhone 15 landscape'] }

let page, cdp, ctx
const active = new Map()
async function send(type, changed) {
  for (const p of changed) {
    if (type === 'touchend') active.delete(p.id); else active.set(p.id, { x: p.x, y: p.y })
  }
  if (cdp) {
    const map = { touchstart: 'touchStart', touchmove: 'touchMove', touchend: 'touchEnd' }
    await cdp.send('Input.dispatchTouchEvent', { type: map[type], touchPoints: [...active].map(([id, p]) => ({ x: p.x, y: p.y, id })) })
    return
  }
  await page.evaluate(([t, pts]) => {
    const ev = new Event(t, { bubbles: true, cancelable: true })
    Object.defineProperty(ev, 'changedTouches', { value: pts.map(p => ({ identifier: p.id, clientX: p.x, clientY: p.y })) })
    document.getElementById('touch-ui').dispatchEvent(ev)
  }, [type, changed])
}
const down = (id, x, y) => send('touchstart', [{ id, x, y }])
const up = (id, x, y) => send('touchend', [{ id, x, y }])
/* Start and end pipelined, not awaited one by one: under software GL a CDP
 * round trip can take longer than HOLD_MS, and the page would rightly read
 * that as a press-and-hold. */
async function tapAt(x, y) { await Promise.all([down(9, x, y), up(9, x, y)]) }

/** A real tap on a DOM button (mobileUi's buttons, menus). */
async function tapEl(sel) {
  await waitFrames(page, 2)
  const box = await page.locator(sel).first().boundingBox()
  expect(box, `${sel} on screen`).not.toBeNull()
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
}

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
  return { x: R.left + (dot(d, r) / z / (t * R.width / R.height) + 1) / 2 * R.width, y: R.top + (1 - dot(d, u) / z / t) / 2 * R.height }
}, p)

const ID = (k) => page.evaluate((key) => window.game.ids[key], k)
const block = (x, y, z) => page.evaluate(([a, b, c]) => window.noa.getBlock(a, b, c), [x, y, z])
const set = (k, x, y, z) => page.evaluate(([key, a, b, c]) => window.noa.setBlock(key ? window.game.ids[key] : 0, a, b, c), [k, x, y, z])
const pos = () => page.evaluate(() => [...window.noa.ents.getPositionData(window.noa.playerEntity).position])
async function stand(x, y, z, heading = Math.PI / 2, pitch = 0.35) {
  await page.evaluate(([a, b, c, h, p]) => {
    window.noa.ents.setPosition(window.noa.playerEntity, [a, b, c])
    const body = window.noa.ents.getPhysics(window.noa.playerEntity).body
    body.velocity[0] = body.velocity[1] = body.velocity[2] = 0
    window.noa.camera.heading = h; window.noa.camera.pitch = p
  }, [x, y, z, heading, pitch])
  await waitFrames(page, 2)
  await waitTicks(page, 4)
}
/** Tap a point of the world through the touch layer, a little off the crosshair. */
async function tapWorld(P) {
  const s = await project(P)
  await tapAt(s.x, s.y)
  await waitTicks(page, 4)
}

/* The chat bar, by tap: the Chat button, then type, then Send. */
async function chatSend(text) {
  await tapEl('#m-top .m-chat')
  await expect.poll(() => page.evaluate(() => window.game.chat.isOpen)).toBe(true)
  await page.locator('#chat-input').fill(text)
  await tapEl('#m-send')
  await expect.poll(() => page.evaluate(() => window.game.chat.isOpen)).toBe(false)
}
const lines = () => page.evaluate(() => [...document.querySelectorAll('#chat-lines .chat-line')].map(l => l.textContent))

const DPAD_UP = '.tc-dpad .tc-btn:nth-child(2)'
const centre = (sel) => page.evaluate((s) => {
  const r = document.querySelector(s).getBoundingClientRect()
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
}, sel)

test.describe.configure({ mode: 'serial' })
test.setTimeout(120_000)

test.describe('desktop parity on a phone', () => {
  let restorePad = null
  const X = PAD_X0 + 3, Y = PAD_Y, Z = PAD_Z // the cell in front of the player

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
    await useGamemode(page, 'survival')
  })
  test.afterAll(async () => {
    if (restorePad) await restorePad().catch(() => {})
    await ctx?.close()
  })
  test.afterEach(async () => {
    for (const [id, p] of [...active]) await up(id, p.x, p.y)
    await page.evaluate(() => {
      const g = window.game
      g.chat.close(); g.signScreen.close?.(); g.inventoryScreen.setOpen(false); g.menu.close()
      g.inventory.carried = null
    })
    await waitFrames(page, 2)
  })

  test('a crafting table opens by tap', async () => {
    await stand(PAD_X0 + 1.5, PAD_Y, PAD_Z + 0.5)
    await set('crafting_table', X, Y, Z)
    await tapWorld([X + 0.3, Y + 0.6, Z + 0.5])
    await expect.poll(() => page.evaluate(() => window.game.inventoryScreen.current())).toBe('table')
    await tapEl('#m-close')
    await expect.poll(() => page.evaluate(() => window.game.inventoryScreen.current())).toBe(null)
    await set(null, X, Y, Z)
  })

  test('a furnace opens by tap', async () => {
    await stand(PAD_X0 + 1.5, PAD_Y, PAD_Z + 0.5)
    await set('furnace', X, Y, Z)
    await tapWorld([X + 0.3, Y + 0.6, Z + 0.5])
    await expect.poll(() => page.evaluate(() => window.game.inventoryScreen.current())).toBe('furnace')
    await set(null, X, Y, Z)
  })

  test('a double chest opens all 54 slots by tap, and fits the screen', async () => {
    await stand(PAD_X0 + 1.5, PAD_Y, PAD_Z + 0.5)
    await page.evaluate(([x, y, z]) => {
      const g = window.game
      // Placed through the game so the pair joins, as a player's placement does.
      window.noa.setBlock(g.ids.chest, x, y, z)
      window.noa.setBlock(g.ids.chest, x, y, z + 1)
    }, [X, Y, Z])
    await waitTicks(page, 2)
    await tapWorld([X + 0.3, Y + 0.5, Z + 0.5])
    await expect.poll(() => page.evaluate(() => window.game.inventoryScreen.current())).toBe('chest')
    const fit = await page.evaluate(() => {
      const r = document.getElementById('chest-panel').getBoundingClientRect()
      return { r: [r.left, r.top, r.right, r.bottom], vw: innerWidth, vh: innerHeight }
    })
    expect(fit.r[0]).toBeGreaterThanOrEqual(0)
    expect(fit.r[1]).toBeGreaterThanOrEqual(0)
    expect(fit.r[2]).toBeLessThanOrEqual(fit.vw)
    expect(fit.r[3]).toBeLessThanOrEqual(fit.vh)
    const size = await page.evaluate(() => window.game.inventory.openChest?.size)
    expect(size).toBe(54)
    await tapEl('#m-close')
    await set(null, X, Y, Z); await set(null, X, Y, Z + 1)
  })

  for (const [key, open] of [['oak_fence_gate_east_closed', /open/], ['oak_trapdoor_east_bottom', /open/]]) {
    test(`${key.replace(/_east.*/, '').replace(/_/g, ' ')} opens and closes by tap`, async () => {
      await stand(PAD_X0 + 1.5, PAD_Y, PAD_Z + 0.5, Math.PI / 2, 0.45)
      await set(key, X, Y, Z)
      const keyAt = () => page.evaluate(([x, y, z]) => window.game.blockKey(window.noa.getBlock(x, y, z)), [X, Y, Z])
      const aim = key.includes('trapdoor') ? [X + 0.3, Y + 0.12, Z + 0.5] : [X + 0.5, Y + 0.7, Z + 0.5]
      await tapWorld(aim)
      await expect.poll(keyAt, { timeout: 3000 }).toMatch(open)
      await page.waitForTimeout(300)
      // An open gate swings its leaves to the posts: tap the post.
      await tapWorld(key.includes('gate') ? [X + 0.5, Y + 0.7, Z + 0.08] : aim)
      await expect.poll(keyAt, { timeout: 3000 }).not.toMatch(open)
      await set(null, X, Y, Z)
    })
  }

  test('a water bucket pours where tapped, and the empty one scoops it back', async () => {
    // Turned away a little: the finger, not the crosshair, picks the cell.
    await stand(PAD_X0 + 1.5, PAD_Y, PAD_Z + 0.5, Math.PI / 2 + 0.35, 0.6)
    const name = () => page.evaluate(() => window.game.itemName(window.game.inventory.slots[0]?.id))
    const wb = await page.evaluate(() => window.game.itemId('water_bucket'))
    await page.evaluate((i) => { const inv = window.game.inventory; inv.slots[0] = { id: i, count: 1 }; inv.select(0); inv.emitChange?.() }, wb)
    const water = await ID('water')
    // The top of the pad block in front.
    await tapWorld([X + 0.5, Y, Z + 0.5])
    await expect.poll(() => block(X, Y, Z)).toBe(water)
    await expect.poll(name).toBe('Bucket')
    await page.waitForTimeout(300)
    await tapWorld([X + 0.5, Y + 0.8, Z + 0.5])
    await expect.poll(() => block(X, Y, Z)).not.toBe(water)
    await expect.poll(name).toBe('Water Bucket')
    await set(null, X, Y, Z)
    await page.evaluate(() => { window.game.inventory.slots[0] = null; window.game.inventory.emitChange?.() })
  })

  test('sprint-swimming: double-tap d-pad forward in water', async () => {
    // A pool on the pad: 6 long, 2 deep.
    await page.evaluate(([x0, y, z, w]) => {
      for (let x = x0; x < x0 + 8; x++) for (let dz = -1; dz <= 1; dz++) for (let dy = 0; dy < 3; dy++)
        window.noa.setBlock(w, x, y + dy, z + dz)
    }, [PAD_X0 + 1, PAD_Y, PAD_Z, await ID('water')])
    try {
      await stand(PAD_X0 + 1.5, PAD_Y + 0.5, PAD_Z + 0.5, Math.PI / 2, 0)
      const u = await centre(DPAD_UP)
      await down(1, u.x, u.y); await page.waitForTimeout(60); await up(1, u.x, u.y)
      await page.waitForTimeout(60)
      await down(1, u.x, u.y)
      await waitTicks(page, 20)
      const p = await page.evaluate(() => ({ ...window.game.perspective.posture }))
      await up(1, u.x, u.y)
      // Under water only a sprint lies you down: this IS the sprint-swim.
      expect(p.pose).toBe('swimming')
      expect(p.swimming).toBe(true)
    } finally {
      await page.evaluate(([x0, y, z]) => {
        for (let x = x0; x < x0 + 8; x++) for (let dz = -1; dz <= 1; dz++) for (let dy = 0; dy < 3; dy++)
          window.noa.setBlock(0, x, y + dy, z + dz)
      }, [PAD_X0 + 1, PAD_Y, PAD_Z])
      await waitTicks(page, 5)
    }
  })

  test('crawling: the d-pad walks you under a one-high gap and you stand up after', async () => {
    const roof = [PAD_X0 + 3, PAD_X0 + 5]
    await page.evaluate(([x0, x1, y, z, s]) => {
      for (let x = x0; x <= x1; x++) for (let dz = -1; dz <= 1; dz++) window.noa.setBlock(s, x, y, z + dz)
    }, [...roof, PAD_Y + 1, PAD_Z, await ID('stone')])
    try {
      await stand(roof[0] + 0.5, PAD_Y, PAD_Z + 0.5, Math.PI / 2, 0)
      await expect.poll(() => page.evaluate(() => window.game.perspective.posture.crawling), { timeout: 5000 }).toBe(true)
      const u = await centre(DPAD_UP)
      await down(1, u.x, u.y)
      await expect.poll(async () => (await pos())[0], { timeout: 15_000 }).toBeGreaterThan(roof[1] + 1.5)
      await up(1, u.x, u.y)
      await waitTicks(page, 15)
      expect((await page.evaluate(() => window.game.perspective.posture)).pose).toBe('standing')
    } finally {
      await page.evaluate(([x0, x1, y, z]) => {
        for (let x = x0; x <= x1; x++) for (let dz = -1; dz <= 1; dz++) window.noa.setBlock(0, x, y, z + dz)
      }, [...roof, PAD_Y + 1, PAD_Z])
    }
  })

  test('chat: /he completes to /help by tapping the suggestion, and /help answers', async () => {
    await tapEl('#m-top .m-chat')
    await expect.poll(() => page.evaluate(() => window.game.chat.isOpen)).toBe(true)
    await page.locator('#chat-input').fill('/he')
    await page.locator('#chat-input').dispatchEvent('input')
    const sug = page.locator('#chat-suggest .chat-suggestion', { hasText: 'help' }).first()
    await expect(sug).toBeVisible()
    const b = await sug.boundingBox()
    expect(b.height).toBeGreaterThanOrEqual(30)
    await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2)
    await expect(page.locator('#chat-input')).toHaveValue(/^\/help\s*$/)
    const before = (await lines()).length
    await tapEl('#m-send')
    await expect.poll(async () => (await lines()).length).toBeGreaterThan(before + 2)
  })

  test('/gamemode, /tp and /hub by chat', async () => {
    await page.evaluate((p) => window.game.authority.requestOp(p), OP_PASSPHRASE)
    await chatSend('/gamemode creative')
    await expect.poll(() => page.evaluate(() => window.game.authority.gamemode)).toBe('creative')
    await chatSend('/tp harvard')
    await expect.poll(() => page.evaluate(() => window.game.travel.currentPlace()), { timeout: 15_000 }).toBe('harvard')
    await page.waitForFunction(() => !window.game.travel.busy, null, { timeout: 15_000 })
    await chatSend('/hub')
    await expect.poll(() => page.evaluate(() => window.game.travel.currentPlace()), { timeout: 15_000 }).toBe('hub')
    await page.waitForFunction(() => !window.game.travel.busy, null, { timeout: 15_000 })
    await useGamemode(page, 'survival')
  })

  test('the archive world by /world claude-opus-5-1, and back', async () => {
    await chatSend('/world claude-opus-5-1')
    await expect.poll(() => page.evaluate(() => window.game.dimensions.active), { timeout: 30_000 }).toMatch(/claude-opus-5-1/)
    await page.waitForFunction(() => !window.game.travel.busy, null, { timeout: 30_000 })
    await page.evaluate(() => window.game.travel.teleportToHub())
    await page.waitForFunction(() => !window.game.travel.busy && window.game.travel.currentPlace() === 'hub', null, { timeout: 30_000 })
    /* Leaving the overworld and coming back rebuilds its chunks from the
     * terrain, which has no pad in the sky: lay it again for the tests after
     * this one, or the next one to stand on it falls through. */
    await usePad(page, { length: 20 })
  })

  test('AI Evan: a tapped question gets a paced reply; his tour runs with the d-pad held', async () => {
    // A stranger to him, as test/112 sets it up: he asks a name first.
    await page.evaluate(() => {
      const g = window.game
      g.useBrain('stub')
      g.aiEvan._setTalking(false)
      g.aiEvan.relocate(g.EVAN_DROP)
      g.roster.setName(g.LOCAL_ID, 'Guest')
      g.roster.forget()
    })
    const ev = await page.evaluate(() => [...window.game.EVAN_POS])
    await page.evaluate((p) => window.noa.ents.setPosition(window.noa.playerEntity, p), [ev[0] + 1.5, ev[1] + 0.2, ev[2] - 2.5])
    await expect.poll(async () => (await lines()).at(-1) ?? '', { timeout: 15_000 }).toContain('What should I call you')
    const n0 = (await lines()).length
    const sent = Date.now()
    await chatSend('my name is Tess')
    await page.waitForFunction(() => window.game.roster.displayNameOf(window.game.LOCAL_ID) === 'Tess', null, { timeout: 15_000 })
    // His answer is typed out at a person's pace, not dropped in at once.
    await expect.poll(async () => (await lines()).length, { timeout: 15_000 }).toBeGreaterThan(n0 + 1)
    expect(Date.now() - sent).toBeGreaterThan(600)
    await page.waitForFunction(() => !window.game.aiEvan.session.busy, null, { timeout: 15_000 })
    await page.waitForTimeout(1000)
    // Keep the visitor at his side, as following him on foot would.
    await page.evaluate(() => {
      window.__follow = setInterval(() => {
        const [x, y, z] = window.game.EVAN_POS
        const [px, , pz] = window.noa.ents.getPosition(window.noa.playerEntity)
        if (Math.hypot(px - x, pz - z) > 40) return
        window.noa.ents.setPosition(window.noa.playerEntity, [x + 1.5, y + 0.2, z + 1.5])
      }, 300)
    })
    const from = (await lines()).length
    const t0 = Date.now()
    await chatSend('give me a tour')
    // Hold forward the whole way, as a phone player would while following him.
    const u = await centre(DPAD_UP)
    await down(1, u.x, u.y)
    try {
      await expect.poll(async () => (await lines()).slice(from).some(l => /Here we are/.test(l)), { timeout: 90_000 }).toBe(true)
    } finally {
      await up(1, u.x, u.y)
      await page.evaluate(() => clearInterval(window.__follow))
    }
    expect(Date.now() - t0).toBeGreaterThan(600)
    const where = await page.evaluate(() => window.game.dimensions.active)
    expect(where).toMatch(/^poi:/)
    expect(await page.evaluate(() => window.game.touch.held)).toEqual([])
    await page.evaluate(() => window.game.travel.teleportToHub())
    await page.waitForFunction(() => !window.game.travel.busy && window.game.travel.currentPlace() === 'hub', null, { timeout: 30_000 })
    /* Leaving the overworld and coming back rebuilds its chunks from the
     * terrain, which has no pad in the sky: lay it again for the tests after
     * this one, or the next one to stand on it falls through. */
    await usePad(page, { length: 20 })
  })

  test('options by tap: view bobbing toggles and render distance slides', async () => {
    await tapEl('#m-top .m-pause')
    await expect.poll(() => page.evaluate(() => window.game.inputLock.locked)).toBe(true)
    await tapEl('#pause-buttons button:text-is("Options...")')
    const bob = page.locator('button', { hasText: /^View Bobbing/ }).first()
    // Options has tabs/pages on some builds: open Video Settings if the button is not on the first.
    if (!(await bob.isVisible())) await tapEl('button:text-matches("Video Settings", "i")')
    const before = await page.evaluate(() => window.game.menu.settings?.get?.('viewBobbing'))
    const label0 = await bob.textContent()
    await tapEl('button:text-matches("^View Bobbing")')
    await expect(bob).not.toHaveText(label0)
    if (before !== undefined) expect(await page.evaluate(() => window.game.menu.settings.get('viewBobbing'))).toBe(!before)
    await tapEl('button:text-matches("^View Bobbing")') // put it back
    const slider = page.locator('.mc-slider', { hasText: /Render Distance/ }).first()
    await expect(slider).toBeVisible()
    const t0 = await slider.textContent()
    const sb = await slider.boundingBox()
    await page.touchscreen.tap(sb.x + sb.width * 0.15, sb.y + sb.height / 2)
    await expect(slider).not.toHaveText(t0)
    await page.touchscreen.tap(sb.x + sb.width * 0.5, sb.y + sb.height / 2)
  })

  test('the account panel and the two-worlds choice fit and take taps', async () => {
    await page.evaluate(() => window.game.menu.close())
    await tapEl('#m-top .m-pause')
    await tapEl('#profile-open')
    await expect(page.locator('#profile')).toBeVisible()
    const check = () => page.evaluate(() => {
      const out = []
      for (const b of document.querySelectorAll('#profile button, #profile input')) {
        if (!b.getClientRects().length) continue
        const r = b.getBoundingClientRect()
        out.push({ t: b.textContent || b.id, top: r.top, bottom: r.bottom, left: r.left, right: r.right, h: r.height })
      }
      return { out, vw: innerWidth, vh: innerHeight }
    })
    // The choice screen appears only after a passkey lands on another
    // device's world; unhide it to measure it the way it would show.
    for (const choice of [false, true]) {
      if (choice) await page.evaluate(() => document.getElementById('profile-choice')?.classList.remove('hidden'))
      const { out, vw } = await check()
      expect(out.length).toBeGreaterThan(0)
      for (const b of out) {
        expect.soft(b.h, `${b.t} height`).toBeGreaterThanOrEqual(36)
        expect.soft(b.left, `${b.t} left`).toBeGreaterThanOrEqual(0)
        expect.soft(b.right, `${b.t} right`).toBeLessThanOrEqual(vw)
      }
    }
    await page.evaluate(() => document.getElementById('profile-choice')?.classList.add('hidden'))
    await page.evaluate(() => window.game.profile.close?.())
  })
  /* ---- blocks you use by tapping them, and things you hold or throw ---- */
  const keyHere = (x, y, z) => page.evaluate(([a, b, c]) => window.game.blockKey(window.noa.getBlock(a, b, c)), [x, y, z])
  const give = (key, slot = 0) => page.evaluate(([k, s]) => {
    const inv = window.game.inventory
    inv.slots[s] = { id: window.game.itemId(k), count: 1 }; inv.select(s); inv.emitChange?.()
  }, [key, slot])
  const clearHand = () => page.evaluate(() => { window.game.inventory.slots[0] = null; window.game.inventory.emitChange?.() })
  /* Placed through the game with no target, so it faces from the player as a hand would. */
  const putFacing = (key, x, y, z) => page.evaluate(([k, a, b, c]) => {
    window.noa.targetedBlock = null
    window.noa.setBlock(window.game.ids[k], a, b, c)
  }, [key, x, y, z])

  test('an oak door opens and shuts by tap', async () => {
    await stand(PAD_X0 + 1.5, PAD_Y, PAD_Z + 0.5, Math.PI / 2, 0.1)
    await putFacing('oak_door', X + 1, Y, Z)
    await expect.poll(() => keyHere(X + 1, Y + 1, Z)).toMatch(/oak_door.*upper/)
    // Its upper half, so the tap is plainly on the door and not the floor.
    await tapWorld([X + 1.1, Y + 1.3, Z + 0.5])
    await expect.poll(() => keyHere(X + 1, Y, Z), { timeout: 3000 }).toMatch(/_open_/)
    await page.waitForTimeout(300)
    // Open, the leaf lies along a side of the cell: tap where it now is.
    const leaf = await page.evaluate(([x, y, z]) => window.game.shapes.shapeBoxesFor(window.noa.getBlock(x, y, z))?.[0], [X + 1, Y, Z])
    await tapWorld([X + 1 + (leaf[0] + leaf[3]) / 2, Y + 1.3, Z + (leaf[2] + leaf[5]) / 2])
    await expect.poll(() => keyHere(X + 1, Y, Z), { timeout: 3000 }).not.toMatch(/_open_/)
    await set(null, X + 1, Y + 1, Z); await set(null, X + 1, Y, Z)
  })

  test('a lever flips by tap and a button presses and springs back', async () => {
    await stand(PAD_X0 + 1.5, PAD_Y, PAD_Z + 0.5, Math.PI / 2, 0.6)
    await putFacing('lever', X, Y, Z)
    await tapWorld([X + 0.5, Y + 0.2, Z + 0.5])
    await expect.poll(() => keyHere(X, Y, Z), { timeout: 3000 }).toMatch(/_on$/)
    await page.waitForTimeout(300)
    await tapWorld([X + 0.5, Y + 0.2, Z + 0.5])
    await expect.poll(() => keyHere(X, Y, Z), { timeout: 3000 }).not.toMatch(/_on$/)
    await set(null, X, Y, Z)

    await putFacing('oak_button', X, Y, Z)
    await tapWorld([X + 0.5, Y + 0.06, Z + 0.5])
    await expect.poll(() => keyHere(X, Y, Z), { timeout: 3000 }).toMatch(/pressed/)
    // A wooden button stays down 30 ticks, 1.5 s, then lets go on its own.
    await expect.poll(() => keyHere(X, Y, Z), { timeout: 5000 }).not.toMatch(/pressed/)
    await set(null, X, Y, Z)
  })

  test('a bed goes down by tap, foot where tapped and head beyond it', async () => {
    await stand(PAD_X0 + 1.5, PAD_Y, PAD_Z + 0.5, Math.PI / 2, 0.6)
    await give('red_bed')
    await tapWorld([X + 0.5, Y, Z + 0.5])
    await expect.poll(() => keyHere(X, Y, Z), { timeout: 3000 }).toMatch(/^red_bed.*foot$/)
    expect(await keyHere(X + 1, Y, Z)).toMatch(/^red_bed.*head$/)
    await set(null, X, Y, Z); await set(null, X + 1, Y, Z)
    await clearHand()
  })

  test('food and drinkable potions are used by holding a finger down, as in Bedrock', async () => {
    await stand(PAD_X0 + 1.5, PAD_Y, PAD_Z + 0.5, Math.PI / 2, -0.2)
    await give('potion_swiftness')
    const s = await centre('#game')
    await down(7, s.x, s.y - 60)
    await expect.poll(() => page.evaluate(() => window.game.potions.drinking), { timeout: 2000 }).toBe('swiftness')
    // Vanilla's 32 ticks, 1.6 s, and the bottle comes back.
    await expect.poll(() => page.evaluate(() => window.game.itemName(window.game.inventory.slots[0]?.id)), { timeout: 4000 }).toBe('Glass Bottle')
    await up(7, s.x, s.y - 60)
    expect(await page.evaluate(() => window.game.effects.has(window.noa.playerEntity, 'speed'))).toBe(true)
    // Let go early and nothing is swallowed.
    await give('potion_swiftness')
    await down(7, s.x, s.y - 60)
    await expect.poll(() => page.evaluate(() => window.game.potions.drinking), { timeout: 2000 }).toBe('swiftness')
    await up(7, s.x, s.y - 60)
    await waitTicks(page, 3)
    expect(await page.evaluate(() => window.game.potions.drinking)).toBe(null)
    expect(await page.evaluate(() => window.game.itemName(window.game.inventory.slots[0]?.id))).toMatch(/Potion of Swiftness/)
    await page.evaluate(() => window.game.effects.clear?.(window.noa.playerEntity))
    // Food the same way: a hungry player eats a steak by holding.
    await page.evaluate(() => { window.game.survival.food = 10; window.game.survival.saturation = 0 })
    await give('cooked_beef')
    await down(7, s.x, s.y - 60)
    await expect.poll(() => page.evaluate(() => window.game.survival.food), { timeout: 4000 }).toBeGreaterThan(10)
    await up(7, s.x, s.y - 60)
    await page.evaluate(() => { window.game.survival.food = 20 })
    await clearHand()
  })

  test('a splash potion is thrown toward the tapped point, 20 degrees up', async () => {
    await stand(PAD_X0 + 1.5, PAD_Y, PAD_Z + 0.5, Math.PI / 2, 0)
    await give('splash_potion_swiftness')
    const vw = page.viewportSize()
    // Well off the crosshair, up and to the right.
    const tx = vw.width * 0.72, ty = vw.height * 0.35
    const ray = await page.evaluate(([x, y]) => window.game.touch.screenRay(x, y), [tx, ty])
    await page.evaluate(() => { window.__shot = null; const f = window.game.potions.flying; const push = f.push; f.push = function (s) { window.__shot = { ...s }; f.push = push; return push.call(this, s) } })
    await tapAt(tx, ty)
    await expect.poll(() => page.evaluate(() => !!window.__shot), { timeout: 3000 }).toBe(true)
    const shot = await page.evaluate(() => window.__shot)
    const heading = Math.atan2(shot.vx, shot.vz), want = Math.atan2(ray[0], ray[2])
    expect(Math.abs(heading - want)).toBeLessThan(0.01)
    const pitchUp = Math.atan2(shot.vy, Math.hypot(shot.vx, shot.vz))
    expect(pitchUp - Math.asin(ray[1])).toBeCloseTo(20 * Math.PI / 180, 2)
    await clearHand()
  })

  test('a sign is edited on its back side by tapping it from behind', async () => {
    await stand(PAD_X0 + 1.5, PAD_Y, PAD_Z + 0.5, Math.PI / 2, 0.1)
    // A standing sign whose text faces away from the player: east, +x, since
    // the player stands west of it. Picked by the game's own sign normal.
    const key = await page.evaluate(async () => {
      const { signNormal } = await window.__src('blocks.js')
      for (let r = 0; r < 16; r++) {
        const k = r === 0 ? 'oak_sign' : `oak_sign_r${r}`
        const n = signNormal(window.game.ids[k])
        if (n && n[0] > 0.99) return k
      }
      return null
    })
    expect(key).not.toBeNull()
    await set(key, X, Y, Z)
    await tapWorld([X + 0.5, Y + 0.8, Z + 0.5])
    await expect.poll(() => page.evaluate(() => window.game.signScreen.isOpen), { timeout: 3000 }).toBe(true)
    expect(await page.evaluate(() => window.game.signScreen.editingSide)).toBe('back')
    await tapEl('.sign-edit-line[data-line="0"]')
    await page.keyboard.type('back')
    await tapEl('#sign-edit-done')
    expect(await page.evaluate(() => window.game.signScreen.isOpen)).toBe(false)
    const text = await page.evaluate(([x, y, z]) => JSON.stringify(window.game.signs.signTextAt(x, y, z) ?? null), [X, Y, Z])
    expect(text).toContain('back')
    await set(null, X, Y, Z)
  })

  test('creative search takes typing from the phone keyboard', async () => {
    await page.evaluate(async (pass) => {
      await window.game.authority.requestOp(pass)
      await window.game.authority.requestGamemode('creative')
    }, OP_PASSPHRASE)
    await tapEl('#m-inv')
    await expect(page.locator('#creative')).toBeVisible()
    const idx = await page.evaluate(async () => (await window.__src('creative.js')).TABS.findIndex(t => t.id === 'search'))
    const tab = page.locator('#creative-panel .gui-tab').nth(idx)
    const b = await tab.boundingBox()
    await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2)
    await expect.poll(() => page.evaluate(() => window.game.inventoryScreen.creative.currentTab())).toBe('search')
    // A tap on the field itself, which is what raises a phone's keyboard.
    const f = await page.locator('#creative-search').boundingBox()
    expect(f).not.toBeNull()
    await page.touchscreen.tap(f.x + f.width / 2, f.y + f.height / 2)
    await expect.poll(() => page.evaluate(() => document.activeElement?.id)).toBe('creative-search')
    // 16 px or more, or iOS zooms the page in on focus.
    expect(await page.evaluate(() => parseFloat(getComputedStyle(document.getElementById('creative-search')).fontSize))).toBeGreaterThanOrEqual(16)
    await page.keyboard.type('diamond')
    await expect.poll(() => page.evaluate(() => document.getElementById('creative-search').value)).toBe('diamond')
    const names = await page.evaluate(() => window.game.inventoryScreen.creative.listing().map(e => window.game.itemName(e.id ?? e)))
    expect(names.length).toBeGreaterThan(0)
    for (const n of names) expect(n.toLowerCase()).toContain('diamond')
    await tapEl('#m-close')
    await page.evaluate(async () => { await window.game.authority.requestGamemode('survival') })
  })
})
