/*
 * The title screen, laid out as Java Edition 1.21's TitleScreen.
 *
 * Everything is placed in GUI pixels and multiplied by the GUI scale, the
 * same scale the HUD and pause menu use (settings.effectiveGuiScale), so a
 * 854 x 480 window at scale 2 puts every button where Java puts it:
 *
 *   logo         256 wide at y 30, centred           (LogoRenderer)
 *   splash       centred on (w/2 + 123, 69), -20 deg (SplashRenderer)
 *   full rows    200 x 20 at w/2 - 100, y = h/4 + 48, then +24, +48
 *   last row     y = h/4 + 48 + 84: 20 x 20 icon at w/2 - 124, 98 x 20 at
 *                w/2 - 100 and w/2 + 2, 20 x 20 icon at w/2 + 104
 *   corners      version at (2, h - 10), the other line right-aligned
 *
 * The background is the live world, not a panorama image: the engine is
 * already booting behind this screen, so the camera just turns slowly at the
 * player's spawn (pitch 10 degrees down, Java's PanoramaRenderer) under a
 * slight blur. That also means the world is loaded by the time you press
 * Play. On a GPU that cannot hold 20 fps it captures one frame, pauses the
 * engine and shows the still instead.
 *
 * Copy lives in src/titleContent.js; splash lines in src/splashes.js.
 *
 * `?play` in the URL skips the screen (the test suite boots with it), and
 * `?panorama=static` forces the still-frame fallback.
 */
import { settings, effectiveGuiScale } from './settings.js'
import { TOUCH_UI, IS_IOS } from './touchUi.js'
import { TITLE, SCREENS } from './titleContent.js'
import { pickSplash } from './splashes.js'
import { drawWordmark } from './wordmark.js'

const params = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams()
export const SKIP_TITLE = params.has('play')
const FORCE_STATIC = params.get('panorama') === 'static'

const SPIN = (2 * Math.PI) / 90   // radians per second: one turn in 90 s
const PITCH = (10 * Math.PI) / 180

/** Java's TitleScreen rectangles at GUI size w x h, in GUI pixels. */
export function titleLayout(w, h) {
  /*
   * Under Java's 240 GUI px minimum height (landscape phones) Java would run
   * off the bottom, so: rows 22 apart instead of 24 and an 8 gap instead of
   * 12, the stack kept above the corner lines (h - 10), the logo lifted, and
   * the splash raised and shrunk so its low end clears Play. At 240 and up
   * every number is Java's.
   */
  const short = h < 240
  const step = short ? 22 : 24, gap = short ? 8 : 12
  const stack = 3 * step + gap + 20
  let top = Math.floor(h / 4) + 48
  if (short) top = Math.max(56, Math.min(top, h - stack - 12))
  const cx = Math.floor(w / 2)
  const last = top + 3 * step + gap
  const lift = short ? Math.min(26, 240 - h) : 0
  const sy = short ? Math.min(69 - lift, top - 26) : 69
  return {
    logo: { x: cx - 128, y: 30 - lift, w: 256, h: 44 },
    splash: { x: cx + 123, y: sy, fit: short ? Math.max(0.7, Math.min(1, (top - sy) / 39)) : 1 },
    play: { x: cx - 100, y: top, w: 200, h: 20 },
    about: { x: cx - 100, y: top + step, w: 200, h: 20 },
    projects: { x: cx - 100, y: top + 2 * step, w: 200, h: 20 },
    contact: { x: cx - 124, y: last, w: 20, h: 20 },
    options: { x: cx - 100, y: last, w: 98, h: 20 },
    privacy: { x: cx + 2, y: last, w: 98, h: 20 },
    credits: { x: cx + 104, y: last, w: 20, h: 20 },
    version: { x: 2, y: h - 10 },
    corner: { right: 2, y: h - 10 },
  }
}

const ICONS = {
  // 15 x 15 sprites, drawn as SVG rects so there is no new asset to fetch.
  mail: '<rect x="1" y="3" width="13" height="9" fill="#e0e0e0"/><path d="M1 3h13v1h-1v1h-1v1h-1v1h-1v1H8v1H7V8H6V7H5V6H4V5H3V4H2V3z" fill="#6b6b6b"/><rect x="1" y="3" width="13" height="1" fill="#6b6b6b"/>',
  info: '<rect x="5" y="1" width="5" height="13" fill="#3f3f3f"/><rect x="1" y="5" width="13" height="5" fill="#3f3f3f"/><rect x="2" y="2" width="11" height="11" fill="#2f6fcf"/><rect x="6" y="3" width="3" height="2" fill="#fff"/><rect x="6" y="6" width="3" height="6" fill="#fff"/>',
}

