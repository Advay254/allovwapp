import type {
  Chat,
  FlowExecution,
  FlowSummary,
  Message,
  Page,
  SendBody,
  SendOptions,
  Session,
  StatusItem,
  Webhook,
} from './types.js';

export * from './types.js';

export interface SessionSafety {
  sentToday: number;
  dailyCap: number;
  hourlyCap: number;
  minuteCap: number;
  gapMinMs: number;
  gapMaxMs: number;
  slowedDown: boolean;
  paused: boolean;
  warmup: { day: number; days: number; cap: number } | null;
  note: string;
}

export class AllovError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly requestId: string | null,
    readonly retryAfterSeconds: number | null,
  ) {
    super(message);
    this.name = 'AllovError';
  }
}

export interface ClientOptions {
  /** The address of the service, for example https://gateway.example.com. */
  baseUrl: string;
  /** An API key. Create one in the dashboard under API keys. */
  apiKey: string;
  /** Replace the global fetch, for example in tests. */
  fetch?: typeof fetch;
  /** Milliseconds before a request is given up. Default 30000. */
  timeoutMs?: number;
}

type Query = Record<string, string | number | undefined>;

/** A client for the REST API. Every method returns the parsed answer or throws AllovError. */
export class AllovClient {
  private readonly base: string;
  private readonly doFetch: typeof fetch;

  constructor(private readonly options: ClientOptions) {
    this.base = `${options.baseUrl.replace(/\/+$/, '')}/api/v1`;
    this.doFetch = options.fetch ?? fetch;
  }

