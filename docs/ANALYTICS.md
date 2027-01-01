# Analytics

Two counters, for two questions.

| | Cloudflare Web Analytics | First-party visit counts |
|---|---|---|
| Answers | page views, referrers, countries, browsers, page speed | how many people, how many new, how many got past the title, talked to AI Evan, which POIs they reached |
| Where it lives | the Cloudflare dashboard | the D1 table `visits` (worker/store/visits.js) |
| How to read it | Analytics & Logs > Web Analytics | `npm run visits` |
| Cookies | none | none (keyed by the existing guest session) |
| Blocked by ad blockers | often | no, it is a same-origin request |
| Kept | Cloudflare's retention | 90 days |

## Cloudflare Web Analytics

`vite build` puts Cloudflare's beacon script at the end of `<body>` when a token is configured. The token is public by design (it ships in the page), so it is committed in `deploy/analytics.json`. `CF_BEACON_TOKEN` in the environment overrides the file, and an empty `CF_BEACON_TOKEN=` turns the beacon off for one build. With no token, nothing is injected and nothing changes. Anything that is not 32 hex characters fails the build rather than landing in an attribute. `vite dev` never injects it, so local play and the test suite are not counted.

The site sends no Content-Security-Policy header today (`deploy/_headers` sets only caching and `X-Robots-Tag`), so nothing needs allowing. If a CSP is ever added, it needs `script-src https://static.cloudflareinsights.com` and `connect-src https://cloudflareinsights.com`.

### Turning it on (Evan)

1. Cloudflare dashboard, Analytics & Logs > Web Analytics > Add a site.
2. Hostname `world.evanjolley.com`. If it offers automatic setup, pick the JS snippet option instead, so the page does not end up with two beacons.
3. Copy the token from the snippet it shows, the value of `"token"` in `data-cf-beacon='{"token": "..."}'`.
4. Put it in `deploy/analytics.json` as `"beaconToken": "<token>"` and commit it. It is not a secret.
5. Deploy (`npm run deploy`). Check with view-source on the live page: the last script in `<body>` should be `beacon.min.js`.

Numbers show up in the dashboard within a few minutes of the first visit.

### Moving to the apex

When the world moves to `evanjolley.com`, add `evanjolley.com` as a second site in Web Analytics the same way, and put its token in `deploy/analytics.json` in the same deploy that moves the route. The old site keeps its history.

The first-party counts need nothing for the move: they are same-origin posts, and `/api/visit` does not check the hostname.

## First-party visit counts

### What is stored

One row per page load in the `visits` table of the `world-messages` D1 database (`worker/migrations/0002_visits.sql`).

| Column | What |
|---|---|
| `visitor` | HMAC of the guest visitor id, the same hash as the message log. Never an IP, never the raw id. |
| `day` | UTC date of the load |
| `new_device` | 1 when the browser had no saved session and no local visitor id before this load |
| `device` | `desktop` or `phone` (a touch screen or coarse pointer). No user agent. |
| `entered` | got past the title screen (Play, or a `?play` link) |
| `evan` | sent AI Evan at least one chat line |
| `pois` | JSON list of POI ids reached by travel this load (not the hub) |

The page (`src/visits.js`) posts once when the session is ready, then once more the first time each thing happens: Play, the first chat line, each new POI. Every post carries the whole state so far, and the upsert only ever raises flags and grows the POI list, so a lost or late post cannot undo anything. The row id is a hash of the visitor and a random id the page mints per load, so one load is one row. No cookie is added; the post rides the existing `world_session` cookie or the browser's own id.

Under automation (`navigator.webdriver`) the posts go to an in-page list, `window.game.visits.sent`, not the network, so specs never write real rows. `vite dev` without the API sends nothing.

### Limits

`POST /api/visit` (`worker/guard/visit.js`): 2 KB body cap, 60 posts per visitor per 10 minutes and 400 a day (`visitVisitor`), 600 per IP range an hour and 5,000 a day (`visitIpRange`), through the same `GuardCounter` objects as everything else. Override with `GUARD_LIMITS_JSON`. No chat ticket, and nothing on it reaches a model.

### Retention and forgetting

The daily cron (`17 4 * * *`) deletes rows older than 90 days. "Forget Me" (`POST /api/forget`) deletes every visit row for the caller's visitor hash; if that delete fails the request fails and the page says nothing was deleted.

### Reading it

```
npm run visits                    # last 30 days, one line per UTC day
npm run visits -- --since 7d
npm run visits -- --since 90d --json
```

Columns: unique visitors, new devices, entered the game, talked to Evan, on a phone, page loads, and the top POIs by unique visitors. The footer gives totals for the whole range. "Unique" means one browser, so one person on a laptop and a phone is two, and clearing site data makes a new one.

The route behind it is `GET /api/admin/visits?since=30d`, behind `ADMIN_TOKEN` like the rest of `/api/admin/*`. The token comes from the Keychain entry `world-admin-token`, as for `npm run messages`.

### Deploying it

The table comes from a new migration, which must be applied before (or with) the deploy that ships this code:

```
npx wrangler@4 d1 migrations apply world-messages --remote
```

`npm run deploy` does not apply migrations by itself. Until the table exists, `/api/visit` answers 503 and the page ignores it, so nothing breaks, but nothing is counted either.
