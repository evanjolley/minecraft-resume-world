#!/usr/bin/env node
// Asserts dist/ carries only redistributable art. Local Minecraft extractions are copyright infringement on a public site,
// and vite copies public/ into dist/ wholesale, so each build's .source marker is checked here rather than trusted.
import { existsSync, readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const DIST = process.env.DEPLOY_CHECK_DIST || join(dirname(fileURLToPath(import.meta.url)), '..', 'dist')

// [directory, allowed sources, label]. An allow-list: an unknown marker is refused too.
const REQUIRED = [
  ['textures', ['refi', 'ce'], 'Mojang textures from a local Minecraft install'],
  ['sounds', ['free'], 'Mojang audio from a local Minecraft install'],
]

// Directories that must not ship. Imported terrain (nether.bin, mountains.bin) is Mojang worldgen output with no cleared
// licence (docs/DEPLOYMENT.md). A directory rule so the next imported asset is refused by default.
const FORBIDDEN = [
  ['terrain', 'imported Minecraft terrain (the Nether and the mountain patch),'
    + ' licence unresolved -- see docs/DEPLOYMENT.md'],
  // Mojang's paintings from `npm run paintings`. Gitignore does not keep them out of dist/. Evan's own paintings are allowed.
  ['paintings/vanilla', "Mojang's painting textures from a local Minecraft"
    + ' install -- same rule as dist/textures, see docs/paintings.md'],
]

// Single files: Evan's cape is Mojang art (docs/DEPLOYMENT.md). build:deploy passes --no-cape; this catches the abnormal path.
const FORBIDDEN_FILES = [
  ['skins/evan-cape.png', "Evan's Mojang cape, licence unresolved -- see docs/DEPLOYMENT.md."
    + ' Build with `npm run build:deploy`, which passes --no-cape'],
]

const problems = []
for (const [dir, why] of FORBIDDEN) {
  if (existsSync(join(DIST, dir))) problems.push(`dist/${dir}/ exists: ${why}`)
}
for (const [file, why] of FORBIDDEN_FILES) {
  if (existsSync(join(DIST, file))) problems.push(`dist/${file} exists: ${why}`)
}

for (const [dir, allowed, otherwise] of REQUIRED) {
  const marker = join(DIST, dir, '.source')
  if (!existsSync(marker)) {
    problems.push(`dist/${dir}/ has no .source marker -- cannot tell what it holds`)
    continue
  }
  const found = readFileSync(marker, 'utf8').trim()
  if (!allowed.includes(found)) {
    problems.push(
      `dist/${dir}/ was built from "${found}", not ${allowed.map(a => `"${a}"`).join(' or ')} -- that is ${otherwise}`)
  }
}

if (problems.length) {
  console.error('\nREFUSING TO DEPLOY. This build is not redistributable:\n')
  for (const p of problems) console.error(`  - ${p}`)
  console.error('\nRebuild with `npm run build:deploy`, which pins both sources.\n')
  process.exit(1)
}

console.log(`deploy assets: textures=${readFileSync(join(DIST, 'textures', '.source'), 'utf8').trim()}, sounds=free,`
  + ' no terrain, no vanilla painting art,'
  + ' no cape -- redistributable')
