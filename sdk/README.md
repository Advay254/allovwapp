# @allov/sdk

A small TypeScript client for the AllovWapp REST API. It has no dependencies and uses `fetch`, so it runs on Node 18 or newer, in browsers and on edge runtimes. Keep API keys on a server.

```ts
import { AllovClient, verifyWebhookSignature } from '@allov/sdk';

const allov = new AllovClient({
  baseUrl: 'https://gateway.example.com',
  apiKey: process.env.ALLOV_KEY!,
});

const { items } = await allov.sessions.list();
const queued = await allov.messages.send(
  items[0].id,
  '254712345678',
  { type: 'text', text: 'Your order is ready.' },
  { idempotencyKey: 'order-1042' },
);
console.log(queued.status); // "queued"
```

Sends are queued and leave at a human pace. Follow the result with a webhook.

```ts
// In your webhook handler, with the raw request body as text:
const ok = await verifyWebhookSignature(secret, request.headers['x-allov-signature'], rawBody);
```

Failures throw `AllovError` with `status`, `code`, `message`, `requestId` and `retryAfterSeconds` (set when the service asks you to wait). Codes include `duplicate_message`, `bulk_message_blocked` and `rate_limited`. The full reference is at `/docs` on your service.

## Number safety

```ts
const safety = await allov.sessions.safety(sessionId);
// { sentToday, dailyCap, hourlyCap, minuteCap, gapMinMs, gapMaxMs, slowedDown, paused, warmup, note }
```

Messages have a `deleted` flag. The new webhook events `session.slowed_down` and `session.paused` are described in `docs/API.md`.
