import { armorOf } from './items.js'

// Pure armor math: stacks and damage in, damage out.

// Vanilla 1.21 damage_type tag bypasses_armor, cut to the causes this game raises (onFire = on_fire, void = out_of_world).
// Fall bypasses armor; lava does not. /kill skips damage() entirely.
export const BYPASSES_ARMOR = new Set([
  'onFire', 'drown', 'generic', 'wither', 'starve', 'fall', 'magic', 'void',
])

function armorStats(stacks) {
  let points = 0, toughness = 0
  for (const stack of stacks) {
    const a = stack && armorOf(stack.id)
    if (!a) continue
    points += a.points
    toughness += a.toughness
  }
  return { points, toughness }
}

// CombatRules.getDamageAfterAbsorb, verbatim, in half-hearts:
// f = 2 + toughness / 4; g = clamp(points - damage / f, points * 0.2, 20); damage * (1 - g / 25)
function damageAfterArmor(amount, points, toughness = 0) {
  if (amount <= 0 || points <= 0) return amount
  const f = 2 + toughness / 4
  const g = Math.min(20, Math.max(points * 0.2, points - amount / f))
  return amount * (1 - g / 25)
}

// Reads the slots live. Returns fractional damage, like Minecraft's float health.
export function createArmorReduction(inv) {
  return (amount, cause = 'generic') => {
    if (BYPASSES_ARMOR.has(cause)) return amount
    const { points, toughness } = armorStats(inv.armor)
    return damageAfterArmor(amount, points, toughness)
  }
}

export const armorPoints = (inv) => armorStats(inv.armor).points
