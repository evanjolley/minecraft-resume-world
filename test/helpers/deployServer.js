// Static dist/ server close to the Cloudflare asset host (used by PERF=1 specs): applies _headers globs, brotli for text, 304 on If-None-Match, 503 for /api/*, and HTTP/2 over TLS (HTTP/1.1's six connections distort boot timing). Callers need ignoreHTTPSErrors.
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

// `intercept(request)` sees every request first; return null to fall through (like run_worker_first in wrangler.toml).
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
    // Pretend every response is this old in cache (150-boot-network uses a day).
    if (server.ageSeconds) headers.age = String(server.ageSeconds)
    if (req.headers['if-none-match'] === entry.etag) { res.writeHead(304, headers); return res.end() }
    const useBr = entry.br && /\bbr\b/.test(req.headers['accept-encoding'] || '')
    if (useBr) { headers['content-encoding'] = 'br'; headers.vary = 'accept-encoding' }
    const body = useBr ? entry.br : entry.body
    headers['content-length'] = body.length
    res.writeHead(200, headers)
    res.end(req.method === 'HEAD' ? undefined : body)
  })
  // SPKI pin for --ignore-certificate-errors-spki-list: Chrome does not cache responses served under a cert error.
  server.ageSeconds = 0
  server.spki = createHash('sha256')
    .update(new X509Certificate(tls.cert).publicKey.export({ type: 'spki', format: 'der' }))
    .digest('base64')
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)))
}
