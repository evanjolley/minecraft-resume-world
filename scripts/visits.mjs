#!/usr/bin/env node
// npm run visits [-- --since 30d --json]
// Per UTC day: unique visitors, new devices, entered the game, talked to AI Evan, top POIs (worker/store/visits.js).
// Admin token from the Keychain like scripts/messages.mjs. WORLD_URL overrides the target.
import { execFileSync } from 'node:child_process'

const argv = process.argv.slice(2)
const opt = (name) => { const i = argv.indexOf(`--${name}`); return i === -1 ? undefined : argv[i + 1] }

let token
try {
  token = execFileSync('/usr/bin/security', ['find-generic-password', '-s', 'world-admin-token', '-w'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
} catch {
  console.error('No admin token in the Keychain. Add it with:\n  security add-generic-password -s world-admin-token -a "$USER" -w')
  process.exit(1)
}

const base = (process.env.WORLD_URL ?? 'https://world.evanjolley.com').replace(/\/$/, '')
const qs = new URLSearchParams({ since: opt('since') ?? '30d' })
const res = await fetch(`${base}/api/admin/visits?${qs}`, { headers: { authorization: `Bearer ${token}` } })
if (!res.ok) {
  const text = await res.text()
  console.error(`${res.status} ${res.statusText}: ${text.slice(0, 200)}`)
  process.exit(1)
}
const out = await res.json()
if (argv.includes('--json')) { console.log(JSON.stringify(out, null, 2)); process.exit(0) }

const ESC = '\u{1B}'
const dim = (s) => (process.stdout.isTTY ? `${ESC}[2m${s}${ESC}[0m` : s)
const COLS = [
  { name: 'day', width: 10, of: (d) => d.day },
  { name: 'visitors', width: 8, of: (d) => d.visitors },
  { name: 'new', width: 5, of: (d) => d.new_devices },
  { name: 'entered', width: 7, of: (d) => d.entered },
  { name: 'evan', width: 5, of: (d) => d.talked },
  { name: 'phone', width: 5, of: (d) => d.phone },
  { name: 'loads', width: 5, of: (d) => d.loads },
]

console.log(`${COLS.map((c) => c.name.padStart(c.width)).join('  ')}  top POIs`)
if (out.days.length === 0) console.log(dim('no visits in this range'))
for (const d of out.days) {
  const pois = d.pois.slice(0, 4).map((p) => `${p.poi} ${p.visitors}`).join(', ')
  console.log(`${COLS.map((c) => String(c.of(d)).padStart(c.width)).join('  ')}  ${pois === '' ? dim('none') : pois}`)
}
const t = out.total ?? {}
console.log(dim(`\nsince ${new Date(out.since).toISOString().slice(0, 10)}: ${t.visitors ?? 0} unique visitors, ${t.new_devices ?? 0} new devices, ${t.loads ?? 0} page loads`))
console.log(dim('Counts are per UTC day, so a visitor on two days counts on each. Unique means one browser, not one person.'))
