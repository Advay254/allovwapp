import swagger from '@fastify/swagger';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  API_PREFIX,
  APP_VERSION,
  CONFIRM_HEADER,
  IDEMPOTENCY_HEADER,
  PRODUCT_NAME,
  PUBLIC_DESCRIPTION,
  WEBHOOK_DELIVERY_ID_HEADER,
  WEBHOOK_EVENT_ID_HEADER,
  WEBHOOK_EVENT_TYPES,
  WEBHOOK_EVENT_TYPE_HEADER,
  WEBHOOK_SIGNATURE_HEADER,
} from '@allov/shared';
import type { AppContext } from '../lib/context.js';
import { getSettings } from '../settings/settings-store.js';
import { DOCS_SCRIPT, reference, type Doc } from './docs-examples.js';
import { enforce, limiter } from './rate-limit.js';
import { escapeHtml } from './spa.js';

const CSS = `
:root{color-scheme:light dark;--bg:#fff;--fg:#14171f;--muted:#5b6475;--line:#e3e6ec;--code:#f4f6fa;--accent:#1d6b4a}
@media (prefers-color-scheme:dark){:root{--bg:#0f1218;--fg:#e7eaf0;--muted:#9aa3b5;--line:#252b38;--code:#171c26;--accent:#5fcf9a}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.6 system-ui,-apple-system,Segoe UI,sans-serif}
main{max-width:860px;margin:0 auto;padding:32px 20px 80px}h1{font-size:2rem;margin:0 0 8px}h2{margin:40px 0 8px;font-size:1.35rem;border-top:1px solid var(--line);padding-top:24px}
h3{font-size:1rem;margin:20px 0 4px}p,li{max-width:70ch}code,pre{background:var(--code);border-radius:6px;font:0.88em ui-monospace,Menlo,monospace}code{padding:1px 5px}
pre{padding:12px 14px;overflow-x:auto}.muted{color:var(--muted)}a{color:var(--accent)}
.op{border:1px solid var(--line);border-radius:10px;padding:10px 14px;margin:10px 0}.op summary{cursor:pointer;font-weight:600}
.m{display:inline-block;min-width:3.6em;font:600 .78rem ui-monospace,monospace;color:var(--accent)}
table{border-collapse:collapse;width:100%;font-size:.9rem}.try label{display:block;margin:6px 0;font-size:.9rem}.try input,.try textarea,#try-key{width:100%;max-width:520px;padding:6px 8px;border:1px solid var(--line);border-radius:6px;background:var(--bg);color:var(--fg);font:inherit}.try button{padding:8px 16px;border-radius:6px;border:1px solid var(--accent);background:var(--accent);color:var(--bg);font:inherit;cursor:pointer}td,th{border-top:1px solid var(--line);padding:4px 8px;text-align:left;vertical-align:top}
`;

const pre = (text: string): string => `<pre>${escapeHtml(text)}</pre>`;

function page(baseUrl: string, doc: Doc): string {
  const api = `${baseUrl}${API_PREFIX}`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(PRODUCT_NAME)} API documentation</title><meta name="description" content="${escapeHtml(PUBLIC_DESCRIPTION)}">
<link rel="canonical" href="${baseUrl}/docs"><link rel="stylesheet" href="/docs.css"></head><body><main>
<h1>${escapeHtml(PRODUCT_NAME)} API</h1><p class="muted">Version ${APP_VERSION}. ${escapeHtml(PUBLIC_DESCRIPTION)} The machine readable description is at <a href="/openapi.json">/openapi.json</a>.</p>

<details><summary>Try the API from this page</summary><p class="muted">The Try it panels appear on each endpoint when you are signed in to the dashboard in this browser, or when you paste an API key here. A pasted key is kept in this tab only. Requests are real.</p><label>API key <input id="try-key" type="password" autocomplete="off" placeholder="allov_..."></label><p id="try-bar" class="muted" aria-live="polite"></p></details>

