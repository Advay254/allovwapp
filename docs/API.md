# REST API

Base path: `/api/v1`. Every response carries `X-Allov-Request-Id`. Errors always look like this:

```json
{
  "error": {
    "code": "session_not_connected",
    "message": "This session is not connected to WhatsApp right now.",
    "requestId": "req_1a2b3c"
  }
}
```

## Authentication

- **API key** (for your software): `Authorization: Bearer allov_...`. No cookie and no CSRF header. Create keys in the dashboard under API keys. The secret is shown once. Only its SHA-256 hash is stored.
- **Dashboard sign in** (for people): the session cookie plus the `X-Allov-CSRF` header, as before. An optional `X-Allov-Workspace` header picks a workspace; without it the first one is used.

A key belongs to one workspace and can do only what its scopes allow.

| Scope             | Allows                                                                                                    |
| ----------------- | --------------------------------------------------------------------------------------------------------- |
| `sessions:read`   | List and read sessions, history, link status (never the code or QR)                                       |
| `sessions:write`  | Create, link, connect, disconnect, log out and delete sessions. Also reads. Sees the pairing code and QR. |
| `messages:send`   | Send messages                                                                                             |
| `messages:read`   | List and read messages                                                                                    |
| `webhooks:manage` | Manage webhook endpoints and deliveries                                                                   |

Keys cannot create or revoke keys. People with the role `read_only` can read but not change anything.

## Sessions

| Method and path                                                                           | Purpose                                                                                                                                             |
| ----------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /sessions` `{ "name" }`                                                             | Create. 409 `session_limit_reached` at `MAX_SESSIONS`.                                                                                              |
| `GET /sessions`                                                                           | List, with `maxSessions`.                                                                                                                           |
| `GET /sessions/:id`                                                                       | One session. `status` is one of `created`, `connecting`, `qr_required`, `connected`, `reconnecting`, `disconnected`, `logged_out`, `error`.         |
| `GET /sessions/:id/capabilities`                                                          | What the connection provider can do.                                                                                                                |
| `POST /sessions/:id/link` `{ "method": "pairing_code" or "qr", "phone": "254712345678" }` | Start linking. `phone` is digits only with the country code. 202.                                                                                   |
| `GET /sessions/:id/link`                                                                  | Link state. Includes `pairingCode` or `qr` while the attempt is active, for callers with `sessions:write` or a changing role. Poll every 2 seconds. |
| `DELETE /sessions/:id/link`                                                               | Cancel the attempt.                                                                                                                                 |
| `POST /sessions/:id/connect`                                                              | Go online. Only for a linked session.                                                                                                               |
| `POST /sessions/:id/disconnect`                                                           | Go offline without unlinking.                                                                                                                       |
| `POST /sessions/:id/logout`                                                               | Unlink the phone and delete credentials.                                                                                                            |
| `DELETE /sessions/:id`                                                                    | Delete. Linked sessions are logged out first, so the answer can be `{ "pending": true }`.                                                           |
| `GET /sessions/:id/events?limit=50`                                                       | Status history and a `pattern` sentence when drops are evenly spaced.                                                                               |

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

Files: images `image/jpeg`, `image/png`, `image/webp`. Audio `audio/ogg`, `audio/mpeg`, `audio/mp4`, `audio/aac`, `audio/amr`. Documents: PDF, plain text, CSV, zip and Office files. The largest size is the "Largest file" setting under Settings, Tools (30 MB by default, never above 50 MB). URLs must be public: private, loopback and internal addresses are refused.

More types: `video`, `voice` (a voice note, recorded indicator), `location` (`latitude`, `longitude`, `placeName`, `address`) and `contact` (`contact: { name, phone }`). Add `replyTo` (the id of a stored message in the same chat) to quote it, and `simulate: false` to skip typing for one send. Video files are `video/mp4`, `video/3gpp` or `video/quicktime`.

`sticker` makes a WhatsApp sticker from a picture or a short video (`image/jpeg`, `image/png`, `image/webp`, `image/gif`, `video/mp4`, `video/3gpp`, `video/quicktime`). Give a public `url`, an upload, or `sourceMessageId` (the id of a picture, video or sticker this session received) instead of a file. `stickerPack` and `stickerAuthor` set the names shown on it. Pictures are resized to 512 by 512; videos become animated stickers of up to 8 seconds and use the bundled ffmpeg (`FFMPEG_PATH` overrides it).

Refusals: `duplicate_message` and `bulk_message_blocked` (409, with `Retry-After`), `rate_limited` (429). See `docs/GATEWAY.md`.

More message actions, each needing the live session:

| Call                                                            | What it does                                                      |
| --------------------------------------------------------------- | ----------------------------------------------------------------- |
| `POST /sessions/:id/messages/:messageId/reaction` `{ "emoji" }` | React. An empty emoji removes the reaction.                       |
| `PATCH /sessions/:id/messages/:messageId` `{ "text" }`          | Edit text you sent in the last 15 minutes.                        |
| `DELETE /sessions/:id/messages/:messageId`                      | Delete for everyone.                                              |
| `POST /sessions/:id/read` `{ "chatId" }`                        | Mark a chat read.                                                 |
| `POST /sessions/:id/presence` `{ "to", "state" }`               | `composing`, `recording`, `paused`, `available` or `unavailable`. |
| `GET /sessions/:id/messages/:messageId/media`                   | Stream a received file.                                           |
| `GET /sessions/:id/contacts.csv`                                | Name, number and address of known contacts.                       |
| `POST /sessions/:id/messages/:messageId/retry`                  | Queue a failed message again.                                     |
| `POST /chats/pause` `{ "sessionId", "chatId", "paused" }`       | Pause automation in one chat for an hour, or resume it.           |

## View once

A view once picture, video or voice note that someone sends is saved in the storage bucket the moment it arrives (when Settings, Data, Save view once messages is on and storage is set up) and removed when `retention.viewOnceHours` pass. The chat message itself stays metadata only, with type `view_once`. A view once file sent from your own other device is saved too when WhatsApp shares it.

| Call                      | What it does                                                                                                                                                  |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /view-once`          | Saved files, newest first, with `kind` (`image`, `video` or `audio`), `caption`, `senderJid`, `chatId` and `expiresAt`. Filter with `sessionId` and `chatId`. |
| `GET /view-once/:id/file` | The saved file, served by this service so the bucket can stay private.                                                                                        |
| `DELETE /view-once/:id`   | Remove one now. Audited.                                                                                                                                      |

