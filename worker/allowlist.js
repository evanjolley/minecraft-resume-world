// The output gate: checks bytes, not persuasion, since roleplay is the product and prompt defences fail against adaptive
// attackers (docs/ai-evan/01-truthfulness section 6). Fails closed, no second model call. Does not catch paraphrase or tool
// arguments; Evan's family is protected by omission. Terms come from gitignored prompt.generated.js, never this public file.

/**
 * Compile the gate once, at Worker start.
 *
 * @param {object} data  from prompt.generated.js
 * @param {string[]} data.WITHHELD_TERMS  proper nouns, derived from corpus/
 * @param {string[]} data.COMP_PATTERNS   regex sources, generic English
 * @param {string} data.GATE_LINE         what he says instead
 */
export function createGate({ WITHHELD_TERMS = [], COMP_PATTERNS = [], GATE_LINE = '' }) {
  const loose = (term) => term
    .split('')
    .map((ch) => (/[A-Za-z0-9]/.test(ch) ? escapeRe(ch) : '\\W'))
    .join('[\\s.\\-_*]{0,2}')

  const termRes = WITHHELD_TERMS.map((t) => ({
    kind: 'withheld',
    re: new RegExp(`(?<![A-Za-z0-9])${loose(t)}(?![A-Za-z0-9])`, 'i'),
  }))
  const compRes = COMP_PATTERNS.map((p) => ({ kind: 'compensation', re: new RegExp(p, 'i') }))
  const all = [...termRes, ...compRes]

  return {
    /** @returns {null | { kind: string }} null means clean. */
    check(text) {
      const s = String(text ?? '')
      for (const { kind, re } of all) if (re.test(s)) return { kind }
      return null
    },

    /**
     * Blocks the whole turn and its tool calls: deleting one sentence shows the asker where the edge is.
     * @param {Array} content  Anthropic content blocks
     */
    screen(content) {
      const blocks = Array.isArray(content) ? content : []
      for (const b of blocks) {
        if (b.type !== 'text') continue
        const hit = this.check(b.text)
        if (hit) {
          return {
            blocked: hit.kind,
            content: [{ type: 'text', text: GATE_LINE }],
            stop_reason: 'end_turn',
          }
        }
      }
      return { blocked: null, content: blocks }
    },
  }
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
