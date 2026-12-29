import { TOUCH_CSS } from './style.js'

/*
 * Touch controls, laid out like Minecraft Bedrock's phone defaults.
 *
 * Loaded ONLY on a touch-first device (main.js lazy-imports this folder behind
 * a `pointer: coarse` check), so desktop never downloads, parses or runs any of
 * it and desktop behaviour is untouched by construction.
 *
 * HOW INPUT REACHES THE GAME. Every gameplay action already has a noa binding
 * (forward, jump, sneak, sprint, fire, alt-fire...) and every rule worth having
 * -- double-tap-forward sprint, double-tap-jump flight, hold-to-break with the
 * crack overlay, right-click use of travel signs -- hangs off those bindings'
 * down/up events. So a button here does not reimplement any of that: it binds
 * a VIRTUAL key code ("TouchJump") to the same action and dispatches a
 * synthetic keydown/keyup for it on `window`, which is where game-inputs
 * listens. The desktop code paths then run unchanged.
 *   Rejected: writing `noa.inputs.state.jump = true` directly. game-inputs
 *   keeps press counts and emits the down/up events from its own key handler;
 *   poking `state` skips both, which is exactly what breaks double-tap.
 *
 * HOW LOOKING WORKS. A drag adds to `noa.inputs.pointerState.dx/dy`, the same
 * accumulator mouse movement feeds, so inputLock's "zero sensitivity while a
 * screen is up" keeps working. Pointer lock is switched off on touch (there is
 * no cursor to capture) and noa's "no look outside pointer lock" multiplier is
 * set to 1 so the camera still turns.
 *
 * HOW AIMING WORKS. In "touch" aim mode (Bedrock's default) a tap or hold acts
 * on whatever is under the finger, not under the screen centre. noa and
 * targeting.js both pick along `noa.camera.getDirection()` when no direction is
 * given, so that one method is wrapped to return the finger's ray while a tap
 * or hold is live. The highlight, the crack overlay, placement and sign use all
 * follow for free. "Crosshair" mode leaves it alone.
 *
 * HIT TESTING IS GEOMETRIC. One full-screen layer takes every touch and decides
 * by position what it is (d-pad, jump, hotbar, world). Per-button DOM listeners
 * would each need their own multi-touch bookkeeping, and a finger sliding from
 * one d-pad arrow to the next would not move between elements at all (touch
 * events stay with the element they started on).
 */

const VIRTUAL = {
  forward: 'TouchForward', backward: 'TouchBackward', left: 'TouchLeft', right: 'TouchRight',
  jump: 'TouchJump', sneak: 'TouchSneak', sprint: 'TouchSprint',
  fire: 'TouchFire', 'alt-fire': 'TouchAltFire',
}

const STORE_KEY = 'world.touch.v1'
const DEFAULTS = { layout: 'dpad', aim: 'touch', sensitivity: 1 }

/** Finger travel (px) before a world touch is a look-drag rather than a tap. */
const MOVE_SLOP = 10
/** Hold this long without moving and a world touch starts breaking. */
const HOLD_MS = 280
/** Hold a hotbar slot this long to drop the item in it (Bedrock). */
const DROP_HOLD_MS = 450
/** Degrees of turn per px of drag at sensitivity 1. */
const DEG_PER_PX = 0.25
/** Reach for tapping AI Evan; vanilla interaction reach. */
const TALK_REACH = 6

