import { createItemIcon } from './blockIcon.js'
import { SCALE as HUD_SCALE, FONT_PX, px } from './hud.js'
import { stackMax, armorOf, ARMOR_SLOTS, itemId, itemName } from './items.js'
import { TABS, tabItems, searchItems, creativeListClick, fullStack } from './creative.js'
import { createChests, CHEST_SIZE } from './chests.js'
// menu.js owns the one pointer-lock retry loop; two loops would fight over the lock.
import { requestLockPersistently, cancelPersistentLock } from './menu.js'

// Minecraft layout: one 36-slot array, 0-8 the hotbar and 9-35 the main grid. A stack is { id, count } with an ITEM id (items.js).
// Armor (4) and offhand (1) are separate containers so add() can never fill them. Survival crafting was cut (docs/CUT-FEATURES.md).

export const HOTBAR_SIZE = 9
const TOTAL_SLOTS = 36

export function createInventory() {
  const inv = {
    slots: new Array(TOTAL_SLOTS).fill(null),
    armor: new Array(4).fill(null),
    offhand: new Array(1).fill(null),
    selected: 0,
    carried: null,
    open: false,
  }

  const listeners = new Set()
  const changed = () => listeners.forEach(fn => fn(inv))
  inv.onChange = fn => { listeners.add(fn); fn(inv); return () => listeners.delete(fn) }
  inv.emitChange = changed

  const container = (area) => (
    area === 'armor' ? inv.armor
      : area === 'offhand' ? inv.offhand
        : area === 'chest' ? (inv.openChest?.slots ?? NO_CHEST)
              : inv.slots
  )

  const NO_CHEST = Object.freeze(new Array(CHEST_SIZE * 2).fill(null))

  inv.chests = createChests()
  inv.openChest = null

  // Add items Minecraft's way: top up partial stacks, then empty slots. Main 36 only.
  // Returns the leftover count.
  inv.add = (id, count = 1) => {
    const max = stackMax(id)
    let left = count
    for (let i = 0; i < TOTAL_SLOTS && left > 0; i++) {
      const s = inv.slots[i]
      if (s && s.id === id && s.count < max) {
        const room = max - s.count
        const put = Math.min(room, left)
        s.count += put
        left -= put
      }
    }
    for (let i = 0; i < TOTAL_SLOTS && left > 0; i++) {
      if (!inv.slots[i]) {
        const put = Math.min(max, left)
        inv.slots[i] = { id, count: put }
        left -= put
      }
    }
    changed()
    return left
  }

  inv.selectedStack = () => inv.slots[inv.selected]

  inv.consumeSelected = () => {
    const s = inv.slots[inv.selected]
    if (!s) return null
    const id = s.id
    s.count--
    if (s.count <= 0) inv.slots[inv.selected] = null
    changed()
    return id
  }

  /**
   * Take items out of the selected slot to be thrown on the floor.
   *
   * Separate from consumeSelected because the two answer different questions:
   * placing wants "one item is gone, here is what it was", while Q wants the
   * STACK it just removed, since something has to go on the floor with a count
   * on it. Minecraft's Q takes one and Ctrl+Q takes the lot.
   *
   * @returns {{id: number, count: number}|null}
   */
  inv.takeSelected = (all = false) => {
    const s = inv.slots[inv.selected]
    if (!s) return null
    const count = all ? s.count : 1
    s.count -= count
    if (s.count <= 0) inv.slots[inv.selected] = null
    changed()
    return { id: s.id, count }
  }

  // Set by itemEntity.js to throw items on the floor. A hook so the model works headless; unset, items go back in.
  inv.dropper = null

  const discard = (id, count) => {
    if (inv.dropper) inv.dropper(id, count)
    else inv.add(id, count)
  }

  inv.select = (i) => {
    inv.selected = ((i % HOTBAR_SIZE) + HOTBAR_SIZE) % HOTBAR_SIZE
    changed()
  }

  inv.clearCarried = () => {
    if (!inv.carried) return
    discard(inv.carried.id, inv.carried.count)
    inv.carried = null
    changed()
  }

  const accepts = (area, index, id) => {
    if (area === 'armor') return armorOf(id)?.slot === ARMOR_SLOTS[index]
    return true
  }

  // Shift-click from decompiled vanilla (the wiki disagrees in three places): moveItemStackTo, per-menu quickMoveStack, and doClick's QUICK_MOVE repeat loop.

  // Menu slot order is not inv.slots. InventoryMenu: 0-3 armor, 4-30 slots 9-35, 31-39 slots 0-8 (hotbar last), 40 offhand.
  // ChestMenu: the chest's rows*9, then the main grid, then the hotbar.
  const buildChestMenu = (size) => {
    const slots = []
    for (let i = 0; i < size; i++) slots.push({ area: 'chest', index: i })
    for (let i = HOTBAR_SIZE; i < TOTAL_SLOTS; i++) slots.push({ area: 'main', index: i })
    for (let i = 0; i < HOTBAR_SIZE; i++) slots.push({ area: 'main', index: i })
    return slots
  }

  const buildMenu = () => {
    const slots = []
    for (let i = 0; i < 4; i++) slots.push({ area: 'armor', index: i })
    for (let i = HOTBAR_SIZE; i < TOTAL_SLOTS; i++) slots.push({ area: 'main', index: i })
    for (let i = 0; i < HOTBAR_SIZE; i++) slots.push({ area: 'main', index: i })
    slots.push({ area: 'offhand', index: 0 })
    return slots
  }

  // Vanilla's field names; ends are exclusive.
  const INV_MENU = {
    slots: buildMenu(),
    chain: quickMoveInventoryMenu,
    ARMOR_START: 0, ARMOR_END: 4,
    INV_START: 4, INV_END: 31,
    USE_ROW_START: 31, USE_ROW_END: 40,
    SHIELD_SLOT: 40,
  }
  const chestMenu = (size) => ({
    slots: buildChestMenu(size), chain: quickMoveChestMenu, CHEST_END: size,
  })
  const CHEST_MENUS = { [CHEST_SIZE]: chestMenu(CHEST_SIZE), [CHEST_SIZE * 2]: chestMenu(CHEST_SIZE * 2) }

  const openMenu = () => (inv.openChest ? CHEST_MENUS[inv.openChest.size] : INV_MENU)

  const slotGet = (d) => container(d.area)[d.index]
  inv.stackAt = slotGet

  const slotSet = (d, stack) => { container(d.area)[d.index] = stack }

  const mayPlace = (d, stack) => accepts(d.area, d.index, stack.id)

  const slotMaxStackSize = (stack) => stackMax(stack.id)

  // AbstractContainerMenu.moveItemStackTo, verbatim. Mutates the live stack. Two passes: top up matching stacks, then the first empty slot. Fusing them fragments stacks.
  const moveItemStackTo = (menu, stack, startIndex, endIndex, reverseDirection) => {
    let moved = false
    let i = reverseDirection ? endIndex - 1 : startIndex
    const inRange = () => (reverseDirection ? i >= startIndex : i < endIndex)
    const step = () => { i += reverseDirection ? -1 : 1 }

    if (stackMax(stack.id) > 1) {
      while (stack.count > 0 && inRange()) {
        const target = slotGet(menu.slots[i])
        // No mayPlace check in the merge pass, as in vanilla.
        if (target && target.id === stack.id) {
          const sum = target.count + stack.count
          const max = slotMaxStackSize(stack)
          if (sum <= max) {
            stack.count = 0
            target.count = sum
            moved = true
          } else if (target.count < max) {
            stack.count -= max - target.count
            target.count = max
            moved = true
          }
        }
        step()
      }
    }

    if (stack.count > 0) {
      i = reverseDirection ? endIndex - 1 : startIndex
      while (inRange()) {
        const d = menu.slots[i]
        if (!slotGet(d) && mayPlace(d, stack)) {
          // One empty slot then break, as in vanilla.
          const put = Math.min(stack.count, slotMaxStackSize(stack))
          slotSet(d, { id: stack.id, count: put })
          stack.count -= put
          moved = true
          break
        }
        step()
      }
    }

    return moved
  }

  const equipmentSlotForItem = (id) => armorOf(id)?.slot ?? 'mainhand'

  // InventoryMenu.quickMoveStack, verbatim. false means vanilla's ItemStack.EMPTY.
  function quickMoveInventoryMenu(m, index, stack) {
    const equip = equipmentSlotForItem(stack.id)
    // Vanilla's 8 - equipmentslot.getIndex() counts from boots; ARMOR_SLOTS is helmet first.
    const armorAt = ARMOR_SLOTS.indexOf(equip)
    const armorSlot = armorAt < 0 ? -1 : m.ARMOR_START + armorAt

    if (index >= m.ARMOR_START && index < m.ARMOR_END) {
      if (!moveItemStackTo(m, stack, m.INV_START, m.USE_ROW_END, false)) return false
    } else if (armorSlot >= 0 && !slotGet(m.slots[armorSlot])) {
      // Armor equips only into an empty slot; a second helmet falls through to main/hotbar moves.
      if (!moveItemStackTo(m, stack, armorSlot, armorSlot + 1, false)) return false
    } else if (equip === 'offhand' && !slotGet(m.slots[m.SHIELD_SLOT])) {
      if (!moveItemStackTo(m, stack, m.SHIELD_SLOT, m.SHIELD_SLOT + 1, false)) return false
    } else if (index >= m.INV_START && index < m.INV_END) {
      if (!moveItemStackTo(m, stack, m.USE_ROW_START, m.USE_ROW_END, false)) return false
    } else if (index >= m.USE_ROW_START && index < m.USE_ROW_END) {
      if (!moveItemStackTo(m, stack, m.INV_START, m.INV_END, false)) return false
    } else if (!moveItemStackTo(m, stack, m.INV_START, m.USE_ROW_END, false)) {
      return false
    }
    return true
  }

  function quickMoveChestMenu(m, index, stack) {
    if (index < m.CHEST_END) return moveItemStackTo(m, stack, m.CHEST_END, m.slots.length, true)
    return moveItemStackTo(m, stack, 0, m.CHEST_END, false)
  }

  // Shared tail of quickMoveStack. Returns a copy of the pre-move stack, or null for EMPTY; the repeat loop stops on that.
  const quickMoveStack = (menu, index) => {
    const d = menu.slots[index]
    const live = slotGet(d)
    if (!live) return null
    const original = { id: live.id, count: live.count }

    if (!menu.chain(menu, index, live)) return null

    if (live.count <= 0) slotSet(d, null)

    if (live.count === original.count) return null

    return original
  }

  // doClick's QUICK_MOVE case, verbatim: repeat while something moved and the slot refilled with the same item.
  const quickMove = (area, index) => {
    const menu = openMenu()
    const at = menu.slots.findIndex(d => d.area === area && d.index === index)
    if (at < 0) return

    let moved = quickMoveStack(menu, at)
    while (moved && slotGet(menu.slots[at])?.id === moved.id) {
      moved = quickMoveStack(menu, at)
    }

    changed()
  }

  // Minecraft click rules: left takes all or places/merges/swaps; right takes half (rounded up) or places one.
  inv.clickSlot = (index, button, area = 'main', shift = false) => {
    // Shift dispatches first and ignores the carried stack and button, as vanilla's doClick does.
    if (shift) { quickMove(area, index); return }


    const cells = container(area)
    const slot = cells[index]
    const half = button === 'right'

    if (!inv.carried) {
      if (!slot) return
      if (half) {
        const take = Math.ceil(slot.count / 2)
        inv.carried = { id: slot.id, count: take }
        slot.count -= take
        if (slot.count <= 0) cells[index] = null
      } else {
        inv.carried = slot
        cells[index] = null
      }
      changed()
      return
    }

    if (!accepts(area, index, inv.carried.id)) return

    const max = stackMax(inv.carried.id)

    if (!slot) {
      if (half) {
        cells[index] = { id: inv.carried.id, count: 1 }
        inv.carried.count--
        if (inv.carried.count <= 0) inv.carried = null
      } else {
        if (inv.carried.count > max) {
          cells[index] = { id: inv.carried.id, count: max }
          inv.carried.count -= max
        } else {
          cells[index] = inv.carried
          inv.carried = null
        }
      }
      changed()
      return
    }

    if (slot.id === inv.carried.id) {
      const room = max - slot.count
      const put = half ? Math.min(1, room) : Math.min(inv.carried.count, room)
      slot.count += put
      inv.carried.count -= put
      if (inv.carried.count <= 0) inv.carried = null
    } else if (!half) {
      const tmp = cells[index]
      cells[index] = inv.carried
      inv.carried = tmp
    }
    changed()
  }

  inv.equip = (id) => {
    const a = armorOf(id)
    if (!a) return false
    inv.armor[ARMOR_SLOTS.indexOf(a.slot)] = { id, count: 1 }
    changed()
    return true
  }

  return inv
}

