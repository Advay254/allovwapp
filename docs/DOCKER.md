# Running with Docker

The repository has a `Dockerfile` and a `docker-compose.yml` that starts AllovWapp with its own Postgres.

```
cp .env.example .env      # then set ENCRYPTION_KEY, ADMIN_USERNAME, ADMIN_PASSWORD and POSTGRES_PASSWORD
docker compose up -d
```

Open `http://localhost:3000/app` and sign in. Compose sets `DATABASE_URL` to the bundled database and `DATABASE_SSL=off` (a private network), so the values for those two in `.env` are ignored.

## What the image does

- Builds in one stage and runs in a second one with only production dependencies and compiled files.
- Runs as the unprivileged `node` user and listens on `PORT` (3000).
- Has a health check on `/health`. The container reports healthy once the schema is up to date and the database answers.
- Runs `ALLOV_ROLE=all` by default. Set `ALLOV_ROLE=api` on web containers and `ALLOV_ROLE=worker` on one worker container to split them.

## Keep in mind

- Never change `ENCRYPTION_KEY` after first use. Stored secrets cannot be read without it.
- Put HTTPS in front (a reverse proxy or your platform) and set `BASE_URL` to the public address.
- Back up the `allov-db` volume. It holds everything.
- This setup was written without a Docker engine to test it in. Build it once on your machine and tell us if a step fails.