<h2 id="start">Start</h2>
<p>Base address: <code>${escapeHtml(api)}</code>. Every request and answer is JSON unless noted. Send an API key as <code>Authorization: Bearer &lt;key&gt;</code>. Create keys in the dashboard under API keys. A key has scopes: <code>sessions:read</code>, <code>sessions:write</code>, <code>messages:send</code>, <code>messages:read</code> and <code>webhooks:manage</code>, <code>flows:read</code> and <code>flows:write</code>.</p>
${pre(`curl -X POST ${api}/sessions/<session id>/messages \\\n  -H "Authorization: Bearer <key>" -H "Content-Type: application/json" \\\n  -H "${IDEMPOTENCY_HEADER}: order-1042" \\\n  -d '{"to":"254712345678","text":"Your order is ready."}'`)}

<h2 id="sending">Sending messages</h2>
<p>A send is queued and answered at once with status <code>202</code> and the stored message. The session then sends it at a human pace. Follow the result through the <code>message.status</code> webhook or <code>GET /messages/:id</code>. Types: <code>text</code>, <code>image</code>, <code>video</code>, <code>document</code>, <code>audio</code>, <code>voice</code>, <code>location</code> and <code>contact</code>. A file goes by <code>url</code>, or as the raw body of <code>POST /sessions/:id/messages/upload</code> with the file type as Content-Type.</p>
<ul><li><code>replyTo</code>: the id of a stored message in the same chat, to quote it.</li>
<li><code>simulate</code>: set false to skip the typing or recording indicator for one send.</li>
<li>Dashboard only: deleting a session, logging out, disconnecting, revoking a key, deleting a webhook and purging data are refused for API keys.</li>
<li><code>${IDEMPOTENCY_HEADER}</code>: the same key with the same body returns the first message (status 200, header <code>Idempotent-Replay</code>). The same key with a different body answers <code>idempotency_conflict</code>.</li>
<li>Rules that protect the number: the same content to the same person inside the duplicate window is refused with <code>duplicate_message</code>, and the same content to too many different people inside the bulk window is refused with <code>bulk_message_blocked</code>. Both answers carry <code>Retry-After</code>. The values are editable in Settings.</li></ul>
<p>Other actions: <code>POST /sessions/:id/messages/:messageId/reaction</code> (empty emoji removes), <code>PATCH</code> to edit text sent in the last 15 minutes, <code>DELETE</code> to delete for everyone, <code>POST /sessions/:id/read</code>, <code>POST /sessions/:id/presence</code>, <code>GET /sessions/:id/messages/:messageId/media</code> to stream a received file, and <code>GET /sessions/:id/contacts.csv</code>.</p>

<h2 id="webhooks">Webhooks</h2>
<p>Events: ${WEBHOOK_EVENT_TYPES.map((e) => `<code>${e}</code>`).join(', ')}. A webhook can be limited to one session. Each request is a signed POST with the headers <code>${WEBHOOK_SIGNATURE_HEADER}</code>, <code>${WEBHOOK_EVENT_ID_HEADER}</code>, <code>${WEBHOOK_EVENT_TYPE_HEADER}</code> and <code>${WEBHOOK_DELIVERY_ID_HEADER}</code>. Answer with any 2xx status. Failures are retried with growing waits, up to 8 attempts, and can be replayed from the dashboard.</p>
<p>Check the signature: the header looks like <code>t=1700000000,v1=&lt;hex&gt;</code>. Compute HMAC SHA-256 of <code>&lt;t&gt;.&lt;raw body&gt;</code> with your webhook secret, compare it with <code>v1</code> in constant time, and reject a <code>t</code> older than five minutes.</p>
${pre(`const mac = crypto.createHmac('sha256', secret).update(t + '.' + rawBody).digest('hex');`)}
<p><code>chat.updated</code> carries <code>sessionId</code>, <code>chatId</code>, <code>change</code> (<code>read</code>, <code>paused</code>, <code>resumed</code> or <code>renamed</code>), <code>name</code>, <code>unread</code>, <code>pausedUntil</code> and <code>lastAt</code>.</p>
<p>When batching is on for a session, quick consecutive texts of one person arrive as one <code>message.received</code> with <code>batch</code> details. While a person has taken over a chat from the phone, its messages are stored but not sent to webhooks.</p>

