# Security

## Who can call what

Every route under `/api/v1` is checked in the route itself. Signed in people use the session cookie and the CSRF header on writes. API keys use `Authorization: Bearer` and need the scope shown. A signed in person with the role Read only can read but not write. Every query is limited to the workspace of the caller.

| Routes                                                                                                                                                                    | Guard          | Role or scope                                        | Notes                                                                                                |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- | ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `GET /health`, `/`, `/docs`, `/docs.css`, `/openapi.json`, `/api/v1/openapi.json`, `/llms.txt`, `/robots.txt`, `/sitemap.xml`                                             | public         | none                                                 | Limited per address. Contain no secret or internal detail.                                           |
| `POST /auth/login`                                                                                                                                                        | public         | none                                                 | Existing throttle plus a per address limit (10 a minute by default).                                 |
| `GET /auth/session`, `POST /auth/logout`, `GET` and `DELETE /auth/sessions`                                                                                               | sign in        | any                                                  | Signing out other browsers only affects the caller's own account.                                    |
| `POST /auth/confirm`                                                                                                                                                      | sign in        | owner or admin                                       | Check the person's own password with the same Argon2 verify and throttle as sign in. Others get 403. |
| `POST /auth/password`                                                                                                                                                     | sign in        | any                                                  | Same checks. Also the only write a member with a temporary password may make.                        |
| `GET /profile`                                                                                                                                                            | sign in only   | any                                                  | The person's own account.                                                                            |
| `GET`, `POST /members`, `PATCH`, `POST .../disable`, `.../enable /members/:id`                                                                                            | sign in only   | owner or admin (admin: developer and read only only) | Never for API keys.                                                                                  |
| `POST /members/:id/reset-password`, `DELETE /members/:id`                                                                                                                 | sign in only   | owner or admin plus a confirmation token             |                                                                                                      |
| `POST /mcp`                                                                                                                                                               | key only       | any key, tools follow its scopes                     | Refused when MCP is off in Settings. The dashboard cookie is never accepted.                         |
| `GET /flows/overview`, `GET /flows/:id/progress`                                                                                                                          | sign in or key | `flows:read`                                         |                                                                                                      |
| `GET /sessions`, `/sessions/:id`, `/capabilities`, `/link`, `/events`, `/automation`                                                                                      | sign in or key | `sessions:read`                                      |                                                                                                      |
| `POST /sessions`, `/sessions/:id/link`, `/connect`, `PUT /automation`, `DELETE /link`                                                                                     | sign in or key | `sessions:write`, writer role                        |                                                                                                      |
| `POST /sessions/:id/disconnect`, `/logout`, `DELETE /sessions/:id`                                                                                                        | sign in only   | writer role plus a confirmation token                | API keys get 403 `dashboard_only`.                                                                   |
| `POST /sessions/:id/messages`, `/upload`, reactions, edits, deletes, read, presence                                                                                       | sign in or key | `messages:send`, writer role                         | Limited per session. Duplicate and bulk rules apply to sends.                                        |
| `GET /messages`, `/messages/:id`, `/chats`, `/chats/messages`, `/statuses`, `/statuses/:id/file`, `/view-once`, `/view-once/:id/file`, `/overview`, media, `contacts.csv` | sign in or key | `messages:read`                                      |                                                                                                      |
| `GET /api-keys`, `POST /api-keys`                                                                                                                                         | sign in only   | writer role to create                                | The secret is shown once. Only a hash is stored.                                                     |
| `DELETE /api-keys/:id`                                                                                                                                                    | sign in only   | writer role plus a confirmation token                |                                                                                                      |
| `GET`, `POST`, `PATCH /webhooks`, deliveries, replay, test                                                                                                                | sign in or key | `webhooks:manage`                                    |                                                                                                      |
| `DELETE /webhooks/:id`                                                                                                                                                    | sign in only   | writer role plus a confirmation token                |                                                                                                      |
| `GET /settings`                                                                                                                                                           | sign in only   | any                                                  | Secrets are never returned, only whether one is stored.                                              |
| `PATCH /settings`, `POST /settings/storage/test`                                                                                                                          | sign in only   | writer role                                          |                                                                                                      |
| `POST /data/purge`                                                                                                                                                        | sign in only   | writer role plus a confirmation token                |                                                                                                      |
| `GET /events`                                                                                                                                                             | sign in or key | any                                                  | Notices carry ids only. At most 20 streams per workspace.                                            |
| `GET /workspaces/:id`, `/audit`, `PATCH /workspaces/:id`, `GET /system/status`                                                                                            | sign in        | as before                                            |                                                                                                      |

## Confirmation tokens

A destructive action needs a single use token from `POST /auth/confirm`. The token is bound to the person, the action and the target, lives 60 seconds and is kept only as a hash in memory of the instance that issued it. Each confirmation and each failure is written to the audit log with the action name and never the password.

## Outbound network safety

One function (`assertPublicUrl` and `guardedRequest` in `server/lib/net-guard.ts`) refuses private, loopback, link local and cloud metadata addresses. It is used for webhook addresses, media URLs and the storage endpoint. Webhook and media requests connect to the address that was checked. The storage client uses the library's own fetch, so for the bucket the check happens before each use and the connection is not pinned to the checked address.

## Other controls

- Passwords use Argon2. Cookies are HttpOnly with SameSite, writes need the CSRF header.
- API keys are found by prefix and compared by hash in constant time. The lookup is cached for 30 seconds, and a revoked key stops working at once in the process that revoked it and within 30 seconds elsewhere.
- Credentials of WhatsApp sessions and the storage secret are encrypted with AES-256-GCM, bound to their row.
- Logs redact authorization headers, cookies, credentials, secrets, QR codes and pairing codes.
- Settings, audit entries and error answers never contain secrets.
- WhatsApp may restrict accounts that send unwanted messages. Following the law and the WhatsApp terms is the responsibility of the operator.

## Flows (1.3.0)

- Templates read data and never run code. Pattern matching has no regular expression engine, and its inputs are length limited.
- HTTP and AI steps reuse the guarded request code: addresses are resolved and checked, redirects are checked again, and private, loopback, link local and metadata ranges are refused. The AI endpoint alone may be allowed onto a private network, with a password check, and metadata and reserved ranges stay blocked even then.
- Flow secrets and the AI key are sealed with the same key box as other secrets, are never returned, and are removed from stored run data and error messages. Audit entries name secrets but never hold values.
- A webhook flow's address holds 192 bits of randomness, is stored only as a hash, is compared in constant time, and answers 404 for any mistake. It is rate limited per flow.
- API keys cannot delete flows or clear flow memory.
- Runs are bounded by steps, time, concurrency, call depth and memory sizes, all editable in Settings, so a loop or a slow server cannot take the worker down. A repeated event starts one run through a unique key in the database.

## Members and MCP (1.4.0)

- Passwords: a new member gets a random 16 character temporary password, generated with the system's secure random source, hashed with Argon2 and shown once. It is not logged, audited or returned again. A temporary password only allows a password change.
- Confirmation tokens are issued only to owners and admins, for their own password, one action and one target.
- Disabling, resetting and removing a member ends all of that person's sessions. A disabled person cannot sign in.
- The last active owner and the owner from the environment cannot be removed, disabled or demoted. Nobody changes their own role.
- MCP accepts API keys only, shows only the tools the key's scopes allow, never returns pairing codes, QR codes, signing secrets or secret webhook addresses, and cannot reach routes that need a password.
- The in process calls MCP makes carry a random per process header so they can be labelled in the audit log. An outside client that sends that header gains nothing, because the value is not known and it changes the label only.
