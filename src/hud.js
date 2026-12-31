import { createItemIcon } from './blockIcon.js'
import { itemName } from './items.js'
import { HOTBAR_SIZE } from './inventory.js'
import { armorPoints } from './armor.js'
import { MAX_HEALTH, MAX_FOOD } from './survival.js'
import { MC } from './physics.js'

// Survival HUD from Minecraft's sprites at its geometry, in GUI pixels times SCALE.
// hotbar 182x22 (slots at x = 3 + i*20), selection 24x24, hearts/food 9x9 at pitch 8, xp bar 182x5.
export const SCALE = 2

const MAX_ARMOR = 20

// Minecraft's font advances 6 GUI px; Monocraft's advance is 2/3 em, so 18px at SCALE 2.
export const FONT_PX = SCALE * 6 / (2 / 3)
const HOTBAR_W = 182, HOTBAR_H = 22
const SLOT_PITCH = 20, SLOT_INSET = 3, SLOT_SIZE = 16
const SEL_SIZE = 24

// Vertical stack from Gui.java, GUI px up from the screen bottom: hotbar 0..22, xp 24..29,
// hearts/hunger 30..39, armor 40..49, held item name 50..59. The name is anchored to the screen bottom,
// not stacked, so it does not move when the armor row hides. Vanilla's +14 in creative is not reproduced.
const TEXT_LINE = 9
const HELD_NAME_BOTTOM = 50
const HIGHLIGHT_TICKS = 40
const HIGHLIGHT_FADE_TICKS = 10

// Air bubbles share the armor row's band (screenHeight - 39 - 10) on the right. Anchored, because the
// armor row removes itself at zero points.
const AIR_BOTTOM = 40
const GAP_UNDER_XP = 2       // the wide one: the level number sits in it
const GAP_UNDER_HEARTS = 1
const GAP_UNDER_ARMOR = 1

export const px = (n) => `${n * SCALE}px`

function spriteEl(src, w, h) {
  const el = document.createElement('div')
  el.className = 'sprite'
  el.style.backgroundImage = `url(${src})`
  el.style.width = px(w)
  el.style.height = px(h)
  return el
}

// Values are in half units. The half icon tests points > 0 because health is a float once armor applies.
function iconRow(container, count, kind, rightToLeft, withBlink = false) {
  const icons = []
  for (let i = 0; i < count; i++) {
    const wrap = document.createElement('div')
    wrap.className = 'icon-slot'
    wrap.style.width = px(9)
    wrap.style.height = px(9)
    wrap.style.left = px(rightToLeft ? (count - 1 - i) * 8 : i * 8)

    const empty = spriteEl(`/ui/${kind}_empty.png`, 9, 9)
    // Pale blink heart drawn between container and live heart; vanilla draws both during the flash.
    const blink = withBlink ? spriteEl(`/ui/${kind}_full_blink.png`, 9, 9) : null
    if (blink) { blink.classList.add('blink'); blink.style.opacity = '0' }
    const fill = spriteEl(`/ui/${kind}_full.png`, 9, 9)
    fill.classList.add('fill')
    wrap.append(empty, ...(blink ? [blink] : []), fill)
    container.appendChild(wrap)
    icons.push({ wrap, empty, blink, fill, kind })
  }
  return icons
}

function paintRow(icons, value, layer = 'fill', suffix = '') {
  icons.forEach((icon, i) => {
    const el = icon[layer]
    if (!el) return
    const points = value - i * 2
    if (points >= 2) {
      el.style.backgroundImage = `url(/ui/${icon.kind}_full${suffix}.png)`
      el.style.opacity = '1'
    } else if (points > 0) {
      el.style.backgroundImage = `url(/ui/${icon.kind}_half${suffix}.png)`
      el.style.opacity = '1'
    } else {
      el.style.opacity = '0'
    }
  })
}

// Damage animation (Gui.renderPlayerStats), all driven by the tick counter: lost hearts flash pale for
// 20 ticks, and at 4 half-hearts or less every heart jitters. No regeneration wave (no status effects).

// Vanilla names: healthUpdateCounter (BLINK_TICKS), the /3 %2 alternation, 1000 ms catch-up.
// The heal blink branch needs potions and i-frames, so it is not implemented.
export const BLINK_TICKS = 20
const BLINK_HALF_PERIOD = 3
const SETTLE_MS = 1000
const TICK_MS = 50
const JITTER_BELOW = 4

// Pure so a test can pin the timing. Pulses at 17..15, 11..9 and 5..3 ticks left.
export const heartFlashOn = (left) =>
  left > 0 && Math.floor(left / BLINK_HALF_PERIOD) % 2 === 1

// java.util.Random: rand.setSeed(updateCounter * 312871), one nextInt(2) per heart, high index to low.
// The seed is a wrapping int multiply (Math.imul); nextInt(2) is bit 47 of the state.
const LCG_MULT = 0x5DEECE66Dn
const LCG_MASK = (1n << 48n) - 1n

