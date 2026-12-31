import { BLOCK_TYPES } from './blocks.js'
import { itemId } from './items.js'
import { currentEyeHeight } from './physics.js'

// Buckets, after vanilla BucketItem and minecraft.wiki/w/Bucket. An empty bucket takes a source only; a filled one places a source and returns empty.
// Filled stacks to 1, empty to 16. Creative leaves the held item unchanged. Flow blocks have their own ids and are refused like stone.

// By key: blocks.js assigns ids positionally.
const blockIdOf = (key) => BLOCK_TYPES.find(b => b.key === key).id
const WATER = blockIdOf('water')
const LAVA = blockIdOf('lava')

const EMPTY_BUCKET = itemId('bucket')

// Milk calls removeAllEffects. Inert until items.js has a milk_bucket row.
let MILK_BUCKET = null
try { MILK_BUCKET = itemId('milk_bucket') } catch { /* wave two */ }

const POURS = new Map([
  [itemId('water_bucket'), WATER],
  [itemId('lava_bucket'), LAVA],
])

const SCOOPS = new Map([
  [WATER, itemId('water_bucket')],
  [LAVA, itemId('lava_bucket')],
])

const isSource = (id) => SCOOPS.has(id)

const RAY_STEP = 1 / 16

/**
 * Walk the crosshair ray to the first stop. noa's targetedBlock skips fluids, so buckets need their own ray,
 * like vanilla's ClipContext.Fluid (SOURCE_ONLY when empty, NONE when full).
 *
 * @param {boolean} stopAtSource  true for an empty bucket: a source block ends the ray.
 * @returns {null | {kind: 'source'|'block', id: number, position: number[],
 *                   adjacent: number[]}}
 *          `adjacent` is the last cell before the stop, where a poured source goes.
 */
function bucketRay(noa, stopAtSource) {
  const p = noa.ents.getPositionData(noa.playerEntity).position
  // Start at the eased eye height the camera uses (physics.js).
  const eye = [p[0], p[1] + currentEyeHeight(), p[2]]

  // On touch the camera direction is the ray under the finger.
  const dir = noa.camera.getDirection()

  const reach = noa.blockTestDistance ?? 5
  let prev = [Math.floor(eye[0]), Math.floor(eye[1]), Math.floor(eye[2])]
  for (let t = RAY_STEP; t <= reach; t += RAY_STEP) {
    const cell = [
      Math.floor(eye[0] + dir[0] * t),
      Math.floor(eye[1] + dir[1] * t),
      Math.floor(eye[2] + dir[2] * t),
    ]
    if (cell[0] === prev[0] && cell[1] === prev[1] && cell[2] === prev[2]) continue
    const id = noa.getBlock(cell[0], cell[1], cell[2])
    if (id) {
      if (stopAtSource && isSource(id)) {
        return { kind: 'source', id, position: cell, adjacent: prev }
      }
      // Same predicate as the crosshair, so the bucket agrees with the highlight.
      if (noa.blockTargetIdCheck(id)) return { kind: 'block', id, position: cell, adjacent: prev }
    }
    prev = cell
  }
  return null
}

/**
 * Right-click with a bucket.
 *
 * @param noa
 * @param {object} deps inventory, authority, inputLock
 * @returns {object} handles for the console and the test suite
 */
export function installBuckets(noa, { inventory, authority, inputLock, effects = null }) {
  // Vanilla ItemUtils.createFilledResult: from a stack of empties, the filled bucket goes to the inventory.
  const handBack = (stack, id) => {
    if (stack.count > 1) {
      stack.count--
      const left = inventory.add(id, 1)
      if (left > 0) inventory.dropper?.(id, left)
    } else {
      inventory.slots[inventory.selected] = { id, count: 1 }
    }
    inventory.emitChange()
  }

  const fill = async () => {
    const hit = bucketRay(noa, true)
    if (!hit || hit.kind !== 'source') return null
    // cause 'break' so adventure mode and server validation treat it as removing a block.
    const res = await authority.requestBlockChange({ id: 0, position: hit.position, cause: 'break' })
    if (!res.ok) return null
    const stack = inventory.selectedStack()
    if (!authority.caps().infiniteResources && stack) handBack(stack, SCOOPS.get(hit.id))
    return hit
  }

  const pour = async (fluid) => {
    const hit = bucketRay(noa, false)
    if (!hit) return null
    const res = await authority.requestBlockChange({ id: fluid, position: hit.adjacent, cause: 'place' })
    if (!res.ok) return null
    const stack = inventory.selectedStack()
    if (!authority.caps().infiniteResources && stack) {
      inventory.slots[inventory.selected] = { id: EMPTY_BUCKET, count: 1 }
      inventory.emitChange()
    }
    return { ...hit, placed: hit.adjacent }
  }

  // A second alt-fire listener. interact.js runs first and takes the inputLock when it opens a screen, so using a block beats the bucket, as in vanilla.
  const onUse = async () => {
    if (inputLock.locked) return
    const stack = inventory.selectedStack()
    if (!stack) return
    if (stack.id === EMPTY_BUCKET) return void await fill()
    if (MILK_BUCKET !== null && stack.id === MILK_BUCKET) return void drinkMilk()
    const fluid = POURS.get(stack.id)
    if (fluid !== undefined) return void await pour(fluid)
  }
  // Vanilla MilkBucketItem removes every effect, good or bad. Instant, no drink animation.
  const drinkMilk = () => {
    const cleared = effects?.clear(noa.playerEntity) ?? 0
    handBack(inventory.selectedStack(), EMPTY_BUCKET)
    return cleared
  }

  noa.inputs.down.on('alt-fire', onUse)

  return {
    ray: (stopAtSource = true) => bucketRay(noa, stopAtSource),
    fill,
    pour,
    drinkMilk,
    get hasMilk() { return MILK_BUCKET !== null },
    isSource,
    WATER, LAVA,
  }
}
