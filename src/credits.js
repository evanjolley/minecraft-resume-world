/*
 * The credits, built from the same data the asset builds ship with, so the
 * screen cannot drift from what is actually served:
 *
 *   textures-src/credits.json      the two texture packs (CC BY-SA 4.0)
 *   sounds-src/free/credits.json   one entry per sound recording, written
 *                                  alongside the files build-sounds.mjs copies
 *   paintings-src/credits.json     one entry per third-party photograph hung
 *                                  as a custom painting (src/paintings.js)
 *
 * Three places show these lines: the title screen's Credits panel, Options >
 * Credits & Attribution (src/menu.js) and the /credits chat command. A line is
 * either a string or { text, href }, the shape titleContent.js already uses.
 *
 * Road not taken: fetching /textures/NOTICE.txt and /sounds/credits.json at
 * runtime. That would show whatever set is installed (vanilla on Evan's
 * machine, where there is nothing to credit) and needs the network; a JSON
 * import is bundled, and the deploy build is the one that has to be right.
 */
import TEXTURES from '../textures-src/credits.json' with { type: 'json' }
import SOUNDS from '../sounds-src/free/credits.json' with { type: 'json' }
import PAINTINGS from '../paintings-src/credits.json' with { type: 'json' }

const needsCredit = (s) => !/^CC0/i.test(s.licence)

/** @returns {(string|{text: string, href: string})[]} */
export function creditLines() {
  const lines = ['Textures']
  for (const t of TEXTURES) {
    lines.push({ text: `${t.name} by ${t.author}, ${t.licence}, modified`, href: t.url })
  }
  lines.push({ text: 'The texture atlas is offered under CC BY-SA 4.0', href: TEXTURES[0].licenceUrl })
  lines.push('', 'Sounds')
  /* One line per author and licence: Snoman alone has 17 recordings. The
   * link is the author's Freesound page when every recording is on it, else
   * the first source; /sounds/credits.json ships every file's own URL. */
  const groups = new Map()
  for (const s of SOUNDS.filter(needsCredit)) {
    const key = `${s.author}\0${s.licence}`
    if (!groups.has(key)) groups.set(key, { ...s, titles: [], urls: [], modified: false })
    const g = groups.get(key)
    if (!g.titles.includes(s.title)) g.titles.push(s.title)
    if (s.url) g.urls.push(s.url)
    g.modified ||= !!s.modified
  }
  for (const g of groups.values()) {
    const text = `${g.titles.join(', ')} by ${g.author}, ${g.licence}${g.modified ? ', modified' : ''}`
    const pages = new Set(g.urls.map((u) => /^https:\/\/freesound\.org\/people\/[^/]+\//.exec(u)?.[0] ?? u))
    const href = pages.size === 1 ? [...pages][0] : g.urls[0]
    lines.push(href ? { text, href } : text)
  }
  lines.push({ text: 'Every sound file, its source and licence', href: '/sounds/credits.json' })
  const cc0 = [...new Set(SOUNDS.filter((s) => !needsCredit(s)).map((s) => s.author))]
  if (cc0.length) lines.push(`Also used, CC0: ${cc0.join(', ')}`)
  /* Photographs hung as paintings. A CC BY-SA photo makes the painting
   * texture built from it CC BY-SA too, and the line says so. */
  if (PAINTINGS.length) lines.push('', 'Paintings')
  for (const p of PAINTINGS) {
    const sa = p.shareAlike ? `; this painting is ${p.licence} too` : ''
    /* A public-domain photo has no changes to declare, so `modified` is
     * optional and its clause is left out when absent. */
    const mod = p.modified ? `, ${p.modified}` : ''
    lines.push({ text: `${p.title} photo by ${p.author}, ${p.licence}${mod}${sa}`, href: p.url })
  }
  return lines
}

/** Plain text, for chat: a link's URL follows its text. */
export const creditText = () => creditLines().filter(Boolean)
  // The URL on its own line: chat caps a message at 256 characters, and
  // Snoman's line alone is most of that.
  .flatMap((l) => (typeof l === 'string' ? [l] : [l.text, l.href]))
