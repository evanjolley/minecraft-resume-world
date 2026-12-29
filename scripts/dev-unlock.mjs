#!/usr/bin/env node
/*
 * `npm run dev-unlock`: prints a one-time link that turns on Evan's vanilla
 * textures and sounds on world.evanjolley.com in whichever browser opens it.
 *
 * The link carries an expiry 15 minutes out, signed with ADMIN_TOKEN (read
 * from the macOS Keychain, item `world-admin-token`, the same value as the
 * Worker secret). Opening it shows one Unlock button; pressing it sets a
 * 90-day HttpOnly cookie and the link is spent. worker/dev/vanilla.js has the
 * other half. The token itself is never printed.
 *
 *   npm run dev-unlock                 the live site
 *   npm run dev-unlock -- --origin=https://127.0.0.1:8787
 */
import { execFileSync } from 'node:child_process'
import { mintUnlockToken } from '../worker/dev/vanilla.js'

const origin = (process.argv.find((a) => a.startsWith('--origin=')) ?? '--origin=https://world.evanjolley.com').slice(9)

let token
try {
  token = execFileSync('security', ['find-generic-password', '-s', 'world-admin-token', '-w'], { encoding: 'utf8' }).trim()
} catch {
  console.error('No Keychain item "world-admin-token". Add it with:\n'
    + '  security add-generic-password -s world-admin-token -a world -w   (paste the ADMIN_TOKEN Worker secret)')
  process.exit(1)
}
if (token.length < 32) {
  console.error('The Keychain ADMIN_TOKEN is shorter than 32 characters; the Worker would refuse it.')
  process.exit(1)
}

const link = `${origin}/api/dev/unlock?t=${await mintUnlockToken(token)}`
console.log(`\nOpen within 15 minutes, once, in the browser to unlock (then press Unlock):\n\n  ${link}\n`)
console.log(`To turn it off in a browser: ${origin}/api/dev/lock\n`)