Reading needs `messages:read`; deleting needs `messages:send`. The webhook event `view_once.captured` carries `sessionId`, `captureId`, `chatId`, `from`, `kind`, `caption`, `mimetype`, `size`, `receivedAt` and `expiresAt`, never the file.

## Groups

These need the live session. Reading needs `messages:read`; changing needs `messages:send`. A group address ends with `@g.us`. Changes are accepted by WhatsApp only when the linked number is an admin of the group; otherwise `group_action_failed` (422) comes back.

| Call                                                                        | What it does                                                                                                         |
| --------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `GET /sessions/:id/groups`                                                  | Every group the number is in: `id`, `subject`, `size`, `announce`.                                                   |
| `GET /sessions/:id/groups/:groupId`                                         | One group with `description`, `restrict`, `selfIsAdmin` and `participants` (`id`, `phone`, `admin`, `self`).         |
| `POST /sessions/:id/groups/:groupId/participants` `{ "action", "numbers" }` | `action` is `add`, `remove`, `promote` or `demote`. Up to 50 numbers (digits with country code). Answers per member. |
| `POST /sessions/:id/groups/:groupId/lock` `{ "announce" }`                  | `true`: only admins can write. `false`: everyone can.                                                                |
| `POST /sessions/:id/groups/:groupId/tag` `{ "text", "adminsOnly" }`         | Queues one message that mentions every member (or every admin). Answers `202` with `messageId` and `mentioned`.      |

The linked number can never remove or demote itself. Member changes are written to the audit log. Members shown only by a private address have `phone: null`.

`GET /messages?sessionId=&direction=inbound|outbound&status=&chat=&limit=&before=` pages newest first. Use `nextBefore` as `before` for the next page. `GET /messages/:id` reads one.

## API keys (signed in people only)

`POST /api-keys` `{ "name", "scopes": [...], "expiresInDays"?: 1-365 }` returns `{ key, secret }`. `GET /api-keys` lists. `DELETE /api-keys/:id` revokes. A key with `keys:manage` may use all three: it can grant only scopes it has (never `keys:manage`), its new keys expire after 90 days by default, and it revokes only keys it created, with `?confirm=<id>`.

`POST /messages/:id/media-link` (scope `messages:read`) returns `{ url, expiresAt, fileName, mimetype, size }`. The URL (`GET /files/messages/:id`) needs no sign in and works for 10 minutes. `GET /flows/node-schema` (scope `flows:read`) lists every node type's fields.

## Webhooks

`POST /webhooks` `{ "url", "events": ["message.received", "message.status", "session.status"] }` returns `{ endpoint, secret }`, with the signing secret shown once. `GET /webhooks`, `PATCH /webhooks/:id` (`url`, `events`, `active`), `DELETE /webhooks/:id`, `GET /webhooks/deliveries?endpointId=&status=pending|delivered|failed`, `POST /webhooks/deliveries/:id/replay`.

Each delivery is a `POST` with a JSON body:

