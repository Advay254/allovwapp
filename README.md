# AllovWapp

One gateway. Every integration.

AllovWapp, by Allovity, is a self-hosted WhatsApp gateway. It links your own number and gives you a dashboard, a REST API, webhooks, flows, MCP for AI assistants and n8n nodes.

## Start here

**[docs/GETTING-STARTED.md](docs/GETTING-STARTED.md)** takes you from nothing to a linked number sending a first message, on Docker or plain Node.js, with what to expect after each step. If something goes wrong, see [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md).

## Everything else

- [docs/ENVIRONMENT.md](docs/ENVIRONMENT.md): every environment variable.
- [docs/API.md](docs/API.md) and [docs/GATEWAY.md](docs/GATEWAY.md): the REST API and webhooks. The running service also serves `/docs` and `/openapi.json`.
- [docs/ROLES.md](docs/ROLES.md) and [docs/MEMBERS.md](docs/MEMBERS.md): team members, roles and guests.
- [docs/NUMBER-SAFETY.md](docs/NUMBER-SAFETY.md) and [docs/DELETED-MESSAGES.md](docs/DELETED-MESSAGES.md).
- [docs/MCP.md](docs/MCP.md), [n8n/README.md](n8n/README.md) and [docs/FLOWS.md](docs/FLOWS.md): automation.
- [docs/DOCKER.md](docs/DOCKER.md), [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md), [docs/DATABASE.md](docs/DATABASE.md), [docs/SECURITY.md](docs/SECURITY.md), [docs/ROUTES.md](docs/ROUTES.md), [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
- [CHANGELOG.md](CHANGELOG.md), [docs/RELEASE.md](docs/RELEASE.md), [CONTRIBUTING.md](CONTRIBUTING.md), [SECURITY.md](SECURITY.md) (how to report a problem) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## The short version

```
npm install                                   # installs and builds everything
node --env-file=.env server/dist/main.js      # starts the service
```

Set at least `DATABASE_URL`, `ENCRYPTION_KEY`, `ADMIN_USERNAME` and `ADMIN_PASSWORD` first, use `/health` as the health check, then open `/app/login`. A `render.yaml` Blueprint is included for Render. On a healthy start the log shows `listening on port`, `Database connected`, `Database schema updated` (or `Database schema is up to date`) and `Owner account ready`.

## Repository layout

```
allovwapp/
  package.json  .node-version  .npmrc  .env.example  .gitignore
  README.md  CHANGELOG.md  eslint.config.js  .prettierrc.json
  docs/         GETTING-STARTED.md  TROUBLESHOOTING.md  ENVIRONMENT.md  API.md  and the rest
  server/       Fastify API and worker (config, db, http, lib, auth, workspaces, audit, system, test)
  web/          React dashboard (pages, components, lib, styles, public, test)
  shared/       Types, schemas and constants used by both
```

## Landing page

A public page about AllovWapp lives in `landing/`. It is plain HTML and CSS with one small inline script (tabs, Copy), no framework and no build step, and it loads nothing from other sites.

To publish it, upload the whole `landing/` folder to any static host (Cloudflare Pages, Netlify, GitHub Pages, an S3 bucket or your own web server). Before you do, change the `canonical` address in `landing/index.html` to your own address. `landing/_headers` holds the Content Security Policy for hosts that read that file. The same policy is also in the page as a meta tag. If you edit the page's inline style or script, the policy hashes must be recomputed. The app itself does not serve this folder.

## License

AllovWapp is source available under the Elastic License 2.0. You may use, change and share it, but you may not offer it to others as a hosted or managed service. See `LICENSE` and `docs/LICENSING.md`. Contributions are welcome, see `CONTRIBUTING.md`.
