# REST API

Base path: `/api/v1`. Every response carries `X-Allov-Request-Id`. Errors always look like this:

```json
{ "error": { "code": "session_not_connected", "message": "This session is not connected to WhatsApp right now.", "requestId": "req_1a2b3c" } }
```

## Authentication

- **API key** (for your software): `Authorization: Bearer allov_...`. No cookie and no CSRF header. Create keys in the dashboard under API keys. The secret is shown once. Only its SHA-256 hash is stored.
- **Dashboard sign in** (for people): the session cookie plus the `X-Allov-CSRF` header, as before. An optional `X-Allov-Workspace` header picks a workspace; without it the first one is used.

A key belongs to one workspace and can do only what its scopes allow.

| Scope | Allows |
|---|---|
| `sessions:read` | List and read sessions, history, link status (never the code or QR) |
| `sessions:write` | Create, link, connect, disconnect, log out and delete sessions. Also reads. Sees the pairing code and QR. |
| `messages:send` | Send messages |
| `messages:read` | List and read messages |
| `webhooks:manage` | Manage webhook endpoints and deliveries |

Keys cannot create or revoke keys. People with the role `read_only` can read but not change anything.

## Sessions

| Method and path | Purpose |
|---|---|
| `POST /sessions` `{ "name" }` | Create. 409 `session_limit_reached` at `MAX_SESSIONS`. |
| `GET /sessions` | List, with `maxSessions`. |
| `GET /sessions/:id` | One session. `status` is one of `created`, `connecting`, `qr_required`, `connected`, `reconnecting`, `disconnected`, `logged_out`, `error`. |
| `GET /sessions/:id/capabilities` | What the connection provider can do. |
| `POST /sessions/:id/link` `{ "method": "pairing_code" or "qr", "phone": "254712345678" }` | Start linking. `phone` is digits only with the country code. 202. |
| `GET /sessions/:id/link` | Link state. Includes `pairingCode` or `qr` while the attempt is active, for callers with `sessions:write` or a changing role. Poll every 2 seconds. |
| `DELETE /sessions/:id/link` | Cancel the attempt. |
| `POST /sessions/:id/connect` | Go online. Only for a linked session. |
| `POST /sessions/:id/disconnect` | Go offline without unlinking. |
| `POST /sessions/:id/logout` | Unlink the phone and delete credentials. |
| `DELETE /sessions/:id` | Delete. Linked sessions are logged out first, so the answer can be `{ "pending": true }`. |
| `GET /sessions/:id/events?limit=50` | Status history and a `pattern` sentence when drops are evenly spaced. |

Link limits: one attempt at a time, an attempt ends after 3 minutes, a pairing code can be requested once every 60 seconds, and 5 attempts per hour (429 `link_rate_limited` with `Retry-After`).

## Messages

`POST /sessions/:id/messages` returns 202 with the stored message in status `queued`. A worker sends it at a human pace. Follow it with `GET /messages/:id` or the `message.status` webhook.

```json
{ "to": "254712345678", "type": "text", "text": "Hello" }
{ "to": "254712345678", "type": "image", "url": "https://example.com/a.jpg", "caption": "Look" }
{ "to": "254712345678", "type": "document", "url": "https://example.com/a.pdf", "fileName": "invoice.pdf" }
```

`to` is digits with the country code, or a group address. Send an `Idempotency-Key` header (1 to 128 letters, digits, `.`, `-`, `_`, `:`) to make a retry safe: the same key with the same request returns the stored message with `Idempotent-Replay: true`. The same key with a different request is 409 `idempotency_conflict`.

Upload a file instead of a URL by sending the raw file as the body. The `Content-Type` header is the file type:

```
POST /sessions/:id/messages/upload?to=254712345678&type=image&caption=Hi
Content-Type: image/jpeg
```

Files: images `image/jpeg`, `image/png`, `image/webp`. Audio `audio/ogg`, `audio/mpeg`, `audio/mp4`, `audio/aac`, `audio/amr`. Documents: PDF, plain text, CSV, zip and Office files. Largest size is `MAX_MEDIA_MB`. URLs must be public: private, loopback and internal addresses are refused.

Safety refusals have their own codes and explain the wait: `send_limit_reached` (429), `cold_outreach_blocked` (409), `duplicate_message` (429). See `docs/GATEWAY.md`.

`GET /messages?sessionId=&direction=inbound|outbound&status=&chat=&limit=&before=` pages newest first. Use `nextBefore` as `before` for the next page. `GET /messages/:id` reads one.

## API keys (signed in people only)

`POST /api-keys` `{ "name", "scopes": [...] }` returns `{ key, secret }`. `GET /api-keys` lists. `DELETE /api-keys/:id` revokes.

## Webhooks

`POST /webhooks` `{ "url", "events": ["message.received", "message.status", "session.status"] }` returns `{ endpoint, secret }`, with the signing secret shown once. `GET /webhooks`, `PATCH /webhooks/:id` (`url`, `events`, `active`), `DELETE /webhooks/:id`, `GET /webhooks/deliveries?endpointId=&status=pending|delivered|failed`, `POST /webhooks/deliveries/:id/replay`.

Each delivery is a `POST` with a JSON body:

```json
{ "id": "<event id>", "type": "message.received", "createdAt": "2026-12-01T08:00:00.000Z", "data": { "sessionId": "...", "chatId": "254712345678@s.whatsapp.net", "from": "254712345678@s.whatsapp.net", "type": "text", "text": "Hi" } }
```

Headers: `X-Allov-Signature: t=<unix seconds>,v1=<hex>`, `X-Allov-Event-Id`, `X-Allov-Event-Type`, `X-Allov-Delivery-Id`. The signature is HMAC-SHA256 with your signing secret over `"<t>.<raw body>"`. Verify it on the raw body and reject old timestamps:

```js
import { createHmac, timingSafeEqual } from 'node:crypto';

function verify(secret, header, rawBody, toleranceSeconds = 300) {
  const parts = Object.fromEntries(header.split(',').map((p) => p.trim().split('=')));
  const t = Number(parts.t);
  if (!Number.isInteger(t) || Math.abs(Date.now() / 1000 - t) > toleranceSeconds) return false;
  const expected = createHmac('sha256', secret).update(`${t}.${rawBody}`).digest();
  const given = Buffer.from(parts.v1 ?? '', 'hex');
  return given.length === expected.length && timingSafeEqual(given, expected);
}
```

Answer with any 2xx within 10 seconds. Anything else is retried after 5 seconds, 30 seconds, 2 minutes, 10 minutes, 30 minutes, 1 hour and 2 hours, 8 attempts in total. Deliveries can arrive more than once, so use the event id to ignore repeats.