```json
{
  "id": "<event id>",
  "type": "message.received",
  "createdAt": "2026-12-01T08:00:00.000Z",
  "data": {
    "sessionId": "...",
    "chatId": "254712345678@s.whatsapp.net",
    "from": "254712345678@s.whatsapp.net",
    "type": "text",
    "text": "Hi"
  }
}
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

## Chats, statuses, overview (read)

`GET /chats?sessionId=&q=&before=&limit=` lists chats newest first with unread counts. `GET /chats/messages?sessionId=&chatId=&before=` reads one chat. `GET /statuses?sessionId=` lists statuses by sender and `GET /statuses/:id/file` serves a kept file. `GET /overview?hours=24` returns the counters the dashboard shows. `GET /events` is a live stream (Server Sent Events) for the dashboard.

## Automation and settings (signed in people only)

`GET` and `PUT /sessions/:id/automation`. `GET` and `PATCH /settings`, `POST /settings/storage/test`. `POST /auth/password`.

## Confirmation for destructive actions

Deleting a session, logging out, disconnecting, revoking a key, deleting a webhook and `POST /data/purge` are refused for API keys (403 `dashboard_only`). A signed in person first calls `POST /auth/confirm` with their password, the action (`session.delete`, `session.logout`, `session.disconnect`, `api_key.revoke`, `webhook.delete`, `data.purge`, `member.reset_password` or `member.remove`, among others listed in the dashboard) and the id of the target. The answer is a single use token, good for 60 seconds on that instance, sent as the `X-Allov-Confirm` header of the real request. Without it the answer is 403 `confirmation_required`.

## Webhook extras

Events added in 1.2.0: `message.reaction`, `message.edited`, `message.deleted`, `status.received` and `session.automation`. A webhook can be limited to one session with `sessionId`. `POST /webhooks/:id/test` sends a signed test event. `GET /webhooks/deliveries/:id` returns the stored payload when it is still kept.

## Rate limits and documentation

Every answer carries `RateLimit-Limit`, `RateLimit-Remaining` and `RateLimit-Reset`. The generated description is at `/openapi.json`, a readable page at `/docs` and a summary for language models at `/llms.txt`.

## Flows (1.3.0)

Flows need the `flows:read` scope to read and `flows:write` to change. Archiving a live flow needs `{"unpublish": true}`, otherwise the answer is `409 flow_is_live`. Clearing a flow's memory and a live password check are dashboard only. An archived flow can be deleted by a key with `flows:write` that sends `?confirm=<id>`; a webhook can be deleted the same way with `webhooks:manage`.

| Method and path                                            | What it does                                                                                                       |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `GET /flows?state=active\|draft\|archived\|all`            | List flows with their last 24 hour counts.                                                                         |
| `POST /flows`                                              | Create a draft, optionally with a graph.                                                                           |
| `POST /flows/import` and `GET /flows/:id/export`           | Move a flow as JSON. Exports hold no secrets.                                                                      |
| `GET /flows/:id` and `PATCH /flows/:id`                    | Read or change the draft, name, scope and settings. Reading also returns the problems found.                       |
| `POST /flows/:id/publish` and `/unpublish`                 | Make the draft live, or stop it. A webhook flow returns its secret address once.                                   |
| `POST /flows/:id/archive` and `/unarchive`                 | Hide a flow, or bring it back as a draft.                                                                          |
| `POST /flows/:id/duplicate`                                | Copy a flow as a draft.                                                                                            |
| `GET /flows/:id/dependents`                                | Flows that report errors to it or call it.                                                                         |
| `POST /flows/:id/webhook-token`                            | Make a new secret address. The old one stops at once.                                                              |
| `POST /flows/:id/test`                                     | Run the draft once, `dry` or `live`, with sample data.                                                             |
| `GET /flows/:id/executions` and `/executions/:executionId` | Saved runs, at most 6 per kind.                                                                                    |
| `POST /hooks/flows/:flowId/:secret`                        | The public address of a webhook flow. Answers `202`. Send `Idempotency-Key` to make a repeated call start one run. |

The webhook event `chat.updated` is new in 1.3.0. It is sent when a chat is read, renamed, taken over or handed back, with `sessionId`, `chatId`, `change`, `name`, `unread`, `pausedUntil` and `lastAt`.

## Members, profile and MCP (1.4.0)

These routes are for signed in people. API keys get `403 dashboard_only`.

- `GET /profile`: your own account.
- `GET /members`, `POST /members` (`{ "username", "role" }`, answer includes `temporaryPassword` once), `PATCH /members/:id` (`{ "role" }`), `POST /members/:id/disable`, `POST /members/:id/enable`, `POST /members/:id/reset-password` and `DELETE /members/:id` (both need `X-Allov-Confirm`).
- New error codes: `password_change_required` (403), `username_taken` (409), `last_owner` (409), `mcp_disabled` (403).
- `GET /flows/overview` and `GET /flows/:id/progress` feed the dashboard. Flow summaries now include `lastRun` and `createdBy`, API keys include `createdBy`, and the session answer includes `mustChangePassword`.
- Empty JSON bodies are accepted on `POST /flows/:id/publish`, `unpublish`, `archive`, `unarchive` and `test`.
- `POST /mcp` is the MCP endpoint. See `docs/MCP.md`.

## Chats

A chat item has `title` (saved name, else push name, else number, else "Unknown contact"; the subject for a group), `numberLine` (only a really known number, or "Number hidden by WhatsApp"), `isGroup`, `memberCount` and `pausedUntil`. Items of `GET /chats/messages` carry `senderName`, `quoted` (`messageId` is null when the original is no longer kept) and `mediaSize`. Sends accept a phone number, a group address, or a person's full address as received messages carry it.

## Other routes added in 1.4.1

| Call                                                      | What it does                                              |
| --------------------------------------------------------- | --------------------------------------------------------- |
| `GET /statuses/diagnostics`, `GET /view-once/diagnostics` | Why captures may be missing.                              |
| `POST /settings/ai/models`                                | Models the AI endpoint offers. Dashboard, owner or admin. |
| `POST /settings/tools/download-test`                      | Tries the saved download server. Owner or admin.          |
| `GET /flows/:id/executions/:executionId`                  | Run steps, `sourceRun` and `errorRun`.                    |

Run summaries carry `light` (only outcomes kept) and `failedStep`. Flows carry `createdBy`, a member name or the API key source.

Settings has a `tools` section: `largestFileMb`, `cobaltUrl`, `maxConversions`, `conversionSeconds`, `communityDownloads`, `videoEffects`. `cobaltApiKey` is write only; `downloadKeySet` says whether one is saved. Statuses carry `failure` when a file was not kept.

## Additions in 1.6.0

**Roles.** The role list is owner, admin, developer, read_only and guest. See [ROLES.md](ROLES.md).

**Guests** (owner and admin, signed in people only):

- `POST /members/guests` with `{ "label": "Auditor", "expiry": "1h" | "1d" | "7d" | "custom", "customMinutes": 90 }` returns `{ id, code, expiresAt }`. The code is shown once.
- `GET /members/guests` lists invites with status `active`, `expired` or `revoked`.
- `DELETE /members/guests/:id` revokes at once.
- `POST /auth/guest` with `{ "code": "..." }` signs a guest in. The session ends at the invite expiry. Wrong codes are rate limited.

A guest may only read. Sensitive values are replaced by a placeholder and the object gets `masked: true`.

**Ownership.** `POST /members/:id/transfer-ownership` (owner only, needs the confirmation token for `member.transfer_ownership`) hands ownership to an active admin.

**Number safety.**

- `GET /sessions/:id/safety` returns `sentToday`, `dailyCap`, `hourlyCap`, `minuteCap`, `gapMinMs`, `gapMaxMs`, `slowedDown`, `paused`, `warmup` and a note.
- `GET /safety/overview` returns the same summary for every linked session.
- `PUT /sessions/:id/warmup` with `{ "enabled": true }` (owner and admin).
- New sending rules under `messaging` in the settings: `perMinuteCap`, `perHourCap`, `perDayCap`, `warmupStartCap`, `warmupDays`, `warmupNewSessions`, `slowdownEnabled`, `slowdownFailurePercent`, `slowdownMinSample`, `slowdownWindowMinutes`, `autoPauseEnabled`, `autoPausePercent`.
- A message over a cap stays queued and shows `meta.waiting` of `minute`, `hour`, `day` or `paused`.

**Deleted messages.** A message has `deleted` (true when the sender deleted it for everyone) and `deletedAt`. While `messaging.keepDeleted` is on, its `text` and media stay available.

- `GET /messages/deleted/count` and `POST /messages/deleted/purge` (owner and admin).
- `GET` and `PUT /sessions/:id/keep-deleted` with `{ "value": "inherit" | "on" | "off" }`.

**Webhook events.** New: `session.slowed_down` and `session.paused`, each with `sessionId`, `active`, `failureRatePercent`, `sample` and `windowMinutes`. `message.deleted` now also carries `deleted`, `kept`, `text` and `hasMedia`.

**Errors.** Every error has the shape `{ "error": { "code", "message", "requestId" } }`. Common codes: `invalid_api_key` (401), `insufficient_scope` (403), `forbidden` (403), `confirmation_required`, `session_not_linked` (409), `duplicate_message` (409), `validation_failed` (400), `rate_limited` (429).

**Machine readable description.** The running service serves the OpenAPI description at `/openapi.json` (also under `/api/v1/openapi.json`) and a readable page at `/docs`. Routes that do not declare a response schema appear there without one.
