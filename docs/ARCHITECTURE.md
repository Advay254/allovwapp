# Architecture

## One service, two roles

The server has two logical roles with separate entry points.

- `api` (`server/entry-api.ts`): the HTTP server. It serves the API under `/api/v1`, the built dashboard and the public page.
- `worker` (`server/entry-worker.ts`): a small job runner (hourly maintenance sweep and data retention), plus three loops that need to react faster: the session supervisor, the paced message sender and the webhook deliverer.

`ALLOV_ROLE=all` (default) runs both in one process. `api` or `worker` run only one. A Postgres advisory lock makes sure only one instance sweeps at a time.

The server starts listening immediately and connects to the database in the background. `GET /health` always answers 200 while the process is alive.

## Folders

Nothing sits deeper than two levels below the repository root.

```
server/   config  db  http  lib  auth  workspaces  audit  system  provider  sessions  messages  chats  statuses  automation  metrics  settings  storage  events  webhooks  keys  members  flows  mcp  tools  test
web/      pages  components  lib  styles  public  test
shared/   constants, error codes and TypeBox schemas used by both sides
landing/  the public page (plain HTML, no build step)
scripts/  small maintenance scripts (docs check, notices, landing docs)
```

## Module rules

- `provider` is the only folder that may import the WhatsApp library. Everything else uses its normalized types (`provider-types.ts`) and capability list (`provider-capabilities.ts`), so the library can be replaced.
- The feature folders `auth`, `workspaces`, `audit`, `system`, `sessions`, `messages`, `chats`, `statuses`, `automation`, `metrics`, `settings`, `storage`, `events`, `webhooks` and `keys` talk to each other only through exported service functions. They never read each other's tables or files. For example, the maintenance sweep calls `pruneExpiredSessions` from auth and `pruneAuditLogs` from audit.
- `http`, `db`, `lib` and `config` are shared infrastructure.
- Every service function that touches workspace data takes a workspace id and enforces it in the query. A workspace id from the browser is never trusted without checking membership. A non member receives the same `not_found` as a missing workspace.
- Create a folder only when it holds working code. When a feature grows, add files with a name prefix (`session-list.ts`) instead of a sub folder.

## Database

Every table is in the Postgres schema `allov`: `users`, `workspaces`, `workspace_members`, `auth_sessions`, `login_attempts`, `audit_logs`, `system_meta`, and from 1.1.0 `sessions`, `session_credentials`, `session_leases`, `session_challenges`, `session_events`, `api_keys`, `messages`, `webhook_endpoints`, `webhook_deliveries`, and from 1.2.0 `workspace_settings`, `metrics_hourly`, `chats`, `session_contacts`, `resend_store`, `statuses`. Every owned row carries `workspace_id`. One-time steps are recorded in `schema_steps`.

The schema lives in one file, `server/db/schema-sync.ts`, applied at start. See [DATABASE.md](DATABASE.md).

## Naming conventions

| Thing                        | Name                                                         |
| ---------------------------- | ------------------------------------------------------------ |
| Repository and root folder   | `allovwapp`                                                  |
| Packages                     | `@allov/server`, `@allov/web`, `@allov/shared`               |
| Postgres schema              | `allov`                                                      |
| Session cookie               | `__Host-allov_session` over HTTPS, `allov_session` otherwise |
| CSRF header                  | `X-Allov-CSRF`                                               |
| Request id header            | `X-Allov-Request-Id`                                         |
| Reserved secret token prefix | `allov_`                                                     |

The prefix `allov_` is reserved for secret tokens. Since 1.1.0 every API key starts with it. Do not use it for anything that is not a secret token.

## Who calls the API

`http/principal.ts` turns a request into one principal: a signed in person (cookie plus CSRF, unchanged) or an API key (`Authorization: Bearer allov_...`, no cookie, no CSRF). Both belong to one workspace. A key is limited by its scopes. A person is limited by role: `read_only` cannot change anything. Keys cannot manage keys.

## Authentication in short

- Sign in: `POST /api/v1/auth/login` with Argon2id verification and a dummy hash for unknown users, so timing is similar.
- Throttling: 5 failures per 15 minutes per client address and per username. After the limit the wait grows (1, 5, 15, 60 minutes). Keys are keyed hashes, stored in `login_attempts`, so the limit is shared across instances.
- Session: random 32 byte token in an HttpOnly cookie. The database stores only its SHA-256 hash. The 6 hour limit is absolute. A revoked session is a deleted row.
- CSRF: every request other than GET, HEAD and OPTIONS needs `X-Allov-CSRF` matching the secret returned by `GET /api/v1/auth/session`.
- The dashboard keeps the CSRF secret in memory only. The one thing it may remember in the browser is whether the flow editor's steps list is collapsed (`allov.flow.steps-collapsed`). It works the same when storage is blocked, and it never stores a secret, a session or personal data there.

