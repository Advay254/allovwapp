# Changelog

## 1.1.0

Core gateway. The service now links WhatsApp numbers and sends and receives messages.

- New: sessions. Create, link (pairing code or QR), connect, disconnect, log out and delete. A worker owns every socket and holds a 45 second lease per session, so two instances never run the same number.
- New: encrypted credential storage. One row per key, AES-256-GCM with a key derived from `ENCRYPTION_KEY`, batched reads, one ordered write queue per session. Credentials are deleted only on log out, delete, a 401 from WhatsApp, or when linking starts on an unlinked session.
- New: reconnect rules. Backoff from 5 seconds to 5 minutes with jitter. Codes 401, 403 and 440 stop reconnecting. 515 restarts at once. Sessions start 20 to 60 seconds apart after a restart. Every status change is stored with its reason and shown as history, with a sentence when drops are evenly spaced.
- New: messages. Text, image, document and audio, by URL or as an upload. Inbound messages are stored, view once messages keep metadata only. Delivery states are tracked. Idempotency-Key header.
- New: sending safety rules ported from the older gateway: warm-up limits by number age, cold outreach limits, pacing, duplicate and bulk blocks.
- Changed: deployment is described for any host. `render.yaml` stays as an optional Render Blueprint. `BASE_URL` falls back to an address exposed by Render, Railway or Fly, then to a local guess with a warning.
- New: API keys with scopes. Only a hash is stored. Shown once.
- New: signed webhooks (`X-Allov-Signature`), events stored first, up to 8 attempts with backoff, manual replay. Private network addresses are refused.
- New: dashboard screens for Sessions, Messages, API keys and Webhooks.
- New: retention job for session history, messages and webhook events. New settings: `MAX_SESSIONS`, `SESSION_EVENT_RETENTION_DAYS`, `MESSAGE_RETENTION_DAYS`, `MAX_MEDIA_MB`.
- Changed: two existing test expectations that encoded the 1.0.1 state (one migration, two navigation items) now expect the 1.1.0 state.
- Not verified when this version was written: the sandbox had no network, so `npm install`, type checking, the test run and the build were not run. See the delivery notes.

## 1.0.1

Verification release. No new features.

- Fixed: the compiled server crashed on start because the `pg` package was imported by name under plain Node ESM. Tests did not catch it because they run through Vitest.
- Fixed: compressed request bodies now get 415 and oversized bodies get 413 even while the database is still connecting (they used to get 503).
- Fixed: the worker now runs the most overdue job first, so one always-due job cannot starve the others.
- Fixed: type errors in `server/http/app.ts` (logger type) and a Vitest and Vite version mismatch (Vitest is now 3.2.4).
- Added `package-lock.json`, a root `postinstall` that builds everything, and `render.yaml`. Render's default `npm install` and `npm start` now work with no build or start command typed.
- `BASE_URL` is now optional. It falls back to `RENDER_EXTERNAL_URL`, then to `http://localhost:PORT` with a warning.
- Verified for real: 50 of 50 server tests (19 against a real Postgres 16), 4 of 4 web tests, production build, clean install with `NODE_ENV=production`, and a live start.

## 1.0.0

Foundation release.

- Monorepo with npm workspaces: `@allov/server`, `@allov/web`, `@allov/shared`.
- Fastify API with TypeBox validated requests and responses, one stable error shape and a request id on every response.
- PostgreSQL through Drizzle ORM. Every table lives in the `allov` schema. Migrations run at start inside an advisory lock.
- The server listens before the database is ready. `/health` always answers 200 and reports the database state.
- Owner account created from the environment. Changing `ADMIN_PASSWORD` updates the hash and signs out every session.
- Sign in with Argon2id, database backed throttling with growing waits, 6 hour sessions stored as hashes, CSRF header on every state changing request.
- Workspaces with roles (owner, admin, developer, read_only), workspace rename, audit log.
- Worker role with an hourly maintenance sweep.
- React dashboard with a public page, sign in, Overview, Settings (workspace and security) and a 404 page. One light theme.
- Deployment guide for Render and documentation of every environment variable.
