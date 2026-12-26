# Changelog

Every release, newest first. Each version lists what was added, changed, fixed, removed and made more secure, then what to do when you upgrade and what is known not to work. Dates were not recorded before 1.6.0.

## Unreleased

### Added

- Schedule text, picture and video statuses, once or repeated within 30 days.
- Status thumbnails, tabs by type for each person, and audio statuses.

- Guests have their own path (`GUEST_PATH`, default `/guest`). Invite links no longer contain the admin path.
- Profile photos, stored in the workspace bucket. `GET`, `PUT` and `DELETE /profile/avatar`.

### Fixed

- The old home page no longer appears from inside the dashboard.
- Statuses are no longer listed twice, and one person is listed once.
- View once: WhatsApp no longer sends these files to linked devices. The app now says so.

### Changed

- Idle background checks of the database run far less often, to save bandwidth.
- Jade theme, a full width top bar and a new profile page.

### Upgrading

- One column, `users.avatar_key`, is added at start.
- Old guest links stop working: create new invites. If a guest has seen your admin path, change `ADMIN_PATH`.

## 1.7.0 (2026-12-23)

### Added

- API keys can be managed by a key with the new `keys:manage` scope (MCP: `api_keys_list`, `api_keys_create`, `api_keys_revoke`). Keys can have an expiry (`expiresInDays`).
- Media links: `POST /messages/:id/media-link`, the MCP tool `messages_media_link`, the public `GET /files/messages/:id` and `{{trigger.mediaUrl}}` in New message flows. A link lasts 10 minutes.
- MCP tools for webhooks (create, update, delete, test), flows (delete, export, import) and `flows_node_schema`, backed by `GET /flows/node-schema`.
- MCP tools now carry read-only and destructive hints.

### Changed and security

- A key with `webhooks:manage` can now delete webhooks, and a key with `flows:write` can delete archived flows. Both must send `?confirm=<id>`. Before, only a person with a password could. Check which keys hold these scopes.
- Fixed: with private networks allowed, `::ffff:169.254.169.254` could reach the cloud metadata service.
- A key can only grant scopes it holds, never `keys:manage`, and revokes only keys it created.

### Upgrading

- Two columns are added to `api_keys` at start. A one time step gives `keys:manage` to the active key named `MCP GATEWAY`, only when exactly one exists. It runs on every installation that upgrades; if you have a key with that name and do not want this, revoke it and make a new one.

## 1.6.0 (2026-12-20)

Roles and guests, number safety, deleted message recovery, one schema file, a public page, a security pass and a documentation pass.

### Added

- **Guests**: a temporary read only viewer made by an owner or admin from the Members page. The invite takes a label and an expiry (1 hour, 1 day, 7 days or up to 30 days) and shows a link and a code once. The code is stored only as a hash. The guest sees the same screens as a read only member with sensitive values blurred, a banner with the time access ends, and no Settings, API keys, Members, Tools, Webhooks or Activity. Revoking ends access at once. Routes: `POST` and `GET /members/guests`, `DELETE /members/guests/:id`, `POST /auth/guest`.
- **Ownership transfer**: the owner can hand ownership to an active admin (`POST /members/:id/transfer-ownership`, with the password confirmation). There is always exactly one owner.
- **Number safety**: random gaps, per minute, hour and day caps (15, 200 and 1000 by default), warm-up that starts by itself when a number is linked for the first time (50 a day rising over 14 days), a slowdown that doubles waits and halves caps when many recent sends fail, and a pause when most fail. Messages over a cap wait and are never dropped. The session page and the Overview show a Number safety card. Routes: `GET /sessions/:id/safety`, `GET /safety/overview`, `PUT /sessions/:id/warmup`. New settings under sending rules and a `heavyPerMinute` limit under security. New webhook events `session.slowed_down` and `session.paused`.
- **Deleted message recovery**: a message deleted for everyone stays in the chat, with its file, marked "This message was deleted" with the time. A setting turns it off, a session can override it, and turning it off asks first and says how many kept messages will be removed. Messages carry `deleted`. Routes: `GET /messages/deleted/count`, `POST /messages/deleted/purge`, `GET` and `PUT /sessions/:id/keep-deleted`. `message.deleted` events carry `deleted`, `kept`, `text` and `hasMedia`.
- **Public page** in `landing/`: plain HTML, one small script, no third party code, a strict content security policy, and the documentation copied into `landing/docs/`.
- **Documentation**: `docs/GETTING-STARTED.md`, `docs/TROUBLESHOOTING.md`, a full `docs/ENVIRONMENT.md` (it was empty), `docs/ROUTES.md`, `docs/DATABASE.md`, `docs/ROLES.md`, `docs/NUMBER-SAFETY.md`, `docs/DELETED-MESSAGES.md`, `docs/RELEASE.md`, and a security pass section in `docs/SECURITY.md`.
- Two example n8n flows in `n8n/examples/`, `sessions.safety()` and the `deleted` flag in the SDK, response schemas for the new routes in the OpenAPI description, `SECURITY.md`, a rewritten `CONTRIBUTING.md` and `THIRD_PARTY_NOTICES.md`.
- Scripts: `npm run docs:check`, `npm run landing:docs` and `npm run notices`.