## Error format and codes

Every error has the same shape and a request id:

```json
{
  "error": {
    "code": "forbidden",
    "message": "Your role does not allow this action.",
    "requestId": "req_1a2b3c4d5e6f7a8b"
  }
}
```

| Code                   | Status                          | Meaning                                                 |
| ---------------------- | ------------------------------- | ------------------------------------------------------- |
| `validation_failed`    | 400 (415 for compressed bodies) | The request was not valid.                              |
| `unauthenticated`      | 401                             | Not signed in or the session ended.                     |
| `invalid_credentials`  | 401                             | Wrong username or password (the same answer for both).  |
| `csrf_failed`          | 403                             | The CSRF header is missing or wrong.                    |
| `forbidden`            | 403                             | The member's role does not allow the action.            |
| `not_found`            | 404                             | Missing, or not visible to this user.                   |
| `payload_too_large`    | 413                             | Body over 1 MB.                                         |
| `too_many_attempts`    | 429                             | Sign in paused. `Retry-After` says for how long.        |
| `rate_limited`         | 429                             | General API rate limit.                                 |
| `internal_error`       | 500                             | Unexpected failure. Details are only in the server log. |
| `database_unavailable` | 503                             | The database is not ready yet.                          |

Stack traces, SQL, file paths and library messages never reach the browser.

The general API rate limit (300 requests per minute per address, 20 for sign in) is held in memory per instance. The sign in throttle is in the database and is shared.

## How to add a module in a later version

1. Add a folder only when it will hold working code, for example `server/sessions/`.
2. Put business logic in service files (`session-service.ts`) that take the database executor and a workspace id, and enforce the workspace id in every query.
3. Put HTTP routes in a `*-routes.ts` file that exports `registerXRoutes(app, ctx)`. Guard routes with `authenticate(ctx)` and check membership and role in the service.
4. Describe request and response shapes with TypeBox in `shared/schemas.ts`.
5. Register the routes in `server/http/app.ts` inside the `/api/v1` plugin.
6. Add tables in `server/db/schema.ts` and `server/db/schema-sync.ts` with a `workspace_id` column.
7. Record important actions with `recordAudit`.
8. Add a page in `web/pages/` and a navigation item only when the page is real.
9. Add tests in `server/test/` and `web/test/`, including a workspace isolation test.

## Platform layer (1.2.0)

- **Settings** live in `workspace_settings` (one row per workspace, validated by one schema in `shared/settings.ts`, defaults in the same file). A secret (the storage key) is encrypted. Settings are cached 30 seconds, and cleared at once in the process that changed them.
- **Rate limits** are in memory (`server/http/rate-limit.ts`), counted per process: per address for public pages and sign in, per user, per API key and per session for sends. Answers carry `RateLimit-*` headers.
- **Step up confirmation**: `POST /auth/confirm` checks the password again (with the same throttle as sign in) and issues a single use token bound to one action and one target. Tokens are kept as hashes in memory for 60 seconds.
- **Live updates**: one Server Sent Events stream. The notices carry only ids. With separate API and worker processes they travel through Postgres `NOTIFY`.
- **Counters**: events are counted in memory and written to `metrics_hourly` once a minute. The overview reads that table and never scans messages.
- **Retention**: one job every hour deletes in batches of 1000 temporary data older than the hours in Settings, and expired statuses with their files. Messages, chats, contacts, webhook events and other temporary data go after `retention.temporaryHours`, statuses and their files after `retention.statusHours`, view once captures after `viewOnceHours`. There is no cap on count, only on time. Permanent: accounts, sessions, keys, webhook endpoints, audit entries, hourly counters.
- **Polling**: the sender sleeps 4 seconds when nothing is queued and wakes at once in the same process. The supervisor polls every 2 seconds only while a session is changing, otherwise every 5 seconds, and every 15 seconds with no sessions.
- **Storage**: `server/storage` signs requests with `aws4fetch` and uses path style addresses.
- **Documentation**: `/openapi.json` is generated from the route schemas by `@fastify/swagger`. `/docs` and `/llms.txt` are rendered by the server.

## Flows (1.3.0)

Shared code in `shared/flow-*.ts` holds the step catalogue, the template reader, the validator, the cron reader and the wildcard matcher, so the editor and the worker agree. The worker side is `server/flows/`:

- `flow-store`, `flow-record` and `flow-memory` hold the SQL. Tables: `flows`, `flow_executions`, `flow_runs` (runs alive now), `flow_jobs` (triggers waiting or claimed, with a unique key per flow and event), `flow_memory` and `flow_metrics_hourly` (per flow counters, a narrow table next to `metrics_hourly`).
- `flow-runner` walks the graph once in a fixed order. `flow-node-*` are the step executors. `flow-engine` starts and supervises runs, keeps one run at a time per chat of a flow, enforces the time and concurrency limits, and hands failures to the error flow.
- Events that arrive in the process that holds the sessions (messages, statuses, session changes, schedule ticks) run there. A call to a flow's web address lands in the API process, which records the trigger, and a worker claims it within two seconds.
- Triggers are recorded with `INSERT ... ON CONFLICT DO NOTHING` on `(flow_id, dedupe_key)`, so two instances or a repeated event start one run.
- Test runs and step by step notices need the flow engine in the same process as the dashboard (the default `ALLOV_ROLE=all`, or the worker).
- Inbound handling of the owner's own messages moved to `server/automation/automation-owner.ts`, and the retry counter to `server/messages/message-retries.ts`.

## Members, MCP and live runs (1.4.0)

- **Members**: `users` and `workspace_members` hold people and roles. `member_accounts` adds the "must change password" flag and who created the account. While the flag is set, `authenticatePrincipal` answers `403 password_change_required` for everything except `/auth/session`, `/auth/password` and `/auth/logout`. Member changes run in a transaction that locks the workspace row, so two owners cannot remove each other at once.
- **Destructive actions**: `requireConfirmation` accepts only the roles in `CONFIRMING_ROLES` (owner, admin), and `/auth/confirm` refuses anyone else.
- **MCP** (`server/mcp`): a stateless Streamable HTTP endpoint. Each tool is a REST call (`mcp-tools-*.ts`) made in process with `app.inject` and the caller's own key, so scopes, validation, rate limits and audit are not duplicated. An internal header with a random per process value marks these calls so audit entries get `source: mcp`. Tool input is checked with TypeBox before the call. Challenge material and one time secrets are removed from results by each tool's `clean` function.
- **Live run view**: the editor calls `POST /flows/:id/watch`, which stores a short lived row in `flow_watchers`. Any process running a flow reads it (cached for 1.5 seconds). While a flow is watched, the engine writes step states to `flow_progress`, and the editor reads `GET /flows/:id/progress` every second. A pruning step in the hourly sweep removes old rows. Pushed event notices still work in the same process.
- **Last run**: `flow_last_runs` has one row per flow, written when a live run finishes. It feeds the Flows list and the Overview card.

## Release 1.6.0

- **One schema file.** `server/db/schema-sync.ts` replaces the migration files. Section A creates what is missing and never alters; Section B is an ordered list of one-time steps recorded in `schema_steps`. See [DATABASE.md](DATABASE.md).
- **Guests.** A guest is a user with the `guest` role and one row in `guest_invites` that holds the hash of its code and its expiry. The shared sign in check (`http/auth-hook.ts`) refuses a guest for everything except reading and for credentials, people, settings, the activity log, webhooks, exports, files and streams. `members/guest-mask.ts` replaces sensitive fields in every response to a guest.
- **Number safety.** `messages/send-pacing.ts` holds the pure rules (caps, warm-up, slowdown, pause) and reads real counts from `messages`. The send loop in `message-engine.ts` calls it before every send. State that has to survive a restart is kept in `system_meta` under `warmup:`, `slowed:`, `paused:` and `keepdeleted:` keys, and the events `session.slowed_down` and `session.paused` are sent when a state changes.
- **Deleted message recovery.** `messages/message-deleted.ts` decides per session or per workspace whether the content of a deleted message is kept, counts it and purges it. Kept files expire with the normal retention.
- **Outgoing requests.** `lib/net-guard.ts` makes every outgoing request to an address someone typed, including the bucket client. See [SECURITY.md](SECURITY.md).
- **Route permissions.** `server/test/route-permissions.test.ts` checks every route and writes [ROUTES.md](ROUTES.md).

## Files

File bytes are never written to the database. Uploads and received files go to the storage bucket under `<workspace>/chat-media/<session>/<message>`, `<workspace>/statuses/` or `<workspace>/view-once/`; rows hold the key, size, type and name. Downloads are written to a temporary file with a running byte count, at most three at a time. Without a bucket an upload is held in memory until it is sent and cannot be retried; a separate API process refuses it. The "Largest file" setting (Settings, Tools) applies everywhere and never exceeds 50 MB. Stored files are served with Range support.