const CSS = `
#title { position: absolute; inset: 0; z-index: 21; overflow: hidden; color: #fff;
  -webkit-user-select: none; user-select: none; outline: none; }
#title.hidden, #title-panel.hidden { display: none; }
#title-bg { position: absolute; inset: 0; backdrop-filter: blur(3px); -webkit-backdrop-filter: blur(3px);
  background: linear-gradient(rgba(0,0,0,0.28), rgba(0,0,0,0.05) 35%, rgba(0,0,0,0.05) 65%, rgba(0,0,0,0.35));
  background-size: cover; background-position: center; }
#title.static #title-bg { backdrop-filter: none; -webkit-backdrop-filter: none; }
#title-still { position: absolute; inset: -12px; width: calc(100% + 24px); height: calc(100% + 24px);
  object-fit: cover; filter: blur(3px); display: none; }
#title.static #title-still { display: block; }
#title-logo { position: absolute; image-rendering: pixelated; }
#title-splash { position: absolute; width: 0; height: 0; pointer-events: none;
  transform: rotate(-20deg) scale(var(--k, 1)); animation: title-pulse 1s linear infinite; }
#title-splash span { position: absolute; left: 0; white-space: nowrap; transform: translateX(-50%);
  color: #ffff00; text-shadow: calc(var(--s) * 1px) calc(var(--s) * 1px) 0 #3f3f00; }
@keyframes title-pulse {
  0%   { transform: rotate(-20deg) scale(calc(var(--k, 1) * 1.8)) }
  25%  { transform: rotate(-20deg) scale(calc(var(--k, 1) * 1.7)) }
  50%  { transform: rotate(-20deg) scale(calc(var(--k, 1) * 1.8)) }
  75%  { transform: rotate(-20deg) scale(calc(var(--k, 1) * 1.7)) }
  100% { transform: rotate(-20deg) scale(calc(var(--k, 1) * 1.8)) }
}
@media (prefers-reduced-motion: reduce) { #title-splash { animation: none; transform: rotate(-20deg) scale(calc(var(--k, 1) * 1.8)); } }
#title .mc-button { position: absolute; box-sizing: border-box; min-height: 0; padding: 0;
  border-width: calc(var(--s) * 3px); border-image-slice: 3 fill;
  font-size: calc(var(--s) * 7.5px); line-height: 1; display: flex; align-items: center; justify-content: center;
  text-shadow: calc(var(--s) * 1px) calc(var(--s) * 1px) 0 #3f3f3f; outline: none; }
#title .mc-button:focus-visible { border-image-source: url(/ui/button_hover.png); color: #ffffa0; }
#title .mc-button svg { width: calc(var(--s) * 15px); height: calc(var(--s) * 15px); shape-rendering: crispEdges; }
#title .title-corner { position: absolute; font-size: calc(var(--s) * 7.5px); line-height: 1; white-space: nowrap;
  text-shadow: calc(var(--s) * 1px) calc(var(--s) * 1px) 0 #3f3f3f; }
#title-version { margin-left: env(safe-area-inset-left); }
#title-copyright { margin-right: env(safe-area-inset-right); }
body.title-open #hud, body.title-open #crosshair, body.title-open #chat, body.title-open #coords,
body.title-open #effects, body.title-open #m-top, body.title-open #touch-ui, body.title-open #debug,
body.title-open #tab-list, body.title-open #m-close { visibility: hidden !important; }

/* The placeholder screens: Java's 1.20.5+ list screen, header and footer
   33 GUI px, the darker band between, Done 200 x 20. */
#title-panel { position: absolute; inset: 0; z-index: 23; display: flex; flex-direction: column; align-items: center;
  background: linear-gradient(rgba(16,16,16,0.75), rgba(16,16,16,0.82));
  backdrop-filter: blur(4px); -webkit-backdrop-filter: blur(4px); }
#title-panel h1 { flex: 0 0 calc(var(--s) * 33px); margin: 0; display: flex; align-items: center;
  font-size: calc(var(--s) * 7.5px); font-weight: 400; text-shadow: calc(var(--s) * 1px) calc(var(--s) * 1px) 0 #3f3f3f; }
#title-panel .tp-body { flex: 1; width: 100%; overflow-y: auto; box-sizing: border-box; padding: calc(var(--s) * 8px) 0;
  border-top: 2px solid rgba(255,255,255,0.25); border-bottom: 2px solid rgba(255,255,255,0.25);
  background: rgba(0,0,0,0.35); touch-action: pan-y; overscroll-behavior: contain; -webkit-overflow-scrolling: touch; }
#title-panel p { width: calc(var(--s) * 300px); max-width: 92vw; margin: 0 auto calc(var(--s) * 3px);
  min-height: calc(var(--s) * 9px); font-size: calc(var(--s) * 7.5px); line-height: calc(var(--s) * 11px);
  text-align: center; text-shadow: calc(var(--s) * 1px) calc(var(--s) * 1px) 0 #3f3f3f; -webkit-user-select: text; user-select: text; }
#title-panel a { color: #8ab4ff; }
#title-panel .tp-footer { flex: 0 0 calc(var(--s) * 33px); display: flex; align-items: center; }
#title-panel .mc-button { width: calc(var(--s) * 200px); height: calc(var(--s) * 20px); min-height: 0; padding: 0;
  border-width: calc(var(--s) * 3px); font-size: calc(var(--s) * 7.5px); line-height: 1;
  text-shadow: calc(var(--s) * 1px) calc(var(--s) * 1px) 0 #3f3f3f; outline: none; }
#title-panel .mc-button:focus-visible { border-image-source: url(/ui/button_hover.png); color: #ffffa0; }
`

