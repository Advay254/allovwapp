import { GuardError, guardedRequest } from '../lib/net-guard.js';
import { render, renderDeep } from './flow-resolve.js';
import { FlowStepError, type NodeExecutor } from './flow-types.js';

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;
const RESERVED = new Set(['host', 'content-length', 'connection', 'transfer-encoding']);

export const httpNode: NodeExecutor = async (_node, config, run) => {
  const method = (METHODS as readonly string[]).includes(str(config['method']))
    ? (str(config['method']) as (typeof METHODS)[number])
    : 'GET';
  const url = render(str(config['url']), run).trim();
  const limits = run.services.settings.flows;
  const headers: Record<string, string> = {
    'User-Agent': 'AllovWapp-Flows',
    Accept: 'application/json, text/plain, */*',
  };
  for (const h of (config['headers'] as Array<{ key: string; value: string }> | undefined) ?? []) {
    const key = render(h.key ?? '', run).trim();
    if (!/^[A-Za-z0-9-]{1,60}$/.test(key) || RESERVED.has(key.toLowerCase())) continue;
    headers[key] = render(h.value ?? '', run).slice(0, 2000);
  }
  const body = method === 'GET' ? '' : render(str(config['body']), run);
  if (body && !Object.keys(headers).some((k) => k.toLowerCase() === 'content-type')) {
    headers['Content-Type'] = /^\s*[[{]/.test(body) ? 'application/json' : 'text/plain';
  }
  if (run.mode === 'test_dry' && method !== 'GET') {
    return {
      output: { status: 0, ok: false, body: null },
      note: `Test run: the ${method} request was not sent.`,
    };
  }
  const timeoutMs =
    Math.min(
      Math.max(Number(config['timeoutSeconds']) || limits.httpTimeoutSeconds, 1),
      limits.httpTimeoutSeconds,
    ) * 1000;
  let response;
  try {
    response = await guardedRequest(url, {
      method,
      headers,
      body: body || undefined,
      timeoutMs,
      maxBytes: limits.httpMaxResponseKb * 1024,
      requireHttps: false,
      maxRedirects: 3,
    });
  } catch (err) {
    if (err instanceof GuardError) {
      const retryable = err.code === 'timeout' || err.code === 'network';
      throw new FlowStepError(`http_${err.code}`, err.message, retryable);
    }
    throw err;
  }
  const raw = response.body.toString('utf8');
  let parsed: unknown = raw;
  try {
    parsed = JSON.parse(raw);
  } catch {
    /* Plain text stays text. */
  }
  const output = {
    status: response.status,
    ok: response.status < 400,
    body: parsed,
    text: raw.slice(0, 8192),
  };
  if (response.status >= 400) {
    const retryable = response.status === 429 || response.status >= 500;
    const hint =
      response.status === 401 || response.status === 403
        ? 'The server refused the credentials. Check the secret used in the headers.'
        : null;
    const snippet = raw.slice(0, 300).replace(/\s+/g, ' ');
    throw new FlowStepError(
      `http_${response.status}`,
      `The server answered ${response.status}.`,
      retryable,
      hint ?? (retryable ? 'Increase the wait between retries or the retry count.' : null),
      { statusCode: response.status, snippet, cause: `HTTP ${response.status}` },
    );
  }
  return { output };
};

export { renderDeep };
