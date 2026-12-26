# Route permissions

Every route, whether it needs a sign in, and the rule its handler applies. A guest is refused on every method except reading by the shared sign-in check, whatever the rule says. The role names are explained in [ROLES.md](ROLES.md). Produced by `server/test/route-permissions.test.ts`; after you add or change a route, run the tests with `WRITE_ROUTE_TABLE=1` and review the diff.

| Route | Needs sign in | Rule |
| --- | --- | --- |
| `GET /` | no | public |
| `GET /api/v1/api-keys` | yes | read: any signed-in role (or a key with the scope) |
| `POST /api/v1/api-keys` | yes | developer, admin or owner (signed-in person); write: developer, admin or owner (or a key with the scope) |
| `DELETE /api/v1/api-keys/:id` | yes | developer, admin or owner (signed-in person); write: developer, admin or owner (or a key with the scope); owner or admin, with the password confirmation; or a key that sends ?confirm=<id> |
| `POST /api/v1/auth/confirm` | yes | own account: any signed-in role |
| `POST /api/v1/auth/guest` | no | public |
| `POST /api/v1/auth/login` | no | public |
| `POST /api/v1/auth/logout` | yes | own account: any signed-in role |
| `POST /api/v1/auth/password` | yes | own account: any signed-in role |
| `GET /api/v1/auth/session` | yes | signed in (read) |
| `DELETE /api/v1/auth/sessions` | yes | own account: any signed-in role |
| `GET /api/v1/auth/sessions` | yes | signed in (read) |
| `DELETE /api/v1/auth/sessions/:id` | yes | own account: any signed-in role |
| `GET /api/v1/chats` | yes | read: any signed-in role (or a key with the scope) |
| `GET /api/v1/chats/messages` | yes | read: any signed-in role (or a key with the scope) |
| `POST /api/v1/chats/pause` | yes | write: developer, admin or owner (or a key with the scope) |
| `POST /api/v1/data/purge` | yes | owner or admin, with the password confirmation |
| `GET /api/v1/events` | yes | signed in (read) |
| `GET /api/v1/flows` | yes | read: any signed-in role |
| `POST /api/v1/flows` | yes | write: developer, admin or owner |
| `DELETE /api/v1/flows/:id` | yes | write: developer, admin or owner (or a key with the scope); owner or admin, with the password confirmation; or a key that sends ?confirm=<id> |
| `GET /api/v1/flows/:id` | yes | read: any signed-in role |
| `PATCH /api/v1/flows/:id` | yes | write: developer, admin or owner |
| `POST /api/v1/flows/:id/archive` | yes | write: developer, admin or owner |
| `GET /api/v1/flows/:id/dependents` | yes | read: any signed-in role |
| `POST /api/v1/flows/:id/duplicate` | yes | write: developer, admin or owner |
| `GET /api/v1/flows/:id/executions` | yes | read: any signed-in role |
| `GET /api/v1/flows/:id/executions/:executionId` | yes | read: any signed-in role |
| `GET /api/v1/flows/:id/export` | yes | read: any signed-in role |
| `POST /api/v1/flows/:id/memory/clear` | yes | owner or admin, with the password confirmation |
| `GET /api/v1/flows/:id/progress` | yes | read: any signed-in role |
| `POST /api/v1/flows/:id/publish` | yes | write: developer, admin or owner |
| `POST /api/v1/flows/:id/test` | yes | write: developer, admin or owner |
| `POST /api/v1/flows/:id/unarchive` | yes | write: developer, admin or owner |
| `POST /api/v1/flows/:id/unpublish` | yes | write: developer, admin or owner |
| `POST /api/v1/flows/:id/watch` | yes | read: any signed-in role |
| `POST /api/v1/flows/:id/webhook-token` | yes | write: developer, admin or owner |
| `POST /api/v1/flows/import` | yes | write: developer, admin or owner |
| `GET /api/v1/flows/node-schema` | yes | read: any signed-in role |
| `GET /api/v1/flows/overview` | yes | read: any signed-in role |
| `GET /api/v1/insights` | yes | read: any signed-in role (or a key with the scope) |
| `GET /api/v1/members` | yes | owner or admin |
| `POST /api/v1/members` | yes | owner or admin |
| `DELETE /api/v1/members/:id` | yes | owner or admin; owner or admin, with the password confirmation |
| `PATCH /api/v1/members/:id` | yes | owner or admin |
| `POST /api/v1/members/:id/disable` | yes | owner or admin |
| `POST /api/v1/members/:id/enable` | yes | owner or admin |
| `POST /api/v1/members/:id/reset-password` | yes | owner or admin; owner or admin, with the password confirmation |
| `POST /api/v1/members/:id/transfer-ownership` | yes | owner or admin; owner or admin, with the password confirmation |
| `GET /api/v1/members/guests` | yes | owner or admin |
| `POST /api/v1/members/guests` | yes | owner or admin |
| `DELETE /api/v1/members/guests/:id` | yes | owner or admin |
| `GET /api/v1/messages` | yes | read: any signed-in role (or a key with the scope) |
| `GET /api/v1/messages/:id` | yes | read: any signed-in role (or a key with the scope) |
| `POST /api/v1/messages/:id/media-link` | yes | read: any signed-in role (or a key with the scope) |
| `GET /api/v1/messages/deleted/count` | yes | owner or admin |
| `POST /api/v1/messages/deleted/purge` | yes | owner or admin |
| `GET /api/v1/openapi.json` | no | public |
| `GET /api/v1/overview` | yes | read: any signed-in role (or a key with the scope) |
| `GET /api/v1/profile` | yes | signed in (read) |
| `DELETE /api/v1/profile/avatar` | yes | rule noted in the code |
| `GET /api/v1/profile/avatar` | yes | rule noted in the code |
| `PUT /api/v1/profile/avatar` | yes | rule noted in the code |
| `GET /api/v1/safety/overview` | yes | read: any signed-in role (or a key with the scope) |
| `GET /api/v1/scheduled` | yes | read: any signed-in role (or a key with the scope) |
| `DELETE /api/v1/scheduled/:id` | yes | write: developer, admin or owner (or a key with the scope) |
| `PATCH /api/v1/scheduled/:id` | yes | write: developer, admin or owner (or a key with the scope) |
| `GET /api/v1/sessions` | yes | read: any signed-in role (or a key with the scope) |
| `POST /api/v1/sessions` | yes | write: developer, admin or owner (or a key with the scope) |
| `DELETE /api/v1/sessions/:id` | yes | owner or admin, with the password confirmation |
| `GET /api/v1/sessions/:id` | yes | read: any signed-in role (or a key with the scope) |
| `GET /api/v1/sessions/:id/automation` | yes | read: any signed-in role (or a key with the scope) |
| `PUT /api/v1/sessions/:id/automation` | yes | write: developer, admin or owner (or a key with the scope) |
| `GET /api/v1/sessions/:id/capabilities` | yes | read: any signed-in role (or a key with the scope) |
| `POST /api/v1/sessions/:id/connect` | yes | write: developer, admin or owner (or a key with the scope) |
| `GET /api/v1/sessions/:id/contacts.csv` | yes | read: any signed-in role (or a key with the scope) |
| `POST /api/v1/sessions/:id/disconnect` | yes | owner or admin, with the password confirmation |
| `GET /api/v1/sessions/:id/events` | yes | read: any signed-in role (or a key with the scope) |
| `GET /api/v1/sessions/:id/groups` | yes | read: any signed-in role (or a key with the scope) |
| `GET /api/v1/sessions/:id/groups/:groupId` | yes | read: any signed-in role (or a key with the scope) |
| `POST /api/v1/sessions/:id/groups/:groupId/lock` | yes | write: developer, admin or owner (or a key with the scope) |
| `POST /api/v1/sessions/:id/groups/:groupId/participants` | yes | write: developer, admin or owner (or a key with the scope) |
| `POST /api/v1/sessions/:id/groups/:groupId/tag` | yes | write: developer, admin or owner (or a key with the scope) |
| `GET /api/v1/sessions/:id/keep-deleted` | yes | signed in (read) |
| `PUT /api/v1/sessions/:id/keep-deleted` | yes | owner or admin |
| `DELETE /api/v1/sessions/:id/link` | yes | write: developer, admin or owner (or a key with the scope) |
| `GET /api/v1/sessions/:id/link` | yes | read: any signed-in role (or a key with the scope) |
| `POST /api/v1/sessions/:id/link` | yes | write: developer, admin or owner (or a key with the scope) |
| `POST /api/v1/sessions/:id/logout` | yes | owner or admin, with the password confirmation |
| `POST /api/v1/sessions/:id/messages` | yes | write: developer, admin or owner (or a key with the scope) |
| `DELETE /api/v1/sessions/:id/messages/:messageId` | yes | write: developer, admin or owner (or a key with the scope) |
| `PATCH /api/v1/sessions/:id/messages/:messageId` | yes | write: developer, admin or owner (or a key with the scope) |
| `GET /api/v1/sessions/:id/messages/:messageId/media` | yes | read: any signed-in role (or a key with the scope) |
| `POST /api/v1/sessions/:id/messages/:messageId/reaction` | yes | write: developer, admin or owner (or a key with the scope) |
| `POST /api/v1/sessions/:id/messages/:messageId/retry` | yes | write: developer, admin or owner (or a key with the scope) |
| `POST /api/v1/sessions/:id/messages/schedule` | yes | write: developer, admin or owner (or a key with the scope) |
| `POST /api/v1/sessions/:id/messages/upload` | yes | write: developer, admin or owner (or a key with the scope) |
| `POST /api/v1/sessions/:id/presence` | yes | write: developer, admin or owner (or a key with the scope) |
| `POST /api/v1/sessions/:id/read` | yes | write: developer, admin or owner (or a key with the scope) |
| `GET /api/v1/sessions/:id/safety` | yes | read: any signed-in role (or a key with the scope) |
| `POST /api/v1/sessions/:id/statuses/schedule` | yes | write: developer, admin or owner (or a key with the scope) |
| `PUT /api/v1/sessions/:id/warmup` | yes | owner or admin |
| `GET /api/v1/settings` | yes | signed in (read) |
| `PATCH /api/v1/settings` | yes | developer, admin or owner (signed-in person); depends on the setting: security, storage, AI and MCP owner only; sending rules, retention, flows and tools owner or admin; flow secrets any writer; owner or admin, with the password confirmation |
| `POST /api/v1/settings/ai/models` | yes | owner or admin |
| `POST /api/v1/settings/ai/test` | yes | developer, admin or owner (signed-in person); depends on the setting: security, storage, AI and MCP owner only; sending rules, retention, flows and tools owner or admin; flow secrets any writer |
| `POST /api/v1/settings/storage/test` | yes | developer, admin or owner (signed-in person); depends on the setting: security, storage, AI and MCP owner only; sending rules, retention, flows and tools owner or admin; flow secrets any writer |
| `POST /api/v1/settings/tools/download-test` | yes | owner or admin; developer, admin or owner (signed-in person) |
| `GET /api/v1/status-schedules` | yes | read: any signed-in role (or a key with the scope) |
| `DELETE /api/v1/status-schedules/:id` | yes | write: developer, admin or owner (or a key with the scope) |
| `GET /api/v1/statuses` | yes | read: any signed-in role (or a key with the scope) |
| `GET /api/v1/statuses/:id/file` | yes | read: any signed-in role (or a key with the scope) |
| `GET /api/v1/statuses/:id/thumb` | yes | read: any signed-in role (or a key with the scope) |
| `GET /api/v1/statuses/diagnostics` | yes | read: any signed-in role (or a key with the scope) |
| `GET /api/v1/system/status` | yes | signed in (read) |
| `GET /api/v1/view-once` | yes | read: any signed-in role (or a key with the scope) |
| `DELETE /api/v1/view-once/:id` | yes | write: developer, admin or owner (or a key with the scope) |
| `GET /api/v1/view-once/:id/file` | yes | read: any signed-in role (or a key with the scope) |
| `GET /api/v1/view-once/diagnostics` | yes | read: any signed-in role (or a key with the scope) |
| `GET /api/v1/webhooks` | yes | read: any signed-in role (or a key with the scope) |
| `POST /api/v1/webhooks` | yes | write: developer, admin or owner (or a key with the scope) |
| `DELETE /api/v1/webhooks/:id` | yes | write: developer, admin or owner (or a key with the scope); owner or admin, with the password confirmation; or a key that sends ?confirm=<id> |
| `PATCH /api/v1/webhooks/:id` | yes | write: developer, admin or owner (or a key with the scope) |
| `POST /api/v1/webhooks/:id/test` | yes | write: developer, admin or owner (or a key with the scope) |
| `GET /api/v1/webhooks/deliveries` | yes | read: any signed-in role (or a key with the scope) |
| `GET /api/v1/webhooks/deliveries/:id` | yes | read: any signed-in role (or a key with the scope) |
| `POST /api/v1/webhooks/deliveries/:id/replay` | yes | write: developer, admin or owner (or a key with the scope) |
| `GET /api/v1/workspaces/:id` | yes | signed in (read) |
| `PATCH /api/v1/workspaces/:id` | yes | rule noted in the code |
| `GET /api/v1/workspaces/:id/audit` | yes | signed in (read) |
| `GET /app` | no | public |
| `GET /app/` | no | public |
| `GET /app/api-keys` | no | public |
| `GET /app/api-keys/` | no | public |
| `GET /app/audit` | no | public |
| `GET /app/audit/` | no | public |
| `GET /app/chats` | no | public |
| `GET /app/chats/` | no | public |
| `GET /app/flows` | no | public |
| `GET /app/flows/` | no | public |
| `GET /app/flows/*` | no | public |
| `GET /app/login` | no | public |
| `GET /app/login/` | no | public |
| `GET /app/members` | no | public |
| `GET /app/members/` | no | public |
| `GET /app/messages` | no | public |
| `GET /app/messages/` | no | public |
| `GET /app/profile` | no | public |
| `GET /app/profile/` | no | public |
| `GET /app/scheduled` | no | public |
| `GET /app/scheduled/` | no | public |
| `GET /app/sessions` | no | public |
| `GET /app/sessions/` | no | public |
| `GET /app/sessions/*` | no | public |
| `GET /app/settings` | no | public |
| `GET /app/settings/` | no | public |
| `GET /app/statuses` | no | public |
| `GET /app/statuses/` | no | public |
| `GET /app/tools` | no | public |
| `GET /app/tools/` | no | public |
| `GET /app/view-once` | no | public |
| `GET /app/view-once/` | no | public |
| `GET /app/webhooks` | no | public |
| `GET /app/webhooks/` | no | public |
| `GET /docs` | no | public |
| `GET /docs.css` | no | public |
| `GET /docs.js` | no | public |
| `GET /files/messages/:id` | no | public |
| `GET /guest` | no | public |
| `GET /guest/` | no | public |
| `GET /guest/api-keys` | no | public |
| `GET /guest/api-keys/` | no | public |
| `GET /guest/audit` | no | public |
| `GET /guest/audit/` | no | public |
| `GET /guest/chats` | no | public |
| `GET /guest/chats/` | no | public |
| `GET /guest/flows` | no | public |
| `GET /guest/flows/` | no | public |
| `GET /guest/flows/*` | no | public |
| `GET /guest/login` | no | public |
| `GET /guest/login/` | no | public |
| `GET /guest/members` | no | public |
| `GET /guest/members/` | no | public |
| `GET /guest/messages` | no | public |
| `GET /guest/messages/` | no | public |
| `GET /guest/profile` | no | public |
| `GET /guest/profile/` | no | public |
| `GET /guest/scheduled` | no | public |
| `GET /guest/scheduled/` | no | public |
| `GET /guest/sessions` | no | public |
| `GET /guest/sessions/` | no | public |
| `GET /guest/sessions/*` | no | public |
| `GET /guest/settings` | no | public |
| `GET /guest/settings/` | no | public |
| `GET /guest/statuses` | no | public |
| `GET /guest/statuses/` | no | public |
| `GET /guest/tools` | no | public |
| `GET /guest/tools/` | no | public |
| `GET /guest/view-once` | no | public |
| `GET /guest/view-once/` | no | public |
| `GET /guest/webhooks` | no | public |
| `GET /guest/webhooks/` | no | public |
| `GET /health` | no | public |
| `POST /hooks/flows/:id/:token` | no | public |
| `GET /llms.txt` | no | public |
| `DELETE /mcp` | no | public |
| `GET /mcp` | no | public |
| `POST /mcp` | yes | API key only; every tool call is checked like the route it calls |
| `GET /openapi.json` | no | public |
| `GET /robots.txt` | no | public |
| `GET /sitemap.xml` | no | public |
