# Contributing to AllovWapp

Contributions are welcome through pull requests. Thank you for taking the time.

## Set up locally

You need Node.js 22 and a PostgreSQL database that you do not mind losing (the tests drop and recreate the `allov` schema in it).

```
git clone <repository-url> allovwapp
cd allovwapp
npm install
createdb allov_dev
```

Create a `.env` file as described in [docs/GETTING-STARTED.md](docs/GETTING-STARTED.md) and [docs/ENVIRONMENT.md](docs/ENVIRONMENT.md), then start the service with `node --env-file=.env server/dist/main.js`. `npm install` builds the server and the dashboard. After you change code, run `npm run build` again.

## Commands

| Command                | What it does                                                                   |
| ---------------------- | ------------------------------------------------------------------------------ |
| `npm run typecheck`    | Type checks every workspace.                                                   |
| `npm run lint`         | ESLint over the whole repository.                                              |
| `npm run format`       | Checks formatting with Prettier. `npx prettier --write <files>` fixes it.      |
| `npm test`             | Runs the server and web tests. Set `TEST_DATABASE_URL` for the database tests. |
| `npm run build`        | Production build of the shared code, server, dashboard and SDK.                |
| `npm run docs:check`   | Checks every Markdown link, heading link and file path written in the docs.    |
| `npm run landing:docs` | Copies `docs/` into `landing/docs/` for the public page.                       |
| `npm run notices`      | Rebuilds `THIRD_PARTY_NOTICES.md` from the installed dependencies.             |

## Run the tests

```
export TEST_DATABASE_URL=postgresql://user:password@localhost:5432/allov_test
npm test
```

Without `TEST_DATABASE_URL` the database tests are skipped, and the summary says how many. Run them with it set before you open a pull request. Tests that add or change a route also update `docs/ROUTES.md`: run `WRITE_ROUTE_TABLE=1 npm test` once and review the diff.

## Code style

Prettier and ESLint decide formatting and most style questions. Beyond that, follow the repository rules below.

## The database schema file

The whole database is one file, `server/db/schema-sync.ts`, applied at every start. Add tables, columns and indexes there and add the same columns to the typed definitions in `server/db/schema*.ts`. A test fails when they disagree. Renames, drops and data changes go in as one-time steps. Read [docs/DATABASE.md](docs/DATABASE.md) before you change it.

## Propose a change

1. For anything larger than a small fix, open an issue first so the idea can be discussed before you spend time on it.
2. Make your change in a branch, keep it focused, and add or update tests and the matching docs.
3. Run the commands above and say what you ran in the pull request description.
4. Read `docs/ARCHITECTURE.md` for how the code is laid out and `docs/SECURITY.md` for the rules every change must keep.

## Report a bug

Open an issue in the repository. Say what you did, what you expected, what happened, the version from `/health` and how you run the service (Docker or Node.js). Never paste your `ENCRYPTION_KEY`, API keys, webhook secrets, passwords or a connection string. The log hides most secrets, but check before you paste it.

## Report a security problem

Do not open a public issue. Follow [SECURITY.md](SECURITY.md).

## License of your contribution

AllovWapp is source available under the Elastic License 2.0 (see `LICENSE` and `docs/LICENSING.md`). By sending a contribution you agree that:

- your contribution is licensed under the same license as the project, and
- you grant the project owner the right to relicense your contribution, including under other terms, now or later.

If you cannot agree to this, please do not send a contribution.

## Sign your commits

Every commit needs a sign-off line that says you wrote the change, or have the right to send it:

```
Signed-off-by: Your Name <you@example.com>
```

`git commit -s` adds it for you.

## Repository rules

- Keep each file to one responsibility and under about 300 lines. Group files by name prefix, at most two folders below the repository root.
- Routes stay thin. Logic lives in services and SQL lives in one place per feature.
- No circular imports and no dead code.
- Copy and documentation avoid emojis and em dashes, and use plain language.
- Secrets are encrypted and never returned. Every tunable value lives in the workspace settings and is edited in the dashboard.
- Schema changes go in `server/db/schema-sync.ts`. See [docs/DATABASE.md](docs/DATABASE.md). Applied one-time steps are never edited.