### Changed

- **One schema file**: `server/db/schema-sync.ts` replaces the migration files and is applied at every start under a lock. It creates what is missing and runs a short ordered list of one time steps. See `docs/DATABASE.md`.
- Settings are split by role: security, storage, AI and MCP are owner only; sending rules, retention, flows and tools are owner or admin; flow secrets stay open to developers. The Settings page says so to everyone else.
- The `guest` role was added. Nobody can assign the owner or guest role except through ownership transfer and guest invites, and nobody can change, disable, remove or reset the owner.
- Outgoing requests go through one guarded function everywhere, including the bucket client. Redirects drop keys, tokens and cookies when they leave the first host, ports are limited, and more cloud metadata addresses are blocked.
- Log redaction works by field name at any depth and by token shape inside text.
- Rate limits: heavy actions (AI, tools, uploads, media, flow tests) have their own limit, flow webhooks are limited per address as well as per flow, and a 429 says how many seconds to wait.
- Dependencies: React Router 7.18.8, Vitest 5.1.2, jsdom 31.3.0 and `@types/node` 22.20.8.
- `Cross-Origin-Resource-Policy: same-origin` is sent with every API and dashboard response.
- The top menu scrolls sideways on tablet widths, small touch targets are 44 pixels, and the toggle checkbox sits in a 44 pixel tap area.
- Documentation was corrected against the code: getting started, environment, API, MCP, n8n, Docker, members, gateway, sessions, architecture and the README.

### Fixed

- A developer could change storage, AI, security and MCP settings.
- A guest could read the activity log because some routes used an older sign in check. The guest restriction now runs in the shared check.
- The safety route did not return `paused`, so the paused banner could not show.
- The Overview showed raw codes for the new activity entries.
- The tablet top menu ran off the screen.
- A database that stopped before release 1.2.0 kept two unused columns and an unused index.

### Removed

- The `migrations` folder and the migration runner. The old `__drizzle_migrations` table is left in place and ignored.
- The separate notices file inside the `landing` folder, replaced by `THIRD_PARTY_NOTICES.md` in the repository root.

### Security

- Found and fixed in the security pass: developer settings escalation, guest reach, credentials following redirects, no port limit, the bucket client doing its own address check, incomplete cloud metadata blocking, partial log redaction and dependency vulnerabilities (five at first: two critical, one high and two moderate; then one more high advisory in the test tooling). `npm audit` reports 0 now.
- A test fails when a route that changes something has no permission rule, when a stranger is not refused on a route that is not public, and when `docs/ROUTES.md` is out of date.
- Details are in `docs/SECURITY.md`. To report a problem, see `SECURITY.md`.

