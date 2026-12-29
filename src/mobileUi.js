/*
 * The phone layer for the GUI: layout, chat over the keyboard, tappable
 * screens, and the app-lifecycle chores a phone hands a web page.
 *
 * Touch devices only. installMobileUi returns null on a desktop before it
 * touches anything, and every rule in the stylesheet below is scoped under
 * html.touch (set by touchUi.js), so the desktop game is byte-for-byte the
 * game it was. Movement, looking and breaking are src/touch/'s, not this
 * file's: this one owns what sits ON TOP of the world.
 *
 * Shape of it: the screens were written for a mouse, and their mouse code is
 * right, so rather than teach every screen about fingers this translates a
 * tap into the mouse events those screens already understand. Rejected:
 * pointer events in every screen, which would touch a dozen desktop-tested
 * handlers to fix a problem one translator solves.
 */
import { TOUCH_UI, IS_IOS } from './touchUi.js'

const CSS = `
/* The insets as variables, so a test (which has no notch) can set them. */
html.touch { --sa-top: env(safe-area-inset-top); --sa-right: env(safe-area-inset-right);
  --sa-bottom: env(safe-area-inset-bottom); --sa-left: env(safe-area-inset-left); }
html.touch, html.touch body { height: 100dvh; overscroll-behavior: none; touch-action: none;
  -webkit-touch-callout: none; -webkit-tap-highlight-color: transparent; -webkit-text-size-adjust: 100%; }
html.touch input { -webkit-user-select: text; user-select: text; -webkit-touch-callout: default; }
html.touch #hud { bottom: calc(6px + var(--sa-bottom)); }
html.touch #hotbar { pointer-events: auto; }
/* The log lives top-left, Pocket Edition's corner, where it clears the
   hearts and the corner buttons; opened, it sits on the input bar. */
/* zoom scales offsets too, hence every length divided back out by 0.75. */
html.touch #chat { left: calc(var(--sa-left) / 0.75); width: calc((50vw - 64px - var(--sa-left)) / 0.75) !important;
  top: calc((8px + var(--sa-top)) / 0.75); bottom: auto !important; justify-content: flex-start; zoom: 0.75; }
html.touch body:has(#chat-bar:not(.hidden)) #hud { display: none; }
html.touch #chat.focused { width: min(664px, calc(100vw - var(--sa-left) - var(--sa-right))) !important; }
html.touch #chat, html.touch #chat-bar { transition: none; }
html.touch #chat-bar { left: calc(4px + var(--sa-left)) !important;
  right: calc(4px + var(--sa-right)) !important;
  bottom: calc(4px + max(var(--kb, 0px), var(--sa-bottom))) !important;
  height: 40px !important; padding-right: 72px; box-sizing: border-box; }
html.touch #chat-input { font-size: 18px !important; line-height: 40px !important; }
html.touch #chat-caret { display: none; }
html.touch #chat-input { caret-color: #e0e0e0; }
html.touch body:has(#chat-bar:not(.hidden)) #chat { top: auto; justify-content: flex-end; zoom: 1; left: var(--sa-left);
  bottom: calc(52px + max(var(--kb, 0px), var(--sa-bottom))) !important; }
/* Opaque on phones: with the keyboard up the box lands on the chat log, and
   desktop's 82% black let the log's yellow lines read through the commands. */
html.touch #chat-suggest { pointer-events: auto !important; background: #000 !important; }
html.touch #chat-suggest .chat-suggestion { line-height: 32px; min-width: 96px; }
#m-send { position: absolute; right: 0; top: 0; bottom: 0; width: 68px; }
html.touch #coords { left: calc(10px + var(--sa-left)); }
html.touch #effects { right: var(--sa-right); top: var(--sa-top); }

/* Pocket Edition's corner buttons. Hidden whenever a screen owns the view. */
#m-top { position: fixed; z-index: 7; top: calc(6px + var(--sa-top));
  left: 50%; transform: translateX(-50%); display: flex; gap: 8px; }
.m-btn { width: 44px; height: 44px; padding: 0; box-sizing: border-box; display: grid; place-items: center;
  background: rgba(0,0,0,0.45); border: 2px solid rgba(255,255,255,0.55); color: #fff;
  font: inherit; font-size: 18px; line-height: 1; text-shadow: 2px 2px 0 #3f3f3f; touch-action: manipulation; }
.m-btn:active { background: rgba(255,255,255,0.3); }
.m-pause::before { content: ''; width: 14px; height: 16px; border-left: 5px solid #fff; border-right: 5px solid #fff; box-sizing: border-box; }
.m-chat::before { content: ''; width: 20px; height: 14px; background: #fff;
  clip-path: polygon(0 0, 100% 0, 100% 72%, 40% 72%, 18% 100%, 22% 72%, 0 72%); }
body.inv-open #m-top, body.menu-open #m-top, body.sign-open #m-top,
body:has(#chat-bar:not(.hidden)) #m-top { display: none; }
#m-inv { position: absolute; left: 100%; bottom: 0; margin-left: 4px; width: 44px; height: 44px; pointer-events: auto; }
#m-inv::before { content: '\\2026'; font-size: 22px; }
body.inv-open #m-inv { display: none; }

/* The way out of a container screen, where a desktop has Escape and E. */
#m-close { position: fixed; z-index: 32; display: none;
  top: calc(8px + var(--sa-top)); right: calc(8px + var(--sa-right)); }
#m-close::before { content: '\\2715'; font-size: 20px; }
body.inv-open #m-close, body:has(#chat-bar:not(.hidden)) #m-close { display: grid; }

/* Container panels shrink to fit a short landscape screen; js sets --fit. */
html.touch #inv-panel, html.touch #craft-panel, html.touch #furnace-panel,
html.touch #chest-panel, html.touch #creative-panel { transform: scale(var(--fit, 1)); }
html.touch #creative-search { font-size: 16px; }

html.touch #options .opt-content, html.touch #profile { touch-action: pan-y; overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch; }
html.touch .mc-button { touch-action: manipulation; }
/* The pause grid is taller than a landscape phone; js fits it (--pause-fit). */
html.touch #pause h1 { top: calc(10px + var(--sa-top)); }
html.touch #pause-buttons { transform: translateX(-50%) scale(var(--pause-fit, 1)); transform-origin: top center; }
html.touch .mc-slider { touch-action: none; }
html.touch #sign-edit-panel { margin-bottom: 0; }
html.touch .sign-edit-line { font-size: 16px; }

/* The rotate prompt: a phone outline that turns to landscape between two
   curved arrows, on a loop, like the prompts in Reels. SVG and CSS only. */
#m-rotate { position: fixed; inset: 0; z-index: 100; display: none; place-items: center;
  background: radial-gradient(ellipse at center, #1d2129 0%, #0b0d10 70%); color: #e8e6e3; }
#m-rotate .m-rot-box { display: grid; justify-items: center; gap: 18px; }
#m-rotate svg { width: 132px; height: 132px; overflow: visible; shape-rendering: crispEdges; }
#m-rotate .m-rot-phone { transform-box: view-box; transform-origin: 60px 60px; animation: m-turn 2.8s cubic-bezier(.65,0,.35,1) infinite; }
#m-rotate .m-rot-arrows { transform-box: view-box; transform-origin: 60px 60px; animation: m-arrows 2.8s ease-in-out infinite; }
#m-rotate p { margin: 0; font-size: 16px; text-shadow: 2px 2px 0 #3f3f3f; letter-spacing: 0.5px; }
@keyframes m-turn { 0%, 22% { transform: rotate(0) } 52%, 82% { transform: rotate(90deg) }
  92% { transform: rotate(90deg); opacity: 0 } 93% { transform: rotate(0); opacity: 0 } 100% { transform: rotate(0); opacity: 1 } }
@keyframes m-arrows { 0%, 12% { opacity: 0; transform: rotate(-30deg) } 26% { opacity: 1 }
  52% { opacity: 1; transform: rotate(20deg) } 64%, 100% { opacity: 0; transform: rotate(20deg) } }
@media (orientation: portrait) { html.touch #m-rotate { display: grid; } }
@media (prefers-reduced-motion: reduce) { #m-rotate .m-rot-phone { animation: none; transform: rotate(90deg); }
  #m-rotate .m-rot-arrows { animation: none; opacity: 1; } }
`

