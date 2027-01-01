#!/usr/bin/env node
// node scripts/mint-api-key.mjs <id> [perMinute] [perDay]. Prints the key once; API_KEYS stores only its SHA-256.
import { createHash, randomBytes } from 'node:crypto'

const [id, perMin = '20', perDay = '1000'] = process.argv.slice(2)
if (!/^[A-Za-z0-9]{4,32}$/.test(id ?? '')) {
  console.error('usage: node scripts/mint-api-key.mjs <id: 4-32 letters/digits> [perMinute] [perDay]')
  process.exit(2)
}
const key = `ek_${id}_${randomBytes(24).toString('base64url')}`
const entry = { sha256: createHash('sha256').update(key).digest('hex'), windows: [{ w: 60, n: Number(perMin) }, { w: 86400, n: Number(perDay) }] }
console.log(`key (show once):\n  ${key}\n`)
console.log('add to the API_KEYS secret (a JSON object of id -> entry):')
console.log(`  "${id}": ${JSON.stringify(entry)}`)
console.log('\nthen: npx wrangler@4 secret put API_KEYS   (paste the whole object)')