function tickCoinFlips(tick) {
  let s = (BigInt.asUintN(64, BigInt(Math.imul(tick, 312871))) ^ LCG_MULT) & LCG_MASK
  return () => {
    s = (s * LCG_MULT + 0xBn) & LCG_MASK
    return Number((s >> 47n) & 1n)
  }
}

function heartAnimation(hearts) {
  let displayHealth = MAX_HEALTH   // vanilla lastPlayerHealth: the lagging one
  let prevHealth = MAX_HEALTH      // vanilla playerHealth: strictly last frame
  let blinkUntilTick = -1          // vanilla healthUpdateCounter
  // -Infinity, not 0: performance.now() starts near zero, so 0 would hold displayHealth stale for a second.
  let settledAt = -Infinity

  return (health, tick, nowMs) => {
    const h = Math.ceil(health)

    // Read the flag before updating the counter, as vanilla does.
    const blinking = heartFlashOn(blinkUntilTick - tick)

    if (h < prevHealth) {
      settledAt = nowMs
      blinkUntilTick = tick + BLINK_TICKS
    }
    if (nowMs - settledAt > SETTLE_MS) {
      displayHealth = h
      settledAt = nowMs
    }
    prevHealth = h

    const container = `url(/ui/heart_empty${blinking ? '_blink' : ''}.png)`
    for (const icon of hearts) icon.empty.style.backgroundImage = container

    paintRow(hearts, blinking ? displayHealth : 0, 'blink', '_blink')

    // Inline top in GUI px, zero at rest. Descending to consume the random sequence in vanilla order.
    const flip = tickCoinFlips(tick)
    for (let i = hearts.length - 1; i >= 0; i--) {
      const jitter = h <= JITTER_BELOW ? flip() : 0
      hearts[i].wrap.style.top = px(jitter)
    }
  }
}

// Bubbles have no half or empty state (vanilla draws nothing for a spent bubble), so not iconRow.
function airRow(hud) {
  const row = document.createElement('div')
  row.id = 'air-row'
  row.style.position = 'absolute'
  row.style.right = '0'
  row.style.bottom = px(AIR_BOTTOM)
  row.style.width = px(9 + 8 * (MC.AIR_BUBBLES - 1))
  row.style.height = px(9)
  hud.appendChild(row)

  const bubbles = []
  for (let i = 0; i < MC.AIR_BUBBLES; i++) {
    const b = spriteEl('/ui/air_full.png', 9, 9)
    b.style.inset = 'auto'
    b.style.top = '0'
    b.style.right = px(i * 8)
    row.appendChild(b)
    bubbles.push(b)
  }

  return (air) => {
    // Vanilla: full = ceil((air - 2) * 10 / max), partial = ceil(air * 10 / max) - full.
    const full = Math.ceil(((air - 2) * MC.AIR_BUBBLES) / MC.AIR_TICKS)
    const shown = Math.ceil((air * MC.AIR_BUBBLES) / MC.AIR_TICKS)
    bubbles.forEach((b, i) => {
      b.style.display = i < shown ? 'block' : 'none'
      b.style.backgroundImage = `url(/ui/air_${i < full ? 'full' : 'bursting'}.png)`
    })
    row.style.display = air >= MC.AIR_TICKS ? 'none' : 'block'
  }
}

