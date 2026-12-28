/*
 * THE PRICE TABLE, in US dollars per million tokens.
 *
 * Anthropic first-party rates as of 2026-11. Cache writes are priced off the
 * input rate: 1.25x for the 5 minute TTL, 2x for the 1 hour TTL. Cache reads
 * are listed per model because they are not a fixed fraction everywhere.
 *
 * AN UNKNOWN MODEL IS PRICED AT THE MOST EXPENSIVE ROW. AGENT_MODEL is a var,
 * and a model this table has never heard of must make the ledger stricter,
 * not free.
 */
export const PRICES = {
  'claude-haiku-5-5': { in: 0.10, out: 0.50, cacheRead: 0.01 },
  'claude-sonnet-5-5': { in: 2.00, out: 10.00, cacheRead: 0.10 },
  'claude-opus-5-5': { in: 4.00, out: 20.00, cacheRead: 0.20 },
  'claude-fable-5-2': { in: 8.00, out: 40.00, cacheRead: 0.20 },
}
const WORST = { in: 10.00, out: 50.00, cacheRead: 1.00 }

export const priceOf = (model) => PRICES[model] ?? WORST

const M = 1e6

/** Actual cost of one /v1/messages reply, from its `usage` block. */
export function costOf(model, usage) {
  if (!usage) return 0
  const p = priceOf(model)
  const n = (x) => (Number.isFinite(x) && x > 0 ? x : 0)
  let write
  const cc = usage.cache_creation
  if (cc && (cc.ephemeral_5m_input_tokens != null || cc.ephemeral_1h_input_tokens != null)) {
    write = n(cc.ephemeral_5m_input_tokens) * p.in * 1.25 + n(cc.ephemeral_1h_input_tokens) * p.in * 2
  } else {
    /* No breakdown: assume the dearer 1h TTL. */
    write = n(usage.cache_creation_input_tokens) * p.in * 2
  }
  return (n(usage.input_tokens) * p.in
    + write
    + n(usage.cache_read_input_tokens) * p.cacheRead
    + n(usage.output_tokens) * p.out) / M
}

/**
 * What to RESERVE before a call: every input token billed as a 1h cache write
 * (the most an input token can cost) and the full output ceiling. Chars / 3
 * overcounts tokens for English, which is the direction we want.
 */
export function estimateUsd(model, { chars, maxTokens }) {
  const p = priceOf(model)
  const inTok = Math.ceil(chars / 3) + 600
  return (inTok * p.in * 2 + maxTokens * p.out) / M
}
