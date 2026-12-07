# n8n-nodes-allovwapp

n8n community nodes for [AllovWapp](https://github.com/Advay254/allovwapp).

- **AllovWapp** node: send text and media, list and read messages, list and read sessions, list, publish, unpublish and test flows.
- **AllovWapp Trigger** node: starts a workflow when AllovWapp sends a signed webhook.

## Install

In n8n choose **Settings, Community nodes, Install** and enter `n8n-nodes-allovwapp`. For a self hosted n8n you can also run `npm install n8n-nodes-allovwapp` in the n8n data folder.

## Credentials

Create an **AllovWapp API** credential with the server address (no trailing slash) and an API key made under **API keys** in AllovWapp. Give the key only the permissions the workflow needs: `messages:send` to send, `messages:read` and `sessions:read` to read, `webhooks:manage` for the trigger, `flows:write` for flow operations.

## The trigger

When the workflow is activated the node creates a webhook endpoint in AllovWapp that points at n8n's production URL, and keeps the signing secret in the workflow's own data. Every request must carry a valid `X-Allov-Signature`. The node checks it against the raw body and rejects bad signatures and timestamps older than 5 minutes with 401, so only real AllovWapp events start the workflow.

When the workflow is deactivated the endpoint is turned **off**, not deleted, because an API key may not delete webhooks. Delete old endpoints in the dashboard if you like.

n8n must be reachable from AllovWapp over HTTPS for the trigger to work. Private addresses are refused by AllovWapp.

## Build from source

```
cd n8n
npm install
npm run build
```

The package is built and published on its own. It is not part of the main app's build.
