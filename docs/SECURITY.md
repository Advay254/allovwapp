# Security

## Who can call what

Every route under `/api/v1` is checked in the route itself. Signed in people use the session cookie and the CSRF header on writes. API keys use `Authorization: Bearer` and need the scope shown. A signed in person with the role Read only can read but not write. Every query is limited to the workspace of the caller.

| Routes                                                                                                                                                                    | Guard          | Role or scope                                                                                                                                        | Notes                                                                                                |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `GET /health`, `/`, `/docs`, `/docs.css`, `/openapi.json`, `/api/v1/openapi.json`, `/llms.txt`, `/robots.txt`, `/sitemap.xml`                                             | public         | none                                                                                                                                                 | Limited per address. Contain no secret or internal detail.                                           |
| `POST /auth/login`                                                                                                                                                        | public         | none                                                                                                                                                 | Existing throttle plus a per address limit (10 a minute by default).                                 |
| `GET /auth/session`, `POST /auth/logout`, `GET` and `DELETE /auth/sessions`                                                                                               | sign in        | any                                                                                                                                                  | Signing out other browsers only affects the caller's own account.                                    |
| `POST /auth/confirm`                                                                                                                                                      | sign in        | owner or admin                                                                                                                                       | Check the person's own password with the same Argon2 verify and throttle as sign in. Others get 403. |
| `POST /auth/password`                                                                                                                                                     | sign in        | any                                                                                                                                                  | Same checks. Also the only write a member with a temporary password may make.                        |
| `GET /profile`                                                                                                                                                            | sign in only   | any                                                                                                                                                  | The person's own account.                                                                            |
| `GET`, `POST /members`, `PATCH`, `POST .../disable`, `.../enable /members/:id`                                                                                            | sign in only   | owner or admin (admin: developer and read only only)                                                                                                 | Never for API keys.                                                                                  |
| `POST /members/:id/reset-password`, `DELETE /members/:id`                                                                                                                 | sign in only   | owner or admin plus a confirmation token                                                                                                             |                                                                                                      |
| `POST /mcp`                                                                                                                                                               | key only       | any key, tools follow its scopes                                                                                                                     | Refused when MCP is off in Settings. The dashboard cookie is never accepted.                         |
| `GET /flows/overview`, `GET /flows/:id/progress`                                                                                                                          | sign in or key | `flows:read`                                                                                                                                         |                                                                                                      |
| `GET /sessions`, `/sessions/:id`, `/capabilities`, `/link`, `/events`, `/automation`                                                                                      | sign in or key | `sessions:read`                                                                                                                                      |                                                                                                      |
| `POST /sessions`, `/sessions/:id/link`, `/connect`, `PUT /automation`, `DELETE /link`                                                                                     | sign in or key | `sessions:write`, writer role                                                                                                                        |                                                                                                      |
| `POST /sessions/:id/disconnect`, `/logout`, `DELETE /sessions/:id`                                                                                                        | sign in only   | writer role plus a confirmation token                                                                                                                | API keys get 403 `dashboard_only`.                                                                   |
| `POST /sessions/:id/messages`, `/upload`, reactions, edits, deletes, read, presence                                                                                       | sign in or key | `messages:send`, writer role                                                                                                                         | Limited per session. Duplicate and bulk rules apply to sends.                                        |
| `GET /messages`, `/messages/:id`, `/chats`, `/chats/messages`, `/statuses`, `/statuses/:id/file`, `/view-once`, `/view-once/:id/file`, `/overview`, media, `contacts.csv` | sign in or key | `messages:read`                                                                                                                                      |                                                                                                      |
| `GET /api-keys`, `POST /api-keys`                                                                                                                                         | sign in or key | writer role to create, or `keys:manage`                                                                                                              | The secret is shown once. Only a hash is stored. A key grants only scopes it has.                    |
| `DELETE /api-keys/:id`                                                                                                                                                    | sign in or key | writer role plus a confirmation token, or `keys:manage` with `?confirm=<id>`                                                                         | A key revokes only keys it created.                                                                  |
| `GET /files/messages/:id`                                                                                                                                                 | none           | a signature over the message id and expiry                                                                                                           | One file, 10 minutes at most. Signatures are hidden in logs and stored runs.                         |
| `GET`, `POST`, `PATCH /webhooks`, deliveries, replay, test                                                                                                                | sign in or key | `webhooks:manage`                                                                                                                                    |                                                                                                      |
| `DELETE /webhooks/:id`                                                                                                                                                    | sign in only   | writer role plus a confirmation token                                                                                                                |                                                                                                      |
| `GET /settings`                                                                                                                                                           | sign in only   | any                                                                                                                                                  | Secrets are never returned, only whether one is stored.                                              |
| `PATCH /settings`, `POST /settings/storage/test`, `POST /settings/ai/test`                                                                                                | sign in only   | by section: owner only for security, storage, AI and MCP; owner or admin for sending rules, retention, flows and tools; a developer for flow secrets | See [ROUTES.md](ROUTES.md).                                                                          |
| `POST /data/purge`                                                                                                                                                        | sign in only   | owner or admin plus a confirmation token                                                                                                             |                                                                                                      |
| `GET /events`                                                                                                                                                             | sign in or key | any                                                                                                                                                  | Notices carry ids only. At most 20 streams per workspace.                                            |
| `GET /workspaces/:id`, `/audit`, `PATCH /workspaces/:id`, `GET /system/status`                                                                                            | sign in        | as before                                                                                                                                            |                                                                                                      |

