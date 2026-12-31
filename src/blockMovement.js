import { BLOCK_BY_ID } from './blocks.js'

// Blocks that change movement by being in or on them (Java 1.21), beyond SURFACE_PHYSICS:
// climbable   BlockTags.CLIMBABLE; handleOnClimbable clamps x, z to +-0.15 b/tick, y >= -0.15, climb 0.2
// stuckIn     Entity.makeStuckInBlock scale; cobweb (0.25, 0.05, 0.25), berry bush (0.8, 0.75, 0.8)
// jumpFactor  honey 0.5
// stepOn      SlimeBlock.stepOn: horizontal *= 0.4 + |vy| * 0.2 while |vy| < 0.1
// bounce      SlimeBlock landing reverses vy
// fallDamage  Block.fallOn multiplier: hay and honey 0.2, slime 0 unless sneaking
// slide       HoneyBlock side slide holds vy at -0.05 b/tick
// A def may carry these fields itself; read live, not cached.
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

export const MODELLED_KEYS = Object.keys(BY_KEY)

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