export function installTouch(noa, { inputLock, chat, aiEvan, mobs, flight, haptic = () => {}, holdUses = () => false }) {
  const root = document.documentElement
  const style = document.createElement('style')
  style.textContent = TOUCH_CSS
  document.head.appendChild(style)

  /* ---------------- settings ---------------- */
  let opts = { ...DEFAULTS }
  try { Object.assign(opts, JSON.parse(localStorage.getItem(STORE_KEY) || '{}')) } catch { /* corrupt: defaults */ }
  const setOption = (k, v) => {
    opts[k] = v
    try { localStorage.setItem(STORE_KEY, JSON.stringify(opts)) } catch { /* private mode */ }
    applyOptions()
  }

  /*
   * Look without pointer lock. mobileUi.js already makes pointer lock a
   * no-op on phones; noa then multiplies look input by this (default 0)
   * because it assumes no lock means no game, so it has to be 1 here.
   */
  noa.camera.sensitivityMultOutsidePointerlock = 1

  /* ---------------- virtual keys ---------------- */
  const held = new Set()
  function press(action, down) {
    const code = VIRTUAL[action]
    /*
     * Re-bind if needed, every press. inventory.js unbinds and rebinds
     * alt-fire, and the Key Binds screen does the same for anything it
     * remaps, and unbind() strips EVERY code from an action -- ours too.
     */
    if (!noa.inputs._keyBindmap[code]?.includes(action)) noa.inputs.bind(action, code)
    if (held.has(action) === down) return
    if (down) held.add(action); else held.delete(action)
    window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code }))
  }
  const releaseAll = () => { for (const a of [...held]) press(a, false) }
  /** A real key's press for listeners that are not noa bindings (Q, E, Escape). */
  const keyTap = (target, code, key = '') => {
    target.dispatchEvent(new KeyboardEvent('keydown', { code, key, bubbles: true }))
    target.dispatchEvent(new KeyboardEvent('keyup', { code, key, bubbles: true }))
  }

  /* ---------------- DOM ---------------- */
  const el = (cls, parent, text = '') => {
    const e = document.createElement('div')
    e.className = cls
    if (text) e.textContent = text
    parent.appendChild(e)
    return e
  }
  const layer = document.createElement('div')
  layer.id = 'touch-ui'
  document.body.appendChild(layer)

  const dpad = el('tc-dpad', layer)
  // Row-major 3x3. Diagonals show only while forward is held, as in Bedrock.
  const DPAD = [
    ['ul', '\u25e4'], ['up', '\u25b2'], ['ur', '\u25e5'],
    ['left', '\u25c0'], ['sneak', '\u25cf'], ['right', '\u25b6'],
    [null, ''], ['down', '\u25bc'], [null, ''],
  ]
  const dpadBtn = {}
  DPAD.forEach(([name, glyph], i) => {
    if (!name) return
    const b = el(name === 'ul' || name === 'ur' ? 'tc-btn tc-diag' : 'tc-btn', dpad, glyph)
    b.style.left = `calc(var(--tb) * ${i % 3})`
    b.style.top = `calc(var(--tb) * ${Math.floor(i / 3)})`
    dpadBtn[name] = b
  })
  const stick = el('tc-stick', layer)
  const knob = el('tc-knob', stick)

  const right = el('tc-right', layer)
  const jumpBtn = el('tc-btn', right, '\u2b06')
  jumpBtn.style.cssText = 'right:0;bottom:0;width:100%;height:50%'
  const flyUp = el('tc-btn hidden', right, '\u25b2')
  flyUp.style.cssText = 'right:0;top:0;width:100%;height:48%'
  const flyDown = el('tc-btn hidden', right, '\u25bc')
  flyDown.style.cssText = 'right:0;bottom:0;width:100%;height:48%'

  /*
   * Chat, pause, the inventory button, hotbar taps and the close button on
   * screens are mobileUi.js's (the same Pocket Edition places). This layer
   * sits UNDER them -- see the z-index note in style.js -- so their buttons
   * get their own taps and everything else falls through to here.
   */

  /* ---------------- measured boxes ---------------- */
  /*
   * Control and canvas boxes, measured once and kept until the layout can
   * have changed (resize, rotation, a layout option, a screen closing).
   * Every touchmove used to read them fresh, and a read right after the
   * previous move's class toggle forces a synchronous layout per move; a
   * held touch-aimed break read the canvas box every frame.
   */
  let rects = null
  const box = (k) => {
    if (!rects) {
      rects = {
        dpad: dpad.getBoundingClientRect(), stick: stick.getBoundingClientRect(),
        right: right.getBoundingClientRect(), canvas: noa.container.canvas.getBoundingClientRect(),
      }
    }
    return rects[k]
  }
  const remeasure = () => { rects = null }
  window.addEventListener('resize', remeasure, { passive: true })
  window.visualViewport?.addEventListener('resize', remeasure, { passive: true })

  /* ---------------- options ---------------- */
  function applyOptions() {
    rects = null
    dpad.style.display = opts.layout === 'dpad' ? '' : 'none'
    stick.style.display = opts.layout === 'joystick' ? '' : 'none'
    root.style.setProperty('--touch-crosshair', opts.aim === 'crosshair' ? 'block' : 'none')
  }
  applyOptions()

  // The settings live behind a pause-menu entry, where Options already lives.
  const pauseButtons = document.getElementById('pause-buttons')
  if (pauseButtons) {
    const row = document.createElement('div')
    row.className = 'button-row'
    const b = document.createElement('button')
    b.className = 'mc-button'
    b.id = 'touch-settings-open'
    b.textContent = 'Touch Controls...'
    b.addEventListener('click', openSettings)
    row.appendChild(b)
    pauseButtons.insertBefore(row, pauseButtons.lastElementChild)
  }
  function openSettings() {
    const wrap = document.createElement('div')
    wrap.id = 'touch-settings'
    wrap.innerHTML = `<div class="panel">
      <label>Movement <select data-k="layout"><option value="dpad">D-pad</option><option value="joystick">Joystick</option></select></label>
      <label>Aim <select data-k="aim"><option value="touch">Tap where you touch</option><option value="crosshair">Crosshair</option></select></label>
      <label>Look speed <input data-k="sensitivity" type="range" min="0.3" max="3" step="0.1"></label>
      <button class="mc-button">Done</button></div>`
    for (const input of wrap.querySelectorAll('[data-k]')) {
      input.value = String(opts[input.dataset.k])
      input.addEventListener('change', () => {
        const k = input.dataset.k
        setOption(k, k === 'sensitivity' ? Number(input.value) : input.value)
      })
    }
    wrap.querySelector('button').addEventListener('click', () => wrap.remove())
    document.body.appendChild(wrap)
  }

  /* ---------------- geometry ---------------- */

  const inRect = (r, x, y, pad = 0) =>
    r && r.width > 0 && x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad
  const hotbarEl = document.getElementById('hotbar')

  /*
   * Hold a hotbar slot to drop what is in it, Bedrock's gesture. mobileUi.js
   * selects the slot on the same touchstart; its stopPropagation does not
   * stop a second listener on the same element, so this one still runs.
   */
  let dropTimer = 0
  hotbarEl?.addEventListener('touchstart', () => {
    clearTimeout(dropTimer)
    dropTimer = setTimeout(() => { haptic(15); keyTap(document, 'KeyQ', 'q') }, DROP_HOLD_MS)
  }, { passive: true })
  for (const t of ['touchend', 'touchcancel', 'touchmove']) {
    hotbarEl?.addEventListener(t, () => clearTimeout(dropTimer), { passive: true })
  }

  /* ---------------- aim ---------------- */
  let aimDir = null
  const cam = noa.camera
  const ownDirection = cam.getDirection
  cam.getDirection = function () { return aimDir ?? ownDirection.call(this) }

  /** Unit world-space ray through screen point (x, y), from the camera's angles. */
  function screenRay(x, y, out = [0, 0, 0]) {
    const r = box('canvas')
    const t = Math.tan(noa.rendering.camera.fov / 2)
    const nx = ((x - r.left) / r.width * 2 - 1) * t * (r.width / r.height)
    const ny = (1 - (y - r.top) / r.height * 2) * t
    const h = cam.heading, p = cam.pitch
    const sh = Math.sin(h), chh = Math.cos(h), sp = Math.sin(p), cp = Math.cos(p)
    // forward + right * nx + up * ny; pitch is positive looking DOWN in noa.
    out[0] = sh * cp + chh * nx + sh * sp * ny
    out[1] = -sp + cp * ny
    out[2] = chh * cp - sh * nx + chh * sp * ny
    const len = Math.hypot(out[0], out[1], out[2])
    out[0] /= len; out[1] /= len; out[2] /= len
    return out
  }

  /** Distance along `dir` from the eye to AI Evan's box, or Infinity. */
  function evanHit(eye, dir) {
    if (!aiEvan || aiEvan.gone) return Infinity
    const p = aiEvan.position
    if (!p) return Infinity
    const lo = [p[0] - 0.5, p[1], p[2] - 0.5], hi = [p[0] + 0.5, p[1] + 2.0, p[2] + 0.5]
    let t0 = 0, t1 = TALK_REACH
    for (let i = 0; i < 3; i++) {
      if (Math.abs(dir[i]) < 1e-9) { if (eye[i] < lo[i] || eye[i] > hi[i]) return Infinity; continue }
      let a = (lo[i] - eye[i]) / dir[i], b = (hi[i] - eye[i]) / dir[i]
      if (a > b) [a, b] = [b, a]
      t0 = Math.max(t0, a); t1 = Math.min(t1, b)
      if (t0 > t1) return Infinity
    }
    return t0
  }

  /* ---------------- state ---------------- */
  let moveTouch = null    // { id, kind: 'dpad'|'stick' }
  let sneakToggled = false
  const rightTouches = new Map() // id -> action ('jump' | 'sneak')
  const world = new Map() // id -> { x0, y0, x, y, t0, mode, timer }
  let holdId = null

  const setDir = (f, b, l, r) => {
    press('forward', f); press('backward', b); press('left', l); press('right', r)
    dpadBtn.up.classList.toggle('on', f)
    dpadBtn.down.classList.toggle('on', b)
    dpadBtn.left.classList.toggle('on', l && !f)
    dpadBtn.right.classList.toggle('on', r && !f)
    dpadBtn.ul.classList.toggle('on', f && l)
    dpadBtn.ur.classList.toggle('on', f && r)
    // Bedrock shows the diagonals only while you are already going forward.
    dpad.classList.toggle('fwd', f)
  }

  function dpadMove(x, y) {
    const r = box('dpad')
    if (!inRect(r, x, y, 20)) { setDir(false, false, false, false); return }
    const col = Math.max(0, Math.min(2, Math.floor((x - r.left) / r.width * 3)))
    const row = Math.max(0, Math.min(2, Math.floor((y - r.top) / r.height * 3)))
    const name = DPAD[row * 3 + col][0]
    setDir(name === 'up' || name === 'ul' || name === 'ur', name === 'down',
      name === 'left' || name === 'ul', name === 'right' || name === 'ur')
  }

  function stickMove(x, y) {
    const r = box('stick')
    const R = r.width / 2
    let dx = (x - (r.left + R)) / R, dy = (y - (r.top + R)) / R
    const m = Math.hypot(dx, dy)
    if (m > 1) { dx /= m; dy /= m }
    knob.style.transform = `translate(${dx * R * 0.6}px, ${dy * R * 0.6}px)`
    const dead = m < 0.25
    setDir(!dead && dy < -0.38, !dead && dy > 0.38, !dead && dx < -0.38, !dead && dx > 0.38)
    // Pushing the stick to its rim while going forward sprints.
    press('sprint', !dead && m >= 0.95 && dy < -0.38)
  }

  function endMove() {
    moveTouch = null
    setDir(false, false, false, false)
    press('sprint', false)
    knob.style.transform = ''
  }

  function setSneakToggle(on) {
    sneakToggled = on
    dpadBtn.sneak.classList.toggle('on', on)
    syncSneak()
  }
  const syncSneak = () => {
    let down = sneakToggled
    for (const a of rightTouches.values()) if (a === 'sneak') down = true
    press('sneak', down)
  }

  /*
   * Turn the camera by a drag. Written straight to heading and pitch rather
   * than fed through pointerState.dx/dy: noa's camera has a "bugFix" that
   * throws away any frame whose dx is over 400 units and 4x the last one,
   * meant for a pointer-lock glitch, and a quick swipe on a slow frame
   * crosses it (WebKit did, every time). noa still recomputes the direction
   * vector on the next render, because sensitivityMultOutsidePointerlock is 1.
   * Gated on sensitivityMult, which inputLock zeroes while a screen is up.
   */
  function look(dxPx, dyPx) {
    if (!cam.sensitivityMult) return
    const rad = DEG_PER_PX * opts.sensitivity * Math.PI / 180
    const twoPi = 2 * Math.PI
    cam.heading = (((cam.heading + dxPx * rad) % twoPi) + twoPi) % twoPi
    const max = Math.PI / 2 - 0.001
    cam.pitch = Math.max(-max, Math.min(max, cam.pitch + dyPx * rad))
  }


  /* ---------------- world taps ---------------- */
  const touchAim = () => opts.aim === 'touch'

  /*
   * A hold breaks, unless the hand holds something you use by holding:
   * food and drinkable potions, which Bedrock eats or drinks while a finger
   * stays down anywhere on the world. food.js and potions.js both cancel the
   * moment alt-fire is up, so a tap could never finish one.
   */
  let holdAction = 'fire'
  function startHold(id) {
    const w = world.get(id)
    if (!w || holdId !== null) return
    w.mode = 'hold'
    holdId = id
    if (touchAim()) aimDir = screenRay(w.x, w.y, [0, 0, 0])
    haptic()
    holdAction = holdUses() ? 'alt-fire' : 'fire'
    press(holdAction, true)
  }

  function endHold() {
    press(holdAction, false)
    holdId = null
    aimDir = null
  }

  /**
   * A tap. AI Evan under the finger opens chat with him; anything else is a
   * right click on what the finger is over: open a table, use a travel sign,
   * place a block. The click waits one tick so noa has re-picked its target
   * along the finger's ray before interact.js reads `noa.targetedBlock`.
   */
  function tap(x, y) {
    const dir = touchAim() ? screenRay(x, y) : ownDirection.call(cam)
    const eye = [...cam.getTargetPosition()]
    const tEvan = evanHit(eye, dir)
    if (tEvan < Infinity) {
      const blk = noa.pick(null, dir, TALK_REACH)
      const tBlk = blk ? Math.hypot(blk.position[0] - eye[0], blk.position[1] - eye[1], blk.position[2] - eye[2]) : Infinity
      if (tEvan <= tBlk) { chat.open(''); return }
    }
    if (holdId !== null) return
    if (touchAim()) aimDir = dir
    noa.once('tick', () => {
      // A mob under the finger takes a hit (Bedrock's tap-to-attack);
      // mobs.js aims along getDirection, which is the finger's ray here.
      const action = mobs?.targeted?.() ? 'fire' : 'alt-fire'
      press(action, true)
      noa.once('tick', () => {
        press(action, false)
        if (holdId === null) aimDir = null
      })
    })
  }

  /* ---------------- touch routing ---------------- */
  function onStart(e) {
    e.preventDefault()
    for (const t of e.changedTouches) {
      const { clientX: x, clientY: y, identifier: id } = t
      if (layer.classList.contains('screen-open')) continue

      // Jump / fly buttons.
      if (inRect(box('right'), x, y, 12)) {
        let action = 'jump'
        if (flight?.flying) action = y > box('right').top + box('right').height / 2 ? 'sneak' : 'jump'
        rightTouches.set(id, action)
        haptic()
        if (action === 'sneak') syncSneak(); else press('jump', true)
        ;(action === 'sneak' ? flyDown : (flight?.flying ? flyUp : jumpBtn)).classList.add('on')
        continue
      }
      // Movement control.
      if (!moveTouch) {
        if (opts.layout === 'dpad' && inRect(box('dpad'), x, y, 8)) {
          moveTouch = { id, kind: 'dpad' }
          const r = box('dpad')
          const col = Math.floor((x - r.left) / r.width * 3), row = Math.floor((y - r.top) / r.height * 3)
          if (row === 1 && col === 1) { haptic(); setSneakToggle(!sneakToggled); continue }
          dpadMove(x, y)
          continue
        }
        if (opts.layout === 'joystick' && inRect(box('stick'), x, y, 30)) {
          moveTouch = { id, kind: 'stick' }
          stickMove(x, y)
          continue
        }
      }
      // Everything else is the world: look, tap, hold.
      const w = { x0: x, y0: y, x, y, t0: e.timeStamp, mode: 'pending', timer: 0 }
      w.timer = setTimeout(() => { if (w.mode === 'pending') startHold(id) }, HOLD_MS)
      world.set(id, w)
    }
  }

  function onMove(e) {
    e.preventDefault()
    for (const t of e.changedTouches) {
      const { clientX: x, clientY: y, identifier: id } = t
      if (moveTouch?.id === id) {
        if (moveTouch.kind === 'dpad') dpadMove(x, y); else stickMove(x, y)
        continue
      }
      const w = world.get(id)
      if (!w) continue
      const dx = x - w.x, dy = y - w.y
      w.x = x; w.y = y
      if (w.mode === 'pending' && Math.hypot(x - w.x0, y - w.y0) > MOVE_SLOP) {
        w.mode = 'look'
        clearTimeout(w.timer)
        look(x - w.x0, y - w.y0) // the slop itself counts, so small turns are not lost
        continue
      }
      if (w.mode === 'look') look(dx, dy)
      else if (w.mode === 'hold') {
        // Touch aim: the break follows the finger. Crosshair aim: drag looks.
        if (touchAim()) aimDir = screenRay(x, y, aimDir ?? [0, 0, 0])
        else look(dx, dy)
      }
    }
  }

  function onEnd(e) {
    e.preventDefault()
    for (const t of e.changedTouches) {
      const id = t.identifier
      if (moveTouch?.id === id) { endMove(); continue }
      if (rightTouches.has(id)) {
        const a = rightTouches.get(id)
        rightTouches.delete(id)
        if (a === 'jump' && ![...rightTouches.values()].includes('jump')) press('jump', false)
        syncSneak()
        for (const b of [jumpBtn, flyUp, flyDown]) b.classList.remove('on')
        continue
      }
      const w = world.get(id)
      if (!w) continue
      world.delete(id)
      clearTimeout(w.timer)
      /*
       * A finger that lifted before HOLD_MS is a tap, by the events' own
       * clocks, even if the hold timer got to run first. On a slow frame the
       * timer and the touchend are both queued behind it and the timer can
       * win, which turned a quick tap (open a chest, pour a bucket) into a
       * fraction of a break that did nothing.
       */
      const quick = e.type === 'touchend' && e.timeStamp - w.t0 < HOLD_MS
      if (w.mode === 'hold' && holdId === id) {
        const used = holdAction === 'alt-fire'
        endHold()
        if (quick && !used) tap(w.x, w.y)
      } else if (w.mode === 'pending' && e.type === 'touchend') tap(w.x, w.y)
    }
  }

  function cancelAll() {
    for (const w of world.values()) clearTimeout(w.timer)
    world.clear(); rightTouches.clear()
    if (holdId !== null) endHold()
    if (moveTouch) endMove()
    releaseAll()
    aimDir = null
    // The sneak toggle survives a menu, as Bedrock's does.
    if (sneakToggled) press('sneak', true)
  }

  layer.addEventListener('touchstart', onStart, { passive: false })
  layer.addEventListener('touchmove', onMove, { passive: false })
  layer.addEventListener('touchend', onEnd, { passive: false })
  layer.addEventListener('touchcancel', onEnd, { passive: false })
  layer.addEventListener('contextmenu', (e) => e.preventDefault())
  // iOS Safari's own pinch gesture, which ignores touch-action on the page.
  document.addEventListener('gesturestart', (e) => e.preventDefault(), { passive: false })
  document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false })

  /* ---------------- per-frame sync ---------------- */
  let wasOpen = false, wasFlying = false
  noa.on('beforeRender', () => {
    const open = inputLock.locked || !!document.getElementById('touch-settings')
    if (open !== wasOpen) {
      wasOpen = open
      layer.classList.toggle('screen-open', open)
      rects = null
      if (open) cancelAll()
    }
    const flying = !!flight?.flying
    if (flying !== wasFlying) {
      wasFlying = flying
      jumpBtn.classList.toggle('hidden', flying)
      flyUp.classList.toggle('hidden', !flying)
      flyDown.classList.toggle('hidden', !flying)
      // Bedrock drops the sneak toggle on take-off; otherwise you sink forever.
      if (flying && sneakToggled) setSneakToggle(false)
    }
    // A touch-aimed hold has to follow the finger while the camera turns too.
    if (holdId !== null && touchAim()) {
      const w = world.get(holdId)
      if (w) screenRay(w.x, w.y, aimDir)
    }
  })

  const api = {
    get options() { return { ...opts } },
    setOption,
    get held() { return [...held] },
    get aiming() { return aimDir !== null },
    /** The finger's world ray while a tap or hold is live, else null. */
    get aimRay() { return aimDir },
    get sneakToggled() { return sneakToggled },
    screenRay,
  }
  if (window.game) window.game.touch = api
  return api
}
