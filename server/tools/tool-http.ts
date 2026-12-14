import { ToolError, type ToolHttp } from '../flows/flow-tools.js';
import { GuardError, guardedRequest } from '../lib/net-guard.js';

/** The guarded network call every tool uses, from a flow or from a chat command. */
export function toolHttp(timeoutMs: number, maxBytes: number): ToolHttp {
  return async (url, init) => {
    try {
      const response = await guardedRequest(url, {
        method: init?.method ?? 'GET',
        headers: { 'User-Agent': 'AllovWapp-Flows', Accept: 'application/json', ...init?.headers },
        body: init?.body,
        timeoutMs,
        maxBytes,
        requireHttps: false,
        maxRedirects: 3,
      });
      const raw = response.body.toString('utf8');
      let body: unknown = raw;
      try {
        body = JSON.parse(raw);
      } catch {
        /* Plain text stays text. */
      }
      return { status: response.status, body };
    } catch (err) {
      if (err instanceof GuardError)
        throw new ToolError(
          `http_${err.code}`,
          err.message,
          err.code === 'timeout' || err.code === 'network',
        );
      throw err;
    }
  };
}
