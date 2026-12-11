# Environment variables

All configuration is read in one place (`server/config/index.ts`) and checked when the service starts. A missing or invalid required value stops the start with one message that names the variable. Weak optional settings only print a warning. Secret values are never logged.

| Variable            | Required | Meaning                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`      | yes      | Postgres connection string. Must start with `postgresql://` or `postgres://`.                                                                                                                                                                                                                                                                                                                                     |
| `DATABASE_SSL`      | no       | `require` (default): encrypted, certificate not verified. `verify`: encrypted and verified, using `DATABASE_CA_CERT` when set. `off`: no encryption.                                                                                                                                                                                                                                                              |
| `DATABASE_CA_CERT`  | no       | CA certificate used when `DATABASE_SSL=verify`. Accepts the PEM as is, the PEM on one line with `\n` between lines, or base64.                                                                                                                                                                                                                                                                                    |
| `DATABASE_POOL_MAX` | no       | Maximum database connections, 1 to 50. Default 5.                                                                                                                                                                                                                                                                                                                                                                 |
| `ENCRYPTION_KEY`    | yes      | At least 32 characters with some variety (64 hex characters recommended). It keys the sign in throttle hashes and encrypts stored WhatsApp credentials, challenges and webhook secrets (AES-256-GCM, key derived with HKDF). **Never change it after first use.** If it changes, stored credentials cannot be read and every session must be linked again. The service refuses to start if it is missing or weak. |
| `ADMIN_USERNAME`    | yes      | Username of the first owner account. 3 to 64 letters, digits, dots, underscores, at signs or hyphens. Stored in lowercase.                                                                                                                                                                                                                                                                                        |
| `ADMIN_PASSWORD`    | yes      | Owner password. At least 12 characters. A warning appears below 16. Changing it and redeploying resets the stored password and signs out all sessions.                                                                                                                                                                                                                                                            |
| `ADMIN_PATH`        | no       | Private path prefix for the sign in page and dashboard. Lowercase letters, digits, hyphens, underscores, up to three segments. Default `/app`. It cannot start with `api`, `assets` or `health`.                                                                                                                                                                                                                  |
| `BASE_URL`          | no       | Public address of the service. Used for canonical links, the sitemap and the cookie Secure decision. When missing, an address exposed by Render, Railway or Fly is used (`RENDER_EXTERNAL_URL`, `RAILWAY_PUBLIC_DOMAIN`, `FLY_APP_NAME`), and failing that `http://localhost:PORT` with a warning. Set it for a custom domain or any other host.                                                                  |
| `PORT`              | no       | Port to listen on. Default 3000. Many platforms set this themselves.                                                                                                                                                                                                                                                                                                                                              |
| `ALLOV_ROLE`        | no       | `all` (default), `api` or `worker`.                                                                                                                                                                                                                                                                                                                                                                               |
| `LOG_LEVEL`         | no       | `warn` (default), `error`, `info`, `debug`. The start up lines in the deployment guide always print.                                                                                                                                                                                                                                                                                                              |
| `MAX_SESSIONS`      | no       | Largest number of sessions (linked phones) the service allows, 1 to 50. Default 3. `MAX_CONNECTIONS`, the name the older gateway used, is read as a fallback.                                                                                                                                                                                                                                                     |
| `MAX_MEDIA_MB`      | no       | Largest file that can be sent, in megabytes, 1 to 100. Default 16. Applies to downloads by URL and to uploads.                                                                                                                                                                                                                                                                                                    |
| `FFMPEG_PATH`       | no       | Where ffmpeg is. Only animated stickers made from videos need it. Default: `ffmpeg` on the PATH. The Docker image includes it. Picture stickers never need it.                                                                                                                                                                                                                                                    |
| `COBALT_API_URL`    | no       | Address of a Cobalt server. The Download tool step in Flows uses it to get videos and audio from social media links. Empty turns the tool off.                                                                                                                                                                                                                                                                    |
| `COBALT_API_KEY`    | no       | Sent to the Cobalt server as `Authorization: Api-Key`, when that server asks for one.                                                                                                                                                                                                                                                                                                                             |

## Examples

Minimal:

```
DATABASE_URL=postgresql://user:secret@db.example.com:5432/postgres
ENCRYPTION_KEY=9f2c1d7a5b8e4c3f0a6d9b2e7c1f4a8d3b5e0c9a7f1d2b6e8c4a0f3d5b7e9c1a
ADMIN_USERNAME=owner
ADMIN_PASSWORD=a-long-password-you-will-remember
# BASE_URL=https://gateway.example.com (optional)
```

Private dashboard path and verified TLS:

```
ADMIN_PATH=/console-x7
DATABASE_SSL=verify
DATABASE_CA_CERT=-----BEGIN CERTIFICATE-----\nMIID...\n-----END CERTIFICATE-----
```

## Tests

| Variable            | Meaning                                                                                                                                                          |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TEST_DATABASE_URL` | Enables the integration tests. Point it at an empty, disposable database. The tests drop the `allov` schema. When unset, those tests are skipped with a message. |
| `TEST_DATABASE_SSL` | `require`, `verify` or `off`. Default `off` for tests.                                                                                                           |

## Kept in the dashboard

Retention, rate limits, sending pace, the duplicate and bulk rules, the storage bucket, flow limits and the AI endpoint are edited in the dashboard under Settings and kept in the database, not in the environment. The defaults are 25 hours for messages, chats, webhook events and saved flow runs, 48 hours for statuses and 90 days for audit entries.
