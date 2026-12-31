import { BLOCK_BY_ID, iconFaces } from './blocks.js'
import { SHAPE_BOXES } from './blockMeshes.js'
import { item, itemPlaces } from './items.js'

// Inventory icons: a block is a CSS 3D cube of its 16x16 faces (pixelated), anything else a flat sprite.
export function createItemIcon(itemId, size = 32) {
  // Items that place a block but have a flat item model (torch: item/generated) draw as sprites.
  return itemPlaces(itemId) && !item(itemId)?.flat
    ? blockCube(itemPlaces(itemId), size)
    : flatSprite(itemId, size)
}

// Non-cube icons use the same SHAPE_BOXES as the mesh, read from static def.shape (shapeBoxesFor is
// empty until noa boots).
const UNIT_CUBE = [[0, 0, 0, 1, 1, 1]]

function blockCube(blockId, size) {
  const def = BLOCK_BY_ID.get(blockId)
  const el = document.createElement('div')
  el.className = 'block-icon'
  if (!def) return el

  // Blocks with a distinct front (furnace, crafting table) show it on the left face, as vanilla's icon does.
  const faces = { ...iconFaces(def), front: def.all ?? def.front ?? def.side }
  el.style.setProperty('--icon-size', `${size}px`)
  el.dataset.shape = def.shape ?? 'cube'
  for (const box of SHAPE_BOXES[def.shape] ?? UNIT_CUBE) {
    for (const face of boxFaces(box, faces)) el.appendChild(face)
  }
  return el
}

// Block-local x right, y up, z toward the viewer, 0..1. CSS y points down. Brightness ladder:
// top 100%, front 80%, side 60%.
function boxFaces([x0, y0, z0, x1, y1, z1], faces) {
  const w = x1 - x0, h = y1 - y0, d = z1 - z0
  const mx = (x0 + x1) / 2, my = (y0 + y1) / 2, mz = (z0 + z1) / 2
  return [
    // [class, texture, brightness, width, height, centre, extra rotation, texture sub-rectangle]
    ['top', faces.top, 1.0, w, d, [mx, y1, mz], ' rotateX(90deg)', [x0, w, z0, d]],
    ['front', faces.front, 0.8, w, h, [mx, my, z1], '', [x0, w, 1 - y1, h]],
    ['side', faces.side, 0.6, d, h, [x1, my, mz], ' rotateY(90deg)', [z0, d, 1 - y1, h]],
  ].map(([cls, texture, brightness, fw, fh, [cx, cy, cz], rotate, crop]) => {
    const el = document.createElement('div')
    el.className = `icon-face icon-${cls}`
    el.style.width = u(fw)
    el.style.height = u(fh)
    el.style.left = `calc(50% - ${u(fw / 2)})`
    el.style.top = `calc(50% - ${u(fh / 2)})`
    el.style.transform =
      `translate3d(${u(cx - 0.5)}, ${u(0.5 - cy)}, ${u(cz - 0.5)})${rotate}`
    el.style.backgroundImage = `url(/textures/${texture}.png)`
    el.style.filter = `brightness(${brightness})`
    applyCrop(el, crop)
    return el
  })
}

const u = (n) => `calc(var(--face) * ${n})`

// Show the texture slice the face covers, like blockMeshes.js's UVs. Background scaled to 1/span and
// positioned at f / (1 - span) * 100%.
function applyCrop(el, [fx, spanX, fy, spanY]) {
  const pos = (f, span) => (span >= 1 ? 0 : (f / (1 - span)) * 100)
  el.style.backgroundSize = `${100 / spanX}% ${100 / spanY}%`
  el.style.backgroundPosition = `${pos(fx, spanX)}% ${pos(fy, spanY)}%`
}

// Full slot size: item sprites carry their own padding.
function flatSprite(itemId, size) {
  const def = item(itemId)
  const el = document.createElement('div')
  el.className = 'item-icon'
  el.style.width = el.style.height = `${size}px`
  if (def) el.style.backgroundImage = `url(/textures/item/${def.texture}.png)`
  return el
}
