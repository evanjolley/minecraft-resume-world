// One Durable Object per signed-in visitor with its own SQLite; guests stay in IndexedDB (docs/decisions.md).
// Rows are blobs so a save writes one or two billable rows.

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS worlds (dim TEXT PRIMARY KEY, gen TEXT NOT NULL, edits TEXT NOT NULL, tiles TEXT);
  CREATE TABLE IF NOT EXISTS credentials (
    id TEXT PRIMARY KEY, public_key TEXT NOT NULL,
    sign_count INTEGER NOT NULL, created INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS used_challenges (c TEXT PRIMARY KEY, exp INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS session_gen (id INTEGER PRIMARY KEY CHECK (id = 1), n INTEGER NOT NULL);
`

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

  getProfile() { return this.#get('profile') }

  setNickname(nickname) {
    const profile = { ...(this.#get('profile') ?? { created: Date.now() }), nickname }
    this.#set('profile', profile)
    return profile
  }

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
   * Single-use challenges: the signed token proves issue, this records spend. Pruned once the token can no longer verify. No global table: a replay only works against its own account.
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
   * Register as one step (test/140-concurrency) so a crash leaves the challenge unspent. A replay that did land is refused,
   * since an ok would mint an account session (test/60).
   * @returns {{ ok: boolean }}
   */
  register({ challenge, exp, credential, nickname = null }) {
    if (!this.consumeChallenge(challenge, exp)) return { ok: false }
    this.addCredential(credential)
    if (nickname) this.setNickname(nickname)
    return { ok: true }
  }

  login({ challenge, exp, credentialId, signCount }) {
    if (!this.consumeChallenge(challenge, exp)) return { ok: false }
    this.setSignCount(credentialId, signCount)
    return { ok: true }
  }

  credentialCount() {
    return this.sql.exec('SELECT COUNT(*) AS n FROM credentials').toArray()[0].n
  }

  getSave() {
    const meta = this.#get('save')
    if (!meta) return { rev: 0, save: null }
    const worlds = {}
    for (const row of this.sql.exec('SELECT dim, gen, edits, tiles FROM worlds').toArray()) {
      worlds[row.dim] = { gen: row.gen, edits: JSON.parse(row.edits), ...(row.tiles ? { tiles: JSON.parse(row.tiles) } : {}) }
    }
    return { rev: meta.rev, save: { v: meta.v, updatedAt: meta.updatedAt, state: meta.state, worlds } }
  }

  // Optimistic concurrency: lands only on the latest revision, else returns the current save to merge (src/persistence.js).
  // Only changed worlds are rewritten.
  putSave(baseRev, save) {
    const meta = this.#get('save')
    const rev = meta?.rev ?? 0
    const hash = fingerprint(save)
    // A replay of the PUT that made the current revision is answered ok, not 409 (test/140-concurrency).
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

  // The session generation has its own table so forget() keeps it; resetting it would revive old tokens.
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


// FNV-1a fingerprint, only to recognise a replayed PUT. Not a security boundary.
function fingerprint(save) {
  const t = JSON.stringify(save)
  let h = 0x811c9dc5
  for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 0x01000193) }
  return `${t.length}:${(h >>> 0).toString(16)}`
}
