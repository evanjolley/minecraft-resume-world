import { BLOCK_BY_ID } from './blocks.js'

/*
 * Blocks that change how you move by being IN them or ON them, beyond the
 * friction and speed factor SURFACE_PHYSICS already carries. Java 1.21:
 *
 *   climbable    BlockTags.CLIMBABLE (ladder, vines, scaffolding). Inside
 *                one, LivingEntity.handleOnClimbable clamps x and z to
 *                +-0.15 b/tick and y to >= -0.15, holds y at 0 while
 *                sneaking, and sets y = 0.2 when you push into a wall or
 *                hold jump. After gravity and the 0.98 drag that 0.2 is
 *                0.1176 b/tick, the wiki's 2.35 b/s climb; descent is
 *                3.0 b/s. Fall distance resets.
 *   stuckIn      Block.entityInside -> Entity.makeStuckInBlock: the move is
 *                scaled by this vector and the velocity zeroed every tick.
 *                Cobweb (0.25, 0.05, 0.25), sweet berry bush (0.8, 0.75, 0.8).
 *   jumpFactor   Block.getJumpFactor: honey 0.5.
 *   stepOn       SlimeBlock.stepOn: while |vy| < 0.1 b/tick and not
 *                sneaking, horizontal *= 0.4 + |vy| * 0.2 each tick.
 *   bounce       SlimeBlock.updateEntityMovementAfterFallOn: landing without
 *                sneaking reverses vy (x1.0 for living entities).
 *   fallDamage   Block.fallOn multiplier: hay and honey 0.2, slime 0 unless
 *                sneaking.
 *   slide        HoneyBlock.isSlidingDown / doSlideMovement: falling against
 *                a honey block's side holds vy at -0.05 b/tick.
 *
 * KEYED BY BLOCK KEY, and a def may also carry the same field itself (the
 * blocks agent adds `climbable: true` to ladders). Read live off the def every
 * call rather than cached, so a def gaining a field takes effect at once --
 * which is also how the specs exercise blocks this world has no texture for.
 */
const BY_KEY = {
  ladder: { climbable: true },
  vine: { climbable: true },
  scaffolding: { climbable: true },
  twisting_vines: { climbable: true },
  twisting_vines_plant: { climbable: true },
  weeping_vines: { climbable: true },
  weeping_vines_plant: { climbable: true },
  cave_vines: { climbable: true },
  cave_vines_plant: { climbable: true },
  cobweb: { stuckIn: [0.25, 0.05, 0.25] },
  sweet_berry_bush: { stuckIn: [0.8, 0.75, 0.8] },
  honey_block: { jumpFactor: 0.5, fallDamage: 0.2, slide: true },
  hay_block: { fallDamage: 0.2 },
  slime_block: { stepOn: 0.4, bounce: true, fallDamage: 0 },
}

const FIELDS = ['climbable', 'stuckIn', 'jumpFactor', 'stepOn', 'bounce', 'fallDamage', 'slide']

/** The movement props of block `id`, or null for an ordinary block. */
export function blockMovement(id) {
  if (!id) return null
  const def = BLOCK_BY_ID.get(id)
  if (!def) return null
  const base = BY_KEY[def.key] ?? null
  let out = base
  for (const f of FIELDS) {
    if (def[f] === undefined) continue
    if (out === base) out = { ...base }
    out[f] = def[f]
  }
  return out
}

/** Every block key with a movement model, for the fidelity spec. */
export const MODELLED_KEYS = Object.keys(BY_KEY)

/** Block ids the player's box overlaps (feet to head), each once. */
export function blocksInside(noa, pos, width, height) {
  const h = width / 2 - 1e-3
  const out = new Set()
  const x0 = Math.floor(pos[0] - h), x1 = Math.floor(pos[0] + h)
  const z0 = Math.floor(pos[2] - h), z1 = Math.floor(pos[2] + h)
  const y0 = Math.floor(pos[1] + 1e-3), y1 = Math.floor(pos[1] + height - 1e-3)
  for (let x = x0; x <= x1; x++) {
    for (let y = y0; y <= y1; y++) {
      for (let z = z0; z <= z1; z++) out.add(noa.getBlock(x, y, z))
    }
  }
  return out
}

/** The block the feet stand on (vanilla's onPos, feet minus 0.2). */
export const blockUnder = (noa, pos) =>
  noa.getBlock(Math.floor(pos[0]), Math.floor(pos[1] - 0.2), Math.floor(pos[2]))