/* 120 x 120: two curved arrows around a phone outline (speaker slot, home bar). */
const ROTATE_ART = `<svg viewBox="0 0 120 120" aria-hidden="true">
<g class="m-rot-arrows" fill="none" stroke="#ffff55" stroke-width="5" stroke-linecap="square">
<path d="M22 44 A42 42 0 0 1 72 18"/><path d="M64 10 L74 18 L64 26" stroke-linejoin="miter"/>
<path d="M98 76 A42 42 0 0 1 48 102"/><path d="M56 110 L46 102 L56 94" stroke-linejoin="miter"/>
</g>
<g class="m-rot-phone">
<rect x="40" y="24" width="40" height="72" rx="6" fill="#0b0d10" stroke="#e8e6e3" stroke-width="5"/>
<rect x="46" y="33" width="28" height="52" fill="#3a6fb0"/><rect x="46" y="70" width="28" height="15" fill="#5d9b3a"/>
<rect x="46" y="76" width="28" height="9" fill="#7a5631"/><rect x="54" y="28" width="12" height="2" fill="#e8e6e3"/>
<rect x="53" y="89" width="14" height="3" fill="#e8e6e3"/>
</g></svg>`

const TAP_SLOP = 10          // px a finger may wander and still be a tap
const HOLD_MS = 350          // a held tap is a right click: half a stack, or one item
const HOTBAR_GUI_W = 182, HOTBAR_INSET = 1, HOTBAR_PITCH = 20
const SCREENS = '#inventory, #crafting, #furnace, #chest, #creative'
const PANELS = ['inv-panel', 'craft-panel', 'furnace-panel', 'chest-panel', 'creative-panel']

