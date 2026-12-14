# AllovWapp

One gateway. Every integration.

AllovWapp, by Allovity, is becoming a WhatsApp developer platform that connects messaging sessions to applications through a REST API and a dashboard. Version 1.4.1 adds a contacts table, a model list for AI steps, info buttons, safer attachments, a chat screen with names and group senders, a one panel flow editor and file storage outside the database. Version 1.4.0 adds team members, MCP for AI tools, an n8n node and a Docker setup. Version 1.3.0 added Flows, a visual automation builder with an AI reply step (see `docs/FLOWS.md`). Version 1.2.0 turned the gateway into a platform: a live dashboard with chats, statuses and an overview, per session automation, human like sending, step up confirmation for destructive actions, editable limits and generated API documentation at `/docs`. See `docs/GATEWAY.md` for how it works and `docs/API.md` for the REST API.

## More

- `docs/MEMBERS.md`: team members and roles.
- `docs/MCP.md`: connect AI assistants.
- `docs/DOCKER.md`: run with Docker Compose.
- `n8n/README.md`: the n8n nodes.

## Deploy

AllovWapp is one Node.js 22 process plus a PostgreSQL database, and runs on any host that keeps a process running and provides HTTPS.

```
npm install     # installs and builds everything
npm start       # starts the service (set the environment variables first)
```

Set at least `DATABASE_URL`, `ENCRYPTION_KEY`, `ADMIN_USERNAME` and `ADMIN_PASSWORD`, use `/health` as the health check, then open `/app/login`. A `render.yaml` Blueprint is included for Render. Steps for other hosts, a plain server, recovery and rollback are in `docs/DEPLOYMENT.md`.

## Environment variables

| Variable            | Required | Meaning                                                                                         |
| ------------------- | -------- | ----------------------------------------------------------------------------------------------- |
| `DATABASE_URL`      | yes      | Postgres connection string. Any `sslmode` in it is ignored.                                     |
| `DATABASE_SSL`      | no       | `require` (default), `verify` or `off`.                                                         |
| `DATABASE_CA_CERT`  | no       | CA certificate for `DATABASE_SSL=verify`.                                                       |
| `DATABASE_POOL_MAX` | no       | Default 5.                                                                                      |
| `ENCRYPTION_KEY`    | yes      | At least 32 characters. Never change it after first use.                                        |
| `ADMIN_USERNAME`    | yes      | Username of the first owner account.                                                            |
| `ADMIN_PASSWORD`    | yes      | Owner password, at least 12 characters. Changing it and redeploying resets access.              |
| `ADMIN_PATH`        | no       | Private path prefix for sign in and dashboard. Default `/app`.                                  |
| `BASE_URL`          | no       | Public URL of the service. Set it when you use your own domain or the host does not expose one. |
| `PORT`              | no       | Default 3000.                                                                                   |
| `ALLOV_ROLE`        | no       | `all` (default), `api` or `worker`.                                                             |
| `LOG_LEVEL`         | no       | `warn` (default), `error`, `info`, `debug`.                                                     |

Details and examples: `docs/ENVIRONMENT.md`.

## Confirm it worked

On a healthy start the logs contain these lines, in this order:

1. `AllovWapp 1.4.1 listening on port <port>`
2. `Database connected`
3. `Migrations applied: <count>` (or `Migrations up to date` on later starts)
4. `Owner account ready`

Then `<your public address>/health` answers with `status: ok` and `database: ready`.

## Repository layout

```
allovwapp/
  package.json  .node-version  .npmrc  .env.example  .gitignore
  README.md  CHANGELOG.md  eslint.config.js  .prettierrc.json
  docs/         DEPLOYMENT.md  ENVIRONMENT.md  ARCHITECTURE.md  BRAND.md
  migrations/   SQL migrations (and meta/_journal.json)
  server/       Fastify API and worker (config, db, http, lib, auth, workspaces, audit, system, test)
  web/          React dashboard (pages, components, lib, styles, public, test)
  shared/       Types, schemas and constants used by both
```

License: to be decided by the owner

## License

AllovWapp is source available under the Elastic License 2.0. You may use, change and share it, but you may not offer it to others as a hosted or managed service. See `LICENSE` and `docs/LICENSING.md`. Contributions are welcome, see `CONTRIBUTING.md`.
