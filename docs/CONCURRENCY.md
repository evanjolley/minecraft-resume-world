# Concurrency and crash-retry

Every path that changes state, what should happen when it fires twice at once
or dies halfway, and what test/140-concurrency.spec.js checks. The spec drives
the Worker in-process over the real Durable Object classes, in fake namespaces
(test/helpers/do-harness.js) that behave like Cloudflare's input gate:

- one object runs one event at a time, and awaiting its own storage keeps the
  gate shut
- awaiting anything else (a fetch, another object, a model call) opens the gate,
  so the next queued event runs in between
- separate objects run concurrently
- `faults.arm(pred)` throws on the next matching storage write. The object is
  reset, storage stays, and only writes inside a transaction roll back
- `latency(id, url)` holds one hop on the wire, so a chosen interleaving happens
  on every run

There are no webhooks or queues. The one cron trigger is the daily prune of
the messages database (a DELETE by age, safe to run twice). The only outside
callback is Turnstile siteverify, which Cloudflare makes single-use per token.

## Inventory

| Path | Writes | Double fire | Crash and retry |
|---|---|---|---|
| POST /api/session | nothing for guests (stateless token) | two guests, no storage | nothing to recover |
| POST /api/session/logout | Visitor.bumpSessionGen | both revoke, token dead | idempotent |
| POST /api/guard/ticket | GuardCounter ticketMint | one ticket, one 403 (Turnstile single-use), both counted | stateless ticket |
| POST /api/evan (JSON and SSE) | counters, ledger reserve/settle, VisitorMemory begin/commit, AbuseLog | one answer, one 429 from the turn lease, one model call, one charge | model dies mid-stream: settled at estimate, lease released, retry answers. Worker dies after begin: lease expires after 90 s, then retry answers. commit throws: rolled back, retry commits once |
| POST /api/evan, browser aborts mid-turn (visitor walked away) | same as above | the turn runs to the end under waitUntil; a message meanwhile gets the lease refusal marked `busy`, which the browser retries with backoff | settled at actual, memory committed whole once, lease released (test/140 "aborts a streamed turn") |
| POST /api/v1/ask | same as /api/evan, keyed by conversation | same conversation: one answer, one 429 | same as /api/evan |
| Message log write (D1, waitUntil after every /api/evan and /api/v1/ask turn) | one messages row | upsert keyed by the turn's idempotency key (visitor, visit, transcript position): two writes, one row, last outcome wins; a double-fired turn is one answer and one 429, so one row (test/165) | errors swallowed and counted, never fail the turn; an uncommitted turn gets a one-off id |
| POST /api/bug | GuardCounter bugVisitor, bugIpRange; one bug_reports row | two reports, two rows (each is a real report), both counted | single INSERT; a failure is a 503 and the visitor can send it again |
| Cron prune (daily) | DELETE by age in messages and bug_reports | idempotent | the next day's run finishes it |
| POST /api/evan/goal | counters, goal and global ledgers | two planner calls (each is a real request), both ledgers settled and equal | global ledger unreachable after the goal reserve: goal hold given back |
| POST /api/admin/kill | SpendLedger.killed | idempotent | single put |
| POST /api/auth/passkey/register/verify | Visitor.register (challenge, passkey, nickname) | one account, one passkey, one 400 | one transaction: a crash leaves the challenge unspent and the same ceremony retries |
| POST /api/auth/passkey/login/verify | Visitor.login (challenge, sign count) | one session, one 401 "already used" | one transaction |
| POST /api/auth/passkey/*/options | nothing (signed challenge token) | n/a | n/a |
| PUT /api/profile | Visitor.setNickname | idempotent | single row |
| PUT /api/world | Visitor.putSave (rev CAS) | one revision; the duplicate is answered ok with the same rev | one transaction: no world rows without a revision |
| POST /api/account/forget | VisitorMemory.forget, then Visitor.forget (revokes) | both succeed or the second is 401; all gone | memory first, so a crash in either step leaves the session valid for the retry |
| POST /api/account/memory/adopt | guest export, account import, guest forget | visits, visit count and facts land once | import is idempotent per source, so a retry after a failed guest delete imports nothing twice |
| GuardCounter.hit | one put per hit | 50 at once count 50 | single put |
| SpendLedger.reserve/settle/status/kill | one put per call | reserve with one key holds once; settle twice books once | expired reservations count as spent at estimate; a late settle replaces the estimate with the actual |
| AbuseLog.append (waitUntil) | seq, event, day count | 20 at once, 20 distinct seq, counted 20 | one transaction |
| VisitorMemory begin/commit/release/remember/forget/import | SQLite | lease refuses the second turn; one fact per text | every method in transactionSync |
| VisitorMemory alarm (summariser, expiry) | summarise, then apply | a Forget me during the summariser's await stays forgotten; two runs summarise once | apply in transactionSync and re-checks the visit; a crash leaves it pending for the next alarm |
| Client saveLocal (IndexedDB) | one record | single-flight (already) | whole-record put |
| Client sync (PUT /api/world) | server save | single-flight; keepalive on pagehide goes anyway and the server answers the replay ok | merge on 409, retry |

## What the spec caught

The spec run against the Worker as it was before the fix fails 13 of 38 tests.

| Path | Failure | Fix |
|---|---|---|
| SpendLedger settle | A settle retried after a lost response took the "unknown id" branch and booked the call twice | Settled and expired ids remembered for a day; a repeat settle is a no-op |
| SpendLedger late settle | A settle after its reservation expired added the actual cost on top of the estimate the expiry already counted | Late settle swaps the estimate for the actual |
| SpendLedger reserve | A retried reserve held the budget twice and the extra hold expired into spend | Optional idempotency key; the meter sends one per model call and retries once |
| Goal ledger | Global ledger unreachable after the goal reserve left the goal hold to expire into spend | Released at 0 before rethrowing |
| AbuseLog append | A crash between puts left seq bumped with no event, so seq had a gap and the count disagreed | One storage.transaction |
| VisitorMemory commit | A throw halfway left a visit row and the user message with no reply | Every method runs in transactionSync |
| Passkey register | A crash after consumeChallenge burned the challenge with no passkey stored, so the device kept a passkey the server never knew | One atomic Visitor.register |
| Forget me | A crash in the memory wipe after the account wipe left the memory, and the retry got 401 because the token was already revoked | Memory first, account (which revokes) last |
| Adopt, double click | Both requests exported the guest before either deleted it, which doubled visits and the visit count | importAll is idempotent per source (marker keyed by guest id and newest activity) |
| Adopt, crash | A retry after a failed guest delete imported everything again | Same marker |
| World PUT, crash | A throw after the world rows left rows with no revision | transactionSync |
| World PUT, double fire | The second identical PUT got a 409, and the client then merged and wrote a needless second revision | Fingerprint of the last save; a replay answers ok with the same rev |
| Summariser and Forget me | A forget that landed during the summariser's await was undone when the facts were written back | Re-checks the visit is still pending, inside the apply transaction |
| Summariser crash | A throw mid-apply left the visit half consolidated | Apply in transactionSync; the next alarm does it once |

The existing test/60 caught one of my own first attempts: answering a replayed
registration with 200 would mint an account session from a guest token plus a
captured body. A replay is still refused.

## Order before the first token

A world turn reserves its first model call's spend at the same time as it
reads visitor memory (worker/agent/turn.js, `prepare` in worker/guard/meter.js),
and the goal planner's sub-ledger and the global ledger reserve at once. Any
way out without a model call (lease refused, fire-and-forget, a throw) gives
the early hold back at 0; a call whose real estimate is larger swaps the hold
for one that is not smaller than the estimate. In process with every Durable
Object hop held 20 ms (`node test/helpers/pretoken-bench.mjs 20`), the time
from request to model call went from 68 ms (3.4 hops) to 46 ms (2.3 hops).

## Accepted by design

- The same chat message sent again after the first answer is a new turn and
  costs a new call. There is no per-message idempotency key. Turns that overlap
  are refused by the lease.
- A turn whose Worker dies after begin() waits for the 90 s lease. A turn id
  that let the same turn take its own lease back would close this.
- A model call that dies is settled at its estimate, because it may have been
  billed.
- Two goal-planner calls are two calls.
- Guest sessions and logout are stateless, so a double fire mints two guests
  and the last cookie wins.
