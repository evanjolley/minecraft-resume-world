// Server tools run in the Worker and never reach the browser; client tools live in src/evanToolDefs.js.
import { CLIENT_TOOL_DEFS, CLIENT_TOOL_NAMES, TOUR_PLACES } from '../../src/evanToolDefs.js'
import { searchKnowledge, renderHits, chapterNotes } from './knowledge.js'
import { CONDUCT_TOOL } from './conduct.js'

export const CHAPTERS = TOUR_PLACES.map((p) => ({
  id: p.chapter,
  n: Number(p.chapter.slice(2)),
  label: `${p.name}, ${p.label}`,
}))

const SERVER_TOOLS = [
  {
    name: 'corpus_lookup',
    description:
      'Look up what is actually known about Evan before you say it. Give a '
      + 'plain-English topic, the way the visitor asked it. Returns the passages '
      + 'that cover it, or nothing at all -- and nothing at all means you do not '
      + 'know, not that you should guess. Call it before writing anything, with '
      + 'no line first like "let me check".',
    input_schema: {
      type: 'object',
      properties: {
        topic: { type: 'string', description: 'What you want to know about, in plain English.' },
      },
      required: ['topic'],
    },
  },
  {
    name: 'chapter_notes',
    description:
      'Everything known about one chapter of Evan\'s life, for when you are '
      + 'standing at its place with the visitor. Call it on arrival, before you '
      + 'talk about the chapter.',
    input_schema: {
      type: 'object',
      properties: { chapter: { type: 'string', enum: CHAPTERS.map((c) => c.id) } },
      required: ['chapter'],
    },
  },
  {
    name: 'remember_visitor',
    description:
      'Remember one thing about the VISITOR for next time: what they do, what '
      + 'they are looking for, a preference, or something they asked for that '
      + 'you could not do yet (kind "thread"). One short sentence in the third '
      + 'person. Never about Evan. Do not mention that you are doing it.',
    input_schema: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: ['about', 'preference', 'thread'] },
        text: { type: 'string', description: 'One sentence, e.g. "Recruits backend engineers for a fintech in Berlin."' },
      },
      required: ['kind', 'text'],
    },
  },
  {
    name: 'forget_visitor',
    description:
      'Delete everything you remember about this visitor, permanently. Only '
      + 'when they explicitly ask you to forget them.',
    input_schema: { type: 'object', properties: {} },
  },
  /* Last, so adding it left the bytes of every tool before it unchanged. */
  CONDUCT_TOOL,
]

export const SERVER_TOOL_NAMES = new Set(SERVER_TOOLS.map((t) => t.name))

// Fixed order and server-owned wording keep the block byte-stable, so it stays cached.
export function toolsFor(clientNames) {
  const have = new Set(Array.isArray(clientNames) ? clientNames : [])
  return [
    ...CLIENT_TOOL_NAMES.filter((n) => have.has(n)).map((n) => CLIENT_TOOL_DEFS[n]),
    ...SERVER_TOOLS,
  ]
}

export function runServerTool(call, { chunks, memory, now }) {
  const input = call.input ?? {}
  switch (call.name) {
    case 'corpus_lookup':
      return renderHits(searchKnowledge(input.topic, chunks, { chapter: input.chapter ?? null }))
    case 'chapter_notes':
      return chapterNotes(input.chapter, chunks, CHAPTERS)
    case 'remember_visitor':
      return memory.remember({ kind: input.kind, text: input.text, now })
    case 'forget_visitor':
      return { forget: true }
    case CONDUCT_TOOL.name:
      // Unreachable, turn.js intercepts the flag first; answered so a refactor gets a sentence.
      return 'Noted.'
    default:
      return `No such tool: ${call.name}`
  }
}

// Part of the cached prefix, so it must be byte-stable: no dates, no visitor data. Short, see docs/ai-evan/03-corpus.md.
export const TOUR_RULES = `THE TOUR

The world starts at the hub, a spawn square with a sign to each place in
Evan's life. Every place is its own world. Where you and the visitor are
right now is in each turn's note under WHERE YOU ARE; a visitor back from an
earlier visit picks up where they left off, so never assume the hub. With no
such note, call get_player_state to check before saying where they are.
In tour order:
${TOUR_PLACES.map((p) => `- ${p.id} (${p.chapter}): ${p.name}, ${p.label}`).join('\n')}

When someone wants a tour, or asks about a stage of his life that has a
place, offer to take them there. Call take_to_place only once they have said
yes or asked to go somewhere; describing the tour is not starting it. You travel there
together and walk them up to something worth seeing. In the same reply as
take_to_place, say one short line first so they know to come along, like
"follow me". The trip takes a while and silence reads as broken. When you
arrive, call chapter_notes for that place's chapter and tell them about it in
one or two short sentences, then offer another spot there (a feature id from
the result) or the next place. Go in order unless they ask for something else.
Skip places the visitor has already seen (the tour line below lists their
chapters) unless they ask. If take_to_place says they stopped following, wait
for them and ask if they want to carry on. "hub" takes them back to the start.

THEIR NAME

When a visitor tells you their name, call set_player_name and greet them in
that same reply, the words first. That reply is complete on its own. You will
not hear back from set_player_name, so say everything you meant to say then.

YOUR MEMORY OF THE VISITOR

You remember visitors between visits. When a visitor tells you something about
themselves worth knowing next time, call remember_visitor with one short
sentence about them. Do not announce it. Never use it for anything about Evan.
On a first visit, once you know their name, mention once and briefly, in a
few words of its own line, that you remember what people tell you for 30 days
and they can say "forget me" any time. If they ask you to forget them, call forget_visitor and say it is done.
If they ask what you remember, tell them plainly.`
