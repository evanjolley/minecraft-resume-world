import path from 'node:path'
import { fileURLToPath } from 'node:url'

// Screenshots are evidence, not assertions. test/screenshots/ has its own .gitignore to avoid root .gitignore conflicts.
const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'screenshots')

const shotPath = (name) => path.join(DIR, `${name}.png`)

export const shot = (page, name) =>
  page.screenshot({ path: shotPath(name) })

export async function shotRegion(page, name, region) {
  const { width, height } = page.viewportSize()
  const clip = typeof region === 'string' ? REGIONS[region](width, height) : region
  return page.screenshot({ path: shotPath(name), clip })
}

const REGIONS = {
  hud: (w, h) => ({ x: w / 2 - 240, y: h - 130, width: 480, height: 130 }),
  crosshair: (w, h) => ({ x: w / 2 - 80, y: h / 2 - 80, width: 160, height: 160 }),
  topLeft: () => ({ x: 0, y: 0, width: 320, height: 120 }),
  centre: (w, h) => ({ x: w / 2 - 320, y: h / 2 - 240, width: 640, height: 480 }),
}
