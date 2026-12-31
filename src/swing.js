// One swing state for first- and third-person, so the two never drift.
export const SWING_TICKS = 6
const SWING_PER_SEC = 20 / SWING_TICKS

export function createSwing() {
  let t = 0

  return {
    trigger() { t = 1 },
    triggerIfIdle() { if (t <= 0) t = 1 },
    // 6 game ticks (LivingEntity.getCurrentSwingDuration).
    update(secs) { if (t > 0) t = Math.max(0, t - secs * SWING_PER_SEC) },
    get active() { return t > 0 },
    get value() { return t },
    get arc() { return Math.sin(t * Math.PI) },
  }
}
