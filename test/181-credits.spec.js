import { test, expect } from './fixtures.js'
import { readFileSync } from 'node:fs'
import { chatCommand } from './helpers/world.js'

/*
 * CREDITS, reachable three ways and generated from the shipped data.
 *
 * Spec: the free textures (REFI Textures by MysticTempest, Pixel Perfection by
 * XSSheep and the CE contributors, both CC BY-SA 4.0, both modified) and
 * every sound whose licence asks for attribution must be credited on a screen
 * a visitor can reach, with a link to each source, and the texture atlas is
 * said to be CC BY-SA 4.0, and so must every third-party photo hung as a
 * painting (paintings-src/credits.json). The lines come from textures-src/credits.json and
 * sounds-src/free/credits.json through src/credits.js, so these assertions
 * read the same files: add a sound without a credit line and this fails.
 *
 *   - title screen: the Credits button opens a panel with the lines
 *   - Options > Credits & Attribution: the same lines in the options list
 *   - /credits in chat prints them as text, URL after each linked line
 */
const TEXTURES = JSON.parse(readFileSync(new URL('../textures-src/credits.json', import.meta.url), 'utf8'))
const SOUNDS = JSON.parse(readFileSync(new URL('../sounds-src/free/credits.json', import.meta.url), 'utf8'))
const PHOTOS = JSON.parse(readFileSync(new URL('../paintings-src/credits.json', import.meta.url), 'utf8'))
const ATTRIBUTED = SOUNDS.filter((s) => !/^CC0/i.test(s.licence))

function expectCredits(text, hrefs) {
  expect(text).toContain('REFI Textures by MysticTempest, CC BY-SA 4.0, modified')
  expect(text).toContain('Pixel Perfection by XSSheep and the Pixel Perfection CE contributors, CC BY-SA 4.0, modified')
  expect(text).toContain('Refined Textures by awuuwa, a fork of REFI Textures by MysticTempest, CC BY-SA 4.0, modified')
  expect(text).toContain('The texture atlas is offered under CC BY-SA 4.0')
  for (const t of TEXTURES) expect(hrefs).toContain(t.url)
  for (const s of ATTRIBUTED) {
    // Grouped per author and licence: "<titles> by <author>, <licence>".
    const line = text.split('\n').find((l) => l.includes(` by ${s.author}, ${s.licence}`))
    expect(line, `${s.author} (${s.licence})`).toBeTruthy()
    expect(line, s.title).toContain(s.title)
    if (s.url) {
      const page = /^https:\/\/freesound\.org\/people\/[^/]+\//.exec(s.url)?.[0]
      expect(hrefs.some((h) => h === s.url || h === page), s.url).toBe(true)
    }
  }
  expect(hrefs.some((h) => h.endsWith('/sounds/credits.json'))).toBe(true)
  // Third-party photos hung as paintings: one line each, linked to the file
  // page, and a CC BY-SA photo says the painting is CC BY-SA too.
  for (const p of PHOTOS) {
    const line = text.split('\n').find((l) => l.startsWith(`${p.title} photo by ${p.author}, ${p.licence}`))
    expect(line, p.title).toBeTruthy()
    if (p.shareAlike) expect(line).toContain(`this painting is ${p.licence} too`)
    expect(hrefs, p.url).toContain(p.url)
  }
}

test('every attributed asset has a credit entry with a URL and a licence', () => {
  expect(TEXTURES.length).toBeGreaterThanOrEqual(2)
  for (const p of PHOTOS) {
    expect(p.author, p.title).toBeTruthy()
    expect(p.licence, p.title).toMatch(/^(CC(0| BY)|public domain$)/)
    expect(p.url, p.title).toMatch(/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/)
    // A CC BY photo must say what was changed; a public-domain one need not.
    if (p.licence !== 'public domain') expect(p.modified, p.title).toBeTruthy()
    for (const f of p.files) expect(() => readFileSync(new URL(`../paintings-src/${f}`, import.meta.url)), f).not.toThrow()
  }
  for (const s of SOUNDS) {
    expect(s.author, JSON.stringify(s)).toBeTruthy()
    expect(s.licence, JSON.stringify(s)).toMatch(/^CC(0| BY)/)
    if (!/^CC0/.test(s.licence)) expect(s.url, s.title).toMatch(/^https:\/\//)
  }
})

test('Options > Credits & Attribution lists the free assets with links', async ({ page }) => {
  await page.evaluate(() => window.game.menu.open())
  await page.getByRole('button', { name: 'Options...' }).click()
  await page.getByRole('button', { name: 'Credits & Attribution...' }).click()
  await expect(page.locator('#options')).toHaveAttribute('data-screen', 'credits')
  const text = await page.locator('#options').innerText()
  const hrefs = await page.locator('#options .opt-text a').evaluateAll((as) => as.map((a) => a.href))
  expectCredits(text, hrefs)
  await page.keyboard.press('Escape')
  await page.evaluate(() => window.game.menu.close?.())
})

test('/credits prints the same lines', async ({ page }) => {
  const lines = (await chatCommand(page, '/credits')).map((l) => l.text)
  const text = lines.join('\n')
  const hrefs = [...text.matchAll(/https:\/\/\S+|\S*\/sounds\/credits\.json/g)].map((m) => m[0])
  expectCredits(text, hrefs)
})
