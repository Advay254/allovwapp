# Changelog

## 1.5.0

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

### Not in this release

- Audio stickers and your own tool addresses.
- Storage limit, keep-alive timing and auto-save on every screen.

## 1.4.1

### Fixed (hotfix)

- View once files were never saved: the stored media key was not packed. A view once message from your own other device is now captured too. The log shows each stage.
- Marking two or more messages read failed with a database error.
- Flows could not reply to a direct chat: the chat's own address was refused as a recipient.
- Dry runs left `{{trigger.args}}` and `{{trigger.command}}` empty.
- Video previews are made with the bundled ffmpeg on hosts without one.

### Added

- One person, one chat (migration `0010_chat_identity`), with names, numbers, group subjects and member counts.
- A new chat screen: bubbles, quotes, ticks, date and unread dividers, media viewer, attach preview, retry, pause automation.
- Flow editor with one panel at a time, step action bar, and Add step sheet on phones.
- Text and quote stickers, smooth and slow motion tools, community download servers, templates for them.
- Info buttons on settings, session automation and flow fields. Calmer error messages; error banners use the warning tone.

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

### Fixed

- **Pairing**: the linked device identity is `Ubuntu / Chrome / 20.0.04` again, listed on the phone as "Google Chrome (Ubuntu)". The desktop identity was rejected for new pairings. Sessions linked with it must be linked again.
- QR codes use the library timing, so an expired code is no longer shown. A pairing code is requested only after the handshake. A refused WhatsApp Web version (405) is replaced by the one shipped with Baileys.
- **Video and audio playback**: the security policy had no `media-src`, so the browser blocked every video and audio player. Status and view once files now support Range requests. A large file is no longer cut off after 30 seconds. Round video notes and album items are no longer dropped.
- The View once page no longer answers 404 when opened or reloaded directly.

### Changed

- **No file bytes in the database**: uploads go to the bucket. Files left in `messages.media_data` are copied, checked and cleared by the hourly job. The column is dropped in a later release. Preview pictures are no longer stored with resend copies.
- **Largest file** is a setting under Settings, Tools (default 30 MB, at most 50). `MAX_MEDIA_MB` is removed.
- **Tools**: ffmpeg comes with the app (`FFMPEG_PATH` overrides it), the download server address and key are set in Settings with a Test button, and sticker conversions have a limit on number and time.
- At most three file transfers run at once. A status whose file was not kept says why (migration `0008_status_failure`).
- An error flow run and the run that started it link to each other (migration `0009_run_links`).

### New route

- `POST /api/v1/settings/tools/download-test` (owner and admin).

### Added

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

### Changed

- **Attachments**: the kind of a file is decided from its bytes, then its extension, then the type the browser sent. A file with no type (for example `.md`) is sent as a document with the right type. A picture, video or audio file WhatsApp cannot show inline is sent as a document with a note instead of being refused. Only programs and scripts (`.exe`, `.bat`, `.cmd`, `.com`, `.scr`, `.msi`, `.vbs`, `.ps1`, `.jar`, `.dll`) are refused, with the reason. Stickers keep their own rules.
- A dry flow test keeps its own temporary memory, so templates that use chat or session memory pass without a session and without touching real data.
- A queued message is announced to open dashboards at once. The live stream now reconnects by itself after a refusal and reads again what was missed.

### Earlier changes in this release line

### Changed

- **Baileys 7**: the WhatsApp library is now `@whiskeysockets/baileys` `^7.1.1`. Phone numbers are preferred over private `@lid` addresses for chats, senders and group members. Re-pairing is not needed. AllovWapp has no separate QR or pairing helper scripts; pairing goes through the session API and dashboard.

### Added

- **View once capture**: every view once picture, video and voice note that arrives is downloaded at once and saved in the storage bucket, the same way status files are, and removed when it expires. A new View once page lists, plays, downloads and deletes them; `GET /view-once`, `GET /view-once/:id/file` and `DELETE /view-once/:id` do the same through the API; a `view_once.captured` webhook event announces each one. Settings, Data has a switch (on by default) and the hours to keep them (`viewOnceHours`, default 48); Delete data now can clear them. The chat message stays metadata only. Needs storage to be set up, and needs migration `0005_view_once`.

