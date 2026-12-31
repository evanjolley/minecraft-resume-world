// Nickname rules, shared by the client and the Worker (worker/account/profile.js), which is the authority.
// Checked in order: vanilla username shape (1-16 of [A-Za-z0-9_]), not impersonating Evan or staff,
// no slurs after undoing leetspeak.

export const MAX_NAME_LENGTH = 16
const LEGAL_SHAPE = /^[A-Za-z0-9_]{1,16}$/

// Lists are base64 only so GitHub's source view does not show slurs; not secrecy.
// SUBSTRING matches anywhere; EXACT matches the whole name minus trailing digits, for short stems.
const decode = (b64) => atob(b64).split(',')
const SUBSTRING = decode('bmlnZyxuaWdyLGZhZ2dvdCxmYWdvdCxyZXRhcmQsY2hpbmssd2V0YmFjayx0cmFubnksY3VudCx3aG9yZSxyYXBpc3QsaGl0bGVyLHRvd2VsaGVhZCxyYWdoZWFkLHNoZW1hbGUscG9ybixwZW5pcyx2YWdpbmEscHVzc3ksc2x1dCxiaXRjaCxmdWNrLHNoaXQsa2trLG1vbGVzdCxraWxseW91cnNlbGY=')
const EXACT = new Set(decode('ZmFnLGZhZ3Msc3BpYyxnb29rLGR5a2UsY29vbixraWtlLHBha2ksYmVhbmVyLGN1bSxjb2NrLGRpY2sscmFwZSxzaWVnLG5pZyxuaWdhLGFuYWwsYW51cyxzZXgsaml6eix0d2F0LG5hemksaGVpbCxwZWRvLGt5cw=='))

/* Raw-digit patterns checked before leetspeak mapping turns them into letters. */
const RAW = ['1488', '88h', 'h88']

const STAFF = new Set(['admin', 'administrator', 'mod', 'moderator', 'owner', 'op',
  'operator', 'server', 'console', 'system', 'staff', 'dev', 'developer', 'herobrine'])
const EVAN_EXACT = new Set(['evan', 'evanj', 'aievan', 'realevan', 'theevan',
  'evanreal', 'evanofficial', 'officialevan', 'notevan', 'evanai', 'evanbot', 'evanadmin'])

const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b', 9: 'g', 2: 'z', 6: 'g' }

function normalizeName(name) {
  return String(name).toLowerCase().replace(/[0-9]/g, (d) => LEET[d] ?? d).replace(/_/g, '')
}

const collapse = (s) => s.replace(/(.)\1+/g, '$1')

/**
 * @returns {{ ok: true, name: string } | { ok: false, reason: 'empty'|'shape'|'evan'|'staff'|'blocked', message: string }}
 */
export function checkNickname(raw) {
  const name = typeof raw === 'string' ? raw.trim() : ''
  if (!name) return { ok: false, reason: 'empty', message: 'Pick a name first.' }
  if (!LEGAL_SHAPE.test(name)) {
    return { ok: false, reason: 'shape',
      message: `Names are 1-${MAX_NAME_LENGTH} letters, digits or underscores.` }
  }

  const lower = name.toLowerCase()
  const norm = normalizeName(name)
  // Drop trailing digits before mapping, so "Admin2" is "admin", not "adminz".
  const base = normalizeName(name.replace(/[0-9_]+$/, '')) || norm

  if (EVAN_EXACT.has(base) || norm.includes('jolley')) {
    return { ok: false, reason: 'evan', message: 'That name belongs to Evan. Pick another?' }
  }
  if (STAFF.has(base)) {
    return { ok: false, reason: 'staff', message: 'That name is reserved. Pick another?' }
  }

  const squashed = collapse(norm)
  const blocked = RAW.some((r) => lower.includes(r))
    || EXACT.has(base) || EXACT.has(norm) || EXACT.has(collapse(base))
    || SUBSTRING.some((s) => norm.includes(s)
      || (collapse(s).length >= 3 && squashed.includes(collapse(s))))
  if (blocked) return { ok: false, reason: 'blocked', message: 'That name is not allowed here.' }

  return { ok: true, name }
}

