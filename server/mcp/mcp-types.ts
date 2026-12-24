import type { ApiKeyScope } from '@allov/shared';
import type { TSchema } from '@sinclair/typebox';

/** The REST call a tool makes. Every tool goes through a normal API route, so rules always apply. */
export interface RestCall {
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  path: string;
  query?: Record<string, unknown>;
  body?: unknown;
}

export interface McpTool {
  name: string;
  /** One line, so an AI client picks the right tool. */
  description: string;
  scope: ApiKeyScope;
  input: TSchema;
  call: (args: Record<string, unknown>) => RestCall;
  /** Removes anything that must never leave through MCP. */
  clean?: (result: unknown) => unknown;
}
