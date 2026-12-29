/*
 * The yellow splash beside the title wordmark.
 *
 * Two pools. WORLD_SPLASHES are generic lines about this world and are safe
 * to commit. The ones about Evan come from corpus/splashes.json via
 * scripts/build-splashes.mjs into src/splashes.generated.js, which is
 * gitignored because this repo is public. import.meta.glob returns {} when
 * that file does not exist, so CI and fresh clones build fine and show only
 * the world lines. Rejected: a plain import with a committed stub file, which
 * a real build would then overwrite in a tracked path.
 * Mix: about two Evan lines for every world line.
 */
export const WORLD_SPLASHES = [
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
export const EVAN_SPLASHES = Object.values(generated)[0]?.EVAN_SPLASHES ?? []

/** One splash. `rand` is injectable so a test can pin it. */
export function pickSplash(rand = Math.random) {
  const evan = EVAN_SPLASHES.length > 0 && rand() < 2 / 3
  const pool = evan ? EVAN_SPLASHES : WORLD_SPLASHES
  return pool[Math.floor(rand() * pool.length) % pool.length]
}
