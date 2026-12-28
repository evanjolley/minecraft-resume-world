#!/usr/bin/env node
/*
 * Regenerate worker/agent/declaudeRules.js from Evan's declauding skill.
 * Reads the RULES table out of declaude_lint.py (installed at
 * ~/.claude/skills/declauding) and keeps only the chat-relevant categories.
 *
 *   node scripts/eval/port-declaude.mjs [path/to/declaude_lint.py]
 */
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { homedir } from 'node:os'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const LINTER = process.argv[2] || join(homedir(), '.claude', 'skills', 'declauding', 'scripts', 'declaude_lint.py')
/* Every line-level category. The eval runs the real linter and wants zero
 * findings outside the two chat-exempt structural rules, so the runtime check
 * has to see everything the linter's RULES table sees. 'all' = no filter. */
const KEEP = ['all']
const py = `
import json, sys, importlib.util
spec = importlib.util.spec_from_file_location("dl", sys.argv[1]); dl = importlib.util.module_from_spec(spec); spec.loader.exec_module(dl)
keep = set(sys.argv[2].split(','))
print(json.dumps([[c, p, n] for c, p, n in dl.RULES if ('all' in keep or c in keep) and '(?P' not in p], ensure_ascii=False))`
const rules = JSON.parse(execFileSync('python3', ['-I', '-c', py, LINTER, KEEP.join(',')], { encoding: 'utf8' }))
const ok = rules.filter(([, p]) => { try { new RegExp(p, 'imu'); return true } catch { return false } })
const head = `/*
 * GENERATED: the chat-relevant lexical subset of declaude_lint.py, from Evan's
 * declauding skill (evanjolley/claude-skills, skills/declauding/scripts/
 * declaude_lint.py). Credit for every pattern below is that skill's. Only the
 * categories that can fire on a one-to-three sentence chat reply are ported;
 * the structural and document-level checks stay in the skill. Regenerate with
 * scripts/eval/port-declaude.mjs rather than editing by hand.
 */
`
writeFileSync(join(ROOT, 'worker', 'agent', 'declaudeRules.js'), `${head}export const DECLAUDE_RULES = ${JSON.stringify(ok, null, 1)}\n`)
console.log(`ported ${ok.length} of ${rules.length} rules`)
