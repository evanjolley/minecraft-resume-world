import { enforce } from '../guard/limits.js'
import { guardConfig } from '../guard/config.js'
import { clientIp, ipRange } from '../guard/ip.js'
import { safeEqual } from '../guard/http.js'
import { bytesToB64url, utf8 } from '../account/b64.js'

/*
 * VANILLA ASSETS FOR EVAN'S OWN BROWSERS, AND NOBODY ELSE'S.
 *
 * Mojang's textures and sounds are not redistributable, so the public site
 * ships the free set (CE textures, free sounds) under /h/<hash>/. While the
 * world is being built Evan wants to see the real thing on the real site, so
 * `npm run build:deploy` also places a vanilla build under /v/<hash>/ when a
 * local Minecraft install exists, and this module is the only door to it.
 *
 *   GET  /api/dev/unlock?t=<exp>.<mac>   a page with one button (see below)
 *   POST /api/dev/unlock                 t in the form body; sets the cookie
 *   GET  /api/dev/lock                   clears it
 *   GET  /v/*                            the vanilla files, cookie required
 *
 * The link: `npm run dev-unlock` signs exp (unix seconds, 15 minutes out)
 * with ADMIN_TOKEN. Valid once: the guard's counter remembers each MAC that
 * has been spent. The cookie: `wv=<exp>.<mac>`, exp 90 days out, MAC under
 * SESSION_SECRET with a different label, HttpOnly. `wv_on=1` rides along
 * without HttpOnly so the page can tell, for free, whether to install the
 * service worker (src/vanillaDev.js); it grants nothing by itself.
 *
 * WHY THE GET IS A BUTTON AND NOT THE UNLOCK. A link texted or AirDropped to
 * a phone is fetched first by the link-preview bot, which would spend the
 * one-time token and receive the cookie itself. Preview bots do not submit
 * forms.
 *
 * Every refusal is a bare 404 with no body, the same as a missing asset, so a
 * stranger probing /v/ or /api/dev/ learns nothing. Missing ADMIN_TOKEN or
 * SESSION_SECRET (shorter than 32 characters) means the whole feature is off.
 */

const UNLOCK_TTL_S = 15 * 60
const COOKIE_TTL_S = 90 * 24 * 3600
const COOKIE = 'wv'
const FLAG = 'wv_on'
/* One window long enough that a 15-minute token can never straddle a reset. */
const ONCE = [{ w: 10 * 365 * 24 * 3600, n: 1 }]
const ATTEMPTS = [{ w: 3600, n: 20 }]

const notFound = () => new Response(null, { status: 404 })

