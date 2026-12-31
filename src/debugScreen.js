import { CreateLineSystem } from '@babylonjs/core/Meshes/Builders/linesBuilder'
import { Vector3 } from '@babylonjs/core/Maths/math.vector'
import { Color3 } from '@babylonjs/core/Maths/math.color'

import { FONT_PX, px } from './hud.js'
import { settings } from './settings.js'

/*
 * Minecraft's F3 debug screen, per https://minecraft.wiki/w/Debug_screen. Every line is vanilla's or absent;
 * lines with no honest value here (server, biome, heightmaps, JVM, video options) are cut.
 * X and Z carry three decimals, Y five.
 */

// Biome is cut: terrain.json has no per-column biome data.

// Client Light: max(sky, block) raw stored levels, as vanilla prints. Omitted without window.blockLight.

// <M> is read live from /textures/.source. <V> is pinned because terrain.json is gitignored and stripped at deploy.
const MC_VERSION = '1.21.8'

// Minecraft's 16-block chunk, not noa's 32 (which the C: line reports).
const CHUNK = 16
const REGION = 32

// Vanilla F3 background is 0x90505050 (not chat's), text 0xE0E0E0 with no shadow.
const BG = 'rgba(80, 80, 80, 0.565)'

const LINE = 9

/*
 * Babylon is left-handed, so +X is west here and the compass turns clockwise, making yaw match Minecraft's
 * with no flip. East is therefore "Towards negative X", unlike vanilla. test/25-orientation.spec.js checks it.
 */
const FACINGS = [
  { name: 'south', towards: 'positive Z' }, // yaw 0,   noa heading 0
  { name: 'west', towards: 'positive X' }, // yaw 90,  noa heading PI/2
  { name: 'north', towards: 'negative Z' }, // yaw 180, noa heading PI
  { name: 'east', towards: 'negative X' }, // yaw 270, noa heading 3PI/2
]

// Folds the heading into Minecraft's -180..180. Pitch needs no conversion.
function mcYaw(heading) {
  const deg = heading * 180 / Math.PI
  return ((deg + 180) % 360 + 360) % 360 - 180
}

const floorDiv = (n, d) => Math.floor(n / d)

// `T:` is the display refresh, estimated as the shortest frame delta in each window.
function createFrameCounter() {
  let frames = 0, fps = 0, windowStart = performance.now(), prev = windowStart
  let minDelta = Infinity, cap = 0
  return {
    frame() {
      const now = performance.now()
      const delta = now - prev
      prev = now
      if (delta > 0 && delta < 1000 && delta < minDelta) minDelta = delta
      frames++
      if (now - windowStart >= 1000) {
        fps = Math.round(frames * 1000 / (now - windowStart))
        cap = minDelta === Infinity ? 0 : Math.round(1000 / minDelta)
        frames = 0
        minDelta = Infinity
        windowStart = now
      }
    },
    get fps() { return fps },
    // Reset per window; a lifetime minimum latches onto one lucky frame.
    get cap() { return cap },
  }
}

// WEBGL_debug_renderer_info is often refused; fall back to plain RENDERER. Read once.
function readGL(noa) {
  try {
    const gl = noa.rendering.getScene().getEngine()._gl
    const ext = gl.getExtension('WEBGL_debug_renderer_info')
    return {
      vendor: (ext && gl.getParameter(ext.UNMASKED_VENDOR_WEBGL)) || gl.getParameter(gl.VENDOR),
      renderer: (ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) || gl.getParameter(gl.RENDERER),
      version: gl.getParameter(gl.VERSION),
    }
  } catch {
    return { vendor: '', renderer: '', version: '' }
  }
}

function readRuntime() {
  const brands = navigator.userAgentData?.brands
  if (brands) {
    // userAgentData includes a deliberate junk brand ("Not;A Brand").
    const real = brands.filter(b => !/not[^a-z]*a[^a-z]*brand/i.test(b.brand))
    const b = real[real.length - 1]
    if (b) return `${b.brand}: ${b.version}`
  }
  const m = navigator.userAgent.match(/(Firefox|Chrome|Version)\/([\d.]+)/)
  return m ? `${m[1] === 'Version' ? 'Safari' : m[1]}: ${m[2]}` : navigator.userAgent
}

