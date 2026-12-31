// Evan splashes come from gitignored src/splashes.generated.js (scripts/build-splashes.mjs); import.meta.glob
// returns {} without it. About two Evan lines per world line.
const WORLD_SPLASHES = [
  'Talk to AI Evan!',
  'Ask AI Evan anything!',
  'Try /help!',
  'Try /tp!',
  'Now with hub teleports!',
  'Signs are portals!',
  'Punch a tree!',
  'Single player only!',
  'Also try the Nether!',
  'A resume you can mine!',
  '100% voxels!',
  'Works on phones!',
  'Press F3 for nerd stats!',
  'Not affiliated with Mojang!',
  'Blocks, blocks, blocks!',
]

const generated = import.meta.glob('./splashes.generated.js', { eager: true })
const EVAN_SPLASHES = Object.values(generated)[0]?.EVAN_SPLASHES ?? []

export function pickSplash(rand = Math.random) {
  const evan = EVAN_SPLASHES.length > 0 && rand() < 2 / 3
  const pool = evan ? EVAN_SPLASHES : WORLD_SPLASHES
  return pool[Math.floor(rand() * pool.length) % pool.length]
}
