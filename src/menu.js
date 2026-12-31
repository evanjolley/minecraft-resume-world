/*
 * The Escape menu, and the Controls screen behind it.
 *
 * Laid out to match Minecraft's pause menu: a title, one full-width button,
 * paired rows, then a full-width quit at the bottom.
 *
 * The world keeps running underneath. Minecraft only pauses in singleplayer;
 * on a server the sky keeps moving and other players keep walking around
 * while your menu is open, which is the behaviour that matters here.
 */

import { settings, label, effectiveGuiScale, DEFAULTS } from './settings.js'
import { PRIVACY_LINES } from './privacy.js'
import { creditLines } from './credits.js'

/*
 * Vanilla 1.21's singleplayer pause grid is Back to Game, then three paired
 * rows (Advancements | Statistics, Give Feedback | Report Bugs, Options... |
 * Open to LAN), then Save and Quit to Title. The first four halves are
 * replaced with resume links and Open to LAN with the source link;
 * Options... keeps vanilla's slot, bottom-left of the pairs.
 */
const LINKS = [
  { label: 'My Resume', href: '/EvanJolley_Resume.pdf' },
  { label: 'Previous Company', href: 'https://nologo.evanjolley.com' },
  { label: 'Current Company', href: 'https://patronus.ai' },
  { label: 'Bilibili Channel', href: 'https://space.bilibili.com/3546866255923376' },
  { label: 'Options...', action: 'options' },
  { label: 'Source Code', href: 'https://github.com/evanjolley/minecraft-resume-world' },
]

/*
 * PauseScreen's grid, in GUI pixels: full 204, half 98, cell padding 4 on
 * the left, right and top, so 8 between columns and 4 between rows. The grid
 * sits a quarter of the way down the free height (alignInRectangle 0.25)
 * and the title at y 40.
 */
const PAUSE_LAYOUT = { full: 204, half: 98, button: 20, colGap: 8, rowGap: 4, rows: 5, titleY: 40 }

/*
 * Key Binds, vanilla's categories and order. `noa` names an input this world
 * routes through noa.inputs, which is what can be rebound; the rest are
 * listened for directly by their screens and are shown fixed (greyed), the
 * way vanilla greys an entry it will not let you change.
 */
const KEYBINDS = [
  ['Movement', [
    ['Walk Forwards', 'forward'], ['Walk Backwards', 'backward'],
    ['Strafe Left', 'left'], ['Strafe Right', 'right'],
    ['Jump', 'jump'], ['Sneak', 'sneak'], ['Sprint', 'sprint'],
  ]],
  ['Gameplay', [
    ['Attack/Destroy', 'fire'], ['Pick Block', 'mid-fire'], ['Use Item/Place Block', 'alt-fire'],
  ]],
  ['Inventory', [
    ['Drop Selected Item', null, 'Q'], ['Open/Close Inventory', 'inventory'],
    ...Array.from({ length: 9 }, (_, i) => [`Hotbar Slot ${i + 1}`, null, String(i + 1)]),
  ]],
  ['Multiplayer', [
    ['Open Chat', null, 'T'], ['Open Command', null, '/'], ['List Players', null, 'Tab'],
  ]],
  ['Miscellaneous', [
    ['Toggle Perspective', null, 'F5'], ['Debug Screen', null, 'F3'], ['Toggle Fullscreen', null, 'F11'],
  ]],
]

const keyName = (code) => {
  if (!code) return 'Not Bound'
  const m = { Mouse1: 'Left Button', Mouse2: 'Middle Button', Mouse3: 'Right Button',
    Space: 'Space', ShiftLeft: 'Left Shift', ShiftRight: 'Right Shift',
    ControlLeft: 'Left Control', ControlRight: 'Right Control', AltLeft: 'Left Alt',
    Tab: 'Tab', Enter: 'Enter', ArrowUp: 'Up Arrow', ArrowDown: 'Down Arrow',
    ArrowLeft: 'Left Arrow', ArrowRight: 'Right Arrow' }
  if (m[code]) return m[code]
  if (/^Key[A-Z]$/.test(code)) return code.slice(3)
  if (/^Digit\d$/.test(code)) return code.slice(5)
  return code
}

