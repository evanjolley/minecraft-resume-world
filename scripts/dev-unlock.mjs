#!/usr/bin/env node
// Prints a one-time 15-minute link, signed with ADMIN_TOKEN from the Keychain, that sets Evan's vanilla-asset cookie.
// Server half in worker/dev/vanilla.js. The token is never printed. --origin=<url> targets another deploy.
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
