/*
 * IP RANGES, the unit the per-network limit counts in.
 *
 * /24 for IPv4 and /56 for IPv6. A single IPv6 subscriber usually gets a /56
 * or /64, so keying on the full address would let one home mint 2^72 keys.
 * A /56 is the smallest block one ordinary customer cannot rotate out of.
 */

export function clientIp(request) {
  return request.headers.get('cf-connecting-ip')
    || request.headers.get('x-real-ip')
    || '0.0.0.0'
}

function expandV6(ip) {
  let s = ip.split('%')[0]
  /* An embedded IPv4 tail (::ffff:1.2.3.4) becomes two hextets. */
  const v4 = s.match(/(\d+\.\d+\.\d+\.\d+)$/)
  if (v4) {
    const o = v4[1].split('.').map(Number)
    s = s.slice(0, -v4[1].length) + `${((o[0] << 8) | o[1]).toString(16)}:${((o[2] << 8) | o[3]).toString(16)}`
  }
  const [head, tail] = s.split('::')
  const h = head ? head.split(':') : []
  const t = tail !== undefined ? (tail ? tail.split(':') : []) : []
  const fill = tail !== undefined ? 8 - h.length - t.length : 0
  const all = [...h, ...Array(Math.max(0, fill)).fill('0'), ...t]
  return all.map((x) => parseInt(x || '0', 16) || 0)
}

/** "203.0.113.0/24" or "2001:db8:aa:bb00::/56". Bad input maps to one bucket. */
export function ipRange(ip) {
  const s = String(ip ?? '').trim()
  const v4 = s.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/)
  if (v4) return `${v4[1]}.${v4[2]}.${v4[3]}.0/24`
  if (s.includes(':')) {
    const h = expandV6(s)
    if (h.length === 8) {
      /* An IPv4-mapped address is really IPv4. */
      if (h.slice(0, 5).every((x) => x === 0) && h[5] === 0xffff) {
        return `${h[6] >> 8}.${h[6] & 255}.${h[7] >> 8}.0/24`
      }
      const hex = (x) => x.toString(16)
      return `${hex(h[0])}:${hex(h[1])}:${hex(h[2])}:${hex(h[3] & 0xff00)}::/56`
    }
  }
  return 'unknown/0'
}
