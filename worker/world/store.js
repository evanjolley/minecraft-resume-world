/*
 * ONE DURABLE OBJECT PER SIGNED-IN VISITOR, WITH ITS OWN SQLITE.
 *
 * Holds everything that belongs to one person and nobody else: their
 * passkeys, their nickname and their saved world. Guests never create one;
 * a guest's world lives in their browser's IndexedDB until they sign in.
 *
 * Why an object per visitor rather than one D1 database for everyone is
 * argued with numbers in docs/decisions.md. The short version: every visitor
 * is a separate world, so there is never a query that spans two of them, and
 * an object per visitor turns "1,000 people saving at once" into 1,000
 * independent single-writer databases instead of one queue.
 *
 * The AI EVAN agent's per-visitor memory can live here too (same key, same
 * lifetime) or in its own class keyed by the same visitor id; either works
 * because the id is the only coupling.
 *
 * This file is the logic only. worker/world/visitor.js is the Durable Object
 * shell that exposes it, and says why that is JSON over fetch rather than
 * native RPC.
 *
 * STORAGE SHAPE, chosen to keep rows written per save at one or two:
 *   kv           profile and state, a JSON blob each
 *   worlds       one row per dimension, the whole edit list as one JSON blob
 *   credentials  one row per passkey
 * A per-edit table was rejected: SQLite-backed objects bill per row written,
 * and a save that touches 50 blocks would be 50 billable rows instead of one.
 */

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS worlds (dim TEXT PRIMARY KEY, gen TEXT NOT NULL, edits TEXT NOT NULL, tiles TEXT);
  CREATE TABLE IF NOT EXISTS credentials (
    id TEXT PRIMARY KEY, public_key TEXT NOT NULL,
    sign_count INTEGER NOT NULL, created INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS used_challenges (c TEXT PRIMARY KEY, exp INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS session_gen (id INTEGER PRIMARY KEY CHECK (id = 1), n INTEGER NOT NULL);
`

/**
 * The logic, separate from the DurableObject subclass so a test can drive it
 * against node:sqlite without the Workers runtime. `sql` is anything with
 * the `exec(query, ...bindings)` shape of ctx.storage.sql.
 */
export class VisitorStore {
  constructor(sql) {
    this.sql = sql
    for (const stmt of SCHEMA.split(';').map((s) => s.trim()).filter(Boolean)) sql.exec(stmt)
  }

  #get(k) {
    const row = this.sql.exec('SELECT v FROM kv WHERE k = ?', k).toArray()[0]
    return row ? JSON.parse(row.v) : null
  }

  #set(k, v) {
    this.sql.exec('INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v',
      k, JSON.stringify(v))
  }

  /* ---- profile ---- */

  getProfile() { return this.#get('profile') }

  setNickname(nickname) {
    const profile = { ...(this.#get('profile') ?? { created: Date.now() }), nickname }
    this.#set('profile', profile)
    return profile
  }

  /* ---- passkeys ---- */

  addCredential({ credentialId, publicKey, signCount }) {
    this.sql.exec(`INSERT INTO credentials (id, public_key, sign_count, created) VALUES (?, ?, ?, ?)
      ON CONFLICT(id) DO NOTHING`, credentialId, JSON.stringify(publicKey), signCount, Date.now())
    if (!this.#get('profile')) this.#set('profile', { created: Date.now(), nickname: null })
  }

  getCredential(id) {
    const row = this.sql.exec('SELECT * FROM credentials WHERE id = ?', id).toArray()[0]
    return row ? { id: row.id, publicKey: JSON.parse(row.public_key), signCount: row.sign_count } : null
  }

  setSignCount(id, signCount) {
    this.sql.exec('UPDATE credentials SET sign_count = ? WHERE id = ?', signCount, id)
  }

  /*
   * SINGLE-USE CHALLENGES. The challenge itself travels as a signed,
   * five-minute token (worker/account/passkey.js), which proves the server
   * issued it but not that it has not been used already. So the first
   * ceremony to complete with a challenge records it here, in the object of
   * the visitor it was spent on, and any second use inside the five minutes
   * is refused. Rows are pruned once their token could no longer verify, so
   * the table never holds more than a few minutes of sign-ins.
   *
   * Rejected: a global "used" table. A replayed assertion is only useful
   * against the account it was made for, and that account's own object is
   * already the one every login for it goes through, single-threaded.
   *
   * @returns {boolean} true the first time, false on any reuse
   */
  consumeChallenge(c, exp) {
    const now = Date.now()
    this.sql.exec('DELETE FROM used_challenges WHERE exp < ?', now)
    if (typeof c !== 'string' || !c) return false
    if (this.sql.exec('SELECT c FROM used_challenges WHERE c = ?', c).toArray().length) return false
    this.sql.exec('INSERT INTO used_challenges (c, exp) VALUES (?, ?)', c, Number(exp) || now)
    return true
  }

  /*
   * REGISTER, AS ONE STEP (test/140-concurrency). It used to be three calls
   * from the Worker (consumeChallenge, addCredential, setNickname), so a
   * crash after the first burned the challenge with no passkey stored: the
   * authenticator had already saved a passkey the server would never know.
   * Now the challenge, the credential and the nickname land together
   * (visitor.js runs every call in one transaction), so a crash leaves the
   * challenge unspent and the same ceremony can simply be retried.
   *
   * A replay of a registration that DID land is still refused, not answered
   * ok: an ok mints an account session, and a guest token plus a captured
   * request body must not be enough to get one (test/60 single-use).
   *
   * @returns {{ ok: boolean }}
   */
  register({ challenge, exp, credential, nickname = null }) {
    if (!this.consumeChallenge(challenge, exp)) return { ok: false }
    this.addCredential(credential)
    if (nickname) this.setNickname(nickname)
    return { ok: true }
  }

  /** Login's two writes, the challenge and the counter, as one step. */
  login({ challenge, exp, credentialId, signCount }) {
    if (!this.consumeChallenge(challenge, exp)) return { ok: false }
    this.setSignCount(credentialId, signCount)
    return { ok: true }
  }

  credentialCount() {
    return this.sql.exec('SELECT COUNT(*) AS n FROM credentials').toArray()[0].n
  }

  /* ---- the saved world ---- */

  getSave() {
    const meta = this.#get('save')
    if (!meta) return { rev: 0, save: null }
    const worlds = {}
    for (const row of this.sql.exec('SELECT dim, gen, edits, tiles FROM worlds').toArray()) {
      worlds[row.dim] = { gen: row.gen, edits: JSON.parse(row.edits), ...(row.tiles ? { tiles: JSON.parse(row.tiles) } : {}) }
    }
    return { rev: meta.rev, save: { v: meta.v, updatedAt: meta.updatedAt, state: meta.state, worlds } }
  }

  /**
   * Optimistic concurrency: the write lands only if the client saw the latest
   * revision. Otherwise the current save comes back for the client to merge
   * (src/persistence.js mergeSaves) and retry. Two devices playing at once
   * therefore never silently overwrite each other.
   *
   * Only CHANGED worlds are rewritten, compared as JSON text, so a save that
   * only moved the player costs one row.
   */
  putSave(baseRev, save) {
    const meta = this.#get('save')
    const rev = meta?.rev ?? 0
    const hash = fingerprint(save)
    /* A replay of the PUT that made the current revision (a retry whose
     * response was lost, or a double-fired sync) is answered ok with that
     * revision rather than a 409 the client would then merge and write
     * again as a needless second revision (test/140-concurrency). */
    if (baseRev === rev - 1 && meta?.hash === hash) return { ok: true, rev, replay: true }
    if (baseRev !== rev) return { ok: false, conflict: true, ...this.getSave() }

    const existing = new Map(this.sql.exec('SELECT dim, gen, edits, tiles FROM worlds').toArray()
      .map((r) => [r.dim, r]))
    for (const [dim, w] of Object.entries(save.worlds)) {
      const edits = JSON.stringify(w.edits)
      const tiles = w.tiles ? JSON.stringify(w.tiles) : null
      const was = existing.get(dim)
      if (was && was.gen === w.gen && was.edits === edits && was.tiles === tiles) continue
      this.sql.exec(`INSERT INTO worlds (dim, gen, edits, tiles) VALUES (?, ?, ?, ?)
        ON CONFLICT(dim) DO UPDATE SET gen = excluded.gen, edits = excluded.edits, tiles = excluded.tiles`,
      dim, w.gen, edits, tiles)
    }
    for (const dim of existing.keys()) {
      if (!(dim in save.worlds)) this.sql.exec('DELETE FROM worlds WHERE dim = ?', dim)
    }
    const next = rev + 1
    this.#set('save', { rev: next, v: save.v, updatedAt: save.updatedAt, state: save.state ?? null, hash })
    return { ok: true, rev: next }
  }

  /** "Forget me": every row this visitor has, passkeys included. */
  /*
   * THE SESSION GENERATION (worker/account/session.js, REVOCATION). Its own
   * table so forget() can wipe everything else and keep it: if it went back
   * to 0 with the rest, every token from before Forget me would be valid
   * again.
   */
  sessionGen() {
    return this.sql.exec('SELECT n FROM session_gen WHERE id = 1').toArray()[0]?.n ?? 0
  }

  bumpSessionGen() {
    const n = this.sessionGen() + 1
    this.sql.exec('INSERT INTO session_gen (id, n) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET n = excluded.n', n)
    return n
  }

  forget() {
    for (const table of ['kv', 'worlds', 'credentials', 'used_challenges']) this.sql.exec(`DELETE FROM ${table}`)
    this.bumpSessionGen()
    return { forgotten: true }
  }
}


/* A cheap, stable fingerprint of a save (FNV-1a over its JSON), only for
 * recognising a replayed PUT. Not a security boundary. */
function fingerprint(save) {
  const t = JSON.stringify(save)
  let h = 0x811c9dc5
  for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 0x01000193) }
  return `${t.length}:${(h >>> 0).toString(16)}`
}