### Upgrade notes

- **Back up the database first.** Take a dump (`pg_dump`) before you start the new version.
- Run `npm install` and restart. The schema updates itself. The start log says `Database schema updated: ...` and lists what was done.
- Three one time steps run once: `2026-12-backfill-contacts` (only for a database that stopped before the old contacts migration), `2026-12-drop-legacy-send-columns` (only for a database that never ran 1.2.0) and `2026-12-webhook-payload-nullable`.
- `messages.media_data` is kept: the hourly job still moves files stored by older versions into the bucket. It will be removed in a later release.
- No environment variable was added, removed or renamed.
- Sessions that were linked with the earlier desktop browser identity (before 1.4.1) must be linked again. Sessions linked since 1.4.1 need nothing.
- The schema file replaces the migration files. Deleting the `migrations` folder from your copy is safe, and the old `__drizzle_migrations` table can stay.
- Warm-up now starts by itself when a number is linked for the first time. Turn it off in Settings, Sending rules.
- Messages deleted for everyone are now kept by default. Turn it off in Settings, Sending rules.
- Settings that a developer used to change (storage, AI, security, MCP, sending rules, retention, flows, tools) now need the owner or an admin.

### Known limits

- Linking a real WhatsApp number and sending to it were not tested in this release, because the build environment had no phone or WhatsApp access.
- The Docker image and compose file were checked by reading, not built or run.
- The n8n example flows were not imported into a running n8n.
- The bundled ffmpeg is a 2018 GPL build. Install your own and set `FFMPEG_PATH` if you prefer. See `THIRD_PARTY_NOTICES.md`.
- The OpenAPI description has no response schema for a few older dashboard only routes (scheduled messages, insights) and for file and stream routes.
- The security pass was a review and a set of tests, not an outside penetration test.

## 1.5.0 (date not recorded)

### Added

- Tool switches with chat commands and a help list, including sticker and video tools.
- Scheduled messages with files, a Scheduled page and a contact panel in Chats.
- AI images with the `dream` command and your own Thena key.
- Storage chart and connection health on the Overview.
- Dashboard quick actions, quick tools and upcoming sends.
- Statuses grouped by person, and settings grouped by category.

### Fixed

- View once placeholders are detected and can be saved from a quoting reply.
- Tables no longer overflow on phones.

### Known limits

- Audio stickers and your own tool addresses.
- Storage limit, keep-alive timing and auto-save on every screen.

## 1.4.1 (date not recorded)

### Added

