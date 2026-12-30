import { test, expect } from '@playwright/test'
import { readFileSync, writeFileSync, existsSync, mkdirSync, rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

import { renderHits } from '../worker/agent/knowledge.js'
import { createGate } from '../worker/allowlist.js'
import { buildPrompt } from '../scripts/build-prompt.mjs'

/*
 * AI EVAN'S BRAIN: the gate, the lookup's provenance, and the corpus.
 *
 * NO BROWSER IN THIS FILE. The gate and the prompt builder are server code,
 * and none of it can be observed from a page. The money (caps, loops, spend)
 * is covered on the live route by 110, 130 and 140.
 *
 * AND NO CORPUS, ON A RUNNER. corpus/ is gitignored and will never be on CI,
 * so CI builds a stub prompt instead (`scripts/build-prompt.mjs --allow-stub`)
 * and the gate tests use invented terms.
 *
 * What the stub cannot do is stand in for the real corpus in the last section
 * of this file, which asserts things ABOUT the corpus -- that no withheld
 * term survives into the prompt, that no private answer is quoted. Asserting
 * those against invented data would be a test that passes by construction and
 * says nothing, so those skip, loudly, with `haveCorpus`.
 */

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const PROFILE = join(ROOT, 'corpus', 'profile.md')
const ANSWERS = join(ROOT, 'corpus', 'answers.json')

/* ------------------------------------------------------------------ *
 * The gate
 * ------------------------------------------------------------------ */

/*
 * Fake withheld terms, so this spec contains none of Evan's.
 *
 * The gate is compiled from data, so testing it with invented data tests the
 * mechanism exactly and keeps the file committable. The real terms are proved
 * ABSENT from the prompt further down, which is the assertion that actually
 * needs the real ones.
 */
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
  // "Blorp" inside "Blorpington" is a different word, and a gate that eats
  // real answers is a gate Evan turns off.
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
  // The tool call went with it. A turn that had to be blocked is a turn whose
  // judgment is not trusted, so its side effects are not trusted either.
  expect(out.content.some((b) => b.type === 'tool_use')).toBe(false)
})

/* ------------------------------------------------------------------ *
 * Provenance
 * ------------------------------------------------------------------ *
 *
 * corpus/profile.md is Evan's own account of himself. corpus/extra/ is
 * researched public fact -- a school district's enrollment number off its
 * website -- and the two are different trust classes. profile.md section 4
 * turns on never handing a recruiter something confident and wrong, and
 * "the district site says 2,534" served as "Evan says" is exactly that.
 *
 * So `source` is a field on every chunk, the builder refuses to emit a
 * corpus/extra/ chunk without one, and the Worker renders it on every hit.
 * These three tests cover those three claims.
 */

test('a lookup with no match returns an instruction to abstain, not silence', () => {
  expect(renderHits([])).toMatch(/You do not know it/)
})

test('a lookup result carries its source, so the model can tell who said it', () => {
  const out = renderHits([{
    id: 'a', label: 'Schools', source: 'A district website, fetched yesterday.',
    text: 'Some researched fact about a building.',
  }])
  expect(out).toContain('source: A district website, fetched yesterday.')
  /* Above the text, not appended to it: a citation trailing a paragraph
   * reads as the last sentence of the paragraph. */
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

/* ------------------------------------------------------------------ *
 * The prompt builder, against the real corpus
 * ------------------------------------------------------------------ */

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
      /* Five consecutive words of a private answer is already too much --
       * corpus/README.md's point is that one of them is an instruction to
       * withhold something, so reciting it leaks the thing. */
      const w = a.text.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean)
      for (let i = 0; i + 5 <= w.length; i++) {
        expect(everything).not.toContain(w.slice(i, i + 5).join(' '))
      }
    }
  })

  test('every chunk says where it came from, in both trust classes', () => {
    const { chunks } = real()
    for (const c of chunks) expect(c.source, `chunk ${c.id} has no source`).toBeTruthy()
    /* Both classes present, or the distinction is not being tested at all --
     * a corpus that is entirely one kind would pass a weaker assertion. */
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
    // docs/ai-evan/02-operations.md: 8k resident is ~$9-14/month at 100
    // conversations and 25k is ~$25-30 for the same traffic.
    expect(est).toBeLessThan(8000)
    // And over the minimum cacheable prefix (512 tokens on Haiku 5.5, 1,024
    // on older models), or the cache_control in worker/agent/models.js silently
    // does nothing.
    expect(est).toBeGreaterThan(1024)
  })
})

test('a withheld term that leaks into the profile is redacted out of the prompt', () => {
  test.skip(!haveCorpus, 'corpus/ is local only')
  const answers = JSON.parse(readFileSync(ANSWERS, 'utf8')).answers
  const profile = readFileSync(PROFILE, 'utf8')

  /* The profile happens to be clean today, so there is nothing for the
   * redaction pass to do and the "holds no withheld term" test above passes
   * without exercising it. Plant one and check it comes out -- otherwise the
   * pass is untested code that only runs on the day it matters. */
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
  /* Three real bugs shipped through weaker versions of the extraction rule:
   * "Again" from the start of a sentence, then ALL / SITE / DURING from the
   * shouted imperatives in his raw answers, then "Again" again mid-sentence.
   * Each one makes the output gate refuse ordinary replies, which reads as a
   * broken NPC rather than as a bad regex.
   *
   * The shape rule in candidateTerms now catches those three, so this plants
   * one it cannot catch -- a capitalised PAIR of ordinary words, which is
   * exactly the shape a real fund name has. Only the prose guard stops it. */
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

  /* A profile that did the wrong thing: source material pasted straight into
   * a section that ships. This is the mistake corpus/README.md is written to
   * prevent, so it is the one the guard has to catch. */
  const sabotaged = readFileSync(PROFILE, 'utf8')
    .replace('## 3. How he sounds', `## 3. How he sounds\n\n${priv[1].text}\n`)
  expect(() => buildPrompt({ profile: sabotaged, answers }))
    .toThrow(/quotes 1 raw answer\(s\) verbatim[\s\S]*PRIVATE/)
})
