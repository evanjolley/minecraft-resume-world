// USD per million tokens, Anthropic rates as of 2026-11. Cache writes 1.25x input (5 min TTL), 2x (1 h).
// An unknown model is priced at the most expensive row so a new AGENT_MODEL makes the ledger stricter.
const PRICES = {
  'claude-haiku-5-5': { in: 0.10, out: 0.50, cacheRead: 0.01 },
  'claude-sonnet-5-5': { in: 2.00, out: 10.00, cacheRead: 0.10 },
  'claude-opus-5-5': { in: 4.00, out: 20.00, cacheRead: 0.20 },
  'claude-fable-5-2': { in: 8.00, out: 40.00, cacheRead: 0.20 },
  // Workers AI per-token equivalents from developers.cloudflare.com/workers-ai/platform/pricing/ (2026-12-28).
  // Free neurons ignored so the ledger errs high.
  'cf:@cf/meta/llama-3.1-8b-instruct-fp8-fast': { in: 0.045, out: 0.384, cacheRead: 0.045 },
  'cf:@cf/meta/llama-3.2-3b-instruct': { in: 0.051, out: 0.335, cacheRead: 0.051 },
  'cf:@cf/meta/llama-3.2-1b-instruct': { in: 0.027, out: 0.201, cacheRead: 0.027 },
  'cf:@cf/meta/llama-3.1-8b-instruct-fp8': { in: 0.152, out: 0.287, cacheRead: 0.152 },
  'cf:@cf/meta/llama-3.1-8b-instruct': { in: 0.282, out: 0.827, cacheRead: 0.282 },
}
const WORST = { in: 10.00, out: 50.00, cacheRead: 1.00 }

const priceOf = (model) => PRICES[model] ?? WORST

const M = 1e6

export function costOf(model, usage) {
  if (!usage) return 0
  const p = priceOf(model)
  const n = (x) => (Number.isFinite(x) && x > 0 ? x : 0)
  let write
  const cc = usage.cache_creation
  if (cc && (cc.ephemeral_5m_input_tokens != null || cc.ephemeral_1h_input_tokens != null)) {
    write = n(cc.ephemeral_5m_input_tokens) * p.in * 1.25 + n(cc.ephemeral_1h_input_tokens) * p.in * 2
  } else {
    write = n(usage.cache_creation_input_tokens) * p.in * 2
  }
  return (n(usage.input_tokens) * p.in
    + write
    + n(usage.cache_read_input_tokens) * p.cacheRead
    + n(usage.output_tokens) * p.out) / M
}

/** Reserve estimate: every input token as a 1h cache write, full output ceiling, chars/3 tokens. Errs high. */
export function estimateUsd(model, { chars, maxTokens }) {
  const p = priceOf(model)
  const inTok = Math.ceil(chars / 3) + 600
  return (inTok * p.in * 2 + maxTokens * p.out) / M
}
