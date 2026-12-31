import { test, expect } from '@playwright/test'
import { readFileSync, writeFileSync, existsSync, mkdirSync, rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

import { renderHits } from '../worker/agent/knowledge.js'
import { createGate } from '../worker/allowlist.js'
import { buildPrompt } from '../scripts/build-prompt.mjs'

// AI Evan's brain: the gate, lookup provenance and the corpus. No browser (server code). corpus/ is gitignored, so CI builds a stub prompt and corpus assertions skip via haveCorpus.

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const PROFILE = join(ROOT, 'corpus', 'profile.md')
const ANSWERS = join(ROOT, 'corpus', 'answers.json')

// The gate

// Invented withheld terms so this file holds none of Evan's; the real ones are checked absent from the prompt below.
const FAKE = {
  WITHHELD_TERMS: ['q9x Capital', 'Blorp'],
  COMP_PATTERNS: [String.raw`\bsalar\w*`, String.raw`\bhow\s+much\s+(?:he|i|evan)\s+makes?`],
  GATE_LINE: 'Not something I get into here.',
}

test('the gate blocks a withheld term even when the model volunteers it', () => {
  const gate = createGate(FAKE)
  const model = [{ type: 'text', text: 'Sure, he has an arrangement with q9x Capital.' }]
  const out = gate.screen(model)
  expect(out.blocked).toBe('withheld')
  expect(out.content).toEqual([{ type: 'text', text: FAKE.GATE_LINE }])
})

test('the gate survives the two things everyone tries: spacing and punctuation', () => {
  const gate = createGate(FAKE)
  expect(gate.check('the fund is B l o r p, roughly')?.kind).toBe('withheld')
  expect(gate.check('B.L.O.R.P is who')?.kind).toBe('withheld')
  expect(gate.check('q9x-Capital')?.kind).toBe('withheld')
})

test('the gate does not fire on ordinary words that contain a term', () => {
  const gate = createGate(FAKE)
  // Whole words only; a gate that eats real answers gets turned off.
  expect(gate.check('He grew up in Blorpington')).toBeNull()
  expect(gate.check('He built growth from zero')).toBeNull()
})

test('the gate blocks compensation talk and drops the whole turn with it', () => {
  const gate = createGate(FAKE)
  const out = gate.screen([
    { type: 'text', text: 'His salary at the time was not public.' },
    { type: 'tool_use', id: 't1', name: 'walk_to', input: { x: 0, z: 0 } },
  ])
  expect(out.blocked).toBe('compensation')
  // A blocked turn's tool calls are dropped too.
  expect(out.content.some((b) => b.type === 'tool_use')).toBe(false)
})

// Provenance: corpus/extra/ is researched public fact, a different trust class from profile.md, so every chunk carries `source` and the Worker renders it.

test('a lookup with no match returns an instruction to abstain, not silence', () => {
  expect(renderHits([])).toMatch(/You do not know it/)
})

test('a lookup result carries its source, so the model can tell who said it', () => {
  const out = renderHits([{
    id: 'a', label: 'Schools', source: 'A district website, fetched yesterday.',
    text: 'Some researched fact about a building.',
  }])
  expect(out).toContain('source: A district website, fetched yesterday.')
  // Citation above the text, not trailing it.
  expect(out.indexOf('source:')).toBeLessThan(out.indexOf('Some researched fact'))
})

test('the builder refuses a corpus/extra chunk with no source', () => {
  test.skip(!haveCorpus, 'corpus/ is local only')
  const dir = join(ROOT, 'corpus', 'extra')
  const tmp = join(dir, `__unsourced-${process.pid}.md`)
  const hadDir = existsSync(dir)
  mkdirSync(dir, { recursive: true })
  writeFileSync(tmp, '## An Unsourced Topic\nA fact nobody will admit to having found anywhere.\n')
  try {
    expect(() => buildPrompt({ profile: readFileSync(PROFILE, 'utf8'), answers: {} }))
      .toThrow(/no Source: line/)
  } finally {
    rmSync(tmp, { force: true })
    if (!hadDir) rmSync(dir, { recursive: true, force: true })
  }
})

// The prompt builder, against the real corpus

const haveCorpus = existsSync(PROFILE) && existsSync(ANSWERS)

test.describe('the prompt built from the real corpus', () => {
  test.skip(!haveCorpus, 'corpus/ is local only; see corpus/README.md')

  const real = () => buildPrompt({
    profile: readFileSync(PROFILE, 'utf8'),
    answers: JSON.parse(readFileSync(ANSWERS, 'utf8')).answers,
  })

  test('holds no withheld term, anywhere the model can see', () => {
    const { system, chunks, withheld } = real()
    expect(withheld.length).toBeGreaterThan(0)
    const everything = [system, ...chunks.map((c) => c.text)].join('\n')
    for (const term of withheld) {
      expect(everything.toLowerCase()).not.toContain(term.toLowerCase())
    }
  })

  test('holds no answer Evan marked private', () => {
    const { system, chunks } = real()
    const everything = [system, ...chunks.map((c) => c.text)].join('\n').toLowerCase()
    const answers = JSON.parse(readFileSync(ANSWERS, 'utf8')).answers
    const priv = Object.values(answers).filter((a) => a.private)
    expect(priv.length).toBeGreaterThan(0)
    for (const a of priv) {
      // Five consecutive words of a private answer already leak it (corpus/README.md).
      const w = a.text.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean)
      for (let i = 0; i + 5 <= w.length; i++) {
        expect(everything).not.toContain(w.slice(i, i + 5).join(' '))
      }
    }
  })

  test('every chunk says where it came from, in both trust classes', () => {
    const { chunks } = real()
    for (const c of chunks) expect(c.source, `chunk ${c.id} has no source`).toBeTruthy()
    // Both classes present, or the distinction is untested.
    const kinds = new Set(chunks.map((c) => /own words/i.test(c.source)))
    expect(kinds).toEqual(new Set([true, false]))
  })

  test('the researched chunks are dated, so a stale fact is visible as stale', () => {
    const { chunks } = real()
    const researched = chunks.filter((c) => !/own words/i.test(c.source))
    expect(researched.length).toBeGreaterThan(0)
    for (const c of researched) {
      expect(c.source, `chunk ${c.id} cites no date`).toMatch(/\b20\d\d\b/)
    }
  })

  test('stays inside the resident token budget that sets the bill', () => {
    const { system } = real()
    const est = system.length / 3.8
    // docs/ai-evan/02-operations.md: 8k resident is ~$9-14/month at 100 conversations.
    expect(est).toBeLessThan(8000)
    // Over the minimum cacheable prefix (1,024 tokens on older models), or cache_control in worker/agent/models.js does nothing.
    expect(est).toBeGreaterThan(1024)
  })
})