export function installHUD(noa, { inventory, survival }) {
  const hud = document.getElementById('hud')
  hud.style.width = px(HOTBAR_W)

  document.getElementById('xp-row').style.marginBottom = px(GAP_UNDER_XP)
  document.getElementById('status').style.marginBottom = px(GAP_UNDER_HEARTS)
  document.getElementById('armor-row').style.marginBottom = px(GAP_UNDER_ARMOR)

  const bar = document.getElementById('hotbar')
  bar.style.width = px(HOTBAR_W)
  bar.style.height = px(HOTBAR_H)
  bar.style.backgroundImage = 'url(/ui/hotbar.png)'

  const selection = spriteEl('/ui/hotbar_selection.png', SEL_SIZE, SEL_SIZE)
  selection.id = 'hotbar-selection'
  bar.appendChild(selection)

  const slots = []
  for (let i = 0; i < HOTBAR_SIZE; i++) {
    const cell = document.createElement('div')
    cell.className = 'hotbar-slot'
    cell.style.left = px(SLOT_INSET + i * SLOT_PITCH)
    cell.style.top = px(SLOT_INSET)
    cell.style.width = px(SLOT_SIZE)
    cell.style.height = px(SLOT_SIZE)
    bar.appendChild(cell)
    slots.push(cell)
  }

  const label = document.getElementById('held-name')
  // Positioned, not stacked. Line box pinned to 9px so glyphs do not reach the hearts.
  label.style.bottom = px(HELD_NAME_BOTTOM)
  label.style.height = px(TEXT_LINE)
  label.style.lineHeight = px(TEXT_LINE)
  label.style.fontSize = `${FONT_PX}px`
  // Gui.tick toolHighlightTimer: 40 ticks on item or name change, alpha timer * 256 / 10.
  label.style.transition = 'none'
  let highlightAt = -Infinity
  let lastHeld = null

  inventory.onChange((inv) => {
    selection.style.left = px(inv.selected * SLOT_PITCH - 1)
    selection.style.top = px(-1)

    for (let i = 0; i < HOTBAR_SIZE; i++) {
      const cell = slots[i]
      cell.textContent = ''
      const stack = inv.slots[i]
      if (!stack) continue
      cell.appendChild(createItemIcon(stack.id, SLOT_SIZE * SCALE))
      if (stack.count > 1) {
        const n = document.createElement('span')
        n.className = 'count'
        n.textContent = stack.count
        cell.appendChild(n)
      }
    }

    const stack = inv.slots[inv.selected]
    const held = stack ? itemName(stack.id) : null
    if (held !== lastHeld) {
      lastHeld = held
      label.textContent = held ?? ''
      highlightAt = held ? performance.now() : -Infinity
    }
  })

  // Vanilla hides the armor row at zero points.
  const armorEl = document.getElementById('armor')
  const armorRow = document.getElementById('armor-row')
  armorEl.style.height = px(9)
  armorEl.style.width = px(9 + 8 * (MAX_ARMOR / 2 - 1))
  const armorIcons = iconRow(armorEl, MAX_ARMOR / 2, 'armor', false)

  inventory.onChange((inv) => {
    const points = armorPoints(inv)
    armorRow.classList.toggle('hidden', points <= 0)
    paintRow(armorIcons, points)
  })

  const heartsEl = document.getElementById('hearts')
  const hungerEl = document.getElementById('hunger')
  heartsEl.style.height = hungerEl.style.height = px(9)
  heartsEl.style.width = hungerEl.style.width = px(9 + 8 * (MAX_HEALTH / 2 - 1))

  const hearts = iconRow(heartsEl, MAX_HEALTH / 2, 'heart', false, true)
  const food = iconRow(hungerEl, MAX_FOOD / 2, 'food', true)

  const xpBg = document.getElementById('xp-bar')
  xpBg.style.width = px(HOTBAR_W)
  xpBg.style.height = px(5)
  xpBg.style.backgroundImage = 'url(/ui/xp_bg.png)'
  const xpFill = document.getElementById('xp-fill')
  xpFill.style.height = px(5)
  xpFill.style.backgroundImage = 'url(/ui/xp_fill.png)'
  xpFill.style.backgroundSize = `${HOTBAR_W * SCALE}px ${5 * SCALE}px`
  const xpLevel = document.getElementById('xp-level')

  const paintAir = airRow(hud)

  const animateHearts = heartAnimation(hearts)
  // Per frame, as vanilla's renderPlayerStats, with the tick derived from the wall clock so timing does
  // not depend on render rate.
  const bootedAt = performance.now()
  let health = MAX_HEALTH
  let saturation = 5
  let foodLevel = MAX_FOOD
  noa.on('beforeRender', () => {
    const now = performance.now()
    const tick = Math.floor((now - bootedAt) / TICK_MS)
    animateHearts(health, tick, now)
    perFrame(now, tick)
  })
  noa.on('tick', () => {
    const now = performance.now()
    const tick = Math.floor((now - bootedAt) / TICK_MS)
    perFrame(now, tick)
  })
  function perFrame(now, tick) {

    const left = HIGHLIGHT_TICKS - (now - highlightAt) / TICK_MS
    const alpha = Math.max(0, Math.min(1, left / HIGHLIGHT_FADE_TICKS))
    label.style.opacity = String(alpha)
    label.classList.toggle('visible', alpha > 0)

    shakeFood(tick)
  }

  // Gui.renderFood: at zero saturation, on ticks where tickCount % (food * 3 + 1) == 0, each drumstick
  // moves nextInt(3) - 1 px.
  let lastShakeTick = -1
  function shakeFood(tick) {
    if (tick === lastShakeTick) return
    lastShakeTick = tick
    const shaking = saturation <= 0 && tick % (foodLevel * 3 + 1) === 0
    for (const icon of food) {
      icon.wrap.style.top = px(shaking ? Math.floor(Math.random() * 3) - 1 : 0)
    }
  }

  survival.onChange((s) => {
    paintAir(s.air)
    health = s.health
    paintRow(hearts, s.health)
    paintRow(food, s.food)
    saturation = s.saturation ?? 5
    foodLevel = s.food
    xpFill.style.width = px(HOTBAR_W * s.xpProgress)
    xpLevel.textContent = s.xpLevel > 0 ? s.xpLevel : ''
    document.getElementById('death').classList.toggle('hidden', !s.dead)
    const score = document.querySelector('#death-score span')
    if (score) score.textContent = String(s.score ?? 0)
  })

  const coords = document.getElementById('coords')
  const player = noa.playerEntity
  // Throttled to 5Hz to avoid per-frame layout.
  let last = 0
  noa.on('tick', () => {
    const now = performance.now()
    if (now - last < 200) return
    last = now
    const p = noa.ents.getPositionData(player).position
    coords.textContent = `${Math.floor(p[0])} ${Math.floor(p[1])} ${Math.floor(p[2])}`
  })

}
