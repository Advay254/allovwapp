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

| Scope             | Tools                                                                                                                                                          |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sessions:read`   | `sessions_list`, `sessions_get`, `sessions_capabilities`, `sessions_link_status`                                                                               |
| `sessions:write`  | `sessions_connect`                                                                                                                                             |
| `messages:send`   | `messages_send_text`, `messages_send_media`                                                                                                                    |
| `messages:read`   | `messages_list`, `messages_get`, `messages_media_link`, `chats_list`, `chats_get`, `groups_list`, `groups_get`                                                 |
| `webhooks:manage` | `webhooks_list_endpoints`, `webhooks_list_deliveries`, `webhooks_create`, `webhooks_update`, `webhooks_delete`, `webhooks_test`                                |
| `flows:read`      | `flows_list`, `flows_get`, `flows_validate`, `flows_run_history`, `flows_run_detail`, `flows_export`, `flows_node_schema`                                      |
| `flows:write`     | `flows_create`, `flows_update_draft`, `flows_test_run`, `flows_publish`, `flows_unpublish`, `flows_archive`, `flows_unarchive`, `flows_import`, `flows_delete` |
| `keys:manage`     | `api_keys_list`, `api_keys_create`, `api_keys_revoke`                                                                                                          |

## API keys over MCP

A key with `keys:manage` can list keys, create keys and revoke the keys it created. A new key can only have scopes the creating key already has, never `keys:manage`, and it expires after 90 days unless `expiresInDays` (1 to 365) says otherwise. It never outlives a creating key that has its own expiry. Creating and revoking are limited to 10 a minute and written to the audit log. The secret is in the answer once. Revoking a key does not revoke the keys it created, so revoke those first or in the dashboard.

## Downloading files

`messages_media_link` returns a URL for the file of one message. It needs no login or key, serves only that file and stops working after 10 minutes. Anyone who has the URL can download the file during that time, so treat it like a password. In a New message flow, `{{trigger.mediaUrl}}` is the same kind of link.

## Deleting

`api_keys_revoke`, `webhooks_delete` and `flows_delete` need `confirm` set to the same id. A flow must be archived first. Over REST a key sends `?confirm=<id>`.

## What is never available over MCP

Deleting, logging out or disconnecting a session, purging data, members, settings, storage and AI keys, passwords and the warm-up switch stay in the dashboard. Pairing codes and QR codes are not returned. A flow's secret webhook address and webhook signing secrets are never returned by any tool.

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

See [What is never available over MCP](#what-is-never-available-over-mcp).