- **Stickers**: send type `sticker` makes a 512 by 512 WebP sticker from a picture, GIF or short video, from a web address, an upload or a message the session received (`sourceMessageId`), with pack and author names. Videos use ffmpeg (`FFMPEG_PATH`, included in the Docker image).
- **Groups API**: list groups, read members and roles, add, remove, promote and demote members, lock or unlock a group, and mention everyone or the admins in one message. Member changes are audited. Read only `groups_list` and `groups_get` MCP tools.
- **Flow steps**: Group (with an admin check on the sender) and Tool (shorten a link, lyrics, movie info, wallpapers, avatars, website screenshots, video and audio downloads through your own Cobalt server). Send message gets a sticker type that can use the replied-to picture.
- Message triggers read `{{trigger.command}}` and `{{trigger.args}}`.
- Nine flow templates for command style bots: Sticker maker, Tag everyone, Remove a member, Short links, Song lyrics, Movie info, Wallpapers, Website screenshots and Video downloader.

## 1.4.0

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

### Database

One additive migration, `0004_members_platform`: tables `member_accounts`, `flow_last_runs`, `flow_watchers` and `flow_progress`. No earlier table changes.

### Known limits

- Test runs from the dashboard still need the flow engine in the same process as the API (`ALLOV_ROLE=all`). Live view of real runs works with a separate worker.
- An API key cannot delete a webhook endpoint, so the n8n trigger turns its endpoint off when a workflow is deactivated.
- The Docker files were written without a Docker engine available and have not been run.

## 1.3.0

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

### Database

One additive migration, `0003_flows`: tables `flows`, `flow_executions`, `flow_runs`, `flow_jobs`, `flow_memory` and `flow_metrics_hourly`. No earlier table changes.

### Known limits

- Flow counters live in their own narrow table, `flow_metrics_hourly`, not in `metrics_hourly`, because that table has no flow dimension.
- The canvas runs top to bottom. Live step notices and test runs need the flow engine in the same process as the dashboard (`ALLOV_ROLE=all` or the worker).
- Wait for reply, schedules and live sends were not exercised against a real WhatsApp session in this build.
- `npm audit` still reports dev tool findings in vitest and tinypool (a fix needs a major upgrade) and in react-router (a fix needs React Router 7).

## 1.2.0

Platform release. A live dashboard, automation, human like sending and tighter safety around destructive actions.

- New: dashboard pages for Chats (list, search, unread badges, live thread, reply, react, edit, delete, typing indicator), Statuses, Activity and a rebuilt Overview (24 hour chart, delivery, session uptime, busiest chats, setup checklist). Pages load on demand: the first script is 92.3 kB gzipped, down from 110.2 kB.
- New: live updates with Server Sent Events. If the stream drops, lists poll slowly until it returns.
- New: sending. Video, voice notes, location, contact, reply (quote) and `simulate`. Typing or recording is shown before each send. Sends leave one at a time at an editable pace.
- New: receiving. Reactions, edits, deletions, quoted references, location and contact cards, messages you write on your phone, statuses, typing indicators and contacts. Received files are streamed on request, never stored.
- New: per session automation, all off by default: takeover, batching, auto view and react to statuses, commands in your own chat, always online, read receipts, declining calls.
- New: S3 compatible storage for status files, a test button, files served through this service.
- New: resend store in the database, so retry requests are answered after a restart. Answered and unanswered counts per session.
- New: Settings for the sending pace, typing time, duplicate and bulk rules, request limits, storage and retention. Defaults are in `shared/settings.ts`.
- New: rate limits per address, user, key and session with `RateLimit-*` headers.
- New: password confirmation for destructive actions (`POST /auth/confirm`), API keys refused for them. Password change in Settings.
- New: webhooks for one session, a test button, a payload viewer, and the payload can be cleared after delivery.
- New: `/docs`, `/openapi.json`, `/llms.txt`.
- New: hourly counters table, contacts CSV, retention by hours.
- Changed: sending safety. The warm-up, daily, hourly, minute and cold outreach limits are gone. Duplicate and bulk rules remain and are editable. `send_limit_reached` and `cold_outreach_blocked` no longer exist, `duplicate_message` is now 409.
- Changed: retention is in Settings (25 hours for temporary data, 48 hours for statuses). `AUDIT_RETENTION_DAYS`, `SESSION_EVENT_RETENTION_DAYS` and `MESSAGE_RETENTION_DAYS` are no longer read.
- Changed: a password changed in the dashboard now survives a restart. `ADMIN_PASSWORD` is applied again only when its value changes.
- Changed: `@fastify/rate-limit` was removed. `aws4fetch` and `@fastify/swagger` were added.
- Changed: the supervisor and sender poll less when idle. The API key lookup is cached for 30 seconds and its last used time is written once a minute.
- Changed: migration `0002_platform.sql` adds tables and columns and drops `messages.send_class`, `messages.fingerprint` and one unused index. Existing tests that counted two migrations and six navigation links now expect three migrations and nine links.
- Verified here: type check, lint, the existing 50 server tests against a real Postgres 16, the 4 web tests, the production build, and a throwaway run (not shipped) of sending, pacing, duplicate and bulk refusal, inbound handling, reactions, edits, takeover, settings, step up confirmation and the docs endpoints.
- Not verified: anything that needs a real WhatsApp account or an S3 bucket (sending video and voice, location and contact cards, status viewing and reacting, call rejecting, media download, the storage test button). No new test files were written, as requested.

