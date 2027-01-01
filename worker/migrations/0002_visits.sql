-- First-party visit counts (worker/store/visits.js, docs/ANALYTICS.md).
-- Applied with: npx wrangler@4 d1 migrations apply world-messages --remote

-- One row per page load. `id` is a hash of the visitor and a random id the page
-- mints at load, so the events of one load update one row. No IP, no user agent.
CREATE TABLE IF NOT EXISTS visits (
  id          TEXT PRIMARY KEY,
  at          INTEGER NOT NULL,            -- ms since epoch, first event of the load
  day         TEXT NOT NULL,               -- UTC YYYY-MM-DD
  visitor     TEXT NOT NULL,               -- same HMAC as messages.visitor
  new_device  INTEGER NOT NULL DEFAULT 0,  -- 1 when the browser had no saved identity
  device      TEXT,                        -- desktop | phone
  entered     INTEGER NOT NULL DEFAULT 0,  -- got past the title screen
  evan        INTEGER NOT NULL DEFAULT 0,  -- talked to AI Evan
  pois        TEXT NOT NULL DEFAULT '[]'   -- JSON array of POI ids visited
);
CREATE INDEX IF NOT EXISTS visits_day ON visits (day);
CREATE INDEX IF NOT EXISTS visits_at ON visits (at);
CREATE INDEX IF NOT EXISTS visits_visitor ON visits (visitor);
