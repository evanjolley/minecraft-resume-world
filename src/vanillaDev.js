/*
 * Evan's vanilla textures and sounds on the deployed site, for his browsers
 * only. Imported first by main.js so it runs before any asset is requested.
 *
 * `wv_on=1` is the readable companion of the HttpOnly dev cookie the Worker
 * sets at /api/dev/unlock (worker/dev/vanilla.js). It unlocks nothing: it only
 * says "install the service worker", and the service worker (deploy/vanilla-sw.js)
 * then asks the Worker, cookie attached, where the vanilla files are. A forged
 * flag gets a 404 from that and the public assets, as before.
 *
 * The first load after unlocking has already requested the public files
 * before the service worker exists, so it reloads once when the worker takes
 * control. Every later load is controlled from its first request.
 *
 * No flag (never unlocked, or /api/dev/lock): any old registration is removed,
 * so locking takes effect on the next load. Dev mode never runs any of this:
 * vite serves plain /textures/ paths, which the service worker does not touch.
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
