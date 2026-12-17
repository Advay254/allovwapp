# Deploying AllovWapp

AllovWapp is one Node.js process plus a PostgreSQL database. It runs anywhere that can run Node 22, reach Postgres and put HTTPS in front of the service. This guide describes the host independent steps first, then short notes for common setups.

## Requirements

- Node.js 22 (pinned in `.node-version` and `package.json`).
- A PostgreSQL database. The app creates its own tables in a schema called `allov`, so a database that already holds other applications is fine.
- A host that keeps the process running all the time. WhatsApp sessions are live connections. A host that puts the service to sleep when idle, or that runs it only per request, will disconnect the sessions. Use an always on plan.
- HTTPS in front of the service, from the platform or a reverse proxy. Session cookies are marked Secure when the public address starts with `https://`.

## Install, build and start

These two commands are all the service needs, on any host:

```
npm install     # installs dependencies and builds the shared package, the server and the dashboard
npm start       # starts the service from the repository root
```

`npm install` runs the build as a post install step. The repository's `.npmrc` makes sure development dependencies are installed even when `NODE_ENV=production`, because the build needs them. If your host runs a separate build step, `npm install` or `npm run build` both work.

The service listens on `PORT` (default 3000) and answers `GET /health` with HTTP 200 as soon as it is up. Use that path for the platform health check.

## Configuration

Four values are required. Everything else has a default. The full list is in `ENVIRONMENT.md` and `.env.example`.

| Name             | Meaning                                                                                    |
| ---------------- | ------------------------------------------------------------------------------------------ |
| `DATABASE_URL`   | PostgreSQL connection string.                                                              |
| `ENCRYPTION_KEY` | At least 32 characters, 64 random hex characters is best. Never change it after first use. |
| `ADMIN_USERNAME` | Username of the first owner account.                                                       |
| `ADMIN_PASSWORD` | At least 12 characters, 16 or more is better.                                              |

`BASE_URL` is optional. Set it to the public address (for example `https://gateway.example.com`) when you use your own domain. When it is missing, the service tries an address that Render, Railway or Fly expose in the environment, and otherwise falls back to `http://localhost:PORT` with a warning in the log.

Generate an encryption key with, for example, `openssl rand -hex 32`. Keep these values secret and out of the repository.

## Hosting notes

### Render

The repository contains a `render.yaml` Blueprint. In the Render dashboard choose New, then Blueprint, pick the repository and enter `DATABASE_URL`, `ADMIN_USERNAME` and `ADMIN_PASSWORD`. Render generates `ENCRYPTION_KEY` and the rest use defaults. Alternatively create a Web Service by hand: leave the build command at `npm install` and the start command at `npm start`, set the health check path to `/health`, and add the four required values. Use an always on instance type.

### Other platforms (Railway, Fly.io, Heroku style, container hosts)

Use the same two commands (`npm install`, `npm start`), set the health check to `/health`, add the four required values and set `NODE_VERSION` or the platform's equivalent to 22 if it does not read `.node-version`. Only the Render Blueprint ships in the repository.

### Your own server or VPS

Install Node 22, clone the repository, run `npm install`, export the environment values and run `npm start` under a process manager (systemd, pm2 or similar) so it restarts on failure. Put a reverse proxy such as Nginx or Caddy in front for HTTPS and forward to `PORT`. Set `BASE_URL` to the public address.

## Database notes

- If you use a connection pooler, choose session mode (usually port 5432). Transaction mode is not supported.
- `DATABASE_SSL` controls encryption. The default `require` encrypts without checking the certificate and works with most managed providers. Use `verify` with `DATABASE_CA_CERT` to check the certificate. Use `off` only on a private network.
- Any `sslmode` or `ssl` text inside `DATABASE_URL` is ignored on purpose. Use `DATABASE_SSL` instead.
- The database schema is updated automatically at start under a lock ([DATABASE.md](DATABASE.md)).

## First start and confirmation

A healthy start logs these lines in order:

```
AllovWapp <version> listening on port 3000
Database connected
Database schema updated: ...
Owner account ready
```

On later starts the third line reads `Database schema is up to date`. If the database is slow, the service still goes live first and keeps connecting in the background. `GET /health` shows the state: `database` is `connecting`, `ready` or `error` with a short reason.

## First sign in

Open `<your public address>/app/login` (or your `ADMIN_PATH` followed by `/login`) and sign in with `ADMIN_USERNAME` and `ADMIN_PASSWORD`. Sessions last 6 hours. After 5 failed attempts sign in pauses, first for 1 minute, then 5, 15 and 60 minutes on repeated failures.

## Recover access

To reset the owner password or sign everyone out, change `ADMIN_PASSWORD` in the environment and restart the service. On start the app updates the stored password hash and signs out every session, and logs `Owner password updated from the environment and all sessions were signed out`. This works for the account named in `ADMIN_USERNAME`.

## Roll back

Redeploy the previous version with your platform's rollback or by checking out the earlier tag. This version only adds to the database or relaxes a constraint, so an older version keeps working with it. Do not change `ENCRYPTION_KEY` when rolling back.

## Running API and worker separately (optional)

By default one process runs everything (`ALLOV_ROLE=all`). You can run two services from the same repository: one with `ALLOV_ROLE=api` for HTTP, and one with `ALLOV_ROLE=worker` for WhatsApp connections, message sending, webhook delivery and maintenance. Both need the same `DATABASE_URL` and `ENCRYPTION_KEY`. Leases in the database make sure only one worker runs each session.

## Troubleshooting

| You see                                                        | Meaning                                                                      |
| -------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `AllovWapp cannot start. X is required`                        | Variable `X` is missing or empty. Add it and restart.                        |
| `ENCRYPTION_KEY is too weak`                                   | Use at least 32 characters with some variety.                                |
| `/health` shows `database: error` with `authentication failed` | The username or password in `DATABASE_URL` is wrong.                         |
| `/health` shows `secure connection failed`                     | Try `DATABASE_SSL=require`, or check `DATABASE_CA_CERT` when using `verify`. |
| Sign in page shows a banner about the database                 | The database is not ready yet. The service keeps retrying.                   |
| Sessions disconnect when the service is idle                   | The host is putting the service to sleep. Use an always on plan.             |

## Storage for statuses and view once files (optional)

Status pictures and videos are kept in an S3 compatible bucket you own (Cloudflare R2, Backblaze B2, MinIO, AWS S3). Create a bucket and an access key that can read, write and delete in it, then enter the endpoint, bucket, region, key id and secret in Settings, Storage, and press Test the bucket. The same bucket keeps view once files, chat files and your uploads until they expire; no file is written to the database. Without a bucket statuses are still listed but their files are not kept, view once messages are not saved, and a failed send of an uploaded file cannot be retried. Files are served through this service, so the bucket can stay private.

## Two processes (optional)

With `ALLOV_ROLE=api` and `ALLOV_ROLE=worker` as separate processes, live updates travel through Postgres (`LISTEN` and `NOTIFY`). Sending, webhooks and statuses work. Actions that need the live WhatsApp socket (reactions, edits, deleting a message, read receipts, downloading a received file) are answered by the process that holds the connection, so they need the default single process. Settings, API key and rate limit caches refresh within 30 seconds in the other process.
