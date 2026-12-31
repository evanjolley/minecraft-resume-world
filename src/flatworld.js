// Superflat generator. Emits the same shape as terrainFormat.js decode(), so island.js has one lookup path.
// No static import of src/builds/index.js: it would pull the archived road world into the boot chunk.

// Vanilla Classic Flat preset, anchored to this world's surface height. Keys are BLOCK_TYPES keys.
export const FLAT_PRESETS = {
  classic: {
    label: 'Classic Flat',
    biome: 'minecraft:plains',
    layers: [
      { block: 'bedrock', height: 1 },
      { block: 'dirt', height: 2 },
      { block: 'grass', height: 1 },
    ],
  },

  stoneSlab: {
    label: 'Stone Slab',
    biome: 'minecraft:the_void',
    layers: [{ block: 'stone', height: 1 }],
  },
}

/** surfaceY is where a player stands; layers grow down from it. ceilingY is the build height. */
export function flatPatch({ preset, width, depth, surfaceY, ceilingY, builds = null }) {
  const layers = preset.layers
  const thickness = layers.reduce((n, l) => n + l.height, 0)
  const yMin = surfaceY - thickness
  const yTop = ceilingY
  if (yTop < surfaceY) throw new Error(`flatPatch: ceilingY ${yTop} is below surfaceY ${surfaceY}`)

  const palette = ['air']
  const indexOf = (key) => {
    const at = palette.indexOf(key)
    return at === -1 ? palette.push(key) - 1 : at
  }

  const height = yTop - yMin + 1
  const column = new Uint16Array(height)
  let y = yMin
  for (const layer of layers) {
    const idx = indexOf(layer.block)
    for (let n = 0; n < layer.height; n++) column[y++ - yMin] = idx
  }

  // Every column is the SAME read-only Uint16Array. Writers must copy on write (src/builds/stamp.js).
  const cols = new Array(width * depth).fill(column)

  const world = { magic: 'GEN1', width, depth, yMin, yTop, palette, cols }

  // Builds are stamped here, the last moment the world is mutable. Off by default.
  if (builds) builds(world, surfaceY)

  return world
}
