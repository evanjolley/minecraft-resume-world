import { test, expect, devices } from '@playwright/test'
import { BOOT_URL, waitForWorld, waitTicks, waitFrames, usePad, PAD_X0, PAD_Y, PAD_Z } from './helpers/world.js'

/*
 * AI EVAN ON A PHONE: the same conversation as on a desktop, start to end.
 * Tapping him opens the chat box his words go through (the same hear() the
 * T key reaches), and walking off with the d-pad ends the conversation the
 * same way walking off with WASD does (npc.js endConversation: the session
 * is reset).
 *
 * Pixel 7 in Chromium only, with real touches through CDP. test/150-touch
 * covers the controls themselves in both engines; this is one check that
 * the AI Evan path survives them.
 */

test.describe.configure({ mode: 'serial' })
test.setTimeout(120_000)

let page, cdp, ctx, restorePad
const active = new Map()

async function send(type, changed) {
  for (const p of changed) {
    if (type === 'touchEnd') active.delete(p.id)
    else active.set(p.id, { x: p.x, y: p.y })
  }
  await cdp.send('Input.dispatchTouchEvent', {
    type,
    touchPoints: [...active].map(([id, p]) => ({ x: p.x, y: p.y, id })),
  })
}
const down = (id, x, y) => send('touchStart', [{ id, x, y }])
const up = (id, x, y) => send('touchEnd', [{ id, x, y }])

const centre = (sel) => page.evaluate((s) => {
  const r = document.querySelector(s).getBoundingClientRect()
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
}, sel)

/** Where a world point is on screen (the camera math src/touch aims with). */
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

async function look(heading, pitch) {
  await page.evaluate(([h, p]) => {
    window.noa.inputs.pointerState.dx = window.noa.inputs.pointerState.dy = 0
    window.noa.camera.heading = h
    window.noa.camera.pitch = p
  }, [heading, pitch])
  await waitFrames(page, 2)
  await waitTicks(page, 2)
}

test.beforeAll(async ({ browser, browserName }) => {
  test.setTimeout(150_000)
  test.skip(browserName !== 'chromium', 'real touches need CDP; 150-touch covers WebKit gestures')
  ctx = await browser.newContext({ ...devices['Pixel 7 landscape'], deviceScaleFactor: 1 })
  page = await ctx.newPage()
  cdp = await ctx.newCDPSession(page)
  await page.routeWebSocket(/^wss?:\/\/localhost:\d+\//, () => {})
  await page.goto(BOOT_URL, { waitUntil: 'domcontentloaded' })
  await waitForWorld(page)
  await page.waitForFunction(() => !!window.game.touch, null, { timeout: 15_000 })
  restorePad = await usePad(page, { length: 24 })
})

test.afterAll(async () => {
  if (restorePad) await restorePad().catch(() => {})
  await ctx?.close()
})

test('phone: tapping AI Evan talks to him through chat, and walking off with the d-pad ends it', async () => {
  /* A stranger, him three blocks ahead on the pad, the visitor facing him. */
  await page.evaluate(([x, y, z]) => {
    const g = window.game
    g.aiEvan._setTalking(false)
    g.roster.setName(g.LOCAL_ID, 'Guest')
    g.roster.forget()
    g.aiEvan.relocate([x, y, z])
  }, [PAD_X0 + 3.5, PAD_Y, PAD_Z + 0.5])
  await page.waitForFunction(() => window.game.aiEvan.onGround, null, { timeout: 10_000 })
  await page.evaluate(([x, y, z]) => {
    window.noa.ents.setPosition(window.noa.playerEntity, [x, y, z])
  }, [PAD_X0 + 6.5, PAD_Y, PAD_Z + 0.5])
  await waitTicks(page, 3)
  await page.waitForFunction(() => window.game.aiEvan.talking, null, { timeout: 5000 })

  const ev = await page.evaluate(() => [...window.game.EVAN_POS])
  const me = await page.evaluate(() => [...window.noa.camera.getTargetPosition()])
  await look(Math.atan2(ev[0] - me[0], ev[2] - me[2]), 0.05)
  const s = await project([ev[0], ev[1] + 1.2, ev[2]])
  await down(9, s.x, s.y)
  await page.waitForTimeout(60)
  await up(9, s.x, s.y)
  await expect.poll(() => page.evaluate(() => window.game.chat.isOpen), { timeout: 3000 }).toBe(true)

  /* Typed on the phone keyboard and sent: it reaches HIM (the name tool
   * runs), the same path the desktop T key takes. */
  await page.keyboard.type('my name is Tess')
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => window.game.roster.displayNameOf(window.game.LOCAL_ID) === 'Tess', null, { timeout: 15_000 })
  await page.waitForFunction(() => !window.game.aiEvan.session.busy, null, { timeout: 15_000 })
  if (await page.evaluate(() => window.game.chat.isOpen)) {
    const back = await centre('#m-close')
    await page.touchscreen.tap(back.x, back.y)
  }
  await expect.poll(() => page.evaluate(() => window.game.inputLock.locked)).toBe(false)
  expect(await page.evaluate(() => window.game.aiEvan.session.transcript.length)).toBeGreaterThan(0)

  /* Turn away (+x) and hold d-pad forward until well past LEAVE_RADIUS. */
  await look(Math.PI / 2, 0)
  const fwd = await centre('.tc-dpad .tc-btn:nth-child(2)')
  await down(1, fwd.x, fwd.y)
  try {
    await page.waitForFunction(() => {
      const p = window.noa.ents.getPosition(window.noa.playerEntity)
      const e = window.game.aiEvan.position
      return Math.hypot(p[0] - e[0], p[2] - e[2]) > 9
    }, null, { timeout: 10_000 })
  } finally {
    await up(1, fwd.x, fwd.y)
  }
  /* endConversation fired: not talking, the session reset. */
  await expect.poll(() => page.evaluate(() => window.game.aiEvan.talking), { timeout: 3000 }).toBe(false)
  expect(await page.evaluate(() => window.game.aiEvan.session.transcript.length)).toBe(0)

  await page.evaluate(() => {
    const g = window.game
    g.roster.setName(g.LOCAL_ID, 'Guest')
    g.roster.forget()
    g.aiEvan.relocate(g.EVAN_DROP)
  })
})