// Slot positions from the vanilla menu classes, in GUI pixels.
const GUI_W = 176, GUI_H = 166

// Flat front-facing figure from the 64x64 skin's front faces, instead of a live 3D render.
const DOLL = [
  { name: 'head',  rect: [8, 8, 8, 8],   x: 4,  y: 0 },
  { name: 'body',  rect: [20, 20, 8, 12], x: 4, y: 8 },
  { name: 'armR',  rect: [44, 20, 4, 12], x: 0, y: 8 },
  { name: 'armL',  rect: [36, 52, 4, 12], x: 12, y: 8 },
  { name: 'legR',  rect: [4, 20, 4, 12],  x: 4, y: 20 },
  { name: 'legL',  rect: [20, 52, 4, 12], x: 8, y: 20 },
]
// Vanilla preview window spans x 26-78, y 8-78 GUI px on an opaque black recess.
const DOLL_SCALE = 4
const DOLL_ORIGIN = { x: 36, y: 11 }
const SLOT_PITCH = 18, SLOT_SIZE = 16
const GRID_X = 8, GRID_Y = 84, BAR_Y = 142

const ARMOR_ORIGIN = { x: 8, y: 8 }
const OFFHAND_ORIGIN = { x: 77, y: 62 }

// Vanilla's empty-slot outline sprites (gui/sprites/container/slot/*).
const SLOT_HINTS = { armor: ARMOR_SLOTS, offhand: ['shield'] }

