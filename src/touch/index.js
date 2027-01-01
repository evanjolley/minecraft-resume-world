import { TOUCH_CSS } from './style.js'

// Touch controls laid out like Bedrock's phone defaults; lazy-loaded only on `pointer: coarse`.
// Buttons dispatch synthetic keydown/keyup for virtual key codes bound to existing noa actions, so desktop
// rules (double-tap sprint, flight, hold to break) run unchanged; writing inputs.state would skip the events.
// In touch aim mode noa.camera.getDirection is wrapped to return the finger's ray.
// One full-screen layer hit-tests by position because touch events stay with their starting element.

const VIRTUAL = {
  forward: 'TouchForward', backward: 'TouchBackward', left: 'TouchLeft', right: 'TouchRight',
  jump: 'TouchJump', sneak: 'TouchSneak', sprint: 'TouchSprint',
  fire: 'TouchFire', 'alt-fire': 'TouchAltFire',
}

const STORE_KEY = 'world.touch.v1'
const DEFAULTS = { layout: 'dpad', aim: 'touch', sensitivity: 1 }

const MOVE_SLOP = 10
const HOLD_MS = 280
const DROP_HOLD_MS = 450
const DEG_PER_PX = 0.25
const TALK_REACH = 6

export function installTouch(noa, { inputLock, chat, aiEvan, flight, haptic = () => {}, holdUses = () => false }) {
  const root = document.documentElement
  const style = document.createElement('style')
  style.textContent = TOUCH_CSS
  document.head.appendChild(style)

  let opts = { ...DEFAULTS }
  try { Object.assign(opts, JSON.parse(localStorage.getItem(STORE_KEY) || '{}')) } catch { /* corrupt: defaults */ }
  const setOption = (k, v) => {
    opts[k] = v
    try { localStorage.setItem(STORE_KEY, JSON.stringify(opts)) } catch { /* private mode */ }
    applyOptions()
  }

  // noa zeroes look input outside pointer lock unless this is 1.
  noa.camera.sensitivityMultOutsidePointerlock = 1

  const held = new Set()
  // The touch's own time while a touch handler runs. physics.js times double taps (flight, sprint) by
  // the key event's timeStamp, and a KeyboardEvent built here would otherwise carry the time this
  // handler ran, which a long frame pushes late: a quick double tap would read as two slow taps.
  let touchTime = null
  const timed = (fn) => (e) => {
    touchTime = e.timeStamp
    try { fn(e) } finally { touchTime = null }
  }
  function press(action, down) {
    const code = VIRTUAL[action]
    // Re-bind each press: inventory.js and Key Binds call unbind(), which strips our codes too.
    if (!noa.inputs._keyBindmap[code]?.includes(action)) noa.inputs.bind(action, code)
    if (held.has(action) === down) return
    if (down) held.add(action); else held.delete(action)
    const ev = new KeyboardEvent(down ? 'keydown' : 'keyup', { code })
    if (touchTime !== null) Object.defineProperty(ev, 'timeStamp', { value: touchTime })
    window.dispatchEvent(ev)
  }
  const releaseAll = () => { for (const a of [...held]) press(a, false) }
  /** A real key's press for listeners that are not noa bindings (Q, E, Escape). */
  const keyTap = (target, code, key = '') => {
    target.dispatchEvent(new KeyboardEvent('keydown', { code, key, bubbles: true }))
    target.dispatchEvent(new KeyboardEvent('keyup', { code, key, bubbles: true }))
  }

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

  // Chat, pause, inventory and hotbar taps belong to mobileUi.js, layered above this one (see style.js).

  // Boxes are measured once per layout change; reading them on every touchmove forced a layout per move.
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

  function applyOptions() {
    rects = null
    dpad.style.display = opts.layout === 'dpad' ? '' : 'none'
    stick.style.display = opts.layout === 'joystick' ? '' : 'none'
    root.style.setProperty('--touch-crosshair', opts.aim === 'crosshair' ? 'block' : 'none')
  }
  applyOptions()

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

  const inRect = (r, x, y, pad = 0) =>
    r && r.width > 0 && x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad
  const hotbarEl = document.getElementById('hotbar')

  // Hold a hotbar slot to drop (Bedrock). mobileUi.js's stopPropagation does not stop this second listener.
  let dropTimer = 0
  hotbarEl?.addEventListener('touchstart', () => {
    clearTimeout(dropTimer)
    dropTimer = setTimeout(() => { haptic(15); keyTap(document, 'KeyQ', 'q') }, DROP_HOLD_MS)
  }, { passive: true })
  for (const t of ['touchend', 'touchcancel', 'touchmove']) {
    hotbarEl?.addEventListener(t, () => clearTimeout(dropTimer), { passive: true })
  }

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
    // Pitch is positive looking down in noa.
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

  // Write heading and pitch directly: noa's camera discards a frame whose dx is over 400 and 4x the last,
  // which a fast swipe on a slow frame trips. Gated on sensitivityMult, which inputLock zeroes.
  function look(dxPx, dyPx) {
    if (!cam.sensitivityMult) return
    const rad = DEG_PER_PX * opts.sensitivity * Math.PI / 180
    const twoPi = 2 * Math.PI
    cam.heading = (((cam.heading + dxPx * rad) % twoPi) + twoPi) % twoPi
    const max = Math.PI / 2 - 0.001
    cam.pitch = Math.max(-max, Math.min(max, cam.pitch + dyPx * rad))
  }


  const touchAim = () => opts.aim === 'touch'

  // Food and drinkable potions are used by holding (Bedrock); otherwise a hold breaks.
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

  /** A tap: talk to AI Evan, or right-click what the finger is over, one tick later so noa has re-picked. */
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
      const action = 'alt-fire'
      press(action, true)
      noa.once('tick', () => {
        press(action, false)
        if (holdId === null) aimDir = null
      })
    })
  }

  function onStart(e) {
    e.preventDefault()
    for (const t of e.changedTouches) {
      const { clientX: x, clientY: y, identifier: id } = t
      if (layer.classList.contains('screen-open')) continue

      if (inRect(box('right'), x, y, 12)) {
        let action = 'jump'
        if (flight?.flying) action = y > box('right').top + box('right').height / 2 ? 'sneak' : 'jump'
        rightTouches.set(id, action)
        haptic()
        if (action === 'sneak') syncSneak(); else press('jump', true)
        ;(action === 'sneak' ? flyDown : (flight?.flying ? flyUp : jumpBtn)).classList.add('on')
        continue
      }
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
      // Judge tap vs hold by event timestamps; on a slow frame the hold timer can fire first.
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
    if (sneakToggled) press('sneak', true)
  }

  layer.addEventListener('touchstart', timed(onStart), { passive: false })
  layer.addEventListener('touchmove', timed(onMove), { passive: false })
  layer.addEventListener('touchend', timed(onEnd), { passive: false })
  layer.addEventListener('touchcancel', timed(onEnd), { passive: false })
  layer.addEventListener('contextmenu', (e) => e.preventDefault())
  // iOS Safari pinch ignores touch-action.
  document.addEventListener('gesturestart', (e) => e.preventDefault(), { passive: false })
  document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false })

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
      // Bedrock drops the sneak toggle on take-off.
      if (flying && sneakToggled) setSneakToggle(false)
    }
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
    get aimRay() { return aimDir },
    get sneakToggled() { return sneakToggled },
    screenRay,
  }
  if (window.game) window.game.touch = api
  return api
}
