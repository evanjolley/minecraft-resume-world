#!/usr/bin/env node
// Builds public/paintings/: paintings-src/<file> -> <name>.png (Evan's, committed) and the local jar -> vanilla/<name>.png
// (Mojang's, gitignored). Separate from build-textures.mjs because that output is gitignored and restaged wholesale.
// Sources are probed for their real format (names lie); mismatches warn, while unreadable, missing or badly cropped sources fail.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { homedir } from 'node:os'
import { dirname, extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

import { CUSTOM_PAINTINGS, CUSTOM_PX_PER_BLOCK, VANILLA_PX_PER_BLOCK, PAINTINGS }
  from '../src/paintings.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SRC = join(ROOT, 'paintings-src')
const OUT = join(ROOT, 'public', 'paintings')
const VANILLA_OUT = join(OUT, 'vanilla')

const onlyVanilla = process.argv.includes('--vanilla')
const onlyCustom = process.argv.includes('--custom')

// 15% allows a slight trim but catches a landscape source in a portrait row.
const CROP_TOLERANCE = 0.15

async function probe(file) {
  try {
    const meta = await sharp(file).metadata()
    if (!meta.width || !meta.height) throw new Error('no dimensions')
    return meta
  } catch (err) {
    throw new Error(`cannot decode ${file}: ${err.message}\n`
      + '  If this is a format sharp does not read, convert it first:\n'
      + `    sips -s format png "${file}" --out "${file.replace(/\.\w+$/, '.png')}"`)
  }
}

// Centre crop: a squash makes buildings lean, a letterbox reads as a bug.
async function buildCustom(p) {
  const src = join(SRC, p.source)
  if (!existsSync(src)) {
    throw new Error(`painting "${p.name}" names paintings-src/${p.source}, which does not exist`)
  }
  const meta = await probe(src)

  const declared = extname(p.source).slice(1).toLowerCase()
  const actual = meta.format.toLowerCase()
  const aliases = { jpg: 'jpeg', tif: 'tiff' }
  if ((aliases[declared] ?? declared) !== actual) {
    console.warn(`  ! ${p.source} is actually ${actual.toUpperCase()}, not ${declared.toUpperCase()}.`
      + ' Decoded anyway; rename it so the next reader is not misled.')
  }

  const want = p.w / p.h
  const have = meta.width / meta.height
  const off = Math.abs(have - want) / want
  if (off > CROP_TOLERANCE) {
    throw new Error(
      `painting "${p.name}" is ${p.w}x${p.h} (${want.toFixed(3)}:1) but ${p.source} is `
      + `${meta.width}x${meta.height} (${have.toFixed(3)}:1), ${(off * 100).toFixed(0)}% off.\n`
      + '  Cropping to the frame would throw away most of the picture. Either change\n'
      + '  w/h in src/paintings.js to match the image, or crop the source first.')
  }

  const ppb = p.px ?? CUSTOM_PX_PER_BLOCK
  const w = p.w * ppb
  const h = p.h * ppb
  mkdirSync(OUT, { recursive: true })
  const file = join(OUT, `${p.name}.png`)
  await sharp(src)
    // lanczos3 because a box filter turns brickwork into moire at 5:1.
    .resize(w, h, { fit: 'cover', position: 'centre', kernel: 'lanczos3' })
    .png({ compressionLevel: 9 })
    .toFile(file)

  const kb = Math.round((w * h * 4) / 1024)
  const cropped = Math.round(Math.abs(meta.width - meta.height * want) / 2)
  console.log(`  ${p.name}: ${meta.width}x${meta.height} ${actual} -> ${w}x${h}`
    + ` (${p.w}x${p.h} blocks @ ${ppb}px, ${kb} KB on the GPU`
    + `${cropped ? `, ${cropped}px trimmed off each side` : ''})`)
  return { name: p.name, bytes: w * h * 4 }
}

function findJar() {
  const versions = join(homedir(), 'Library', 'Application Support', 'minecraft', 'versions')
  if (!existsSync(versions)) return null
  const picked = readdirSync(versions)
    .filter(v => /^\d+\.\d+(\.\d+)?$/.test(v) && existsSync(join(versions, v, `${v}.jar`)))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    .pop()
  return picked ? join(versions, picked, `${picked}.jar`) : null
}

// No jar (CE, CI, fresh clone) is not an error; src/paintingArt.js draws a placeholder.
function buildVanilla() {
  const jar = findJar()
  if (!jar) {
    console.log('  no Minecraft install found -- skipping vanilla painting art.')
    console.log('  Custom paintings still build; vanilla ones draw a placeholder.')
    return 0
  }
  rmSync(VANILLA_OUT, { recursive: true, force: true })
  mkdirSync(VANILLA_OUT, { recursive: true })
  execFileSync('unzip', ['-q', '-o', '-j', jar,
    'assets/minecraft/textures/painting/*', '-d', VANILLA_OUT])

  // src/paintings.js's size table was read off these files; catch a future resize here.
  let n = 0
  for (const f of readdirSync(VANILLA_OUT)) {
    if (!f.endsWith('.png')) { rmSync(join(VANILLA_OUT, f)); continue }
    n++
    const name = f.slice(0, -4)
    if (name === 'back') continue
    const v = PAINTINGS.get(name)
    if (!v) { console.warn(`  ! ${name} is in the jar and not in src/paintings.js`); continue }
    const { width, height } = sizeOf(join(VANILLA_OUT, f))
    if (width !== v.w * VANILLA_PX_PER_BLOCK || height !== v.h * VANILLA_PX_PER_BLOCK) {
      console.warn(`  ! ${name} is ${width}x${height} in the jar but ${v.w}x${v.h} blocks`
        + ` in src/paintings.js -- one of them is wrong`)
    }
  }
  for (const v of PAINTINGS.values()) {
    if (!v.custom && !existsSync(join(VANILLA_OUT, `${v.name}.png`))) {
      console.warn(`  ! src/paintings.js lists "${v.name}", which is not in this jar`)
    }
  }
  console.log(`  ${n} vanilla painting textures from ${jar.split('/').pop()}`)
  return n
}

// PNG IHDR read by hand to keep the vanilla path synchronous: width and height at bytes 16 and 20.
function sizeOf(file) {
  const buf = readFileSync(file)
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) }
}

const run = async () => {
  console.log('paintings:')
  if (!onlyVanilla) {
    let total = 0
    for (const p of CUSTOM_PAINTINGS) total += (await buildCustom(p)).bytes
    console.log(`  ${CUSTOM_PAINTINGS.length} custom painting(s),`
      + ` ${(total / 1024 / 1024).toFixed(2)} MB of GPU texture between them`)
  }
  if (!onlyCustom) buildVanilla()
  mkdirSync(OUT, { recursive: true })
  writeFileSync(join(OUT, 'README.txt'),
    'Generated by `npm run paintings`. See docs/paintings.md.\n'
    + '<name>.png is custom art (Evan\'s, or a credited free photo listed in\n'
    + 'paintings-src/credits.json) and IS committed.\n'
    + 'vanilla/ is extracted from a local Minecraft install and is NOT committed.\n')
}

run().catch(err => {
  console.error(`\npaintings build failed:\n  ${err.message}\n`)
  process.exit(1)
})