async function mac(secret, label, exp) {
  const key = await crypto.subtle.importKey('raw', utf8(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return bytesToB64url(await crypto.subtle.sign('HMAC', key, utf8(`${label}|${exp}`)))
}

const strong = (s) => typeof s === 'string' && s.length >= 32
const nowS = (now) => Math.floor(now / 1000)

/** `<exp>.<mac>` if it is well formed, unexpired, no further out than maxTtl, and signed. */
async function verify(value, secret, label, maxTtl, now) {
  const m = /^(\d{1,12})\.([A-Za-z0-9_-]{43})$/.exec(String(value ?? ''))
  if (!m) return null
  const exp = Number(m[1])
  const t = nowS(now)
  if (exp <= t || exp > t + maxTtl + 60) return null
  return (await safeEqual(m[2], await mac(secret, label, exp))) ? { exp, mac: m[2] } : null
}

/** For scripts/dev-unlock.mjs and the specs: the same token the Worker accepts. */
export async function mintUnlockToken(adminToken, now = Date.now()) {
  const exp = nowS(now) + UNLOCK_TTL_S
  return `${exp}.${await mac(adminToken, 'world-dev-unlock', exp)}`
}

/** For the specs: a cookie value, as a successful unlock would set it. */
export async function mintDevCookie(sessionSecret, now = Date.now(), ttl = COOKIE_TTL_S) {
  const exp = nowS(now) + ttl
  return `${exp}.${await mac(sessionSecret, 'world-vanilla', exp)}`
}

function readCookie(request, name) {
  for (const part of (request.headers.get('cookie') ?? '').split(';')) {
    const i = part.indexOf('=')
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim()
  }
  return null
}

export async function hasDevCookie(request, env, now = Date.now()) {
  if (!strong(env.SESSION_SECRET)) return false
  return !!(await verify(readCookie(request, COOKIE), env.SESSION_SECRET, 'world-vanilla', COOKIE_TTL_S, now))
}

const cookies = (value, maxAge) => [
  `${COOKIE}=${value}; Max-Age=${maxAge}; Path=/; HttpOnly; Secure; SameSite=Lax`,
  `${FLAG}=${maxAge ? '1' : ''}; Max-Age=${maxAge}; Path=/; Secure; SameSite=Lax`,
]

function redirectHome(setCookies) {
  const h = new Headers({ location: '/', 'cache-control': 'no-store' })
  for (const c of setCookies) h.append('set-cookie', c)
  return new Response(null, { status: 303, headers: h })
}

const page = (t) => new Response(`<!doctype html><meta name="viewport" content="width=device-width">
<meta name="robots" content="noindex"><title>Unlock</title>
<form method="post" style="font:20px system-ui;margin:20vh auto;text-align:center">
<input type="hidden" name="t" value="${t}"><button style="font:inherit;padding:12px 28px">Unlock</button></form>`, {
  headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' },
})

async function unlock(request, env, ctx, now) {
  if (!strong(env.ADMIN_TOKEN) || !strong(env.SESSION_SECRET)) return notFound()
  const cfg = guardConfig(env)
  const tries = await enforce(env, ctx, [{ scope: 'devUnlock', key: ipRange(clientIp(request)), windows: ATTEMPTS }], cfg, { now })
  if (!tries.ok) return notFound()

  let t
  if (request.method === 'GET') t = new URL(request.url).searchParams.get('t')
  else if (request.method === 'POST') {
    try { t = (await request.formData()).get('t') } catch { return notFound() }
  } else return notFound()

  const ok = await verify(t, env.ADMIN_TOKEN, 'world-dev-unlock', UNLOCK_TTL_S, now)
  if (!ok) return notFound()
  /* Only the escaped, verified token reaches the HTML: it matched the regex. */
  if (request.method === 'GET') return page(t)

  const once = await enforce(env, ctx, [{ scope: 'devUnlockOnce', key: ok.mac, windows: ONCE }], cfg, { now })
  if (!once.ok) return notFound()
  return redirectHome(cookies(await mintDevCookie(env.SESSION_SECRET, now), COOKIE_TTL_S))
}

async function serveVanilla(request, env, now) {
  if ((request.method !== 'GET' && request.method !== 'HEAD') || !env.ASSETS) return notFound()
  if (!(await hasDevCookie(request, env, now))) return notFound()
  const res = await env.ASSETS.fetch(request)
  if (!res.ok) return notFound()
  const h = new Headers(res.headers)
  /* Never a shared cache: the same URL is a 404 for everyone else. The path
   * is content-hashed, so the browser may keep it for good.
  * The manifest is the one file here whose name is not hashed. */
  const manifest = new URL(request.url).pathname === '/v/vanilla-dirs.json'
  h.set('cache-control', manifest ? 'private, no-store' : 'private, max-age=31536000, immutable')
  h.set('x-robots-tag', 'noindex, nofollow')
  return new Response(res.body, { status: res.status, headers: h })
}

/** null for every path this module does not own. */
export async function routeDev(request, env, ctx, { now = Date.now() } = {}) {
  const { pathname } = new URL(request.url)
  try {
    if (pathname.startsWith('/v/')) return await serveVanilla(request, env, now)
    if (pathname === '/api/dev/unlock') return await unlock(request, env, ctx, now)
    if (pathname === '/api/dev/lock') return redirectHome(cookies('', 0))
  } catch (e) {
    console.error('dev', pathname, e?.message)
    return notFound()
  }
  return null
}
