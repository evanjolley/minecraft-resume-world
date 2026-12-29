/*
 * Evan-only: swaps the public free assets for the vanilla set at fetch time.
 *
 * Copied to dist/vanilla-sw.js by scripts/build-deploy.mjs and registered by
 * src/vanillaDev.js only in a browser that has the dev cookie's companion flag.
 * It holds nothing of Mojang's: it asks the Worker for /v/vanilla-dirs.json,
 * which is a 404 without the signed cookie, and then rewrites
 *   /h/<hash>/textures/x.png  ->  /v/<vhash>/textures/x.png
 * for every directory the manifest names. Any failure (no cookie, an old
 * hash after a deploy, a file the vanilla build lacks) answers with the
 * original /h/ request, so the worst case is the public look, never a hole.
 *
 * Rejected: answering /h/ URLs from the Worker by cookie. /h/* is public and
 * immutable for a year, so one URL with two bodies would poison every cache
 * between here and the browser, and it would put every asset request through
 * the Worker.
 */
let dirs = null

function manifest() {
  dirs ??= fetch('/v/vanilla-dirs.json', { cache: 'no-store', credentials: 'same-origin' })
    .then((r) => (r.ok ? r.json() : {}))
    .catch(() => ({}))
  return dirs
}

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (url.origin !== location.origin || e.request.method !== 'GET') return
  const m = /^\/h\/[0-9a-f]{12}\/(textures|sounds|ui|skins)(\/.*)$/.exec(url.pathname)
  if (!m) return
  e.respondWith((async () => {
    const map = await manifest()
    if (map[m[1]]) {
      try {
        const r = await fetch(map[m[1]] + m[2], { credentials: 'same-origin' })
        if (r.ok) return r
      } catch { /* fall through to the public file */ }
    }
    return fetch(e.request)
  })())
})
