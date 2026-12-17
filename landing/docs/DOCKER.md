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

## Volumes and environment

- `allov-db` holds the PostgreSQL data (`/var/lib/postgresql/data` in the `db` service). Nothing else is stored on disk by the app; files go to the bucket you set under Settings.
- The `app` service reads `.env` and sets `DATABASE_URL` and `DATABASE_SSL=off` itself. Every variable is described in [ENVIRONMENT.md](ENVIRONMENT.md).
- The port is `PORT` (default 3000) on the host and 3000 in the container.

## Health

The image checks `/health` every 30 seconds with a 40 second start period. `docker compose ps` shows `healthy` once the schema is up to date and the database answers. If it stays `starting` or turns `unhealthy`, run `docker compose logs app`.

## Update

```
git pull
docker compose up -d --build
```

The schema updates itself on start ([DATABASE.md](DATABASE.md)). Back up the database first:

```
docker compose exec db pg_dump -U allov allov > backup.sql
```

## Stop

`docker compose down` keeps the data. `docker compose down -v` also deletes the `allov-db` volume and everything in it.

## Not tested here

The compose file and Dockerfile were checked by reading and cross-checking variables and files, but the image was not built or run in the environment where this release was written. If a step fails, the logs show why, and [TROUBLESHOOTING.md](TROUBLESHOOTING.md) lists the usual causes.
