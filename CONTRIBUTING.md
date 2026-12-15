# Contributing to AllovWapp

Contributions are welcome through pull requests. Thank you for taking the time.

## Before you start

- Read `docs/ARCHITECTURE.md` for how the code is laid out and `docs/SECURITY.md` for the rules every change must keep.
- For anything larger than a small fix, open an issue first so the idea can be discussed before you spend time on it.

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
- Run `npm run typecheck`, `npx eslint .`, `npx prettier --check` on the files you touched, `npm test` and `npm run build` before you open the pull request, and say what you ran in the description.
