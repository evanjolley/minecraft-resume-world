/*
 * A static server for dist/ that behaves like the Cloudflare asset host the
 * deploy build ships to, closely enough for boot timing to mean something.
 *
 * `vite preview` is the wrong thing to time: it ignores deploy/_headers, so a
 * "warm cache" run there measures sirv's caching rules, not ours. This one:
 *
 *   - applies the `_headers` file in the served dir (path globs ending in `*`,
 *     every matching block adds its headers, the same rule Cloudflare uses)
 *   - compresses text with brotli the way Cloudflare does for text content
 *     types, and leaves PNG/WOFF2/OGG/PDF alone
 *   - answers If-None-Match with 304, so a revalidated request costs one round
 *     trip and no body, as it does in production
 *   - answers /api/* with 503, which account.js reads as "offline, stay a guest"
 *   - speaks HTTP/2 over TLS (a throwaway self-signed cert from openssl), because
 *     Cloudflare does. Over HTTP/1.1 Chrome opens six connections per host,
 *     and on a 560 ms round trip the ~60 small PNGs behind the first frame
 *     queue for seconds -- a cost the real site never pays. Callers need
 *     `ignoreHTTPSErrors: true` on the browser context.
 *
 * Used only by the opt-in boot-network spec (PERF=1).
 */
import { createSecureServer } from 'node:http2'
import { execFileSync } from 'node:child_process'
import { readFileSync, statSync, existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, extname, normalize } from 'node:path'
import { brotliCompressSync, constants as Z } from 'node:zlib'
import { createHash, X509Certificate } from 'node:crypto'

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.txt': 'text/plain', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.woff2': 'font/woff2', '.ogg': 'audio/ogg', '.pdf': 'application/pdf',
  '.bin': 'application/octet-stream', '.wasm': 'application/wasm',
}
const COMPRESSIBLE = new Set(['.html', '.js', '.css', '.json', '.txt', '.svg', '.bin', '.wasm'])

function parseHeaders(dir) {
  const f = join(dir, '_headers')
  if (!existsSync(f)) return []
  const rules = []
  let cur = null
  for (const raw of readFileSync(f, 'utf8').split('\n')) {
    if (!raw.trim() || raw.trim().startsWith('#')) continue
    if (!/^\s/.test(raw)) { cur = { pattern: raw.trim(), headers: [] }; rules.push(cur); continue }
    const i = raw.indexOf(':')
    if (cur && i > 0) cur.headers.push([raw.slice(0, i).trim(), raw.slice(i + 1).trim()])
  }
  return rules
}
const matches = (pattern, path) => pattern.endsWith('*') ? path.startsWith(pattern.slice(0, -1)) : path === pattern

/*
 * `intercept(request)`, optional: a fetch-style handler that sees every
 * request first and returns a Response, or null to fall through to the
 * static files. 166-vanilla-dev passes worker/dev/vanilla.js through it, the
 * way wrangler.toml's run_worker_first puts the Worker in front of /v/*.
 */
export function startDeployServer(dir, port, { intercept } = {}) {
  const rules = parseHeaders(dir)
  const cache = new Map()
  const certDir = mkdtempSync(join(tmpdir(), 'world-deploy-cert-'))
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=127.0.0.1',
    '-keyout', join(certDir, 'key.pem'), '-out', join(certDir, 'cert.pem')], { stdio: 'ignore' })
  const tls = { key: readFileSync(join(certDir, 'key.pem')), cert: readFileSync(join(certDir, 'cert.pem')) }
  rmSync(certDir, { recursive: true, force: true })
  const server = createSecureServer({ ...tls, allowHTTP1: true }, async (req, res) => {
    if (intercept) {
      const headers = Object.entries(req.headers).filter(([k]) => !k.startsWith(':'))
      const chunks = []
      for await (const c of req) chunks.push(c)
      const request = new Request(`https://127.0.0.1:${port}${req.url}`, {
        method: req.method, headers, body: chunks.length ? Buffer.concat(chunks) : undefined,
      })
      const out = await intercept(request)
      if (out) {
        const h = {}
        out.headers.forEach((v, k) => { if (k !== 'set-cookie') h[k] = v })
        const sc = out.headers.getSetCookie()
        if (sc.length) h['set-cookie'] = sc
        res.writeHead(out.status, h)
        return res.end(Buffer.from(await out.arrayBuffer()))
      }
    }
    const url = new URL(req.url, 'http://x')
    let path = decodeURIComponent(url.pathname)
    if (path.startsWith('/api/')) { res.writeHead(503, { 'content-type': 'application/json' }); return res.end('{}') }
    if (path.endsWith('/')) path += 'index.html'
    const file = normalize(join(dir, path))
    if (!file.startsWith(dir) || !existsSync(file) || !statSync(file).isFile() || path.includes('/_headers')) {
      res.writeHead(404); return res.end()
    }
    const ext = extname(file)
    let entry = cache.get(file)
    if (!entry) {
      const body = readFileSync(file)
      const etag = '"' + createHash('sha1').update(body).digest('hex').slice(0, 16) + '"'
      const br = COMPRESSIBLE.has(ext)
        ? brotliCompressSync(body, { params: { [Z.BROTLI_PARAM_QUALITY]: 4 } }) : null
      entry = { body, etag, br }
      cache.set(file, entry)
    }
    const headers = { 'content-type': TYPES[ext] || 'application/octet-stream', etag: entry.etag,
      'cache-control': 'public, max-age=0, must-revalidate' }
    for (const r of rules) if (matches(r.pattern, url.pathname)) for (const [k, v] of r.headers) headers[k.toLowerCase()] = v
    /* `server.ageSeconds`: pretend every response has sat in a shared cache
     * this long. 150-boot-network sets a day to stand in for "the visitor
     * comes back tomorrow": the browser stores each entry already that old,
     * so max-age=86400 entries are stale on the next visit and year-long
     * immutable ones are not, which is what a real day does to the cache. */
    if (server.ageSeconds) headers.age = String(server.ageSeconds)
    if (req.headers['if-none-match'] === entry.etag) { res.writeHead(304, headers); return res.end() }
    const useBr = entry.br && /\bbr\b/.test(req.headers['accept-encoding'] || '')
    if (useBr) { headers['content-encoding'] = 'br'; headers.vary = 'accept-encoding' }
    const body = useBr ? entry.br : entry.body
    headers['content-length'] = body.length
    res.writeHead(200, headers)
    res.end(req.method === 'HEAD' ? undefined : body)
  })
  /*
   * The certificate's SPKI pin, for `--ignore-certificate-errors-spki-list`.
   * `ignoreHTTPSErrors` alone gets the page to load, but Chrome does not WRITE
   * a response served under a certificate error to its HTTP cache, so every
   * "warm" visit over it is really a cold one with a warm connection. A
   * browser launched with this pin treats the cert as valid, and caches.
   */
  server.ageSeconds = 0
  server.spki = createHash('sha256')
    .update(new X509Certificate(tls.cert).publicKey.export({ type: 'spki', format: 'der' }))
    .digest('base64')
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)))
}