/* Android only: iOS has no navigator.vibrate, and asking is free. */
const haptic = (ms = 8) => { try { navigator.vibrate?.(ms) } catch { /* not allowed */ } }

const el = (tag, props = {}, parent = document.body) => {
  const e = Object.assign(document.createElement(tag), props)
  parent.appendChild(e)
  return e
}

const key = (code) => document.dispatchEvent(new KeyboardEvent('keydown', { key: code, code, bubbles: true, cancelable: true }))

export function installMobileUi(game) {
  if (!TOUCH_UI) return null
  const { chat, menu, inventory, inventoryScreen, sounds, inputLock } = game

  el('style', { id: 'mobile-ui-css', textContent: CSS }, document.head)

  /*
   * No pointer lock on a phone. Every screen's close path asks for it back
   * (menu.js requestLockPersistently), and on a browser without the API that
   * call throws halfway through closing the screen. A no-op on the game
   * element keeps those paths running unchanged; `hasPointerLock` stays
   * false, which is the truth.
   */
  const gameEl = document.getElementById('game')
  gameEl.requestPointerLock = () => Promise.resolve()

  /* ---- viewport: the keyboard, the URL bar, rotation ---- */

  /*
   * --kb is how much of the layout viewport the on-screen keyboard covers.
   * iOS does not shrink the layout viewport for the keyboard, only the
   * VISUAL one, and may pan it too; the bottom of what you can see is
   * offsetTop + height in layout coordinates. Android resizes both, which
   * makes this 0 there and the plain bottom anchor right on its own.
   */
  const vv = window.visualViewport
  const root = document.documentElement
  const placeViewport = () => {
    const kb = vv ? Math.max(0, window.innerHeight - (vv.offsetTop + vv.height)) : 0
    root.style.setProperty('--kb', `${Math.round(kb)}px`)
  }
  vv?.addEventListener('resize', placeViewport)
  vv?.addEventListener('scroll', placeViewport)
  window.addEventListener('resize', placeViewport)
  placeViewport()
  // iOS scrolls the document to bring a focused field into view even with
  // overflow hidden, and leaves it scrolled after the keyboard goes.
  document.addEventListener('focusout', () => setTimeout(() => {
    if (!document.activeElement || document.activeElement === document.body) window.scrollTo(0, 0)
    placeViewport()
  }, 50))

  /* ---- rotate prompt ---- */
  const rotate = el('div', { id: 'm-rotate' })
  rotate.setAttribute('role', 'alert')
  el('div', { className: 'm-rot-box', innerHTML: ROTATE_ART + '<p>Rotate your phone to play</p>' }, rotate)

  /* ---- corner buttons and the hotbar ---- */
  const top = el('div', { id: 'm-top' })
  const btn = (cls, label, parent, onTap) => {
    const b = el('button', { className: `m-btn ${cls}`, ariaLabel: label, type: 'button' }, parent)
    b.addEventListener('click', (e) => { e.preventDefault(); haptic(); onTap() })
    return b
  }
  btn('m-chat', 'Chat', top, () => chat.open(''))  // inside the tap, so the keyboard opens
  btn('m-pause', 'Pause', top, () => menu.open())
  const invBtn = btn('m-inv', 'Inventory', document.getElementById('hud'), () => inventoryScreen.setOpen(true))
  invBtn.id = 'm-inv'
  const closeBtn = btn('m-close', 'Close', document.body, () => {
    if (chat.isOpen) chat.close()
    else key('Escape')
  })
  closeBtn.id = 'm-close'

  // Tapping a hotbar slot selects it, Pocket Edition's way.
  const hotbar = document.getElementById('hotbar')
  hotbar.addEventListener('touchstart', (e) => {
    e.preventDefault(); e.stopPropagation()
    const t = e.changedTouches[0]
    const box = hotbar.getBoundingClientRect()
    const gx = ((t.clientX - box.left) / box.width) * HOTBAR_GUI_W
    const i = Math.floor((gx - HOTBAR_INSET) / HOTBAR_PITCH)
    if (i >= 0 && i < 9 && i !== inventory.selected) { inventory.select(i); haptic() }
  }, { passive: false })

  /* ---- chat: send button, tappable suggestions ---- */
  const bar = document.getElementById('chat-bar')
  const input = document.getElementById('chat-input')
  const send = el('button', { id: 'm-send', className: 'mc-button', type: 'button', textContent: 'Send' }, bar)
  // Chat's own Enter handler does the sending, and closes the bar, which
  // drops the keyboard on its own. Not cancelling pointerdown to keep focus:
  // WebKit then never delivers the click.
  send.addEventListener('click', (e) => {
    e.preventDefault()
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }))
  })
  bar.addEventListener('pointerdown', (e) => {
    const row = e.target.closest?.('.chat-suggestion')
    if (!row) return
    e.preventDefault()
    // Replace the token being typed, the same splice chat.js's Tab does.
    const v = input.value
    const start = Math.max(v.lastIndexOf(' ') + 1, v.startsWith('/') && !v.includes(' ') ? 1 : 0)
    input.value = v.slice(0, start) + row.textContent + ' '
    input.setSelectionRange(input.value.length, input.value.length)
    input.dispatchEvent(new Event('input', { bubbles: true }))
    haptic()
  })

  /* ---- screens: a tap is a click, a held tap a right click ---- */

  /*
   * Native tap-to-mouse emulation is not good enough for these screens: iOS
   * treats the first tap on anything whose mouseover changes the page (the
   * item tooltip) as a hover and never sends the click, and both engines
   * withhold mouse events after a long press. So the screens get their own
   * translation and the native one is cancelled with preventDefault on
   * touchend. Inputs (creative search) and buttons keep the native path.
   */
  let tap = null
  const mouse = (type, target, x, y, button = 0) => target.dispatchEvent(new MouseEvent(type, {
    bubbles: true, cancelable: true, clientX: x, clientY: y, button, buttons: button === 2 ? 2 : 1, view: window,
  }))
  const passThrough = (t) => t.closest('input, textarea, button, a, .mc-slider')
  document.addEventListener('touchstart', (e) => {
    const t = e.target
    if (!(t instanceof Element) || !t.closest(SCREENS) || passThrough(t)) return
    const p = e.changedTouches[0]
    tap = { x: p.clientX, y: p.clientY, lastY: p.clientY, at: performance.now(), moved: false, held: false, target: t }
    tap.timer = setTimeout(() => {
      if (!tap || tap.moved) return
      tap.held = true
      haptic(15)
      click(tap, 2)
    }, HOLD_MS)
  }, { passive: true, capture: true })
  document.addEventListener('touchmove', (e) => {
    if (!tap) return
    const p = e.changedTouches[0]
    if (Math.hypot(p.clientX - tap.x, p.clientY - tap.y) > TAP_SLOP) tap.moved = true
    // A drag over the creative list scrolls it, a row per row-height.
    const list = tap.target.closest('#creative-panel')
    if (tap.moved && list) {
      const row = 36 * (Number(list.style.getPropertyValue('--fit')) || 1)
      const dy = tap.lastY - p.clientY
      if (Math.abs(dy) >= row) {
        list.dispatchEvent(new WheelEvent('wheel', { deltaY: Math.sign(dy), bubbles: true, cancelable: true }))
        tap.lastY = p.clientY
      }
    }
  }, { passive: true, capture: true })
  document.addEventListener('touchend', (e) => {
    if (!tap) return
    const t = tap; tap = null
    clearTimeout(t.timer)
    if (e.cancelable) e.preventDefault()
    if (!t.moved && !t.held) { haptic(); click(t, 0) }
  }, { passive: false, capture: true })
  document.addEventListener('touchcancel', () => { if (tap) clearTimeout(tap.timer); tap = null }, { capture: true })

  function click(t, button) {
    const target = document.elementFromPoint(t.x, t.y) ?? t.target
    // mousemove first: the carried stack follows the cursor, and the slot
    // under the finger is where it has to be when the click lands.
    mouse('mousemove', document, t.x, t.y)
    mouse('mousedown', target, t.x, t.y, button)
    mouse('mouseup', target, t.x, t.y, button)
    if (button === 0) mouse('click', target, t.x, t.y)
  }

  // Sliders in Options: drag is a mouse drag.
  document.addEventListener('touchstart', (e) => {
    const s = e.target instanceof Element && e.target.closest('.mc-slider')
    if (!s) return
    e.preventDefault()
    const p = e.changedTouches[0]
    mouse('mousedown', s, p.clientX, p.clientY)
    const move = (ev) => { const q = ev.changedTouches[0]; mouse('mousemove', window, q.clientX, q.clientY) }
    const end = (ev) => {
      const q = ev.changedTouches[0]
      mouse('mouseup', window, q.clientX, q.clientY)
      document.removeEventListener('touchmove', move); document.removeEventListener('touchend', end)
    }
    document.addEventListener('touchmove', move)
    document.addEventListener('touchend', end)
  }, { passive: false })

  /*
   * Fit the open container panel to the screen. Measured over every
   * descendant rather than the panel box, because the creative tabs hang
   * outside it. transform rather than zoom: hit testing and
   * getBoundingClientRect both follow a transform, which is what the slot
   * and scrollbar code measure with.
   */
  const fitPanels = () => {
    const vw = window.innerWidth - 16, vh = window.innerHeight - 16
    for (const id of PANELS) {
      const p = document.getElementById(id)
      if (!p || !p.offsetParent) continue
      p.style.setProperty('--fit', '1')
      const box = p.getBoundingClientRect()
      let { top, bottom, left, right } = box
      for (const c of p.querySelectorAll('*')) {
        const r = c.getBoundingClientRect()
        if (!r.width && !r.height) continue
        top = Math.min(top, r.top); bottom = Math.max(bottom, r.bottom)
        left = Math.min(left, r.left); right = Math.max(right, r.right)
      }
      // The panel scales about its centre, so each side needs room for the
      // larger of its two overhangs.
      const cx = box.left + box.width / 2, cy = box.top + box.height / 2
      const w = 2 * Math.max(cx - left, right - cx), h = 2 * Math.max(cy - top, bottom - cy)
      const fit = Math.min(1, vw / w, vh / h)
      p.style.setProperty('--fit', fit.toFixed(3))
    }
  }
  /* The pause menu: under its title, shrunk only if it still overflows. */
  const pauseRows = document.getElementById('pause-buttons')
  const fitPause = () => {
    if (!pauseRows.offsetParent) return
    const title = document.querySelector('#pause h1').getBoundingClientRect()
    pauseRows.style.top = `${Math.round(title.bottom + 8)}px`
    const room = window.innerHeight - title.bottom - 16
    const h = pauseRows.offsetHeight
    root.style.setProperty('--pause-fit', Math.min(1, room / h).toFixed(3))
  }
  const fitAll = () => requestAnimationFrame(() => { fitPanels(); fitPause() })
  new MutationObserver(fitAll)
    .observe(document.body, { attributes: true, attributeFilter: ['class'] })
  window.addEventListener('resize', fitAll)

  /* ---- audio, fullscreen, backgrounding ---- */

  /*
   * A phone suspends (iOS: "interrupts") the AudioContext on a call, a lock
   * or a trip to another app, and resuming needs a gesture there. So every
   * tap end checks, which costs one property read once it is running.
   */
  const ctxResume = () => {
    const ctx = sounds?.context
    if (ctx && ctx.state !== 'running' && !document.hidden) ctx.resume().catch(() => {})
  }
  window.addEventListener('touchend', ctxResume, true)

  /*
   * Android Chrome can go fullscreen and lock landscape from a tap; iOS can
   * do neither for a page (add to Home Screen is its fullscreen, see the
   * meta tags in index.html). Once, on the first tap on the world itself.
   */
  const goFullscreen = (e) => {
    if (e.target instanceof Element && e.target.closest('input, button, a')) return
    window.removeEventListener('touchend', goFullscreen, true)
    if (IS_IOS || document.fullscreenElement || !root.requestFullscreen) return
    root.requestFullscreen({ navigationUI: 'hide' })
      .then(() => screen.orientation?.lock?.('landscape'))
      .catch(() => {})
  }
  window.addEventListener('touchend', goFullscreen, true)

  /*
   * Leaving the app pauses the game, the way Pocket Edition does, so you
   * come back to a menu rather than a world that kept going without you.
   * persistence.js already flushes the save on this same event; audio is
   * suspended so a backgrounded tab is silent even where the OS would not
   * do it for us.
   */
  document.addEventListener('visibilitychange', () => {
    const ctx = sounds?.context
    if (document.hidden) {
      if (!inputLock.anyScreenOpen()) menu.open()
      if (ctx?.state === 'running') ctx.suspend().catch(() => {})
    } else {
      ctxResume()
      placeViewport()
    }
  })

  return { haptic, fitPanels, get keyboard() { return parseInt(root.style.getPropertyValue('--kb')) || 0 } }
}