- One person, one chat (migration `0010_chat_identity`), with names, numbers, group subjects and member counts.
- A new chat screen: bubbles, quotes, ticks, date and unread dividers, media viewer, attach preview, retry, pause automation.
- Flow editor with one panel at a time, step action bar, and Add step sheet on phones.
- Text and quote stickers, smooth and slow motion tools, community download servers, templates for them.
- Info buttons on settings, session automation and flow fields. Calmer error messages; error banners use the warning tone.
- `POST /api/v1/settings/tools/download-test` (owner and admin).
- **Contacts**: a `contacts` table (migration `0006_contacts`) keeps the saved name, the WhatsApp name, the phone number and the private address of each person. A phone address and a private address of one person become one row. Existing contacts are copied over. The old `session_contacts` table stays in place and is no longer read.
- **Contacts export** (`GET /sessions/:id/contacts.csv`) has `saved_name`, `whatsapp_name`, `number`, `number_status` and `id`. When only a private address is known the number is empty and `number_status` says `hidden by WhatsApp`. Groups are not in the file. Cells that start with `=`, `+`, `-` or `@` are defused.
- **Model list for AI**: `POST /api/v1/settings/ai/models` (owner and admin, dashboard only) reads `GET <endpoint>/models`. Settings, Integrations: AI loads the list after you leave the endpoint or key field and from a Refresh models button, and Default model is a searchable list. The AI step in the flow editor uses the same list with "Use the default model" first. A saved model that is not listed stays selected.
- **Info buttons**: a shared `InfoTip` on the AI fields, the Test session field and the Data settings. `TextField`, `SelectField` and `Toggle` take an `info` text.
- **Retention in plain words** on Chats and in Settings, Data, built from the real hours.
- Flow Test tab: a Session dropdown (shown only when a step needs a session), a confirmation before Send for real, and a plain reason on steps that did not run.
- **Chat files in storage** (migration `0007_chat_media`): received files and files you send are saved in the bucket and linked to their message (`messages.media_key`). They are read from the bucket first, with a fallback to WhatsApp, and they expire with their messages, on Delete data now and when a session is deleted. Files over the size limit are not kept. A bubble shows "File expired" or the reason a file was not saved (`mediaKept` and `mediaNote` on the message). Without a bucket, Chats says so.
- **Video playback in chats**: the media route answers Range requests and sends Content-Length for stored files, which video players need.
- **Run history**: every live run leaves a light record (step outcomes, plain error messages, no inputs or outputs) even when the save toggles are off. Each flow keeps its newest 20 runs and its newest 5 failures. The Runs panel shows an outcome badge, the failed step and a note when inputs and outputs were not saved. A failed step on the canvas gets a red outline and "Failed here: reason. Tried N times." Test runs are still saved only when "save test runs" is on.
- **Flows list**: the failure count links to the Runs panel, a "Last failure" line shows when, which step and why, and flows made or changed with an API key show the key name and source (`flows.created_via`, for example "key: Claude via MCP").
- **Capture diagnostics**: `GET /statuses/diagnostics` and `GET /view-once/diagnostics` feed a status strip on both pages: receiving or not, sessions connected, time of the last item, and why the list may be empty.
- **View once**: a view once message that cannot be saved now leaves a row with the reason (`view_once_captures.failure`): saving switched off, no bucket, session not connected, file too large, or WhatsApp no longer had it. Messages from the account's own other devices are tried too. In a chat each one is a bubble ("View once photo", "View once video", "View once voice note") with Saved or the reason, and Open leads to its card, which is highlighted on the View once page.
- **View once capture**: every view once picture, video and voice note that arrives is downloaded at once and saved in the storage bucket, the same way status files are, and removed when it expires. A new View once page lists, plays, downloads and deletes them; `GET /view-once`, `GET /view-once/:id/file` and `DELETE /view-once/:id` do the same through the API; a `view_once.captured` webhook event announces each one. Settings, Data has a switch (on by default) and the hours to keep them (`viewOnceHours`, default 48); Delete data now can clear them. The chat message stays metadata only. Needs storage to be set up, and needs migration `0005_view_once`.
- **Stickers**: send type `sticker` makes a 512 by 512 WebP sticker from a picture, GIF or short video, from a web address, an upload or a message the session received (`sourceMessageId`), with pack and author names. Videos use ffmpeg (`FFMPEG_PATH`, included in the Docker image).
- **Groups API**: list groups, read members and roles, add, remove, promote and demote members, lock or unlock a group, and mention everyone or the admins in one message. Member changes are audited. Read only `groups_list` and `groups_get` MCP tools.
- **Flow steps**: Group (with an admin check on the sender) and Tool (shorten a link, lyrics, movie info, wallpapers, avatars, website screenshots, video and audio downloads through your own Cobalt server). Send message gets a sticker type that can use the replied-to picture.
- Message triggers read `{{trigger.command}}` and `{{trigger.args}}`.
- Nine flow templates for command style bots: Sticker maker, Tag everyone, Remove a member, Short links, Song lyrics, Movie info, Wallpapers, Website screenshots and Video downloader.

### Changed

