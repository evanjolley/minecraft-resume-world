// Retired 2026-12-31 with logins (docs/CUT-FEATURES.md). This class held each account's passkeys, nickname and saved
// world. It stays exported, with no binding and no methods, only because Cloudflare refuses a deploy that drops a class
// with stored data unless a `deleted_classes` migration deletes that data too. Deleting it is Evan's call; the
// wrangler.toml comment by the v2 migration says how.
export class Visitor {
  constructor(ctx) { this.ctx = ctx }
  fetch() { return new Response('gone', { status: 410 }) }
}
