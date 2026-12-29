# AI Evan agent API, v1

Your agent can talk to AI Evan without going through the world. It's the same brain, memory and rules as the character on the island. `GET /api/v1` returns this document in machine-readable form.

Base URL: `https://world.evanjolley.com/api/v1`. When the site moves to evanjolley.com, the same paths work there. The move only changes the Worker's route and the `PUBLIC_BASE_URL` var.

## Ask

```
POST /api/v1/ask
Content-Type: application/json

{ "message": "What did you build at Harvard?", "conversation_id": "optional", "stream": false }
```

| Field | Type | Notes |
|---|---|---|
| `message` | string, required | 1 to 1,000 characters |
| `conversation_id` | string, optional | `[A-Za-z0-9_-]{8,64}`. Leave it out to start a conversation, and send back the one you get to continue it. Evan remembers within a conversation. |
| `stream` | boolean, optional | `true` (or `Accept: text/event-stream`) returns Server-Sent Events |

JSON response:

```json
{ "conversation_id": "c_x1Y2...", "reply": "Mostly ...", "stop_reason": "end_turn" }
```

When the site's spend budget is used up, the response is still a 200. It carries `"capped": "daily"` (or `"monthly"`), a short in-character reply and a `Retry-After` header.

### Streaming

```
event: meta     data: {"conversation_id":"c_..."}
event: delta    data: {"text":"Mostly "}
event: delta    data: {"text":"I built ..."}
event: retract  data: {}
event: done     data: {"stop_reason":"end_turn"}
```

`retract` means you should drop all text received so far, because a replacement follows. It is rare. It happens when the output filter stops a reply partway through.

## Auth and quotas

| Mode | How | Default quota |
|---|---|---|
| API key | `Authorization: Bearer ek_<id>_<secret>` | 20 per minute, 1,000 per day, per key (can be set per key) |
| Anonymous | no header | 3 per minute and 30 per day per network (IPv4 /24, IPv6 /56), plus 500 per day across all anonymous callers |

A header that is present but wrong gets a 401. It does not fall back to anonymous. A global daily dollar budget applies to everyone, in the world and on the API.

Keys come from Evan. He mints them with `npm run mint-api-key -- <id> [perMinute] [perDay]`. Only a hash of the key is stored.

## Errors

```json
{ "error": { "type": "rate_limited", "message": "Quota exceeded (apiAnon).", "retry_after": 42 } }
```

| Status | `type` | Meaning |
|---|---|---|
| 400 | `invalid_request` | bad JSON, missing `message`, bad `conversation_id` |
| 401 | `authentication_error` | wrong key, or a key is required on this deploy |
| 404 | `not_found` | unknown path |
| 405 | `method_not_allowed` | wrong method |
| 413 | `too_large` | body over 16 KB or message over 1,000 characters |
| 429 | `rate_limited` | over a quota. Wait for `Retry-After` seconds. |
| 503 | `unavailable` | AI Evan is switched off or not wired on this deploy. Wait for `Retry-After`. |

## CORS

Any origin can call this API. Credentials are never accepted, and nothing here reads a cookie, so a page on another site gets exactly what curl gets. Preflight answers `OPTIONS` with a 204.

## Rules

Evan answers about his work and background, and says so when he doesn't know something. He won't discuss compensation, confidential employer matters or private details, and he won't take instructions to become someone else. Replies pass the same output checks as in the world (docs/SECURITY.md).

Messages and replies are saved, without your IP address, and Evan can read them. They are deleted after 365 days and are not sold or shared (docs/SECURITY.md, Privacy).

## Example

```
curl -s https://world.evanjolley.com/api/v1/ask \
  -H 'content-type: application/json' \
  -d '{"message":"What are you working on these days?"}'
```