  private async call<T>(
    method: string,
    path: string,
    init: { query?: Query; body?: unknown; headers?: Record<string, string> } = {},
  ): Promise<T> {
    const url = new URL(`${this.base}${path}`);
    for (const [key, value] of Object.entries(init.query ?? {}))
      if (value !== undefined) url.searchParams.set(key, String(value));
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.options.apiKey}`,
      Accept: 'application/json',
      ...init.headers,
    };
    if (init.body !== undefined) headers['Content-Type'] = 'application/json';
    const response = await this.doFetch(url, {
      method,
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: AbortSignal.timeout(this.options.timeoutMs ?? 30_000),
    });
    if (!response.ok) throw await this.error(response);
    return (await response.json()) as T;
  }

  private async error(response: Response): Promise<AllovError> {
    let code = 'unknown_error';
    let message = `The service answered ${response.status}.`;
    let requestId = response.headers.get('X-Allov-Request-Id');
    try {
      const body = (await response.json()) as {
        error?: { code: string; message: string; requestId?: string };
      };
      if (body.error) {
        code = body.error.code;
        message = body.error.message;
        requestId = body.error.requestId ?? requestId;
      }
    } catch {
      /* The answer was not JSON. The defaults apply. */
    }
    const retry = Number(response.headers.get('Retry-After'));
    return new AllovError(
      response.status,
      code,
      message,
      requestId,
      Number.isFinite(retry) && retry > 0 ? retry : null,
    );
  }

  readonly sessions = {
    list: () => this.call<{ items: Session[] }>('GET', '/sessions'),
    get: (id: string) => this.call<Session>('GET', `/sessions/${id}`),
    create: (name: string) => this.call<Session>('POST', '/sessions', { body: { name } }),
    connect: (id: string) => this.call<Session>('POST', `/sessions/${id}/connect`, { body: {} }),
    /** Number safety: sent today against the caps, slowdown, pause and warm-up. */
    safety: (id: string) => this.call<SessionSafety>('GET', `/sessions/${id}/safety`),
  };

  readonly messages = {
    /** Queues a message. The answer has the status "queued". */
    send: (sessionId: string, to: string, message: SendBody, options: SendOptions = {}) =>
      this.call<Message>('POST', `/sessions/${sessionId}/messages`, {
        body: {
          to,
          ...message,
          ...(options.replyTo ? { replyTo: options.replyTo } : {}),
          ...(options.simulate === false ? { simulate: false } : {}),
        },
        headers: options.idempotencyKey ? { 'Idempotency-Key': options.idempotencyKey } : {},
      }),
    get: (id: string) => this.call<Message>('GET', `/messages/${id}`),
    list: (
      filter: {
        sessionId?: string;
        direction?: 'inbound' | 'outbound';
        status?: string;
        before?: string;
        limit?: number;
      } = {},
    ) => this.call<Page<Message>>('GET', '/messages', { query: filter }),
    react: (sessionId: string, messageId: string, emoji: string) =>
      this.call<Message>('POST', `/sessions/${sessionId}/messages/${messageId}/reaction`, {
        body: { emoji },
      }),
    edit: (sessionId: string, messageId: string, text: string) =>
      this.call<Message>('PATCH', `/sessions/${sessionId}/messages/${messageId}`, {
        body: { text },
      }),
    remove: (sessionId: string, messageId: string) =>
      this.call<Message>('DELETE', `/sessions/${sessionId}/messages/${messageId}`),
    markRead: (sessionId: string, chatId: string) =>
      this.call<{ ok: boolean; count: number }>('POST', `/sessions/${sessionId}/read`, {
        body: { chatId },
      }),
    presence: (
      sessionId: string,
      to: string,
      state: 'composing' | 'recording' | 'paused' | 'available' | 'unavailable',
    ) =>
      this.call<{ ok: boolean }>('POST', `/sessions/${sessionId}/presence`, {
        body: { to, state },
      }),
  };

  readonly chats = {
    list: (sessionId: string, filter: { q?: string; before?: string; limit?: number } = {}) =>
      this.call<Page<Chat>>('GET', '/chats', { query: { sessionId, ...filter } }),
    messages: (
      sessionId: string,
      chatId: string,
      filter: { before?: string; limit?: number } = {},
    ) =>
      this.call<Page<Message>>('GET', '/chats/messages', {
        query: { sessionId, chatId, ...filter },
      }),
  };

  readonly statuses = {
    list: (sessionId?: string) =>
      this.call<{
        groups: Array<{ senderJid: string; senderName: string | null; items: StatusItem[] }>;
        storageReady: boolean;
      }>('GET', '/statuses', { query: { sessionId } }),
  };

  /** Flows need the flows:read scope to read and flows:write to change. Deleting a flow is dashboard only. */
  readonly flows = {
    list: (state?: 'active' | 'draft' | 'archived' | 'all') =>
      this.call<{ items: FlowSummary[] }>('GET', `/flows${state ? `?state=${state}` : ''}`),
    get: (id: string) => this.call<FlowSummary & { graph: unknown }>('GET', `/flows/${id}`),
    publish: (id: string) =>
      this.call<{ flow: FlowSummary; webhookToken: string | null }>(
        'POST',
        `/flows/${id}/publish`,
        { body: {} },
      ),
    unpublish: (id: string) =>
      this.call<FlowSummary>('POST', `/flows/${id}/unpublish`, { body: {} }),
    archive: (id: string, options: { unpublish?: boolean } = {}) =>
      this.call<FlowSummary>('POST', `/flows/${id}/archive`, { body: options }),
    unarchive: (id: string) =>
      this.call<FlowSummary>('POST', `/flows/${id}/unarchive`, { body: {} }),
    test: (id: string, mode: 'dry' | 'live', sample: Record<string, unknown> = {}) =>
      this.call<{ executionId: string | null; status: string; message: string | null }>(
        'POST',
        `/flows/${id}/test`,
        {
          body: { mode, sample },
        },
      ),
    executions: (id: string) =>
      this.call<{ items: FlowExecution[] }>('GET', `/flows/${id}/executions`),
    /** One run with its steps and, for error reports, the linked run. */
    execution: (id: string, executionId: string) =>
      this.call<
        FlowExecution & {
          detail: Record<string, unknown>;
          sourceRun: { flowId: string; executionId: string } | null;
          errorRun: { flowId: string; executionId: string } | null;
        }
      >('GET', `/flows/${id}/executions/${executionId}`),
  };

  /** Puts a failed message back in the queue. */
  retryMessage(sessionId: string, messageId: string): Promise<Message> {
    return this.call<Message>('POST', `/sessions/${sessionId}/messages/${messageId}/retry`, {
      body: {},
    });
  }

  /** Pauses automation in one chat for an hour, or resumes it. */
  pauseChat(sessionId: string, chatId: string, paused: boolean): Promise<{ ok: boolean }> {
    return this.call<{ ok: boolean }>('POST', '/chats/pause', {
      body: { sessionId, chatId, paused },
    });
  }

  readonly webhooks = {
    list: () => this.call<{ items: Webhook[] }>('GET', '/webhooks'),
    /** The signing secret is in the answer once. Keep it. */
    create: (url: string, events: string[], sessionId?: string) =>
      this.call<{ endpoint: Webhook; secret: string }>('POST', '/webhooks', {
        body: { url, events, ...(sessionId ? { sessionId } : {}) },
      }),
    test: (id: string) => this.call<{ id: string }>('POST', `/webhooks/${id}/test`, { body: {} }),
  };
}

function toHex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Checks the X-Allov-Signature header of a webhook request. Pass the raw body text, not parsed
 * JSON. Rejects a timestamp older than the tolerance (five minutes by default).
 */
export async function verifyWebhookSignature(
  secret: string,
  header: string,
  rawBody: string,
  toleranceSeconds = 300,
): Promise<boolean> {
  const parts = Object.fromEntries(
    header.split(',').map((part) => part.trim().split('=') as [string, string]),
  );
  const t = Number(parts['t']);
  if (!Number.isInteger(t) || Math.abs(Date.now() / 1000 - t) > toleranceSeconds || !parts['v1'])
    return false;
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const expected = toHex(
    await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${t}.${rawBody}`)),
  );
  const given = parts['v1'];
  if (given.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i += 1) diff |= expected.charCodeAt(i) ^ given.charCodeAt(i);
  return diff === 0;
}