- **No file bytes in the database**: uploads go to the bucket. Files left in `messages.media_data` are copied, checked and cleared by the hourly job. The column is dropped in a later release. Preview pictures are no longer stored with resend copies.
- **Largest file** is a setting under Settings, Tools (default 30 MB, at most 50). `MAX_MEDIA_MB` is removed.
- **Tools**: ffmpeg comes with the app (`FFMPEG_PATH` overrides it), the download server address and key are set in Settings with a Test button, and sticker conversions have a limit on number and time.
- At most three file transfers run at once. A status whose file was not kept says why (migration `0008_status_failure`).
- An error flow run and the run that started it link to each other (migration `0009_run_links`).
- **Attachments**: the kind of a file is decided from its bytes, then its extension, then the type the browser sent. A file with no type (for example `.md`) is sent as a document with the right type. A picture, video or audio file WhatsApp cannot show inline is sent as a document with a note instead of being refused. Only programs and scripts (`.exe`, `.bat`, `.cmd`, `.com`, `.scr`, `.msi`, `.vbs`, `.ps1`, `.jar`, `.dll`) are refused, with the reason. Stickers keep their own rules.
- A dry flow test keeps its own temporary memory, so templates that use chat or session memory pass without a session and without touching real data.
- A queued message is announced to open dashboards at once. The live stream now reconnects by itself after a refusal and reads again what was missed.
- **Baileys 7**: the WhatsApp library is now `@whiskeysockets/baileys` `^7.1.1`. Phone numbers are preferred over private `@lid` addresses for chats, senders and group members. Re-pairing is not needed. AllovWapp has no separate QR or pairing helper scripts; pairing goes through the session API and dashboard.

### Fixed

- View once files were never saved: the stored media key was not packed. A view once message from your own other device is now captured too. The log shows each stage.
- Marking two or more messages read failed with a database error.
- Flows could not reply to a direct chat: the chat's own address was refused as a recipient.
- Dry runs left `{{trigger.args}}` and `{{trigger.command}}` empty.
- Video previews are made with the bundled ffmpeg on hosts without one.
- **Pairing**: the linked device identity is `Ubuntu / Chrome / 20.0.04` again, listed on the phone as "Google Chrome (Ubuntu)". The desktop identity was rejected for new pairings. Sessions linked with it must be linked again.
- QR codes use the library timing, so an expired code is no longer shown. A pairing code is requested only after the handshake. A refused WhatsApp Web version (405) is replaced by the one shipped with Baileys.
- **Video and audio playback**: the security policy had no `media-src`, so the browser blocked every video and audio player. Status and view once files now support Range requests. A large file is no longer cut off after 30 seconds. Round video notes and album items are no longer dropped.
- The View once page no longer answers 404 when opened or reloaded directly.

### Not ported

- afk: a flow with a condition covers it.
- filters: flows with conditions cover them.
- blacklist and gmute: flows with conditions cover them.
- sudo: member roles cover it.
- worktype: flow triggers choose who may start a flow.
- update and repo: deployment is handled outside the gateway.
- alive and ping: a template can answer them.
- command menu: a template can answer it.
- blackjack and gamefps: games belong to a chat bot.
- ChatGPT session: the AI step covers it.
- plugin store: flows replace plugins.
- voice reply: belongs to a chat bot.

## 1.4.0 (date not recorded)

### Added

- **Team members**: people sign in with their own account and role (owner, admin, developer, read only). Owners and admins add members from the Members page, with a one time temporary password and a forced password change at first sign in, and can change roles, disable, reset passwords and remove people. Every member has a Profile page with a password change and their own browser sessions. Flows, API keys and members show who created them. See `docs/MEMBERS.md`.
- **MCP endpoint** at `POST /mcp` for AI assistants, with tools for sessions, messages, chats, webhooks and flows that follow the key's scopes, a switch in Settings, and `source: mcp` in audit entries. See `docs/MCP.md`.
- **n8n community nodes** (`n8n/`): an AllovWapp node and a signed webhook trigger.
- **Docker**: `Dockerfile`, `docker-compose.yml` and `.dockerignore`. See `docs/DOCKER.md`.
- Flows list shows the last run and its result and who created each flow. The Overview has a Flows card (live flows, runs and failures in 24 hours, and the newest failure with a link). Flows are in the command palette.
- The flow editor hides the side panel until a step is selected, can collapse the steps list (remembered in this browser when storage is available), and shows live run progress by reading stored step states every second, so it also works when the worker is a separate process.

