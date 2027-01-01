#!/usr/bin/env node
// CI only. Proves a sharded suite run was whole: every shard reported, and the merged report holds exactly the tests
// `playwright test --list` says exist, none unexpected and none flaky. A shard that died before writing its blob, or
// a sharding bug that dropped a file, fails here instead of reading as a smaller green run.
//   node scripts/ci-suite-check.mjs <blob dir> <expected shard count> <merged.json> <list.json>
import { readFileSync, readdirSync, appendFileSync } from 'node:fs'

const [blobDir, shardArg, mergedPath, listPath] = process.argv.slice(2)
const expectedShards = Number(shardArg)

/** @typedef {{ tests?: unknown[] }} Spec */
/** @typedef {{ specs?: Spec[], suites?: Suite[] }} Suite */

/** @param {Suite[]} suites @returns {number} */
const countTests = (suites) => suites.reduce((n, s) => n
  + (s.specs ?? []).reduce((m, sp) => m + (sp.tests ?? []).length, 0)
  + countTests(s.suites ?? []), 0)

const blobs = readdirSync(blobDir).filter((f) => f.endsWith('.zip'))
const merged = JSON.parse(readFileSync(mergedPath, 'utf8'))
const listed = countTests(JSON.parse(readFileSync(listPath, 'utf8')).suites ?? [])
const { expected = 0, skipped = 0, unexpected = 0, flaky = 0 } = merged.stats ?? {}
const ran = expected + skipped + unexpected + flaky

const problems = []
if (blobs.length !== expectedShards) problems.push(`${blobs.length} shard reports, expected ${expectedShards}`)
if (ran !== listed) problems.push(`merged report has ${ran} tests, --list has ${listed}`)
if (unexpected > 0) problems.push(`${unexpected} failed`)
if (flaky > 0) problems.push(`${flaky} flaky (retries are 0, so this should be impossible)`)

const summary = [
  '### Full suite',
  '',
  '| shards | listed | passed | skipped | failed | flaky |',
  '| --- | --- | --- | --- | --- | --- |',
  `| ${blobs.length} of ${expectedShards} | ${listed} | ${expected} | ${skipped} | ${unexpected} | ${flaky} |`,
  '',
  problems.length > 0 ? `**Not whole or not green:** ${problems.join('; ')}` : 'Every shard reported and every listed test ran.',
  '',
].join('\n')
console.log(summary)
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary)
process.exit(problems.length > 0 ? 1 : 0)