let lockTimer = null

/*
 * Re-acquiring pointer lock after the menu closes.
 *
 * Browsers impose a cooldown (~1.25s in Chrome) after the USER presses Escape
 * to exit pointer lock: requestPointerLock is silently rejected during it.
 * That is the bug where closing the menu left a live OS cursor over a
 * menu-less world until you clicked again.
 *
 * So: ask immediately, then keep asking until it takes. main.js also re-locks
 * on any click as a backstop, since a click always carries fresh user
 * activation.
 */
export function requestLockPersistently(noa) {
  // One loop at a time. Two overlapping calls -- close the menu, then close
  // chat -- used to leave two intervals racing, and only the second was
  // reachable to cancel.
  cancelPersistentLock()
  noa.container.setPointerLock(true)
  let tries = 0
  lockTimer = setInterval(() => {
    if (noa.container.hasPointerLock || ++tries > 14) return cancelPersistentLock()
    noa.container.setPointerLock(true)
  }, 150)
}

/**
 * Stop asking. Called on death (respawn.js) so a retry started while you were
 * alive does not keep pestering the browser for two seconds over your corpse.
 *
 * respawn.js already refuses any lock that lands while dead, so this is not
 * what keeps the cursor on the death screen -- that invariant is. This only
 * stops the pointless request/refuse churn it would otherwise sit through,
 * which is visible as a flickering cursor.
 */
export function cancelPersistentLock() {
  clearInterval(lockTimer)
  lockTimer = null
}

