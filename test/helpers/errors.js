// Four channels: a failed <img>/CSS url is requestfailed or a 404, a Babylon Texture is a console error, a bug is a pageerror.

// Headless-only noise, filtered by substring. Each entry must justify itself: a real failure could hide here.
const HEADLESS_NOISE = [
  // Pointer lock needs a trusted gesture; main.js retries after clicks and Chrome rejects the promise.
  'requestPointerLock',
  'pointer lock',
  'PointerLock',
  'exited the lock',
  'SwiftShader',
  'Automatic fallback to software WebGL',
]

const isNoise = (text) => HEADLESS_NOISE.some(n => text.includes(n))

// since() lets a shared page assert only on new errors.
export function watchErrors(page) {
  const all = []
  const push = (kind, text) => { if (!isNoise(text)) all.push(`[${kind}] ${text}`) }

  page.on('pageerror', e => push('pageerror', e.stack || e.message))
  page.on('console', m => { if (m.type() === 'error') push('console', m.text()) })
  page.on('requestfailed', r => {
    push('requestfailed', `${r.url()} ${r.failure()?.errorText ?? ''}`)
  })
  page.on('response', r => {
    if (r.status() >= 400) push('http', `${r.status()} ${r.url()}`)
  })

  return {
    all,
    list: () => all.slice(),
    mark: () => all.length,
    since: (n) => all.slice(n),
  }
}
