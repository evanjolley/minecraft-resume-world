// Credits from textures-src, sounds-src/free and paintings-src credits.json, bundled so the deploy build
// credits exactly what it ships. Shown on the title screen, in Options and by /credits.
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
  // One line per author and licence; per-file URLs are in /sounds/credits.json.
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
  // A CC BY-SA photo makes its painting texture CC BY-SA too.
  if (PAINTINGS.length) lines.push('', 'Paintings')
  for (const p of PAINTINGS) {
    const sa = p.shareAlike ? `; this painting is ${p.licence} too` : ''
    const mod = p.modified ? `, ${p.modified}` : ''
    lines.push({ text: `${p.title} photo by ${p.author}, ${p.licence}${mod}${sa}`, href: p.url })
  }
  return lines
}

export const creditText = () => creditLines().filter(Boolean)
  // Chat caps a message at 256 characters.
  .flatMap((l) => (typeof l === 'string' ? [l] : [l.text, l.href]))