// `survival` is gone from this list: the only thing it answered was "is the
// death screen up", which inputLock answers for every screen at once.
export function installMenu(noa, { inputLock, inventory, inventoryScreen, sounds = null }) {
  const screen = document.getElementById('pause')
  const buttonRows = document.getElementById('pause-buttons')
  const optionsEl = document.getElementById('options')

  const mkButton = (label, onClick, { wide = false, href = null, width = null, disabled = false } = {}) => {
    // Anchors for real links so middle-click and copy-link-address behave
    // normally; buttons for everything else.
    const el = document.createElement(href ? 'a' : 'button')
    el.className = 'mc-button' + (wide ? ' wide' : '')
    el.textContent = label
    if (width) el.style.width = `${width * 2}px`
    if (disabled) { el.disabled = true; el.classList.add('disabled') }
    if (href) {
      el.href = href
      el.target = '_blank'
      // noopener is not optional on target=_blank: without it the opened page
      // gets a handle on this window via window.opener.
      el.rel = 'noopener noreferrer'
    }
    if (onClick) el.addEventListener('click', onClick)
    return el
  }

  /* ---- applying settings to the world ---- */
  const defaultBindings = noa.inputs.getBindings()
  function applyKeys(keys) {
    for (const [action, codes] of Object.entries(defaultBindings)) {
      noa.inputs.unbind(action)
      noa.inputs.bind(action, ...(keys[action] ? [keys[action]] : codes))
    }
  }
  function applyGuiScale() {
    const s = effectiveGuiScale(settings.get('guiScale'))
    document.documentElement.style.setProperty('--gui-zoom', String(s / 2))
    document.documentElement.dataset.guiScale = String(s)
  }
  function applyRenderDistance(rd) {
    // Vanilla chunks are 16 blocks, this world's are 32: same reach in blocks.
    const h = Math.max(1, Math.ceil((rd * 16) / 32))
    noa.world.setAddRemoveDistance([h, 3], [h + 2, 5])
  }
  function apply(k, v) {
    if (k === 'fov') { /* physics.js reads it */ }
    if (k === 'invertMouse') noa.camera.inverseY = !!v
    if (k === 'renderDistance') applyRenderDistance(v)
    if (k === 'guiScale') applyGuiScale()
    if (k === 'volume' && sounds?.setVolume) for (const [c, x] of Object.entries(v)) sounds.setVolume(c, x)
    if (k === 'keys') applyKeys(v)
    if (k === 'fullscreen') {
      const on = !!v
      if (on && !document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {})
      if (!on && document.fullscreenElement) document.exitFullscreen?.().catch(() => {})
    }
  }
  for (const k of ['invertMouse', 'guiScale', 'volume', 'keys']) apply(k, settings.get(k))
  // Only when changed: the default 8 is main.js's own [4, 3] already.
  if (settings.get('renderDistance') !== DEFAULTS.renderDistance) apply('renderDistance', settings.get('renderDistance'))
  settings.onChange(apply)
  window.addEventListener('resize', applyGuiScale)
  document.addEventListener('fullscreenchange', () => {
    if (!!document.fullscreenElement !== !!settings.get('fullscreen')) settings.set('fullscreen', !!document.fullscreenElement)
  })

  /* ---- the screens behind Options... ---- */
  const stack = []   // names, the open sub-screen last

  /*
   * A vanilla slider: the dark track with a value label, and an 8-pixel
   * handle at value * (width - 8). Dragged or clicked anywhere on the track.
   */
  function mkSlider(text, value, onInput, { width = 150, min = 0, max = 1, step = 0 } = {}) {
    const el = document.createElement('div')
    el.className = 'mc-slider'
    el.setAttribute('role', 'slider')
    el.style.width = `${width * 2}px`
    const handle = document.createElement('span')
    handle.className = 'mc-slider-handle'
    const lab = document.createElement('span')
    lab.className = 'mc-slider-label'
    el.append(handle, lab)
    const paint = (v) => {
      const f = (v - min) / (max - min)
      handle.style.left = `calc(${f} * (100% - 16px))`
      lab.textContent = text(v)
      el.setAttribute('aria-valuenow', String(v))
      el.setAttribute('aria-label', text(v))
    }
    const fromX = (x) => {
      const r = el.getBoundingClientRect()
      let f = Math.max(0, Math.min(1, (x - r.left - 8) / (r.width - 16)))
      let v = min + f * (max - min)
      if (step) v = Math.round(v / step) * step
      return Math.max(min, Math.min(max, +v.toFixed(4)))
    }
    let dragging = false
    el.addEventListener('mousedown', (e) => { dragging = true; const v = fromX(e.clientX); paint(v); onInput(v) })
    window.addEventListener('mousemove', (e) => { if (!dragging) return; const v = fromX(e.clientX); paint(v); onInput(v) })
    window.addEventListener('mouseup', () => { dragging = false })
    el.setValue = (v) => { paint(v); onInput(v) }
    paint(value)
    return el
  }

  const toggle = (name, key) => {
    const b = mkButton(label.onOff(name, settings.get(key)), () => {
      settings.set(key, !settings.get(key))
      b.textContent = label.onOff(name, settings.get(key))
    }, { width: 150 })
    b.dataset.option = key
    return b
  }
  const fixed = (text, width = 150) => mkButton(text, null, { width, disabled: true })
  const volSlider = (name, cat, width = 150) => {
    const el = mkSlider((v) => label.volume(name, v), settings.get('volume')[cat],
      (v) => settings.setVolume(cat, v), { width })
    el.dataset.option = `volume.${cat}`
    return el
  }

  const RENDER_SCALES = [0, 50, 75, 100]
  const SCREENS = {
    /* OptionsScreen: FOV | Difficulty, then the 2 x 150 grid, Done 200. */
    options: () => ({
      title: 'Options',
      layout: 'grid',
      top: [
        Object.assign(mkSlider(label.fov, settings.get('fov'), (v) => settings.set('fov', v),
          { min: 30, max: 110, step: 1 }), { id: 'opt-fov' }),
        fixed('Difficulty: Normal'),
      ],
      rows: [
        [fixed('Skin Customization...'), mkButton('Music & Sounds...', () => push('sounds'), { width: 150 })],
        [mkButton('Video Settings...', () => push('video'), { width: 150 }), mkButton('Controls...', () => push('controls'), { width: 150 })],
        [fixed('Language...'), fixed('Chat Settings...')],
        [fixed('Resource Packs...'), fixed('Accessibility Settings...')],
        [fixed('Telemetry Data...'), mkButton('Credits & Attribution...', () => push('credits'), { width: 150 })],
      ],
    }),
    /* What the site saves (src/privacy.js), the same lines /privacy prints. */
    privacy: () => ({
      title: 'Privacy',
      layout: 'list',
      rows: PRIVACY_LINES.map((line) => {
        const p = document.createElement('p')
        p.className = 'opt-text'
        p.textContent = line
        return [p]
      }),
    }),
    /* Java's Credits & Attribution, here the free assets' credits
     * (src/credits.js), the same lines /credits prints and the title's
     * Credits panel shows. */
    credits: () => ({
      title: 'Credits & Attribution',
      layout: 'list',
      rows: creditLines().map((line) => {
        const p = document.createElement('p')
        p.className = 'opt-text'
        if (line && typeof line === 'object') {
          const a = Object.assign(document.createElement('a'), {
            href: line.href, target: '_blank', rel: 'noopener noreferrer', textContent: line.text,
          })
          p.appendChild(a)
        } else p.textContent = line || '\u00a0'
        return [p]
      }),
    }),
    /* VideoSettingsScreen's list, 2 x 150 with 10 between. */
    video: () => ({
      title: 'Video Settings',
      layout: 'list',
      rows: [
        [fixed('Graphics: Fancy'), Object.assign(mkSlider(label.renderDistance, settings.get('renderDistance'),
          (v) => settings.set('renderDistance', v), { min: 2, max: 32, step: 1 }), { id: 'opt-render-distance' })],
        [fixed('Chunk Builder: Threaded'), fixed('Simulation Distance: 8 chunks')],
        [fixed('Smooth Lighting: ON'), fixed('Max Framerate: Unlimited')],
        [fixed('VSync: ON'), toggle('View Bobbing', 'viewBobbing')],
        [Object.assign(mkSlider(label.guiScale, settings.get('guiScale'),
          (v) => settings.set('guiScale', v), { min: 0, max: 4, step: 1 }), { id: 'opt-gui-scale' }),
        fixed('Attack Indicator: Crosshair')],
        [fixed('Brightness: Moody'), fixed('Clouds: Fancy')],
        [toggle('Fullscreen', 'fullscreen'), fixed('Particles: All')],
        /* Not vanilla: see src/renderScale.js. Slider positions are Auto,
         * 50%, 75%, 100%; the saved value is 0 / 50 / 75 / 100. */
        [Object.assign(mkSlider((i) => label.renderScale(RENDER_SCALES[i]),
          Math.max(0, RENDER_SCALES.indexOf(settings.get('renderScale'))),
          (i) => settings.set('renderScale', RENDER_SCALES[i]), { min: 0, max: 3, step: 1 }), { id: 'opt-render-scale' }),
        fixed('Mipmap Levels: 4')],
      ],
    }),
    /* ControlsScreen. */
    controls: () => ({
      title: 'Controls',
      layout: 'list',
      rows: [
        [mkButton('Mouse Settings...', () => push('mouse'), { width: 150 }), mkButton('Key Binds...', () => push('keybinds'), { width: 150 })],
        [fixed('Sneak: Hold'), fixed('Sprint: Hold')],
        [fixed('Auto-Jump: OFF'), fixed('Operator Items Tab: OFF')],
      ],
    }),
    mouse: () => ({
      title: 'Mouse Settings',
      layout: 'list',
      rows: [
        [Object.assign(mkSlider(label.sensitivity, settings.get('sensitivity'),
          (v) => settings.set('sensitivity', v), { step: 0.005 }), { id: 'opt-sensitivity' }),
        toggle('Invert Mouse', 'invertMouse')],
        [fixed('Scroll Sensitivity: 1.0'), fixed('Discrete Scrolling: OFF')],
        [fixed('Touchscreen Mode: OFF'), fixed('Raw Input: ON')],
      ],
    }),
    /* SoundOptionsScreen: Master full width, then the categories paired. */
    sounds: () => ({
      title: 'Music & Sounds Options',
      layout: 'list',
      rows: [
        [volSlider('Master Volume', 'master', 310)],
        [volSlider('Music', 'music'), volSlider('Jukebox/Note Blocks', 'records')],
        [volSlider('Weather', 'weather'), volSlider('Blocks', 'blocks')],
        [volSlider('Hostile Creatures', 'hostile'), volSlider('Friendly Creatures', 'neutral')],
        [volSlider('Players', 'players'), volSlider('Ambient/Environment', 'ambient')],
        [volSlider('Voice/Speech', 'voice')],
        [fixed('Device: System Default', 310)],
        [fixed('Show Subtitles: OFF'), fixed('Directional Audio: OFF')],
      ],
    }),
    keybinds: () => {
      const rows = []
      let listening = null
      for (const [cat, entries] of KEYBINDS) {
        const h = document.createElement('div')
        h.className = 'opt-category'
        h.textContent = cat
        rows.push([h])
        for (const [name, action, shown] of entries) {
          const row = document.createElement('div')
          row.className = 'keybind-row'
          const n = document.createElement('span')
          n.className = 'keybind-name'
          n.textContent = name
          const current = () => keyName(settings.get('keys')[action] ?? defaultBindings[action]?.[0])
          const key = mkButton(action ? current() : shown, null, { width: 75, disabled: !action })
          key.dataset.action = action || ''
          const reset = mkButton('Reset', () => { settings.setKey(action, null); key.textContent = current() },
            { width: 50, disabled: !action })
          if (action) {
            key.addEventListener('click', () => {
              listening = { action, key }
              key.textContent = '> ' + current() + ' <'
            })
          }
          row.append(n, key, reset)
          rows.push([row])
        }
      }
      const onKey = (e) => {
        if (!listening) return
        e.preventDefault(); e.stopPropagation()
        const code = e.code === 'Escape' ? null : e.code
        settings.setKey(listening.action, code)
        listening.key.textContent = keyName(code ?? defaultBindings[listening.action]?.[0])
        listening = null
      }
      return {
        title: 'Key Binds', layout: 'list', rows,
        footer: [mkButton('Reset Keys', () => { for (const [, es] of KEYBINDS) for (const [, a] of es) if (a) settings.setKey(a, null); render() }, { width: 150 })],
        footerWidth: 150,
        onOpen: () => document.addEventListener('keydown', onKey, true),
        onClose: () => document.removeEventListener('keydown', onKey, true),
      }
    },
  }

  let current = null
  function render() {
    current?.onClose?.()
    optionsEl.textContent = ''
    const name = stack[stack.length - 1]
    document.body.classList.toggle('options-open', !!name)
    if (!name) { optionsEl.classList.add('hidden'); current = null; return }
    const def = SCREENS[name]()
    current = def
    optionsEl.className = `opt-${def.layout}`
    optionsEl.dataset.screen = name
    const inner = document.createElement('div')
    inner.className = 'opt-inner'
    const h = document.createElement('h1')
    h.textContent = def.title
    const content = document.createElement('div')
    content.className = 'opt-content'
    if (def.top) {
      const r = document.createElement('div')
      r.className = 'opt-row opt-top'
      r.append(...def.top)
      content.appendChild(r)
    }
    for (const cells of def.rows) {
      const r = document.createElement('div')
      r.className = 'opt-row'
      r.append(...cells)
      content.appendChild(r)
    }
    const footer = document.createElement('div')
    footer.className = 'opt-footer'
    if (def.footer) footer.append(...def.footer)
    footer.appendChild(mkButton('Done', back, { width: def.footerWidth ?? 200 }))
    inner.append(h, content, footer)
    optionsEl.appendChild(inner)
    def.onOpen?.()
  }
  function push(name) { stack.push(name); render() }
  /* A screen opened from the title (Options..., Privacy) has no pause menu
   * under it: leaving its last screen closes the menu and calls this. */
  let onExit = null
  function back() {
    stack.pop()
    render()
    if (!stack.length && onExit) {
      const f = onExit
      onExit = null
      setOpen(false)
      f()
    }
  }
  function closeOptions() { stack.length = 0; render() }

  const setOpen = (open) => {
    // Only one screen at a time. Escape normally closes the inventory before
    // ever reaching here, but nothing else guarantees it.
    if (open && inventory.open) inventoryScreen.setOpen(false)
    /*
     * ...and that close now starts a persistent re-lock, which would spend
     * the next two seconds trying to recapture the mouse while this menu is
     * up. Killing the timer here is the price of the inventory owning its own
     * cursor handoff; setPointerLock(false) below alone would not do it,
     * because the loop simply asks again 150 ms later.
     */
    if (open) cancelPersistentLock()
    screen.classList.toggle('hidden', !open)
    document.body.classList.toggle('menu-open', open)
    if (open) {
      placePause()
      inputLock.lock('menu')
      noa.container.setPointerLock(false)
    } else {
      closeOptions()
      inputLock.unlock('menu')
    }
  }

  let quitToTitle = null

  /* ---- build the button layout ---- */
  const L = PAUSE_LAYOUT
  const backRow = document.createElement('div')
  backRow.className = 'button-row'
  backRow.appendChild(mkButton('Back to Game', () => {
    setOpen(false)
    requestLockPersistently(noa)
  }, { wide: true }))
  buttonRows.appendChild(backRow)

  for (let i = 0; i < LINKS.length; i += 2) {
    const row = document.createElement('div')
    row.className = 'button-row'
    for (const item of LINKS.slice(i, i + 2)) {
      row.appendChild(
        item.action === 'options'
          ? mkButton(item.label, () => push('options'))
          : mkButton(item.label, null, { href: item.href }),
      )
    }
    buttonRows.appendChild(row)
  }

  const privacyRow = document.createElement('div')
  privacyRow.className = 'button-row'
  privacyRow.appendChild(mkButton('Privacy', () => push('privacy'), { wide: true }))
  buttonRows.appendChild(privacyRow)

  const quitRow = document.createElement('div')
  quitRow.className = 'button-row'
  quitRow.appendChild(mkButton('Save and Quit to Title', () => {
    setOpen(false)
    // The title screen (src/titleScreen.js) registers itself here.
    if (quitToTitle) quitToTitle()
    else window.close()
  }, { wide: true }))
  buttonRows.appendChild(quitRow)

  /*
   * Vertical placement, PauseScreen's: title at y 40, the grid's top at a
   * quarter of the height it does not use. In GUI pixels; the stylesheet's
   * --gui-zoom does the scaling, so this divides it back out.
   */
  // Rows counted live: profileScreen.js adds one above Save and Quit.
  function placePause() {
    const gridH = buttonRows.children.length * (L.button + L.rowGap)
    const s = effectiveGuiScale(settings.get('guiScale'))
    const guiH = window.innerHeight / s
    const top = Math.max(L.titleY + 12, Math.floor((guiH - gridH) * 0.25)) + L.rowGap
    buttonRows.style.top = `${top * 2}px`
  }
  placePause()
  window.addEventListener('resize', placePause)
  settings.onChange((k) => { if (k === 'guiScale') placePause() })

  /*
   * Escape. The browser exits pointer lock on Escape by itself and does not
   * deliver the keydown to the page, so this menu cannot be opened by
   * listening for the key -- it hangs off the resulting lostPointerLock
   * instead. Closing it, when the cursor is already free, does use keydown.
   * With an options screen up, Escape steps back one screen, as vanilla's
   * onClose returns to the parent.
   */
  document.addEventListener('keydown', (e) => {
    if (e.code !== 'Escape') return
    // 'title' too: Options... and Privacy open from the title screen.
    if (inputLock.otherScreenOpen('menu', 'title')) return
    if (screen.classList.contains('hidden')) return
    if (stack.length) { back(); return }
    setOpen(false)
    requestLockPersistently(noa)
  })

  return {
    open: () => setOpen(true), close: () => setOpen(false),
    get isOpen() { return !screen.classList.contains('hidden') },
    openPrivacy: ({ onExit: f = null } = {}) => { setOpen(true); stack.length = 0; onExit = f; push('privacy') },
    openOptions: (name = 'options', { onExit: f = null } = {}) => {
      setOpen(true); stack.length = 0; onExit = f; push('options'); if (name !== 'options') push(name)
    },
    setQuitToTitle: (f) => { quitToTitle = f },
    get screen() { return stack[stack.length - 1] ?? (screen.classList.contains('hidden') ? null : 'pause') },
    back,
  }
}
