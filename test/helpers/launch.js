// Headless Chromium has no GL rasteriser: ANGLE + SwiftShader routes WebGL to the CPU (Chrome 119+ needs --enable-unsafe-swiftshader). Wrong flags give a black canvas, not an error.
// NO_GL_FLAGS=1 means the real GPU; on macOS that needs ANGLE pointed at Metal explicitly, else it still falls back to SwiftShader.
const REAL_GPU_FLAGS = process.platform === 'darwin'
  ? ['--use-angle=metal', '--ignore-gpu-blocklist', '--mute-audio']
  : ['--mute-audio']

export const GL_FLAGS = process.env.NO_GL_FLAGS ? REAL_GPU_FLAGS : [
  '--use-gl=angle',
  '--use-angle=swiftshader',
  '--enable-unsafe-swiftshader',
  // Headed runs have a real audio device. helpers/audio.js observes graph construction, not output, so muting is safe for sound specs.
  '--mute-audio',
]

// NO_GL_FLAGS=1 is a local diagnostic for frame-rate-dependent failures (swiftshader runs about 2 fps at spawn):
// NO_GL_FLAGS=1 npm test -- --project=chromium test/30-water-entry.spec.js