## 1.1.0

Core gateway. The service now links WhatsApp numbers and sends and receives messages.

- New: sessions. Create, link (pairing code or QR), connect, disconnect, log out and delete. A worker owns every socket and holds a 45 second lease per session, so two instances never run the same number.
- New: encrypted credential storage. One row per key, AES-256-GCM with a key derived from `ENCRYPTION_KEY`, batched reads, one ordered write queue per session. Credentials are deleted only on log out, delete, a 401 from WhatsApp, or when linking starts on an unlinked session.
- New: reconnect rules. Backoff from 5 seconds to 5 minutes with jitter. Codes 401, 403 and 440 stop reconnecting. 515 restarts at once. Sessions start 20 to 60 seconds apart after a restart. Every status change is stored with its reason and shown as history, with a sentence when drops are evenly spaced.
- New: messages. Text, image, document and audio, by URL or as an upload. Inbound messages are stored, view once messages keep metadata only. Delivery states are tracked. Idempotency-Key header.
- New: sending safety rules ported from the older gateway: warm-up limits by number age, cold outreach limits, pacing, duplicate and bulk blocks.
- Changed: deployment is described for any host. `render.yaml` stays as an optional Render Blueprint. `BASE_URL` falls back to an address exposed by Render, Railway or Fly, then to a local guess with a warning.
- New: API keys with scopes. Only a hash is stored. Shown once.
- New: signed webhooks (`X-Allov-Signature`), events stored first, up to 8 attempts with backoff, manual replay. Private network addresses are refused.
- New: dashboard screens for Sessions, Messages, API keys and Webhooks.
- New: retention job for session history, messages and webhook events. New settings: `MAX_SESSIONS`, `SESSION_EVENT_RETENTION_DAYS`, `MESSAGE_RETENTION_DAYS`, `MAX_MEDIA_MB`.
- Changed: two existing test expectations that encoded the 1.0.1 state (one migration, two navigation items) now expect the 1.1.0 state.
- Not verified when this version was written: the sandbox had no network, so `npm install`, type checking, the test run and the build were not run. See the delivery notes.

## 1.0.1

Verification release. No new features.

- Fixed: the compiled server crashed on start because the `pg` package was imported by name under plain Node ESM. Tests did not catch it because they run through Vitest.
- Fixed: compressed request bodies now get 415 and oversized bodies get 413 even while the database is still connecting (they used to get 503).
- Fixed: the worker now runs the most overdue job first, so one always-due job cannot starve the others.
- Fixed: type errors in `server/http/app.ts` (logger type) and a Vitest and Vite version mismatch (Vitest is now 3.2.4).
- Added `package-lock.json`, a root `postinstall` that builds everything, and `render.yaml`. Render's default `npm install` and `npm start` now work with no build or start command typed.
- `BASE_URL` is now optional. It falls back to `RENDER_EXTERNAL_URL`, then to `http://localhost:PORT` with a warning.
- Verified for real: 50 of 50 server tests (19 against a real Postgres 16), 4 of 4 web tests, production build, clean install with `NODE_ENV=production`, and a live start.

## 1.0.0

Foundation release.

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