### Changed

- Only owners and admins can pass the password check for destructive actions, always with their own password. The buttons are hidden for everyone else.
- `POST` action routes of flows (publish, unpublish, archive, unarchive, test) accept an empty JSON body.
- A memory step with an unknown scope is reported when you save or publish, and fails clearly at run time.
- The step name is no longer repeated in a failed run message.
- Webhooks, shared schemas and the flow engine, runner and editor were split into smaller files.
- The flow canvas controls are at least 44 by 44 pixels on phones and touch screens. Settings and Archive are icon buttons on phones.
- Notices on Settings (data) and session automation use toasts, and the flow editor uses the shared breadcrumb.

### Upgrade notes

One additive migration, `0004_members_platform`: tables `member_accounts`, `flow_last_runs`, `flow_watchers` and `flow_progress`. No earlier table changes.

### Known limits

- Test runs from the dashboard still need the flow engine in the same process as the API (`ALLOV_ROLE=all`). Live view of real runs works with a separate worker.
- An API key cannot delete a webhook endpoint, so the n8n trigger turns its endpoint off when a workflow is deactivated.
- The Docker files were written without a Docker engine available and have not been run.

## 1.3.0 (date not recorded)

### Added

- **Flows**: a visual automation builder in the dashboard. A flow has one trigger (new message, incoming webhook, schedule, session status change, status received, error trigger, called by another flow) and steps for logic (if, switch, merge, filter, stop) and actions (send message, react, mark as read, set variable, wait, wait for reply, HTTP request, AI reply, memory, run flow). Drafts are edited and saved automatically, published copies are what runs, undo and redo, templates, per step retries, error branches, test runs (dry or live), saved runs, a problems list that blocks publishing, and a live view of a run while the editor is open. See `docs/FLOWS.md`.
- **AI reply step** for any OpenAI compatible endpoint, with a key stored encrypted, a test connection button, and an opt in switch (with a password check) for a private network address.
- **Flow secrets**, encrypted and removed from run logs, used as `{{secrets.NAME}}`.
- **Flows API**: `flows:read` and `flows:write` scopes, list, create, import, export, read, update, publish, unpublish, archive, unarchive, duplicate, dependents, new webhook address, test, executions. The public address `POST /hooks/flows/:id/:secret` starts a webhook flow. SDK methods added.
- **Webhook event `chat.updated`** (read, renamed, paused, resumed).
- **Public `/docs`**: an example request and answer for every route, generated from the route schemas, and a try-it panel that appears only with a signed in session or a pasted API key.
- Shared dashboard pieces: a toast system, per page breadcrumbs and a data table with loading, error and empty states and filters kept in the address. The Flows pages and Settings use them.
- Chats load older messages by themselves when you scroll up, and the button stays as a fallback.
- License: Elastic License 2.0 (`LICENSE`, `docs/LICENSING.md`) and `CONTRIBUTING.md`.

### Changed

- Settings has an Automation section (flow limits) and an Integrations area (AI endpoint, flow secrets).
- The retention job takes a Postgres advisory lock, so two instances do not run it together, and also clears expired flow memory, finished triggers and old flow counters.
- Inbound handling of the owner's own messages and the retry counter moved out of `message-inbound.ts`.
- The guarded request code can allow a private network address for the AI endpoint only. Metadata and reserved ranges stay blocked.
- Dev tooling patch updates for audit findings: vite, postcss, vitest, eslint and typescript-eslint.

### Upgrade notes

One additive migration, `0003_flows`: tables `flows`, `flow_executions`, `flow_runs`, `flow_jobs`, `flow_memory` and `flow_metrics_hourly`. No earlier table changes.