export function installDebugScreen(noa, deps = {}) {
  const { particles, drops, inputLock } = deps

  const root = document.createElement('div')
  root.id = 'debug'
  root.className = 'hidden'
  const leftCol = document.createElement('div')
  leftCol.id = 'debug-left'
  const rightCol = document.createElement('div')
  rightCol.id = 'debug-right'
  root.append(leftCol, rightCol)
  document.body.appendChild(root)

  // GUI pixels against hud.js's SCALE. Vanilla draws the first glyph at (2, 2).
  for (const col of [leftCol, rightCol]) {
    col.style.top = px(1)
    col.style.fontSize = `${FONT_PX}px`
    col.style.lineHeight = px(LINE)
  }
  leftCol.style.left = px(1)
  rightCol.style.right = px(1)

  const gl = readGL(noa)
  const runtime = readRuntime()
  const frames = createFrameCounter()

  let texSource = ''
  fetch('/textures/.source').then(r => r.ok ? r.text() : '').then(t => { texSource = t.trim() }).catch(() => {})

  /*
   * Tick time is measured inside the tick, by decorating noa.container._shell.onTick (it holds a bound
   * noa.tick, so reassigning noa.tick does nothing). Exponentially smoothed.
   */
  let tickMs = 0
  const shell = noa.container._shell
  const innerTick = shell && shell.onTick
  if (innerTick) {
    shell.onTick = (dt) => {
      const t0 = performance.now()
      innerTick(dt)
      const elapsed = performance.now() - t0
      tickMs = tickMs === 0 ? elapsed : tickMs * 0.9 + elapsed * 0.1
    }
  }
  noa.on('beforeRender', () => frames.frame())

  function sample() {
    const p = noa.ents.getPositionData(noa.playerEntity).position
    const [x, y, z] = p
    const bx = Math.floor(x), by = Math.floor(y), bz = Math.floor(z)
    const cx = floorDiv(bx, CHUNK), cy = floorDiv(by, CHUNK), cz = floorDiv(bz, CHUNK)

    const yaw = mcYaw(noa.camera.heading)
    const pitch = noa.camera.pitch * 180 / Math.PI
    // Direction.fromYRot: floor(yaw / 90 + 0.5) & 3. The & keeps negative yaws right.
    const facing = FACINGS[Math.floor(yaw / 90 + 0.5) & 3]

    const world = noa.world
    const target = noa.targetedBlock

    return {
      fps: frames.fps,
      cap: frames.cap,
      tickMs,
      tickRate: noa.tickRate,
      mem: readMemory(),

      position: [x, y, z],
      block: [bx, by, bz],
      chunk: [cx, cy, cz],
      // 32x32 chunks per region file.
      region: [cx >> 5, cz >> 5],
      regionChunk: [cx & (REGION - 1), cz & (REGION - 1)],
      sectionRelative: [bx & (CHUNK - 1), by & (CHUNK - 1), bz & (CHUNK - 1)],
      light: readLight(bx, by, bz),
      facing: facing.name,
      towards: facing.towards,
      yaw,
      pitch,
      dimension: 'minecraft:overworld',

      chunks: world._chunksKnown.count(),
      chunksPending: world._chunksPending.count(),
      chunksToMesh: world._chunksToMesh.count() + world._chunksToMeshFirst.count(),
      renderDistance: noa.world._chunkAddDistance[0],

      entities: noa.ents.getStatesList(noa.ents.names.position).length,
      drops: drops ? drops.count : 0,
      particles: particles ? particles.live : 0,

      version: MC_VERSION,
      source: texSource,
      runtime,
      display: [noa.container.canvas.width, noa.container.canvas.height],
      // Not vanilla: render scale (src/renderScale.js).
      renderScale: Math.round(100 / noa.rendering.getScene().getEngine().getHardwareScalingLevel()),
      renderScaleMode: settings.get('renderScale') ? 'fixed' : 'auto',
      gl,

      target: target ? {
        position: [...target.position],
        id: target.blockID,
        name: deps.blockName ? deps.blockName(target.blockID) : String(target.blockID),
      } : null,
    }
  }

  // performance.memory is Chrome-only and heap-only. Null drops the line rather than printing zeros.
  function readMemory() {
    const m = performance.memory
    if (!m || !m.jsHeapSizeLimit) return null
    const MB = 1024 * 1024
    return {
      used: Math.round(m.usedJSHeapSize / MB),
      total: Math.round(m.jsHeapSizeLimit / MB),
      percent: Math.round(m.usedJSHeapSize / m.jsHeapSizeLimit * 100),
    }
  }

  // getSkyLight is probed so an older blockLight.js prints a dash.
  function readLight(x, y, z) {
    const engine = typeof window !== 'undefined' ? window.blockLight : null
    if (!engine) return null
    return {
      block: engine.getBlockLight(x, y, z),
      sky: engine.getSkyLight ? engine.getSkyLight(x, y, z) : null,
    }
  }

  const f3 = (n, d) => n.toFixed(d)

  function leftLines(s) {
    const lines = [
      `${s.fps} fps T: ${s.cap || 'inf'} vsync`,
      '',
      // noa has no sort state or buffer pool, so "(s)" and "aB:" are dropped.
      `C: ${s.chunks} D: ${s.renderDistance}, pC: ${String(s.chunksPending).padStart(3, '0')}, `
        + `pU: ${String(s.chunksToMesh).padStart(2, '0')}`,
      `E: ${s.entities}`,
      `P: ${s.particles}`,
      '',
    ]
    if (s.mem) {
      lines.push(`Mem: ${s.mem.percent}% ${s.mem.used}/${s.mem.total}MB`, '')
    }
    lines.push(
      `XYZ: ${f3(s.position[0], 3)} / ${f3(s.position[1], 5)} / ${f3(s.position[2], 3)}`,
      `Block: ${s.block[0]} ${s.block[1]} ${s.block[2]}`,
      `Chunk: ${s.chunk[0]} ${s.chunk[1]} ${s.chunk[2]} `
        + `[${s.regionChunk[0]} ${s.regionChunk[1]} in r.${s.region[0]}.${s.region[1]}.mca]`,
      `Facing: ${s.facing} (Towards ${s.towards}) (${f3(s.yaw, 1)} / ${f3(s.pitch, 1)})`,
      s.dimension,
      `Section-relative: ${s.sectionRelative.map(n => String(n).padStart(2, '0')).join(' ')}`,
    )
    if (s.light) {
      const sky = s.light.sky === null ? '-' : s.light.sky
      const combined = s.light.sky === null
        ? s.light.block : Math.max(s.light.sky, s.light.block)
      lines.push(`Client Light: ${combined} (${sky} sky, ${s.light.block} block)`)
    }
    return lines
  }

  function rightLines(s) {
    const lines = [
      `Minecraft ${s.version} (${s.version}/${s.source || '?'})`,
      '',
      // No transport, so no tx/rx. The budget after the slash is the tick interval.
      `Integrated server @ ${f3(s.tickMs, 1)}/${f3(1000 / s.tickRate, 1)} ms`,
      '',
      s.runtime,
      `Display: ${s.display[0]}x${s.display[1]} (${s.gl.vendor})`,
      `Render scale: ${s.renderScale}% (${s.renderScaleMode})`,
      s.gl.renderer,
      s.gl.version,
    ]
    if (s.target) {
      lines.push(
        '',
        `Targeted Block: ${s.target.position[0]}, ${s.target.position[1]}, ${s.target.position[2]}`,
        s.target.name,
      )
    }
    return lines
  }

  // One reused div per line. Blank lines get no background, matching vanilla's gaps.
  function paint(col, lines) {
    while (col.childElementCount < lines.length) {
      const el = document.createElement('div')
      el.className = 'debug-line'
      el.style.height = px(LINE)
      el.style.padding = `0 ${px(1)}`
      col.appendChild(el)
    }
    while (col.childElementCount > lines.length) col.lastElementChild.remove()

    lines.forEach((text, i) => {
      const el = col.children[i]
      if (el.textContent !== text) el.textContent = text
      el.style.background = text ? BG : 'none'
    })
  }

  // F3+G draws the current chunk's border, rebuilt only when the chunk changes.
  let borderMeshes = []
  let borderChunkKey = ''
  let bordersOn = false

  function updateBorders(s) {
    if (!bordersOn) {
      borderMeshes.forEach(m => m.dispose())
      borderMeshes = []
      borderChunkKey = ''
      return
    }
    const key = `${s.chunk[0]},${s.chunk[2]}`
    if (key === borderChunkKey && borderMeshes.length) return
    borderChunkKey = key
    borderMeshes.forEach(m => m.dispose())
    borderMeshes = buildChunkBorder(s.chunk[0], s.chunk[2])
  }

  // Vanilla's cage: blue verticals every 2 blocks, yellow corners and section rings. Two meshes, one colour each.
  function buildChunkBorder(cx, cz) {
    const scene = noa.rendering.getScene()
    const x0 = cx * CHUNK, z0 = cz * CHUNK
    const x1 = x0 + CHUNK, z1 = z0 + CHUNK
    const y0 = -70, y1 = 190

    const blue = [], yellow = []
    for (let d = 2; d < CHUNK; d += 2) {
      blue.push([[x0 + d, y0, z0], [x0 + d, y1, z0]])
      blue.push([[x0 + d, y0, z1], [x0 + d, y1, z1]])
      blue.push([[x0, y0, z0 + d], [x0, y1, z0 + d]])
      blue.push([[x1, y0, z0 + d], [x1, y1, z0 + d]])
    }
    for (const [x, z] of [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]) {
      yellow.push([[x, y0, z], [x, y1, z]])
    }
    // Snap the first ring onto a multiple of 16.
    for (let y = y0 - (y0 & (CHUNK - 1)); y <= y1; y += CHUNK) {
      yellow.push([[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], [x0, y, z0]])
    }

    return [
      addLines(scene, 'debug-chunk-border', yellow, new Color3(1, 1, 0)),
      addLines(scene, 'debug-chunk-border-cage', blue, new Color3(0.25, 0.45, 1)),
    ]
  }

  // F3+B boxes come from physics bodies, not render meshes, so a mismatched model shows.
  let hitboxMesh = null
  let hitboxesOn = false

  function updateHitboxes() {
    if (hitboxMesh) { hitboxMesh.dispose(); hitboxMesh = null }
    if (!hitboxesOn) return
    const scene = noa.rendering.getScene()
    const lines = []
    for (const state of noa.ents.getStatesList(noa.ents.names.physics)) {
      const aabb = state.body?.aabb
      if (!aabb) continue
      const [x0, y0, z0] = aabb.base
      const [x1, y1, z1] = aabb.max
      for (const [a, b] of [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]) {
        lines.push([[a, y0, b], [a, y1, b]])
      }
      for (const yy of [y0, y1]) {
        lines.push([[x0, yy, z0], [x1, yy, z0], [x1, yy, z1], [x0, yy, z1], [x0, yy, z0]])
      }
    }
    if (!lines.length) return
    hitboxMesh = addLines(scene, 'debug-hitboxes', lines, new Color3(1, 1, 1))
  }

  // CreateLineSystem, since CreateLines would join the box into one polyline.
  function addLines(scene, name, lines, color) {
    const mesh = CreateLineSystem(name, {
      lines: lines.map(seg => seg.map(([a, b, c]) => new Vector3(a, b, c))),
    }, scene)
    mesh.color = color
    // Absolute vertices; addMeshToScene with [0,0,0] keeps them right as noa rebases the origin.
    noa.rendering.addMeshToScene(mesh, false, [0, 0, 0])
    return mesh
  }

  // F3 is an overlay: it does not take inputLock, but respects it so typing in chat does not toggle it.
  let open = false
  const held = new Set()

  function onKeyDown(e) {
    if (e.code === 'F3') held.add('F3')
    if (e.repeat) return
    if (inputLock && inputLock.locked) return

    if (e.code === 'F3') {
      // Firefox opens quick-find on F3.
      e.preventDefault()
      return
    }
    if (!held.has('F3')) return

    if (e.code === 'KeyG') { e.preventDefault(); bordersOn = !bordersOn; combo = true }
    else if (e.code === 'KeyB') { e.preventDefault(); hitboxesOn = !hitboxesOn; updateHitboxes(); combo = true }
  }

  // Toggle on keyup: F3+G must not also toggle the overlay.
  let combo = false

  function onKeyUp(e) {
    if (e.code !== 'F3') return
    held.delete('F3')
    if (combo) { combo = false; return }
    if (inputLock && inputLock.locked) return
    toggle()
  }

  function toggle() {
    open = !open
    root.classList.toggle('hidden', !open)
    document.getElementById('coords')?.classList.toggle('hidden', open)
    if (!open) { bordersOn = false; hitboxesOn = false; updateBorders(sample()); updateHitboxes() }
  }

  document.addEventListener('keydown', onKeyDown)
  document.addEventListener('keyup', onKeyUp)
  // A tab-out never delivers keyup.
  window.addEventListener('blur', () => { held.clear(); combo = false })

  // Repainted on the 30Hz tick, which is the simulation rate.
  noa.on('tick', () => {
    if (!open) return
    const s = sample()
    paint(leftCol, leftLines(s))
    paint(rightCol, rightLines(s))
    updateBorders(s)
    if (hitboxesOn) updateHitboxes()
  })

  return {
    get isOpen() { return open },
    get chunkBorders() { return bordersOn },
    get hitboxes() { return hitboxesOn },
    toggle,
    sample,
    lines: () => ({ left: leftLines(sample()), right: rightLines(sample()) }),
    dispose() {
      if (innerTick) shell.onTick = innerTick
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('keyup', onKeyUp)
      root.remove()
    },
  }
}
