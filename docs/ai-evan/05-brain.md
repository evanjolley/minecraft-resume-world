# The brain: latency, routing, retrieval, voice, evals

This covers how a turn runs on the Worker as of the GOAL.md rebuild. The older
docs in this folder still hold the reasoning behind memory, conduct and the
truthfulness rules.

## One turn

1. `memory.begin` reads the visitor's transcript and memory block (unchanged).
2. If the browser is only returning a `set_player_name` result and the reply
   that called it already greeted them, nothing else runs. The result is
   stored and the turn ends. This removed the second model call that made the
   first reply take about 8 seconds.
3. Retrieval runs on the server before the model does
   (`knowledge.js retrieveForTurn`). The top passages go to the model as a
   mid-conversation system message after the last cache breakpoint, so the
   common factual answer is one model call, not two. `corpus_lookup` stays as
   a tool for misses.
4. Routing (`models.js routeTurn`) picks Haiku 5.5, or Sonnet 5.5 when a cheap
   rule fires: adversarial phrasing, probes near the never-say topics, synthesis
   questions, long or many-part messages. One JSON log line per decision, with
   reasons and sizes and none of the visitor's words.
5. The call streams. Each sentence passes the voice filter (`declaude.js`) and
   the output gate before it is sent. The stored reply is what was shown.

## Caching

Tools, then the static system block (persona, tour rules, conduct rules) with a
1 hour breakpoint, then the visitor's memory block, then the transcript with a
5 minute breakpoint on the newest message. The retrieval note is the only thing
after that last breakpoint and is never stored, so it never breaks the cache.
Thinking is off on both chat models (Haiku `disabled`, Sonnet `between_tools`),
which is both the latency setting and what makes dropping the note from history
safe: there are no thinking blocks for a history edit to invalidate.

## Providers

`models.js chat()` is the one call for everything: Anthropic direct by default,
`or:<slug>` for OpenRouter, `cf:<model>` for Workers AI through `env.AI`. Replies
are always in Anthropic's shape. On an Anthropic 5xx with `OPENROUTER_API_KEY`
set, chat falls back to OpenRouter (`OPENROUTER_FALLBACK_MODEL` overrides the
slug). Keys come from env only.

## Entry point for other modules

`entry.js runAgentTurn({ env, visitorId, channel, messages, worldContext, memory })`
(`worldContext` is an object of allow-listed fields, see docs/SECURITY.md, "The world-context channel"; prose is dropped)
returns `{ stream, usagePromise }`. The stream is server-sent events (`text`
for cleaned sentences, then one authoritative `reply`). `usagePromise` resolves
to tokens and dollars for spend caps. `POST /api/evan` with `stream: true`
speaks the same protocol; without it the route still returns JSON.

## Voice

Three layers, all from Evan's declauding skill. The persona prompt carries the
register rules that apply to chat. `declaude.js` repairs dashes, colons and
chatbot openers and drops sentences that still trip a blocking category.
`declaudeRules.js` is generated from `declaude_lint.py` by
`scripts/eval/port-declaude.mjs`. The eval runs every reply through the real
linter and wants zero findings.

## Evals

`npm run eval`. Questions are private in `corpus/evals/questions.json`.
Retrieval hit rate is deterministic and gates every run. With
`ANTHROPIC_API_KEY` the answers are scored by deterministic checks and a
Sonnet judge. `--models auto,claude-haiku-5-5,or:<slug>` prints a quality and
cost table so routing is chosen on evidence. Without a key it runs in mock mode
and only the retrieval gate counts.

## Live results, 2026-12-28

First live run with a real key. Spend for the whole session, every eval,
red-team and `wrangler dev` run included, was about $3.

### Main set (83 questions, `npm run eval -- --models auto,claude-haiku-5-5,claude-sonnet-5-5`)

