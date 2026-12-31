import { SCALE, px } from './hud.js'
import { cancelPersistentLock } from './menu.js'
import { isSignId, signNormal } from './blocks.js'
import { SIGN_LINES, setSignText, signTextAt } from './signText.js'

// Sign edit screen. Opened from onBlockPlace like vanilla SignItem, never from setBlock (builds, /setblock).
// Order matters: lock inputLock before touching pointer lock; keydown is captured on document (see chat.js).

// Geometry in Minecraft GUI pixels.
const PANEL_W = 180
const ROW_H = 14
const PAD = 8
const FONT_PX = 18

// Vanilla getMaxTextLineWidth() = 90 px, 15 Monocraft characters, same as signText.js.
const MAX_LINE_WIDTH = 90
const GLYPH_W = 6
const MAX_CHARS = Math.floor(MAX_LINE_WIDTH / GLYPH_W)

/**
 * @param {*} noa
 * @param {{ inputLock: *, requestPointerLock?: () => void }} deps
 */
export function installSignScreen(noa, { inputLock, requestPointerLock }) {
  const root = document.getElementById('sign-edit')
  const panel = document.getElementById('sign-edit-panel')
  if (!root || !panel) throw new Error('sign-edit markup missing from index.html')

  // px() already applies SCALE.
  panel.style.width = px(PANEL_W)
  panel.style.padding = px(PAD)

  const inputs = []
  for (let i = 0; i < SIGN_LINES; i++) {
    const line = document.createElement('input')
    line.className = 'sign-edit-line'
    line.type = 'text'
    line.maxLength = MAX_CHARS
    line.spellcheck = false
    line.autocomplete = 'off'
    line.autocapitalize = 'off'
    line.style.height = px(ROW_H)
    // FONT_PX is CSS pixels at SCALE 2, as in chat.js.
    line.style.fontSize = px(FONT_PX / SCALE)
    line.dataset.line = String(i)
    panel.appendChild(line)
    inputs.push(line)
  }

  const done = document.createElement('button')
  done.id = 'sign-edit-done'
  done.className = 'mc-button'
  done.textContent = 'Done'
  panel.appendChild(done)

  let editing = null

  // Trailing blanks are sent as-is so line 4 can be cleared (signText.js drops them).
  const push = () => {
    if (!editing) return
    const { x, y, z, side } = editing
    setSignText(x, y, z, inputs.map(i => i.value), { side, colour: signTextAt(x, y, z, side)?.colour })
  }

  for (const line of inputs) line.addEventListener('input', push)

  // SignBlockEntity.isFacingFrontText. Placing always edits the front (SignItem).
  const sideFacing = (id, x, y, z) => {
    const n = signNormal(id)
    const p = noa.ents.getPosition(noa.playerEntity)
    if (!n || !p) return 'front'
    const dot = (p[0] - (x + 0.5)) * n[0] + (p[2] - (z + 0.5)) * n[2]
    return dot >= 0 ? 'front' : 'back'
  }

  // onBlockPlace reports the canonical id, so read the world back; attachment may already have broken it.
  const open = (x, y, z, side = null) => {
    if (editing) return false
    const id = noa.getBlock(x, y, z)
    if (!isSignId(id)) return false
    editing = { x, y, z, side: side ?? sideFacing(id, x, y, z) }

    // Lock first: pointer lock changes fire lostPointerLock synchronously.
    inputLock.lock('sign')
    root.classList.remove('hidden')
    document.body.classList.add('sign-open')

    const existing = signTextAt(x, y, z, editing.side)
    inputs.forEach((line, i) => { line.value = existing?.lines?.[i] ?? '' })

    // Cancel the previous screen's retry loop or it takes the cursor back.
    cancelPersistentLock()
    noa.container.setPointerLock(false)

    inputs[0].focus()
    inputs[0].setSelectionRange(inputs[0].value.length, inputs[0].value.length)
    return true
  }

  const close = () => {
    if (!editing) return
    push()
    editing = null
    for (const line of inputs) line.blur()
    root.classList.add('hidden')
    document.body.classList.remove('sign-open')
    inputLock.unlock('sign')
    document.getElementById('game').focus()
    // One request inside the ~1.25 s post-Escape cooldown is dropped, hence the persistent request.
    if (!inputLock.otherScreenOpen('sign')) requestPointerLock?.()
  }

  done.addEventListener('click', (e) => { e.preventDefault(); close() })

  const currentLine = () => inputs.indexOf(document.activeElement)

  const moveTo = (i) => {
    const line = inputs[Math.min(SIGN_LINES - 1, Math.max(0, i))]
    line.focus()
    // Vanilla puts the cursor at the end of the new line.
    line.setSelectionRange(line.value.length, line.value.length)
  }

  document.addEventListener('keydown', (e) => {
    if (!editing) return
    e.stopPropagation()

    if (e.key === 'Escape') { e.preventDefault(); close() }
    else if (e.key === 'ArrowUp') { e.preventDefault(); moveTo(currentLine() - 1) }
    else if (e.key === 'ArrowDown') { e.preventDefault(); moveTo(currentLine() + 1) }
    else if (e.key === 'Enter') {
      e.preventDefault()
      const i = currentLine()
      if (i < 0 || i >= SIGN_LINES - 1) close()
      else moveTo(i + 1)
    }
  }, true)

  // keyup is not stopped, so a key held at open is released in game-inputs.

  return {
    /** @returns {boolean} whether a screen actually opened. */
    open,
    close,
    get isOpen() { return editing !== null },
    get editingAt() { return editing ? [editing.x, editing.y, editing.z] : null },
    get editingSide() { return editing?.side ?? null },
    lines: () => inputs.map(i => i.value),
  }
}