const mk = (tag, props = {}, parent = null) => {
  const e = Object.assign(document.createElement(tag), props)
  parent?.appendChild(e)
  return e
}

/**
 * @param noa
 * @param {object} deps  inputLock, menu, held (the first-person viewmodel),
 *                       persist, onPlay (main.js's "enter the world" chores)
 */
export function installTitleScreen(noa, { inputLock, menu, held = null, persist = null }) {
  mk('style', { id: 'title-css', textContent: CSS }, document.head)

  const root = mk('div', { id: 'title', tabIndex: -1, className: 'hidden' }, document.body)
  root.setAttribute('role', 'dialog')
  root.setAttribute('aria-label', TITLE.wordmark)
  const still = mk('img', { id: 'title-still', alt: '' }, root)
  mk('div', { id: 'title-bg' }, root)
  const logo = mk('canvas', { id: 'title-logo' }, root)
  logo.setAttribute('aria-label', `${TITLE.wordmark}, ${TITLE.edition}`)
  const splash = mk('div', { id: 'title-splash' }, root)
  const splashText = mk('span', {}, splash)

  const button = (key, text, onClick, icon = null) => {
    const b = mk('button', { className: 'mc-button', type: 'button' }, root)
    b.dataset.title = key
    if (icon) {
      b.innerHTML = `<svg viewBox="0 0 15 15" aria-hidden="true">${ICONS[icon] ?? ''}</svg>`
      b.setAttribute('aria-label', text)
      b.title = text
    } else b.textContent = text
    b.addEventListener('click', onClick)
    return b
  }

  const panel = mk('div', { id: 'title-panel', className: 'hidden' }, document.body)

  /* Java's tab order: Singleplayer, Multiplayer, Realms, Language, Options,
   * Quit, Accessibility. DOM order is tab order. */
  const buttons = {
    play: button('play', 'Play', () => play()),
    about: button('about', SCREENS.about.button, () => openPanel('about')),
    projects: button('projects', SCREENS.projects.button, () => openPanel('projects')),
    contact: button('contact', SCREENS.contact.button, () => openPanel('contact'), SCREENS.contact.icon),
    options: button('options', 'Options...', () => menu.openOptions('options', { onExit: back })),
    privacy: button('privacy', 'Privacy', () => menu.openPrivacy({ onExit: back })),
    credits: button('credits', SCREENS.credits.button, () => openPanel('credits'), SCREENS.credits.icon),
  }
  const version = mk('div', { className: 'title-corner', id: 'title-version', textContent: TITLE.version }, root)
  const corner = mk('div', { className: 'title-corner', id: 'title-copyright', textContent: TITLE.corner }, root)

  let logoSize = { w: 256, h: 44 }
  const logoReady = drawWordmark(logo, TITLE.wordmark, TITLE.edition)
    .then((s) => { logoSize = s; place() })
    .catch(() => {})

  /* ---- layout ---- */
  let scale = 2
  let splashFit = 1
  function place() {
    scale = effectiveGuiScale(settings.get('guiScale'))
    const W = window.innerWidth, H = window.innerHeight
    const w = Math.floor(W / scale), h = Math.floor(H / scale)
    const L = titleLayout(w, h)
    for (const el of [root, panel]) el.style.setProperty('--s', String(scale))
    const put = (el, r) => {
      el.style.left = `${r.x * scale}px`
      el.style.top = `${r.y * scale}px`
      if (r.w) { el.style.width = `${r.w * scale}px`; el.style.height = `${r.h * scale}px` }
    }
    for (const [k, b] of Object.entries(buttons)) put(b, L[k])
    // The wordmark is as wide as its letters; centred on Java's 256 box.
    const lw = logoSize.w
    put(logo, { x: L.logo.x + (256 - lw) / 2, y: L.logo.y, w: lw, h: logoSize.h })
    put(splash, L.splash)
    splashFit = L.splash.fit
    splashText.style.top = `${-8 * scale}px`
    splashText.style.fontSize = `${7.5 * scale}px`
    put(version, L.version)
    corner.style.left = ''
    corner.style.right = `${L.corner.right * scale}px`
    corner.style.top = `${L.corner.y * scale}px`
  }
  /* SplashRenderer: scale 1.8 pulsing, times 100 / (textWidth + 32) with the
   * width in GUI px. Measured with the transform off. */
  function setSplash(text) {
    splashText.textContent = text
    splash.style.animation = 'none'
    splash.style.setProperty('--k', '1')
    splash.style.transform = 'none'
    const tw = splashText.getBoundingClientRect().width / scale
    splash.style.transform = ''
    splash.style.animation = ''
    splash.style.setProperty('--k', String((100 / (tw + 32)) * splashFit))
  }
  window.addEventListener('resize', () => { place(); if (isOpen()) setSplash(splashText.textContent) })
  settings.onChange((k) => { if (k === 'guiScale') place() })

  /* ---- the panorama: the live world, turning ---- */
  let saved = null
  let spinning = false
  let lastT = 0
  const spin = () => {
    if (!spinning) return
    const now = performance.now()
    const dt = Math.min(0.1, (now - lastT) / 1000)
    lastT = now
    noa.camera.heading = (noa.camera.heading + SPIN * dt) % (2 * Math.PI)
    noa.camera.pitch = PITCH
  }
  noa.on('beforeRender', spin)

  /* Weak GPU: watch the first two seconds; under 20 fps, keep a still. */
  let watch = null
  function watchFps() {
    cancelAnimationFrame(watch)
    if (FORCE_STATIC) { requestStill(); return }
    const times = []
    let t0 = 0
    const step = (t) => {
      if (!isOpen()) return
      if (!t0) t0 = t
      times.push(t)
      if (t - t0 < 2000) { watch = requestAnimationFrame(step); return }
      const fps = (times.length - 1) / ((t - times[0]) / 1000)
      if (fps < 20) requestStill()
    }
    watch = requestAnimationFrame(step)
  }
  /* toDataURL only sees the frame in the same task that drew it (no
   * preserveDrawingBuffer), hence afterRender. */
  function requestStill() {
    const grab = () => {
      noa.off('afterRender', grab)
      try {
        still.src = noa.container.canvas.toDataURL('image/jpeg', 0.85)
        root.classList.add('static')
        spinning = false
        noa.world.worldGenWhilePaused = true
        noa.setPaused(true)
      } catch { /* a tainted or lost canvas: keep the live view */ }
    }
    noa.on('afterRender', grab)
  }

  /* ---- open / close ---- */
  const isOpen = () => !root.classList.contains('hidden')
  function show() {
    root.classList.remove('hidden')
    document.body.classList.add('title-open')
    inputLock.lock('title')
    noa.container.setPointerLock(false)
    saved = { heading: noa.camera.heading, pitch: noa.camera.pitch }
    if (held?.mesh) held.mesh.setEnabled(false)
    place()
    setSplash(pickSplash())
    spinning = true
    lastT = performance.now()
    root.focus({ preventScroll: true })
    watchFps()
  }
  function hide() {
    root.classList.add('hidden')
    root.classList.remove('static')
    document.body.classList.remove('title-open')
    cancelAnimationFrame(watch)
    spinning = false
    if (noa._paused) noa.setPaused(false)
    if (saved) { noa.camera.heading = saved.heading; noa.camera.pitch = saved.pitch }
    if (held?.mesh) held.mesh.setEnabled(true)
    inputLock.unlock('title')
  }

  function play() {
    hide()
    document.getElementById('game')?.focus()
    if (TOUCH_UI) {
      /* Android Chrome: fullscreen, then lock landscape. iOS Safari can do
       * neither for a page; the rotate prompt is its path. */
      const docEl = document.documentElement
      if (!IS_IOS && !document.fullscreenElement && docEl.requestFullscreen) {
        docEl.requestFullscreen({ navigationUI: 'hide' })
          .then(() => screen.orientation?.lock?.('landscape'))
          .catch(() => {})
      }
    } else {
      // A click on Play is the user gesture pointer lock needs.
      try { noa.container.setPointerLock(true) } catch { /* refused: next click */ }
    }
  }

  /** Back to this screen from a sub-screen (Options, Privacy). */
  function back() {
    if (!isOpen()) return
    root.focus({ preventScroll: true })
  }

  /* ---- the placeholder screens ---- */
  let panelKey = null
  function openPanel(key) {
    const def = SCREENS[key]
    panelKey = key
    panel.textContent = ''
    panel.dataset.screen = key
    mk('h1', { textContent: def.title }, panel)
    const body = mk('div', { className: 'tp-body' }, panel)
    for (const para of def.body ?? []) {
      const p = mk('p', {}, body)
      if (para && typeof para === 'object') {
        mk('a', { href: para.href, target: '_blank', rel: 'noopener noreferrer', textContent: para.text }, p)
      } else p.textContent = para || '\u00a0'
    }
    const footer = mk('div', { className: 'tp-footer' }, panel)
    const done = mk('button', { className: 'mc-button', type: 'button', textContent: 'Done' }, footer)
    done.addEventListener('click', closePanel)
    panel.classList.remove('hidden')
    done.focus({ preventScroll: true })
    if (!done.matches(':focus-visible')) done.blur()
  }
  function closePanel() {
    if (!panelKey) return
    const key = panelKey
    panelKey = null
    panel.classList.add('hidden')
    buttons[key]?.focus({ preventScroll: true })
  }

  /* Keyboard: Tab / Shift+Tab and the arrows step through the buttons in
   * Java's order, Enter presses, Escape leaves a sub-screen. */
  document.addEventListener('keydown', (e) => {
    if (!isOpen()) return
    if (panelKey) {
      if (e.code === 'Escape') { e.preventDefault(); closePanel() }
      return
    }
    if (menu.isOpen) return
    /* Tab is handled here too, not left to the browser: Safari skips buttons
     * on Tab unless "Press Tab to highlight each item" is on. */
    const fwd = e.code === 'ArrowDown' || (e.code === 'Tab' && !e.shiftKey)
    const bwd = e.code === 'ArrowUp' || (e.code === 'Tab' && e.shiftKey)
    if (!fwd && !bwd) return
    const list = Object.values(buttons)
    const i = list.indexOf(document.activeElement)
    const n = fwd ? (i + 1) % list.length : (i <= 0 ? list.length - 1 : i - 1)
    list[n].focus({ focusVisible: true })
    e.preventDefault()
  }, true)

  /* Save and Quit to Title, from the pause menu. */
  menu.setQuitToTitle(() => {
    try { persist?.saveLocal?.(); persist?.sync?.({ keepalive: true }) } catch { /* best effort */ }
    show()
  })

  if (!SKIP_TITLE) show()

  return {
    get isOpen() { return isOpen() },
    get panel() { return panelKey },
    show, play, openPanel, closePanel, setSplash,
    layout: () => titleLayout(Math.floor(window.innerWidth / scale), Math.floor(window.innerHeight / scale)),
    get scale() { return scale },
    logoReady,
  }
}