// Labels are text at (8, imageHeight - 94), not sprite.
const LABEL_COLOR = '#404040'

// Vanilla tooltip. Colours sampled from tooltip/background.png and frame.png (minecraft.wiki/w/Java_Edition_GUI_textures).
// Text origin 12 GUI px right and above the cursor, box 4 px past the text, 10 px line pitch; flips and clamps at screen edges. Corner notches not drawn.
const TIP_CURSOR_OFFSET = 12
const TIP_PAD = 4
function createTooltip() {
  const el = document.createElement('div')
  el.id = 'gui-tooltip'
  el.className = 'hidden'
  const inner = document.createElement('div')
  inner.className = 'tip-inner'
  el.appendChild(inner)
  document.body.appendChild(el)

  const hide = () => el.classList.add('hidden')

  /** @param {string[]} lines first is the name, any rest are dimmed. */
  const show = (lines, clientX, clientY) => {
    inner.textContent = ''
    for (const [i, text] of lines.entries()) {
      const line = document.createElement('div')
      line.className = 'tip-line'
      line.textContent = text
      line.style.fontSize = `${FONT_PX}px`
      if (i > 0) line.classList.add('tip-dim')
      inner.appendChild(line)
    }
    el.classList.remove('hidden')
    move(clientX, clientY)
  }

  // Positioned after the text is in, since the edge flip needs the width.
  const move = (clientX, clientY) => {
    const w = el.offsetWidth, h = el.offsetHeight
    const edge = TIP_PAD * HUD_SCALE
    let left = clientX + (TIP_CURSOR_OFFSET - TIP_PAD) * HUD_SCALE
    if (left + w > window.innerWidth) {
      left = Math.max(edge, clientX - (TIP_CURSOR_OFFSET - TIP_PAD) * HUD_SCALE - w)
    }
    const top = clientY - (TIP_CURSOR_OFFSET + TIP_PAD) * HUD_SCALE
    el.style.transform = `translate(${Math.round(left)}px, ${
      Math.round(Math.min(Math.max(top, edge), window.innerHeight - h - edge))}px)`
  }

  // lines() is asked on every move: slot contents and the scrolled creative list change under a still pointer.
  const attach = (target, lines) => {
    const update = (e) => {
      const text = lines()
      if (!text) return hide()
      show(text, e.clientX, e.clientY)
    }
    target.addEventListener('mouseenter', update)
    target.addEventListener('mousemove', update)
    target.addEventListener('mouseleave', hide)
  }

  return { attach, hide }
}

