# Changelog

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
