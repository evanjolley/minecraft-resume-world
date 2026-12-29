#!/usr/bin/env node
/*
 * `npm run messages`: read the messages database (worker/store/messages.js)
 * from the terminal, through the admin routes.
 *
 *   npm run messages                          newest 50 exchanges
 *   npm run messages -- --q harvard --since 2d
 *   npm run messages -- --conversation w_abc123_4
 *   npm run messages -- --visitor <hash>      one visitor's exchanges
 *   npm run messages -- --conversations       one line per conversation
 *   npm run messages -- --bugs [--since 7d]   bug reports
 *   add --json for raw rows, --limit N to change how many
 *
 * The admin token comes from the macOS Keychain, never from a file or an
 * argument, so it is never in shell history:
 *
 *   security add-generic-password -s world-admin-token -a "$USER" -w
 *
 * WORLD_URL points it at another deploy (default https://world.evanjolley.com).
 * Raw SQL instead: npx wrangler@4 d1 execute world-messages --remote --command "SELECT ..."
 */
import { execFileSync } from 'node:child_process'

const argv = process.argv.slice(2)
const flag = (name) => argv.includes(`--${name}`)
const opt = (name) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : undefined }

let token
try {
  token = execFileSync('security', ['find-generic-password', '-s', 'world-admin-token', '-w'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
} catch {
  console.error('No admin token in the Keychain. Add it with:\n  security add-generic-password -s world-admin-token -a "$USER" -w')
  process.exit(1)
}

const base = (process.env.WORLD_URL || 'https://world.evanjolley.com').replace(/\/$/, '')
const path = flag('bugs') ? '/api/admin/bugs' : flag('conversations') ? '/api/admin/conversations' : '/api/admin/messages'
const qs = new URLSearchParams()
for (const k of ['q', 'since', 'conversation', 'visitor', 'limit']) if (opt(k)) qs.set(k, opt(k))
if (!qs.has('limit')) qs.set('limit', '50')

const res = await fetch(`${base}${path}?${qs}`, { headers: { authorization: `Bearer ${token}` } })
if (!res.ok) {
  console.error(`${res.status} ${res.statusText}: ${(await res.text()).slice(0, 200)}`)
  process.exit(1)
}
const { rows, writes } = await res.json()
if (flag('json')) { console.log(JSON.stringify(rows, null, 2)); process.exit(0) }

const tty = process.stdout.isTTY
const c = (code, s) => (tty ? `\x1b[${code}m${s}\x1b[0m` : s)
const dim = (s) => c('2', s)
const when = (ms) => new Date(ms).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
const usd = (v) => (v ? `$${v.toFixed(4)}` : '$0')
const indent = (s, pad = '    ') => String(s ?? '').split('\n').map((l) => pad + l).join('\n')

if (!rows.length) console.log(dim('nothing found'))
for (const r of [...rows].reverse()) {
  if (path.endsWith('/bugs')) {
    const d = r.device ?? {}
    console.log(`${c('1;33', 'BUG')} ${when(r.at)}  ${dim(`${r.who} ${r.visitor}`)}  ${r.poi ?? r.dimension ?? ''} ${r.gamemode ?? ''} ${r.position ? `@ ${r.position.join(', ')}` : ''}`)
    console.log(indent(r.text))
    console.log(dim(indent(`${d.touch ? 'touch' : 'desktop'} ${d.viewport ?? ''} dpr ${d.dpr ?? '?'} | ${d.gpu ?? 'gpu ?'} | build ${r.build ?? '?'}`)))
    console.log(dim(indent(d.ua ?? '')))
    if (r.perf) console.log(dim(indent(`perf ${JSON.stringify(r.perf)}`)))
    for (const e of r.errors ?? []) console.log(c('31', indent(e, '    ! ')))
    for (const l of r.chat ?? []) console.log(dim(indent(l, '    > ')))
    console.log(dim(indent(`id ${r.id}`)))
    console.log()
  } else if (path.endsWith('/conversations')) {
    console.log(`${when(r.last_at)}  ${String(r.turns).padStart(3)} turns  ${usd(r.cost_usd).padEnd(8)}  ${r.channel.padEnd(5)} ${r.who.padEnd(8)} ${c('36', r.conversation ?? '-')}  ${dim(r.visitor)}${r.blocked ? c('31', `  ${r.blocked} blocked`) : ''}${r.flagged ? c('33', `  ${r.flagged} flagged`) : ''}`)
  } else {
    const tags = [r.blocked && c('31', `blocked:${r.blocked}`), r.capped && c('31', `capped:${r.capped}`), r.flags && c('33', `flags:${r.flags}`)].filter(Boolean).join(' ')
    console.log(`${when(r.at)}  ${dim(`${r.channel} ${r.who} ${r.conversation ?? ''} ${r.poi ? `@${r.poi}` : ''}`)} ${tags}`)
    console.log(`  ${c('1', 'visitor')} ${r.message || dim('(tool results)')}`)
    console.log(`  ${c('1;36', 'evan')}    ${String(r.reply ?? '').replace(/\n/g, '\n          ')}`)
    console.log(dim(`          ${r.model ?? '?'} ${(r.route ?? []).join(',')} ${usd(r.cost_usd)} ${r.input_tokens ?? 0}in/${r.output_tokens ?? 0}out status ${r.status} visitor ${r.visitor}`))
    console.log()
  }
}
if (writes?.writeErrors) console.log(c('31', `note: ${writes.writeErrors} write errors in the isolate that answered (last: ${writes.lastError})`))