<h2 id="flows">Flows</h2>\n<p>A flow is an automation made of a trigger and steps. Create and edit flows in the dashboard canvas, or through the Flows endpoints below with the <code>flows:read</code> and <code>flows:write</code> scopes. Editing changes only the draft. <code>POST /flows/:id/publish</code> checks the draft and makes it live, and a live flow keeps running the published copy until you publish again. Archived flows never run. Archiving a live flow needs <code>"unpublish": true</code>, and deleting a flow is dashboard only. A flow that starts with a webhook trigger has a secret address, <code>POST /hooks/flows/&lt;flow id&gt;/&lt;secret&gt;</code>, that answers <code>202</code> and runs the flow in the background. Send <code>${IDEMPOTENCY_HEADER}</code> to make a repeated call start one run. Flows have their own limits, set in Settings under Automation.</p>\n\n<h2 id="limits">Rate limits</h2>
<p>Every answer carries <code>RateLimit-Limit</code>, <code>RateLimit-Remaining</code> and <code>RateLimit-Reset</code> (seconds). Past the limit the answer is <code>429</code> with <code>Retry-After</code>. Limits apply per API key, per signed in user, per session for sends, and per address for public pages and sign in. They are set in Settings. Counters live in memory, so with several instances each one counts on its own.</p>

<h2 id="errors">Errors</h2>
${pre(`{ "error": { "code": "duplicate_message", "message": "...", "requestId": "req_..." } }`)}
<p>Use <code>code</code>, which is stable. Include <code>requestId</code> when you ask for help.</p>

<h2 id="dashboard">Dashboard only</h2>
<p>Deleting a session, logging out, disconnecting, revoking a key, deleting a webhook and purging data are not available to API keys. In the dashboard each needs your password again, which returns a single use token that is sent in the <code>${CONFIRM_HEADER}</code> header.</p>

<h2 id="reference">Endpoint reference</h2>
${reference(doc, baseUrl)}
</main><script src="/docs.js" defer></script></body></html>`;
}

function llms(baseUrl: string): string {
  return `# ${PRODUCT_NAME}

> ${PUBLIC_DESCRIPTION}

- [API documentation](${baseUrl}/docs): authentication, sending, webhooks, limits and errors.
- [OpenAPI description](${baseUrl}/openapi.json): every endpoint with its fields.

Base address: ${baseUrl}${API_PREFIX}
Authentication: Authorization: Bearer <API key>
Sending is queued: POST /sessions/{id}/messages answers 202, delivery follows through webhooks.
`;
}

export async function registerDocsRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  await app.register(swagger, {
    openapi: {
      openapi: '3.1.0',
      info: { title: `${PRODUCT_NAME} API`, version: APP_VERSION, description: PUBLIC_DESCRIPTION },
      servers: [{ url: `${ctx.config.baseUrl}${API_PREFIX}` }],
      components: { securitySchemes: { bearer: { type: 'http', scheme: 'bearer' } } },
      security: [{ bearer: [] }],
    },
  });

  const limited = (request: FastifyRequest, reply: FastifyReply): void => {
    enforce(
      reply,
      limiter.hit(`public:${request.ip}`, getSettings(ctx).instance().security.publicPerMinute),
    );
  };
  const cache = (reply: FastifyReply) => reply.header('cache-control', 'public, max-age=600');

  app.get('/openapi.json', async (request, reply) => {
    limited(request, reply);
    return cache(reply).type('application/json; charset=utf-8').send(app.swagger());
  });
  // The same document under the API prefix, so a client can find it next to the routes it describes.
  app.get(`${API_PREFIX}/openapi.json`, async (request, reply) => {
    limited(request, reply);
    return cache(reply).type('application/json; charset=utf-8').send(app.swagger());
  });
  app.get('/docs', async (request, reply) => {
    limited(request, reply);
    const doc = app.swagger() as unknown as Doc;
    return cache(reply).type('text/html; charset=utf-8').send(page(ctx.config.baseUrl, doc));
  });
  app.get('/docs.js', async (request, reply) => {
    limited(request, reply);
    return cache(reply).type('application/javascript; charset=utf-8').send(DOCS_SCRIPT);
  });
  app.get('/docs.css', async (request, reply) => {
    limited(request, reply);
    return cache(reply).type('text/css; charset=utf-8').send(CSS);
  });
  app.get('/llms.txt', async (request, reply) => {
    limited(request, reply);
    return cache(reply).type('text/plain; charset=utf-8').send(llms(ctx.config.baseUrl));
  });
}
