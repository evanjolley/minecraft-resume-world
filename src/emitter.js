// Listeners are copied before dispatch so one can unsubscribe itself mid-call.
export function createEmitter() {
  const listeners = new Set()
  return {
    on(fn) { listeners.add(fn); return () => listeners.delete(fn) },
    emit(payload) { for (const fn of [...listeners]) fn(payload) },
  }
}