export function installInventoryScreen(noa, inv, inputLock, gamemode = null) {
  const screen = document.getElementById('inventory')
  const panel = document.getElementById('inv-panel')
  const chestScreen = document.getElementById('chest')
  const chestPanel = document.getElementById('chest-panel')
  const creativeScreen = document.getElementById('creative')
  const creativePanel = document.getElementById('creative-panel')
  const carried = document.getElementById('inv-carried')

  carried.style.width = carried.style.height = px(SLOT_SIZE)

  panel.style.width = px(GUI_W)
  panel.style.height = px(GUI_H)
  panel.style.backgroundImage = 'url(/ui/inventory.png)'

  const doll = document.createElement('div')
  doll.id = 'inv-doll'
  doll.style.left = px(DOLL_ORIGIN.x)
  doll.style.top = px(DOLL_ORIGIN.y)
  for (const part of DOLL) {
    const el = document.createElement('div')
    el.className = 'doll-part'
    const [sx, sy, w, h] = part.rect
    el.style.width = `${w * DOLL_SCALE}px`
    el.style.height = `${h * DOLL_SCALE}px`
    el.style.left = `${part.x * DOLL_SCALE}px`
    el.style.top = `${part.y * DOLL_SCALE}px`
    el.style.backgroundImage = 'url(/skins/default.png)'
    el.style.backgroundSize = `${64 * DOLL_SCALE}px ${64 * DOLL_SCALE}px`
    el.style.backgroundPosition = `-${sx * DOLL_SCALE}px -${sy * DOLL_SCALE}px`
    doll.appendChild(el)
  }
  panel.appendChild(doll)

  // One cell factory and one tooltip for every screen, so click semantics cannot diverge.
  const tooltip = createTooltip()

  const cells = []
  const makeCell = (host, area, index, gx, gy) => {
    const cell = document.createElement('div')
    // .slot marks only the player's 36; other cells are .gui-slot only.
    cell.className = `gui-slot gui-slot-${area}${area === 'main' ? ' slot' : ''}`
    cell.dataset.area = area
    cell.dataset.index = index
    const hint = SLOT_HINTS[area]?.[index]
    if (hint) cell.dataset.hint = `url(/ui/slot_${hint}.png)`
    cell.style.left = px(gx)
    cell.style.top = px(gy)
    cell.style.width = cell.style.height = px(SLOT_SIZE)
    cell.addEventListener('mousedown', (e) => {
      e.preventDefault()
      // e.shiftKey from the event: a keyup missed while unfocused would latch Shift.
      inv.clickSlot(index, e.button === 2 ? 'right' : 'left', area, e.shiftKey)
    })
    cell.addEventListener('contextmenu', e => e.preventDefault())
    // No tooltip while carrying a stack, as in vanilla's AbstractContainerScreen.
    tooltip.attach(cell, () => {
      if (inv.carried) return null
      const stack = inv.stackAt({ area, index })
      return stack ? [itemName(stack.id)] : null
    })
    host.appendChild(cell)
    cells.push({ el: cell, area, index })
    return cell
  }

  const buildPanel = (host) => {
    for (let i = HOTBAR_SIZE; i < TOTAL_SLOTS; i++) {
      const n = i - HOTBAR_SIZE
      makeCell(host, 'main', i, GRID_X + (n % 9) * SLOT_PITCH, GRID_Y + Math.floor(n / 9) * SLOT_PITCH)
    }
    for (let i = 0; i < HOTBAR_SIZE; i++) makeCell(host, 'main', i, GRID_X + i * SLOT_PITCH, BAR_Y)

  }

  buildPanel(panel)
  for (let i = 0; i < ARMOR_SLOTS.length; i++) {
    makeCell(panel, 'armor', i, ARMOR_ORIGIN.x, ARMOR_ORIGIN.y + i * SLOT_PITCH)
  }
  makeCell(panel, 'offhand', 0, OFFHAND_ORIGIN.x, OFFHAND_ORIGIN.y)

  // Vanilla ChestScreen over generic_54: imageHeight 114 + rows*18, container rows from (8, 18).
  const chestCells = []
  for (let i = 0; i < CHEST_SIZE * 2; i++) {
    const el = makeCell(chestPanel, 'chest', i, GRID_X + (i % 9) * SLOT_PITCH, 18 + Math.floor(i / 9) * SLOT_PITCH)
    el.classList.add('drawn-slot')
    chestCells.push(el)
  }
  const chestMain = []
  for (let i = 0; i < TOTAL_SLOTS; i++) {
    const el = makeCell(chestPanel, 'main', i, GRID_X + (i % 9) * SLOT_PITCH, 0)
    el.classList.add('drawn-slot')
    chestMain.push(el)
  }
  const chestLabel = (text) => {
    const el = document.createElement('div')
    el.className = 'gui-label'
    el.textContent = text
    el.style.left = px(8)
    el.style.fontSize = `${FONT_PX}px`
    el.style.color = LABEL_COLOR
    chestPanel.appendChild(el)
    return el
  }
  const chestTitle = chestLabel('Chest')
  chestTitle.style.top = px(6)
  const chestInvLabel = chestLabel('Inventory')
  const setChestRows = (rows) => {
    const h = 114 + rows * 18, k = (rows - 4) * 18
    chestPanel.style.width = px(GUI_W)
    chestPanel.style.height = px(h)
    chestTitle.textContent = rows > 3 ? 'Large Chest' : 'Chest'
    chestInvLabel.style.top = px(h - 94)
    chestCells.forEach((el, i) => { el.style.display = i < rows * 9 ? '' : 'none' })
    chestMain.forEach((el, i) => {
      el.style.top = px(i < HOTBAR_SIZE ? 161 + k : 103 + k + Math.floor((i - HOTBAR_SIZE) / 9) * SLOT_PITCH)
    })
  }
  setChestRows(3)

  const paintSlot = (cell, stack) => {
    cell.textContent = ''
    if (cell.dataset.hint) cell.style.backgroundImage = stack ? 'none' : cell.dataset.hint
    if (!stack) return
    cell.appendChild(createItemIcon(stack.id, SLOT_SIZE * HUD_SCALE))
    if (stack.count > 1) {
      const n = document.createElement('span')
      n.className = 'count'
      n.textContent = stack.count
      cell.appendChild(n)
    }
  }

  inv.onChange(() => {
    for (const cell of cells) paintSlot(cell.el, inv.stackAt(cell))
    paintSlot(carried, inv.carried)
    carried.classList.toggle('hidden', !inv.carried)
  })

  document.addEventListener('mousemove', (e) => {
    if (!inv.open) return
    const half = (SLOT_SIZE * HUD_SCALE) / 2
    carried.style.transform = `translate(${e.clientX - half}px, ${e.clientY - half}px)`
  })

  const creative = buildCreativeScreen(inv, {
    screen: creativeScreen, panel: creativePanel, makeCell, paintSlot, tooltip,
    repaint: () => inv.emitChange(),
  })

  let current = null

  const show = (which, at = null) => {
    if (current === which && inv.openChest === at) return
    if (inv.openChest && inv.openChest !== at) { const was = inv.openChest; inv.openChest = null; was.onClose?.() }
    if (current) inv.clearCarried()
    current = which

    // Set before releasing pointer lock: main.js reads it in lostPointerLock.
    inv.open = !!which
    screen.classList.toggle('hidden', which !== 'inventory')
    creativeScreen.classList.toggle('hidden', which !== 'creative')
    chestScreen.classList.toggle('hidden', which !== 'chest')
    inv.openChest = which === 'chest' ? at : null
    if (which === 'chest') setChestRows(at.size / 9)
    if (which === 'creative') creative.opened()
    // No mouseleave fires when the cell goes away.
    tooltip.hide()
    document.body.classList.toggle('inv-open', inv.open)

    // Close asks for the lock persistently, since a post-Escape cooldown rejects a single request (see menu.js). Open cancels any old retry loop.
    if (inv.open) inputLock.lock('inventory')
    else inputLock.unlock('inventory')
    if (inv.open) { cancelPersistentLock(); noa.container.setPointerLock(false) }
    else requestLockPersistently(noa)
    inv.emitChange()
  }

  const playerScreen = () => (gamemode?.caps?.infiniteResources ? 'creative' : 'inventory')

  const setOpen = (open) => show(open ? playerScreen() : null)

  // noa binds KeyE to alt-fire too, and bind() appends, so E placed a block.
  noa.inputs.unbind('alt-fire')
  noa.inputs.bind('alt-fire', 'Mouse3')
  noa.inputs.bind('inventory', 'KeyE')
  noa.inputs.down.on('inventory', () => show(current ? null : playerScreen()))

  // While a screen is open this capture-phase handler owns Escape and stops it, so bubbling handlers never see a just-cleared inv.open.
  // keyup is left alone (see chat.js).
  document.addEventListener('keydown', (e) => {
    if (e.code !== 'Escape' || !current) return
    e.stopPropagation()
    show(null)
  }, true)

  const api = {
    openChest: (view) => show('chest', view),
    setOpen, current: () => current,
    creative,
  }

  inv.screen = api
  return api
}

