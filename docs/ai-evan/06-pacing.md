# Pacing: how fast AI Evan types

Evan's complaint was that a long reply showed up 0.6 seconds after the visitor
hit Enter. No person types a paragraph that fast. Pacing fixes that on the
client only. The Worker still streams as fast as it can, and the public HTTP
API (`/api/v1/ask`) is never paced, because agents calling it want the answer,
not a performance.

The code is `PACE`, `readMs`, `typeMs`, `humanSendAt` and the speech queue in
`src/npc.js`.

## The model

1. **He reads your line.** 400 ms to notice it plus 25 ms per character
   (a 40 characters a second skim), capped at 1.5 s.
2. **He types his line** at 7 characters a second, which is about 84 words a
   minute at 5 characters a word, a fast typist. Lines of 12 characters or
   fewer ("yeah", "lol", "sure thing") go at 10 a second, since short words
   come out in one burst. Each line gets plus or minus 15% jitter so no two
   lines take the same time.
3. **The line appears whole.** Vanilla Minecraft chat shows a message when it
   is sent, never letter by letter, so the old growing line is gone.
4. **Long replies go out as several lines.** Sentences are grouped into lines
   of up to about 100 characters (256 is chat's hard limit), and each later
   line is typed after the one before was sent, with a 300 ms gap for Enter
   and T.
5. **Model latency counts.** A line shows at the later of two times: when its
   text arrived from the stream, and when a person could have sent it. A slow
   model is never slowed down further.

## The caps

Waiting is the cost of looking human, so it has limits.

- One line never takes more than 5 s to type, however long it is. In practice
  any line over about 40 characters takes the full 5 s.
- A whole reply is done about 12 s after your Enter. Lines still left after
  that come at the gap plus 350 ms each.
- Every line takes at least 350 ms.

## The cue

While he is composing a line his head tips down about 17 degrees, as if to a
keyboard, and comes back up when the line is sent. There is no "..." on his
nametag and no typing bubble, since vanilla has neither.

## Tools stay in order

The agent loop reaches a tool call (a walk, a tour stop) while the line before
it may still be "typed". Each tool now waits until every line queued before
it is on screen, so "follow me" shows before he walks off. A 15 s stop gap
means a stuck queue can never freeze him. The queue itself never reorders
lines, as before.

## Timelines

Before is the old client: a streamed line grew in place at 35 ms a character
from the first token. After is the mean, with no jitter. TTFT is the model's
time to first token, about 0.6 s on Haiku.

| Reply | Before | After |
|---|---|---|
| Short. Visitor sends "do you like minecraft?" (22 chars), he replies "yeah lol" (8) | words at about 0.6 s, done by about 0.9 s | whole line at 0.95 + 0.8 = 1.75 s |
| Medium. "what did you study?" (19), reply of 30 chars | first words about 0.6 s, done by about 1.7 s | whole line at 0.88 + 4.3 = 5.2 s |
| Long. A 31 char question, reply of 95, 90 and 60 chars | three lines growing from about 0.6 s, done within about 4.5 s | line 1 at 6.2 s, line 2 at 11.5 s, line 3 at 12.1 s (total cap) |

If the model is slow, for example the 60 char line only arrives at 14 s, it
shows at 14 s, not later.

## Turning it off

`?typing=off` boots with pacing off, and `test/helpers/world.js` boots every
spec that way so specs about what he says do not wait on how fast he types.
`game.aiEvan._setPacing(true)` turns it back on, and `_markHeard(text)` marks a
visitor line as heard without calling the brain. `test/133-ai-evan-stream`
uses both to check that a long line is not shown before its human time and
that a slow stream is not held past its arrival.
