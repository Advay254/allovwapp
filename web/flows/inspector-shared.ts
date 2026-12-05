import type { FlowNode } from '@allov/shared';

export type Cfg = Record<string, unknown>;
export const s = (v: unknown): string => (typeof v === 'string' ? v : '');
export const n = (v: unknown, d = 0): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : d;
export const list = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

export interface InspectorContext {
  sessions: Array<{ id: string; name: string }>;
  callable: Array<{ id: string; name: string }>;
  errorTargets: Array<{ id: string; name: string }>;
  webhook: {
    hasToken: boolean;
    flowId: string;
    baseUrl: string;
    revealed: string | null;
    onRegenerate: () => void;
    regenerating: boolean;
    published: boolean;
  };
  aiConfigured: boolean;
}

export interface BodyProps {
  node: FlowNode;
  ctx: InspectorContext;
  onConfig: (patch: Cfg) => void;
}