## Confirmation tokens

A destructive action needs a single use token from `POST /auth/confirm`. The token is bound to the person, the action and the target, lives 60 seconds and is kept only as a hash in memory of the instance that issued it. Each confirmation and each failure is written to the audit log with the action name and never the password.

## Outbound network safety

One function (`guardedRequest`, and `guardedStream` for large files, in `server/lib/net-guard.ts`) makes every outgoing request to an address someone typed, including the bucket client. See "Outgoing requests" in the 1.6.0 security pass below for what it refuses and checks.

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

## The 1.6.0 security pass

What was checked, what was found, and how it is kept true. Everything below has a test unless it says otherwise.

### Found and fixed

- **Settings escalation.** A developer could change storage, AI keys, security limits and MCP settings, which the role table says only the owner may do. Settings are now split by section: security, storage, AI and MCP are owner only; sending rules, retention, flows and tools are owner or admin; flow secrets stay open to developers. The test and storage connection checks follow the same split.
- **Guest reach.** Some routes used an older sign in check and a guest could read the activity log. The guest restriction now runs in the shared sign in check, so no route can skip it.
- **Redirects.** A request to another address followed a redirect with the same headers. Keys, tokens and cookies are now dropped when a redirect leaves the first host, and a redirected POST becomes a GET without its body after a 301, 302 or 303.
- **Ports.** Outgoing requests may use ports 80, 443 and 1024 or higher, except the ports of common databases, caches and admin interfaces.
- **Storage requests.** The bucket client checked the address once and then let the system look it up again and follow redirects. It now uses the same guarded connection as every other outgoing call: the checked address is the address used, and redirects are not followed.
- **Cloud addresses.** 168.63.129.16, 100.100.100.200 and 192.0.0.192 are blocked in addition to 169.254.169.254, even when private networks are allowed.
- **Dependencies.** `npm audit` reported 5 vulnerabilities (2 critical, 1 high, 2 moderate) in the router, the test runner and one of its helpers. React Router moved to 7.18.8 and Vitest to 5.1.2. `npm audit` now reports 0.
- **Logs.** Redaction was a short list of exact field names. Secrets are now removed by field name at any depth (anything that looks like a password, key, token, secret, cookie, signature or confirmation) and by shape inside text: `allov_` keys, bearer tokens, web tokens, passwords in addresses and secret query values.

### Outgoing requests

Every request the service makes to an address someone typed (webhook delivery, the HTTP step in flows, AI endpoints and model lists, the tools and their download servers, media by address) goes through one function. It allows only http and https, refuses private, loopback, link-local, metadata and reserved addresses (IPv4, IPv6, IPv4 in IPv6, and the decimal and hexadecimal spellings), connects to the address it checked, checks every redirect again, limits the number of redirects, the time and the size of the answer, and limits ports. A private network is allowed only where the owner switches it on, and metadata addresses stay blocked even then. The bucket client is the one other place that makes outgoing requests, and it now uses the same function. The only fixed address the service contacts on its own is the WhatsApp version check.

### Rate limits

| What                                                  | Limit                                                    | Counted by       |
| ----------------------------------------------------- | -------------------------------------------------------- | ---------------- |
| Sign in, guest sign in, password confirmation         | 10 a minute, plus a lockout after repeated failures      | address          |
| Public pages and docs                                 | 60 a minute                                              | address          |
| A wrong API key                                       | counts toward the public limit                           | address          |
| Signed-in person                                      | 600 a minute                                             | person           |
| API key                                               | 600 a minute                                             | key              |
| Heavy actions (AI, tools, uploads, media, flow tests) | 20 a minute, on top of the above                         | person or key    |
| Sending from one session                              | 30 a minute, plus the number safety caps                 | session          |
| Flow webhook                                          | 120 a minute per flow, and the API key limit per address | flow and address |
| Live streams                                          | 20 open at once                                          | workspace        |

Every limit can be changed under Settings, Security. An answer of 429 says how many seconds to wait and carries a `Retry-After` header.

### Headers, cookies and cross-origin rules

The dashboard and API send a content security policy with no inline script, no inline style and no `eval`, `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Cross-Origin-Resource-Policy: same-origin` and `no-store` caching. Strict transport security is sent behind HTTPS. The session cookie is HttpOnly, SameSite=Lax and Secure behind HTTPS, with the `__Host-` prefix. The API sends no cross-origin permission at all, so another website cannot call it from a browser. A change made with a cookie needs the anti forgery header.

### Route permissions

[ROUTES.md](ROUTES.md) lists every route, whether it needs a sign in, and the rule its handler applies. A test fails when a route is added without a rule, when a stranger is not refused on a route that is not public, and when the table is out of date.

### Not covered

This was a review and a set of tests, not an outside penetration test. The Docker base image is a floating `node:22-slim` tag: pin it to a version or digest for production. Dependencies are checked at release time; run `npm audit` again before you deploy an update.
