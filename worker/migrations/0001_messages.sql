-- The messages database (worker/store/messages.js, docs/SECURITY.md "Privacy").
-- Applied with: npx wrangler@4 d1 migrations apply world-messages --remote

-- One row per AI Evan exchange, world chat and /api/v1. `id` is the turn's
-- idempotency key, so a write that fires twice is one row.
CREATE TABLE IF NOT EXISTS messages (
  id            TEXT PRIMARY KEY,
  at            INTEGER NOT NULL,          -- ms since epoch
  visitor       TEXT NOT NULL,             -- HMAC(SESSION_SECRET, visitor id), never an IP
  who           TEXT NOT NULL,             -- account | guest | api-key:<id> | api-anon
  conversation  TEXT,                      -- world: v<visit id>; api: conversation_id
  channel       TEXT NOT NULL,             -- world | api
  message       TEXT,                      -- what the visitor typed ('' for tool results)
  reply         TEXT,                      -- AI Evan's reply as delivered, after every filter
  model         TEXT,
  route         TEXT,                      -- JSON array of routing reasons
  flags         TEXT,                      -- comma list of injection tags on the message
  blocked       TEXT,                      -- output filter layer that blocked, if any
  capped        TEXT,                      -- budget scope that answered, if any
  status        INTEGER,
  cost_usd      REAL,
  input_tokens  INTEGER,
  output_tokens INTEGER,
  poi           TEXT                       -- the place the visitor was at (world only)
);
CREATE INDEX IF NOT EXISTS messages_at ON messages (at);
CREATE INDEX IF NOT EXISTS messages_visitor ON messages (visitor, at);
CREATE INDEX IF NOT EXISTS messages_conversation ON messages (conversation, at);

-- One row per /bug report.
CREATE TABLE IF NOT EXISTS bug_reports (
  id         TEXT PRIMARY KEY,
  at         INTEGER NOT NULL,
  visitor    TEXT NOT NULL,                -- same HMAC as messages.visitor
  who        TEXT NOT NULL,                -- account | guest
  text       TEXT NOT NULL,                -- 1,000 characters at most
  position   TEXT,                         -- JSON [x, y, z]
  dimension  TEXT,
  poi        TEXT,
  gamemode   TEXT,
  device     TEXT,                         -- JSON: ua, viewport, touch, dpr, gpu
  build      TEXT,
  errors     TEXT,                         -- JSON array, last ~20 console errors and warnings
  chat       TEXT,                         -- JSON array, last ~10 chat lines
  perf       TEXT                          -- JSON: fps, render scale, canvas size, GPU
);
CREATE INDEX IF NOT EXISTS bug_reports_at ON bug_reports (at);
