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
