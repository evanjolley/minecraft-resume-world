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

export function installTouch(noa, { inputLock, menu, chat, inventory, aiEvan, flight }) {
  const root = document.documentElement
  root.classList.add('touch')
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

  /* ---------------- pointer lock off, look on ---------------- */
  noa.container.setPointerLock = () => {}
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
    const b = el('tc-btn', dpad, glyph)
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

  const invBtn = el('tc-btn tc-inv', layer, '\u2026')

  const top = el('tc-top', layer)
  const chatBtn = el('tc-btn', top, '\u{1F4AC}')
  const pauseBtn = el('tc-btn', top, 'II')
  const backBtn = el('tc-btn hidden', top, '\u2715')

  /* ---------------- options ---------------- */
  function applyOptions() {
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

  function placeInventoryButton() {
    const r = hotbarEl?.getBoundingClientRect()
    if (!r || !r.width) { invBtn.style.display = 'none'; return }
    invBtn.style.display = ''
    invBtn.style.left = `${r.right + 6}px`
    invBtn.style.top = `${r.top + (r.height - 44) / 2}px`
  }

  /* ---------------- aim ---------------- */
  let aimDir = null
  const cam = noa.camera
  const ownDirection = cam.getDirection
  cam.getDirection = function () { return aimDir ?? ownDirection.call(this) }

  /** Unit world-space ray through screen point (x, y), from the camera's angles. */
  function screenRay(x, y, out = [0, 0, 0]) {
    const r = noa.container.canvas.getBoundingClientRect()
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
  const hotbarTouches = new Map() // id -> { slot, timer, dropped }

  const setDir = (f, b, l, r) => {
    press('forward', f); press('backward', b); press('left', l); press('right', r)
    dpadBtn.up.classList.toggle('on', f)
    dpadBtn.down.classList.toggle('on', b)
    dpadBtn.left.classList.toggle('on', l && !f)
    dpadBtn.right.classList.toggle('on', r && !f)
    dpadBtn.ul.classList.toggle('on', f && l)
    dpadBtn.ur.classList.toggle('on', f && r)
  }

  function dpadMove(x, y) {
    const r = dpad.getBoundingClientRect()
    if (!inRect(r, x, y, 20)) { setDir(false, false, false, false); return }
    const col = Math.max(0, Math.min(2, Math.floor((x - r.left) / r.width * 3)))
    const row = Math.max(0, Math.min(2, Math.floor((y - r.top) / r.height * 3)))
    const name = DPAD[row * 3 + col][0]
    setDir(name === 'up' || name === 'ul' || name === 'ur', name === 'down',
      name === 'left' || name === 'ul', name === 'right' || name === 'ur')
  }

  function stickMove(x, y) {
    const r = stick.getBoundingClientRect()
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

  function look(dxPx, dyPx) {
    const mult = cam.sensitivityMult
    if (!mult) return // a screen holds input (inputLock zeroes this)
    const conv = 0.0066 * Math.PI / 180
    const rad = DEG_PER_PX * opts.sensitivity * Math.PI / 180
    const ps = noa.inputs.pointerState
    ps.dx += dxPx * rad / (cam.sensitivityX * mult * conv)
    ps.dy += dyPx * rad / (cam.sensitivityY * mult * conv)
  }

  /* ---------------- world taps ---------------- */
  const touchAim = () => opts.aim === 'touch'

  function startHold(id) {
    const w = world.get(id)
    if (!w || holdId !== null) return
    w.mode = 'hold'
    holdId = id
    if (touchAim()) aimDir = screenRay(w.x, w.y, [0, 0, 0])
    press('fire', true)
  }

  function endHold() {
    press('fire', false)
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
      press('alt-fire', true)
      noa.once('tick', () => {
        press('alt-fire', false)
        if (holdId === null) aimDir = null
      })
    })
  }

  /* ---------------- touch routing ---------------- */
  function hotbarSlot(x, y) {
    const r = hotbarEl?.getBoundingClientRect()
    if (!inRect(r, x, y, 4) || !r.width) return -1
    return Math.max(0, Math.min(8, Math.floor((x - r.left) / r.width * 9)))
  }

  function onStart(e) {
    e.preventDefault()
    for (const t of e.changedTouches) {
      const { clientX: x, clientY: y, identifier: id } = t
      // The top bar works even while a screen is up.
      if (inRect(top.getBoundingClientRect(), x, y, 4)) {
        if (inRect(backBtn.getBoundingClientRect(), x, y, 4) && !backBtn.classList.contains('hidden')) back()
        else if (inRect(pauseBtn.getBoundingClientRect(), x, y, 4)) { releaseAll(); menu.open() }
        else if (inRect(chatBtn.getBoundingClientRect(), x, y, 4)) { releaseAll(); chat.open('') }
        continue
      }
      if (layer.classList.contains('screen-open')) continue

      const slot = hotbarSlot(x, y)
      if (slot >= 0) {
        inventory.select(slot)
        const h = { slot, dropped: false }
        h.timer = setTimeout(() => { h.dropped = true; keyTap(document, 'KeyQ', 'q') }, DROP_HOLD_MS)
        hotbarTouches.set(id, h)
        continue
      }
      if (invBtn.style.display !== 'none' && inRect(invBtn.getBoundingClientRect(), x, y, 6)) {
        releaseAll()
        keyTap(window, 'KeyE', 'e')
        continue
      }
      // Jump / fly buttons.
      if (inRect(right.getBoundingClientRect(), x, y, 12)) {
        let action = 'jump'
        if (flight?.flying) action = y > right.getBoundingClientRect().top + right.offsetHeight / 2 ? 'sneak' : 'jump'
        rightTouches.set(id, action)
        if (action === 'sneak') syncSneak(); else press('jump', true)
        ;(action === 'sneak' ? flyDown : (flight?.flying ? flyUp : jumpBtn)).classList.add('on')
        continue
      }
      // Movement control.
      if (!moveTouch) {
        if (opts.layout === 'dpad' && inRect(dpad.getBoundingClientRect(), x, y, 8)) {
          moveTouch = { id, kind: 'dpad' }
          const r = dpad.getBoundingClientRect()
          const col = Math.floor((x - r.left) / r.width * 3), row = Math.floor((y - r.top) / r.height * 3)
          if (row === 1 && col === 1) { setSneakToggle(!sneakToggled); continue }
          dpadMove(x, y)
          continue
        }
        if (opts.layout === 'joystick' && inRect(stick.getBoundingClientRect(), x, y, 30)) {
          moveTouch = { id, kind: 'stick' }
          stickMove(x, y)
          continue
        }
      }
      // Everything else is the world: look, tap, hold.
      const w = { x0: x, y0: y, x, y, t0: performance.now(), mode: 'pending', timer: 0 }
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
      const h = hotbarTouches.get(id)
      if (h) { clearTimeout(h.timer); hotbarTouches.delete(id); continue }
      const w = world.get(id)
      if (!w) continue
      world.delete(id)
      clearTimeout(w.timer)
      if (w.mode === 'hold' && holdId === id) endHold()
      else if (w.mode === 'pending' && e.type === 'touchend') tap(w.x, w.y)
    }
  }

  function back() {
    if (menu.isOpen) menu.close()
    else keyTap(document, 'Escape', 'Escape')
  }

  function cancelAll() {
    for (const w of world.values()) clearTimeout(w.timer)
    for (const h of hotbarTouches.values()) clearTimeout(h.timer)
    world.clear(); hotbarTouches.clear(); rightTouches.clear()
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
  let wasOpen = false, wasFlying = false, layoutAt = 0
  noa.on('beforeRender', () => {
    const open = inputLock.locked || !!document.getElementById('touch-settings')
    if (open !== wasOpen) {
      wasOpen = open
      layer.classList.toggle('screen-open', open)
      backBtn.classList.toggle('hidden', !open)
      pauseBtn.classList.toggle('hidden', open)
      chatBtn.classList.toggle('hidden', open)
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
    const now = performance.now()
    if (now - layoutAt > 500) { layoutAt = now; placeInventoryButton() }
  })

  const api = {
    get options() { return { ...opts } },
    setOption,
    get held() { return [...held] },
    get aiming() { return aimDir !== null },
    get sneakToggled() { return sneakToggled },
    screenRay,
  }
  if (window.game) window.game.touch = api
  return api
}
