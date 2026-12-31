/*
 * Vanilla assets on the deployed site for Evan's browsers only. `wv_on=1` mirrors the HttpOnly cookie from
 * /api/dev/unlock (worker/dev/vanilla.js) and only says to install deploy/vanilla-sw.js; a forged flag gets a 404.
 * The first load reloads once when the worker takes control. No flag unregisters it. Never runs in dev.
 */
const sw = !import.meta.env.DEV && typeof navigator !== 'undefined' ? navigator.serviceWorker : null
const SCRIPT = '/vanilla-sw.js'

if (sw) {
  const on = /(?:^|;\s*)wv_on=1(?:;|$)/.test(document.cookie)
  if (on && !sw.controller) {
    sw.addEventListener('controllerchange', () => {
      if (sessionStorage.getItem('wv-reloaded')) return
      sessionStorage.setItem('wv-reloaded', '1')
      location.reload()
    }, { once: true })
    sw.register(SCRIPT).catch(() => {})
  } else if (!on) {
    sw.getRegistrations().then((regs) => {
      for (const r of regs) {
        const w = r.active ?? r.waiting ?? r.installing
        if (w && new URL(w.scriptURL).pathname === SCRIPT) r.unregister()
      }
    }).catch(() => {})
  }
}