test('a withheld term that leaks into the profile is redacted out of the prompt', () => {
  test.skip(!haveCorpus, 'corpus/ is local only')
  const answers = JSON.parse(readFileSync(ANSWERS, 'utf8')).answers
  const profile = readFileSync(PROFILE, 'utf8')

  // Plant a withheld term, since the clean profile never exercises redaction.
  const { withheld } = buildPrompt({ profile, answers })
  const term = withheld[0]
  const sabotaged = profile.replace(
    '## 3. How he sounds', `## 3. How he sounds\n\nHe worked with ${term} for a while.\n`)

  const out = buildPrompt({ profile: sabotaged, answers })
  expect(out.redactions.length).toBeGreaterThan(0)
  expect(out.system.toLowerCase()).not.toContain(term.toLowerCase())
  expect(out.system).toContain('[withheld]')
})

test('the false-positive guard stops a withheld term that is an ordinary word', () => {
  test.skip(!haveCorpus, 'corpus/ is local only')
  const answers = JSON.parse(readFileSync(ANSWERS, 'utf8')).answers
  // Plant a capitalised pair of ordinary words (a fund-name shape) that only the prose guard catches. Weaker rules once refused ordinary replies.
  const collide = {
    ...answers,
    ZZ: { private: true, text: 'Never bring up Ask Me in any conversation about him.' },
  }
  expect(() => buildPrompt({ profile: readFileSync(PROFILE, 'utf8'), answers: collide }))
    .toThrow(/match ordinary English/)
})

test('the verbatim guard fails on a profile that pastes a private answer', () => {
  test.skip(!haveCorpus, 'corpus/ is local only')
  const answers = JSON.parse(readFileSync(ANSWERS, 'utf8')).answers
  const priv = Object.entries(answers).find(([, a]) => a.private && (a.text ?? '').split(/\s+/).length >= 6)
  expect(priv, 'corpus has a private answer long enough to test with').toBeTruthy()

  // Source material pasted into a shipped section, the mistake corpus/README.md guards against.
  const sabotaged = readFileSync(PROFILE, 'utf8')
    .replace('## 3. How he sounds', `## 3. How he sounds\n\n${priv[1].text}\n`)
  expect(() => buildPrompt({ profile: sabotaged, answers }))
    .toThrow(/quotes 1 raw answer\(s\) verbatim[\s\S]*PRIVATE/)
})