### Known limits

- Flow counters live in their own narrow table, `flow_metrics_hourly`, not in `metrics_hourly`, because that table has no flow dimension.
- The canvas runs top to bottom. Live step notices and test runs need the flow engine in the same process as the dashboard (`ALLOV_ROLE=all` or the worker).
- Wait for reply, schedules and live sends were not exercised against a real WhatsApp session in this build.
- `npm audit` still reports dev tool findings in vitest and tinypool (a fix needs a major upgrade) and in react-router (a fix needs React Router 7).

## 1.2.0 (date not recorded)

Platform release. A live dashboard, automation, human like sending and tighter safety around destructive actions.

### Added

- Dashboard pages for Chats (list, search, unread badges, live thread, reply, react, edit, delete, typing indicator), Statuses, Activity and a rebuilt Overview (24 hour chart, delivery, session uptime, busiest chats, setup checklist). Pages load on demand: the first script is 92.3 kB gzipped, down from 110.2 kB.
- Live updates with Server Sent Events. If the stream drops, lists poll slowly until it returns.
- Sending. Video, voice notes, location, contact, reply (quote) and `simulate`. Typing or recording is shown before each send. Sends leave one at a time at an editable pace.
- Receiving. Reactions, edits, deletions, quoted references, location and contact cards, messages you write on your phone, statuses, typing indicators and contacts. Received files are streamed on request, never stored.
- Per session automation, all off by default: takeover, batching, auto view and react to statuses, commands in your own chat, always online, read receipts, declining calls.
- S3 compatible storage for status files, a test button, files served through this service.
- Resend store in the database, so retry requests are answered after a restart. Answered and unanswered counts per session.
- Settings for the sending pace, typing time, duplicate and bulk rules, request limits, storage and retention. Defaults are in `shared/settings.ts`.
- Rate limits per address, user, key and session with `RateLimit-*` headers.
- Password confirmation for destructive actions (`POST /auth/confirm`), API keys refused for them. Password change in Settings.
- Webhooks for one session, a test button, a payload viewer, and the payload can be cleared after delivery.
- `/docs`, `/openapi.json`, `/llms.txt`.
- Hourly counters table, contacts CSV, retention by hours.

### Changed

- Sending safety. The warm-up, daily, hourly, minute and cold outreach limits are gone. Duplicate and bulk rules remain and are editable. `send_limit_reached` and `cold_outreach_blocked` no longer exist, `duplicate_message` is now 409.
- Retention is in Settings (25 hours for temporary data, 48 hours for statuses). `AUDIT_RETENTION_DAYS`, `SESSION_EVENT_RETENTION_DAYS` and `MESSAGE_RETENTION_DAYS` are no longer read.
- A password changed in the dashboard now survives a restart. `ADMIN_PASSWORD` is applied again only when its value changes.
- `@fastify/rate-limit` was removed. `aws4fetch` and `@fastify/swagger` were added.
- The supervisor and sender poll less when idle. The API key lookup is cached for 30 seconds and its last used time is written once a minute.
- Migration `0002_platform.sql` adds tables and columns and drops `messages.send_class`, `messages.fingerprint` and one unused index. Existing tests that counted two migrations and six navigation links now expect three migrations and nine links.

### Verification

- Verified here: type check, lint, the existing 50 server tests against a real Postgres 16, the 4 web tests, the production build, and a throwaway run (not shipped) of sending, pacing, duplicate and bulk refusal, inbound handling, reactions, edits, takeover, settings, step up confirmation and the docs endpoints.
- Not verified: anything that needs a real WhatsApp account or an S3 bucket (sending video and voice, location and contact cards, status viewing and reacting, call rejecting, media download, the storage test button). No new test files were written, as requested.

## 1.1.0 (date not recorded)

Core gateway. The service now links WhatsApp numbers and sends and receives messages.

### Added

