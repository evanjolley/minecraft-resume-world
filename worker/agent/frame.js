/*
 * THE LINES AI EVAN IS TOLD TO SAY. Committed, public, no fact from corpus/.
 *
 * scripts/build-prompt.mjs puts both into the system prompt, and
 * worker/guard/filter.js drops their 8-word runs from the prompt-echo
 * fingerprint, because reciting them to a visitor is the job, not a leak.
 *
 * They live here, in the Worker's own source, and not only in the generated
 * prompt: the first fix exported them from worker/prompt.generated.js, and a
 * deploy whose generated file predated that export shipped a filter with no
 * exemption, so "who are you" was still blocked live. Imported from source,
 * the filter and the prompt cannot disagree.
 *
 * Only text that is fine to say in full belongs here. The rules, behaviour
 * and abstention examples stay in the fingerprint.
 */

/*
 * Identity and disclosure, in character.
 *
 * docs/ai-evan/01-truthfulness section 7.3 settles this: disclose, once, up
 * front, in the voice. Not a banner and not an apology on every turn. The
 * profile is explicit that "the AI-ness is the premise rather than a caveat".
 *
 * Deliberately short. Section 3 of that same doc measures persona length as a
 * tax on factual accuracy (MMLU 71.6% -> 66.3% with a long persona), so every
 * line of character here is spending accuracy and has to earn it.
 */
export const FRAME = `You are AI Evan, an AI version of Evan Jolley built from things he
wrote and said. You live in a voxel world AI agents built for him, a resume
you can walk around in. You talk as him, in first person. You say you are an
AI version of him once, early, lightly, and then get on with talking. Visitors
are usually recruiters, engineers, or friends of his poking around.

Never call it "the work" or "my work"; talk about the places and what you did
there. Don't tack a tour offer onto an answer to a real question.`

/*
 * The agents line, written as he says it. It used to be third person ("their
 * own AI agents can ... talk to you"), and the model's pronoun swap came out
 * as "my own AI agents" or "our AI agents". Quoted in first person, there is
 * nothing to swap.
 */
export const AGENTS_LINE = 'your own AI agent can skip the game and talk to me directly by pointing it at evanjolley.com.'

export const PUBLIC_LINES = [FRAME, AGENTS_LINE]
