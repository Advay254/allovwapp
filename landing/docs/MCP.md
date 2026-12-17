# MCP for AI tools

AllovWapp has a Model Context Protocol endpoint, so an AI assistant that supports MCP can read sessions and messages, send messages and manage flows. It is served by the same process as the API at `POST /mcp` (Streamable HTTP, stateless).

## Turn it on and connect

It is on by default. **Settings, MCP for AI tools** turns it off for the workspace, and every request is then refused with `403 mcp_disabled`.

Create an API key under **API keys** with only the permissions the assistant needs, then give the client:

- Server address: `https://your-service/mcp`
- Header: `Authorization: Bearer allov_...`

Only API keys work. The dashboard cookie is never accepted on `/mcp`.

## What the key allows

The tool list follows the key's scopes, so a client only sees what it may use. Every tool runs through the normal REST route with the same key, which means validation, scope checks, rate limits and audit are the same as for the REST API. Audit entries of MCP calls carry `source: mcp`.

| Scope             | Tools                                                                                                                          |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `sessions:read`   | `sessions_list`, `sessions_get`, `sessions_capabilities`, `sessions_link_status`                                               |
| `sessions:write`  | `sessions_connect`                                                                                                             |
| `messages:send`   | `messages_send_text`, `messages_send_media`                                                                                    |
| `messages:read`   | `messages_list`, `messages_get`, `chats_list`, `chats_get`, `groups_list`, `groups_get`                                        |
| `webhooks:manage` | `webhooks_list_endpoints`, `webhooks_list_deliveries`                                                                          |
| `flows:read`      | `flows_list`, `flows_get`, `flows_validate`, `flows_run_history`, `flows_run_detail`                                           |
| `flows:write`     | `flows_create`, `flows_update_draft`, `flows_test_run`, `flows_publish`, `flows_unpublish`, `flows_archive`, `flows_unarchive` |

## What is never available over MCP

Anything that needs the owner or admin password stays in the dashboard: deleting or logging out a session, disconnecting a session, revoking keys, deleting webhooks or flows, purging data, managing members and keys, and the admin password actions. The pairing code and QR of a link attempt are not returned, a flow's secret webhook address is shown once in the dashboard and is removed from the result of `flows_publish`, and webhook signing secrets are never returned by any tool.

## Test runs

`flows_test_run` with a dry test returns `executionId: null`. A test run is saved, and listed in run history, only when the flow's save test runs setting is on. Live runs always leave a light record. Flows created or changed through MCP or an API key show the key name and source in the Flows list.

## Errors

A failed tool call returns `isError` with `{ "error": { "code", "message" } }` using the same codes as the REST API, for example `validation_failed`, `insufficient_scope`, `not_found` or `rate_limited`.

## Notes

- Each tool call also counts against the key's rate limit once for the MCP request and once for the REST call it makes.
- Output over 100 000 characters is cut.

## Notes for 1.4.1

`chats_list` and `chats_get` return the same fields as the REST chats (`title`, `numberLine`, `memberCount`). `flows_run_detail` also returns `sourceRun` and `errorRun`. Settings, retrying a failed message and pausing a chat have no MCP tool.

## Connect from common clients

Create a key with only the scopes the assistant needs, then use your service address and the key. The examples use placeholders; replace `<your-service>` and the key.

**Claude Code**

```
claude mcp add --transport http allovwapp https://<your-service>/mcp --header "Authorization: Bearer allov_..."
```

**Clients that read a JSON configuration and accept headers**

```
{
  "mcpServers": {
    "allovwapp": {
      "url": "https://<your-service>/mcp",
      "headers": { "Authorization": "Bearer allov_..." }
    }
  }
}
```

**Clients that only start local programs** can use a bridge such as `mcp-remote`: `npx mcp-remote https://<your-service>/mcp --header "Authorization: Bearer allov_..."`.

The endpoint takes a bearer key and does not offer OAuth sign in, so a client that can only connect with OAuth (some hosted connector screens) cannot use it directly. Check your client's own documentation for the exact menu.

## What is left out on purpose

Everything that changes who can do what or that destroys data stays in the dashboard, where the owner or an admin confirms it: members, roles, guests and ownership transfer, settings, storage and AI keys, API keys, the warm-up switch, the deleted message setting and purge, and deleting sessions, webhooks or flows. The tools above only read, send, and work on flows.