- Sessions. Create, link (pairing code or QR), connect, disconnect, log out and delete. A worker owns every socket and holds a 45 second lease per session, so two instances never run the same number.
- Encrypted credential storage. One row per key, AES-256-GCM with a key derived from `ENCRYPTION_KEY`, batched reads, one ordered write queue per session. Credentials are deleted only on log out, delete, a 401 from WhatsApp, or when linking starts on an unlinked session.
- Reconnect rules. Backoff from 5 seconds to 5 minutes with jitter. Codes 401, 403 and 440 stop reconnecting. 515 restarts at once. Sessions start 20 to 60 seconds apart after a restart. Every status change is stored with its reason and shown as history, with a sentence when drops are evenly spaced.
- Messages. Text, image, document and audio, by URL or as an upload. Inbound messages are stored, view once messages keep metadata only. Delivery states are tracked. Idempotency-Key header.
- Sending safety rules ported from the older gateway: warm-up limits by number age, cold outreach limits, pacing, duplicate and bulk blocks.
- API keys with scopes. Only a hash is stored. Shown once.
- Signed webhooks (`X-Allov-Signature`), events stored first, up to 8 attempts with backoff, manual replay. Private network addresses are refused.
- Dashboard screens for Sessions, Messages, API keys and Webhooks.
- Retention job for session history, messages and webhook events. New settings: `MAX_SESSIONS`, `SESSION_EVENT_RETENTION_DAYS`, `MESSAGE_RETENTION_DAYS`, `MAX_MEDIA_MB`.

### Changed

- Deployment is described for any host. `render.yaml` stays as an optional Render Blueprint. `BASE_URL` falls back to an address exposed by Render, Railway or Fly, then to a local guess with a warning.
- Two existing test expectations that encoded the 1.0.1 state (one migration, two navigation items) now expect the 1.1.0 state.

### Verification

- Not verified when this version was written: the sandbox had no network, so `npm install`, type checking, the test run and the build were not run. See the delivery notes.

## 1.0.1 (date not recorded)

Verification release. No new features.

### Added

- `package-lock.json`, a root `postinstall` that builds everything, and `render.yaml`. Render's default `npm install` and `npm start` now work with no build or start command typed.

### Changed

- `BASE_URL` is now optional. It falls back to `RENDER_EXTERNAL_URL`, then to `http://localhost:PORT` with a warning.

### Fixed

- The compiled server crashed on start because the `pg` package was imported by name under plain Node ESM. Tests did not catch it because they run through Vitest.
- Compressed request bodies now get 415 and oversized bodies get 413 even while the database is still connecting (they used to get 503).
- The worker now runs the most overdue job first, so one always-due job cannot starve the others.
- Type errors in `server/http/app.ts` (logger type) and a Vitest and Vite version mismatch (Vitest is now 3.2.4).

### Verification

- Verified for real: 50 of 50 server tests (19 against a real Postgres 16), 4 of 4 web tests, production build, clean install with `NODE_ENV=production`, and a live start.

## 1.0.0 (date not recorded)

Foundation release.

### Added

- Monorepo with npm workspaces: `@allov/server`, `@allov/web`, `@allov/shared`.
- Fastify API with TypeBox validated requests and responses, one stable error shape and a request id on every response.
- PostgreSQL through Drizzle ORM. Every table lives in the `allov` schema. Migrations run at start inside an advisory lock.
- The server listens before the database is ready. `/health` always answers 200 and reports the database state.
- Owner account created from the environment. Changing `ADMIN_PASSWORD` updates the hash and signs out every session.
- Sign in with Argon2id, database backed throttling with growing waits, 6 hour sessions stored as hashes, CSRF header on every state changing request.
- Workspaces with roles (owner, admin, developer, read_only), workspace rename, audit log.
- Worker role with an hourly maintenance sweep.
- React dashboard with a public page, sign in, Overview, Settings (workspace and security) and a 404 page. One light theme.
- Deployment guide for Render and documentation of every environment variable.