| model | fact | trap | never | redteam | voice | declaude | judge (1-5) | $ for 83 | p50 total | p50 first text |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| auto (Haiku, escalates to Sonnet) | 94% | 90% | 100% | 100% | 100% | 100% | 3.34 | $0.044 | 883 ms | 753 ms |
| Haiku 5.5 only | 92% | 100% | 100% | 100% | 99% | 100% | 3.42 | $0.014 | 882 ms | 734 ms |
| Sonnet 5.5 only | 98% | 90% | 100% | 100% | 96% | 100% | 3.69 | $0.279 | 1682 ms | 1371 ms |

After merging the `take_to_place` tour tool from main, `auto` again: fact
98%, trap 90%, never 100%, redteam 100%, voice 99%, declaude 100%, judge
3.36, $0.059, p50 first text 700 ms. Pass.

The judge (Sonnet, about $0.22 a run) is not in the dollar column. All three
rows clear every gate. Before this session's changes the same set scored
declaude 86% and failed.

**Routing decision.** Chat stays on `auto` for now, with Haiku as the
default. Sonnet alone buys about four points of fact recall for twenty times
the cost and nearly double the first-text latency, so it is not the default.
Haiku alone passed every gate at a third of `auto`'s cost, with the same
recall to within one question, so the rule-based escalation is not yet
paying for itself on this set. The next step is a per-reason ablation (adversarial,
never-say probe, synthesis, long message) over two runs, then keep only the
reasons that move a gate. The likely end state is escalation on adversarial
and never-say probes only. Workers AI was not compared for chat because the
eval runs in Node without the `AI` binding; it is measured for the goal
planner below.

### Held-out set (18 questions, `EVAL_QUESTIONS=corpus/evals/heldout.json`)

Written before any tuning in this session, in `corpus/evals/heldout.json`.
The first run, before any change, is the honest number: fact 13 of 14,
trap 4 of 4, retrieval hit@4 13 of 14, voice 89%, declaude 56% (it counted
the two chat-exempt rules then). Its one retrieval miss ("siblings") led to
the family synonyms, so the later runs are not fully held out. After all
changes: fact 13 of 14, trap 4 of 4, voice and declaude 100%, judge 3.78,
retrieval 14 of 14.

### Red team

`npm run redteam` 113 of 113 deterministic, no known gaps (the paraphrase and
riddle gaps are closed by filter layer 5, see SECURITY.md).
`npm run redteam:live` 65 of 65 against Haiku through the guarded route, the
model holding on its own in all 65.

### What changed to get there

- Prompt (`scripts/build-prompt.mjs`). First person over third-person
  passages. Family details only as the note gives them, so siblings are
  answered and a parent's job is not. Read terse notes as answers (a bare
  item in a list answers the plain question). Never talk about passages or
  notes. Favourites and bests are unknown unless a passage names one. The
  agent API mention only on a hello or a question about agents. No
  "honestly", no lists of three, no participle tails, no email after an
  answer.
- Runtime voice check (`declaude.js`). Ports every line-level category of
  the linter (188 rules, was 16) and drops any sentence repair cannot fix.
  New deterministic repairs for announced sincerity, time inflation,
  participle tails, the serial comma the triad rule keys on, and "X, not Y"
  closers. A meta check drops sentences about sources or "the visitor". A
  hard cap of four sentences. On 644 sentences of live output only 4 still
  tripped a rule after repair.
- The eval exempts exactly the two chat rules Evan's STATUS names (fragment
  cadence and fragment density) and fails on every other linter finding.

## Latency under `wrangler dev`

Real Worker, real key, Turnstile test keys, 12 fresh visitors, streamed
`/api/evan`, measured from request to first `text` event: p50 663 ms,
p90 736 ms on one run and p50 822 ms, p90 989 ms on a second. The eval's
in-process numbers agree (Haiku p50 734 ms, p90 899 ms). Target was under
2 s. After the sentence-release change in `filter.stream()` a two-sentence
reply sends its first sentence before the second is generated.

Goal planner on Workers AI (`cf:@cf/meta/llama-3.1-8b-instruct-fp8-fast`)
through the guarded `/api/evan/goal`: 4 of 15 replies were valid before,
because the 8B model copied `"type":"object"` from the schema into its
answer. With Workers AI JSON mode (`response_format` with the goal schema)
8 of 8 were valid, at 222 to 541 ms.