// Creative picker, a second screen. Geometry from vanilla's CreativeModeInventoryScreen in GUI px.
// Drawn in CSS, not sprites, because the CE texture pack has no creative_inventory art. Colours are Minecraft's GUI palette.
const CREATIVE_W = 195, CREATIVE_H = 136
const LIST_COLS = 9, LIST_ROWS = 5
const LIST_ORIGIN = { x: 9, y: 18 }
const CREATIVE_BAR_Y = 112
const SCROLL = { x: 175, y: 18, w: 12, h: 112, thumb: 15 }
const DESTROY_SLOT = { x: 173, y: CREATIVE_BAR_Y }
const SEARCH_BOX = { x: 82, y: 6, w: 80, h: 9 }
const TAB_W = 26, TAB_H = 32, TAB_PITCH = 28, TAB_OVERLAP = 4

// Not vanilla: armor and offhand go in the right-hand column, since there is no tab_inventory sprite or preview.
const INV_TAB_ARMOR_X = 173
const INV_TAB_ARMOR_Y = 18

function buildCreativeScreen(inv, { screen, panel, makeCell, paintSlot, tooltip, repaint }) {
  panel.style.width = px(CREATIVE_W)
  panel.style.height = px(CREATIVE_H)

  let tab = TABS[0]
  let scrollRow = 0
  let query = ''

  const title = document.createElement('div')
  title.className = 'gui-label'
  title.style.left = px(8)
  title.style.top = px(6)
  title.style.fontSize = `${FONT_PX}px`
  title.style.color = LABEL_COLOR
  panel.appendChild(title)

  const search = document.createElement('input')
  search.id = 'creative-search'
  search.type = 'text'
  search.spellcheck = false
  search.style.left = px(SEARCH_BOX.x)
  search.style.top = px(SEARCH_BOX.y - 2)
  search.style.width = px(SEARCH_BOX.w)
  search.style.height = px(SEARCH_BOX.h + 3)
  search.style.fontSize = `${FONT_PX}px`
  panel.appendChild(search)

  // 45 cells form a window onto the full list; scrollRow picks the entries.
  const listCells = []
  for (let r = 0; r < LIST_ROWS; r++) {
    for (let c = 0; c < LIST_COLS; c++) {
      const el = document.createElement('div')
      el.className = 'gui-slot drawn-slot creative-cell'
      el.style.left = px(LIST_ORIGIN.x + c * SLOT_PITCH)
      el.style.top = px(LIST_ORIGIN.y + r * SLOT_PITCH)
      el.style.width = el.style.height = px(SLOT_SIZE)
      tooltip.attach(el, () => {
        if (!el.dataset.item || inv.carried) return null
        return [itemName(Number(el.dataset.item))]
      })
      panel.appendChild(el)
      listCells.push(el)
    }
  }

  const hotbarCells = []
  for (let i = 0; i < HOTBAR_SIZE; i++) {
    hotbarCells.push(makeCell(panel, 'main', i, LIST_ORIGIN.x + i * SLOT_PITCH, CREATIVE_BAR_Y))
  }
  const invTabCells = []
  for (let i = HOTBAR_SIZE; i < TOTAL_SLOTS; i++) {
    const n = i - HOTBAR_SIZE
    invTabCells.push(makeCell(panel, 'main', i,
      LIST_ORIGIN.x + (n % 9) * SLOT_PITCH, LIST_ORIGIN.y + Math.floor(n / 9) * SLOT_PITCH))
  }
  for (let i = 0; i < ARMOR_SLOTS.length; i++) {
    invTabCells.push(makeCell(panel, 'armor', i, INV_TAB_ARMOR_X, INV_TAB_ARMOR_Y + i * SLOT_PITCH))
  }
  invTabCells.push(makeCell(panel, 'offhand', 0, INV_TAB_ARMOR_X, INV_TAB_ARMOR_Y + 4 * SLOT_PITCH))
  for (const el of [...hotbarCells, ...invTabCells]) el.classList.add('drawn-slot')

  // Destroy slot, vanilla's (173, 112) on the Survival Inventory tab. Not a container.
  const destroy = document.createElement('div')
  destroy.className = 'gui-slot drawn-slot creative-destroy'
  destroy.style.left = px(DESTROY_SLOT.x)
  destroy.style.top = px(DESTROY_SLOT.y)
  destroy.style.width = destroy.style.height = px(SLOT_SIZE)
  tooltip.attach(destroy, () => ['Destroy Item', 'shift-click to clear your inventory'])
  panel.appendChild(destroy)

  const track = document.createElement('div')
  track.className = 'creative-track'
  track.style.left = px(SCROLL.x)
  track.style.top = px(SCROLL.y)
  track.style.width = px(SCROLL.w)
  track.style.height = px(SCROLL.h)
  const thumb = document.createElement('div')
  thumb.className = 'creative-thumb'
  thumb.style.width = px(SCROLL.w)
  thumb.style.height = px(SCROLL.thumb)
  track.appendChild(thumb)
  panel.appendChild(track)

  const tabEls = new Map()
  for (const t of TABS) {
    const el = document.createElement('div')
    el.className = `gui-tab gui-tab-${t.row}`
    el.style.left = px(t.column * TAB_PITCH)
    el.style.top = px(t.row === 'top' ? -(TAB_H - TAB_OVERLAP) : CREATIVE_H - TAB_OVERLAP)
    el.style.width = px(TAB_W)
    el.style.height = px(TAB_H)
    tooltip.attach(el, () => [t.label])
    const icon = createItemIcon(itemId(t.icon), SLOT_SIZE * HUD_SCALE)
    icon.classList.add('gui-tab-icon')
    el.appendChild(icon)
    el.addEventListener('mousedown', (e) => { e.preventDefault(); selectTab(t) })
    panel.appendChild(el)
    tabEls.set(t.id, el)
  }

  const listing = () => (tab.special === 'search' ? searchItems(query)
    : tab.special ? [] : tabItems(tab.id))

  const maxScroll = () => Math.max(0, Math.ceil(listing().length / LIST_COLS) - LIST_ROWS)

  const paintList = () => {
    const ids = listing()
    const first = scrollRow * LIST_COLS
    listCells.forEach((el, i) => {
      const id = ids[first + i]
      el.dataset.item = id ?? ''
      paintSlot(el, id ? { id, count: 1 } : null)
      el.querySelector('.count')?.remove()
    })
    const max = maxScroll()
    thumb.style.transform = `translateY(${max ? (scrollRow / max) * (SCROLL.h - SCROLL.thumb) * HUD_SCALE : 0}px)`
    thumb.classList.toggle('disabled', max === 0)
  }

  const selectTab = (t) => {
    tab = t
    scrollRow = 0
    title.textContent = t.label
    for (const [id, el] of tabEls) el.classList.toggle('selected', id === t.id)
    const isInventory = t.special === 'inventory'
    const isSearch = t.special === 'search'
    panel.classList.toggle('on-inventory-tab', isInventory)
    search.classList.toggle('hidden', !isSearch)
    title.classList.toggle('hidden', isSearch)
    for (const el of listCells) el.classList.toggle('hidden', isInventory)
    for (const el of invTabCells) el.classList.toggle('hidden', !isInventory)
    destroy.classList.toggle('hidden', !isInventory)
    track.classList.toggle('hidden', isInventory)
    if (isSearch) search.focus()
    else search.blur()
    paintList()
  }

  const scrollBy = (rows) => {
    const next = Math.max(0, Math.min(maxScroll(), scrollRow + rows))
    if (next === scrollRow) return
    scrollRow = next
    paintList()
  }

  panel.addEventListener('wheel', (e) => {
    e.preventDefault()
    scrollBy(Math.sign(e.deltaY))
  }, { passive: false })

  const scrollToY = (clientY) => {
    const box = track.getBoundingClientRect()
    const half = (SCROLL.thumb * HUD_SCALE) / 2
    const span = box.height - SCROLL.thumb * HUD_SCALE
    const f = span > 0 ? (clientY - box.top - half) / span : 0
    scrollRow = Math.max(0, Math.min(maxScroll(), Math.round(f * maxScroll())))
    paintList()
  }
  let dragging = false
  track.addEventListener('mousedown', (e) => { e.preventDefault(); dragging = true; scrollToY(e.clientY) })
  document.addEventListener('mousemove', (e) => { if (dragging) scrollToY(e.clientY) })
  document.addEventListener('mouseup', () => { dragging = false })

  search.addEventListener('input', () => { query = search.value; scrollRow = 0; paintList() })
  search.addEventListener('keydown', (e) => { if (e.code !== 'Escape') e.stopPropagation() })

  for (const el of listCells) {
    el.addEventListener('contextmenu', e => e.preventDefault())
    el.addEventListener('mousedown', (e) => {
      e.preventDefault()
      const id = Number(el.dataset.item)
      if (!id) return
      // Middle-click is pick-block (minecraft.wiki/w/Inventory).
      inv.carried = e.button === 1
        ? fullStack(id)
        : creativeListClick(inv.carried, id, {
          button: e.button === 2 ? 'right' : 'left', shift: e.shiftKey,
        })
      inv.emitChange()
    })
  }

  // Capture-phase pick-block on the player's slots, before the cell's own handler.
  panel.addEventListener('mousedown', (e) => {
    if (e.button !== 1) return
    const cell = e.target.closest('.gui-slot-main, .gui-slot-armor, .gui-slot-offhand')
    if (!cell) return
    e.preventDefault()
    e.stopPropagation()
    const stack = inv.stackAt({ area: cell.dataset.area, index: Number(cell.dataset.index) })
    if (stack) { inv.carried = fullStack(stack.id); inv.emitChange() }
  }, true)

  // Shift-click clears every container (minecraft.wiki/w/Creative).
  destroy.addEventListener('contextmenu', e => e.preventDefault())
  destroy.addEventListener('mousedown', (e) => {
    e.preventDefault()
    if (e.shiftKey) {
      inv.slots.fill(null)
      inv.armor.fill(null)
      inv.offhand.fill(null)
    }
    inv.carried = null
    inv.emitChange()
  })

  // Number key over a list cell puts a stack in that hotbar slot (minecraft.wiki/w/Creative_inventory). Hovered cell found by elementFromPoint.
  let pointer = { x: 0, y: 0 }
  document.addEventListener('mousemove', (e) => { pointer = { x: e.clientX, y: e.clientY } })
  document.addEventListener('keydown', (e) => {
    if (screen.classList.contains('hidden')) return
    if (document.activeElement === search) return
    const n = /^Digit([1-9])$/.exec(e.code)
    if (!n) return
    const el = document.elementFromPoint(pointer.x, pointer.y)
    if (!el?.classList.contains('creative-cell')) return
    const id = Number(el.dataset.item)
    if (!id) return
    inv.slots[Number(n[1]) - 1] = fullStack(id)
    inv.emitChange()
  })

  selectTab(TABS[0])

  return {
    // Clears the query on open; vanilla keeps it.
    opened: () => { query = ''; search.value = ''; selectTab(tab) },
    selectTab: (id) => selectTab(TABS.find(t => t.id === id) ?? TABS[0]),
    currentTab: () => tab.id,
    scrollTo: (row) => { scrollRow = Math.max(0, Math.min(maxScroll(), row)); paintList() },
    scrollRow: () => scrollRow,
    maxScroll,
    listing,
    repaint: () => { paintList(); repaint() },
  }
}
