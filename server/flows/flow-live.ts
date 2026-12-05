import { and, isNull, isNotNull } from 'drizzle-orm';
import type { FlowGraph } from '@allov/shared';
import type { Executor } from '../db/connection.js';
import { flows } from '../db/schema.js';
import { compile, type Compiled } from './flow-runner.js';
import { asGraph } from './flow-store.js';
import type { FlowSettingsRecord } from './flow-types.js';

/** A published flow, ready to run. Only the published copy is ever here, never the draft. */
export interface LiveFlow {
  id: string;
  workspaceId: string;
  name: string;
  scope: 'all' | 'session';
  sessionId: string | null;
  triggerType: string;
  version: number;
  graph: FlowGraph;
  compiled: Compiled;
  settings: FlowSettingsRecord;
  webhookTokenHash: string | null;
}

const TTL_MS = 5000;

/** Published, unarchived flows, kept 5 seconds in memory and dropped at once on a change here. */
export class LiveFlows {
  private cache: { at: number; list: LiveFlow[] } | null = null;
  private readonly compiled = new Map<string, Compiled>();

  constructor(private readonly db: () => Executor) {}

  invalidate(): void {
    this.cache = null;
  }

  async all(): Promise<LiveFlow[]> {
    if (this.cache && Date.now() - this.cache.at < TTL_MS) return this.cache.list;
    const rows = await this.db()
      .select()
      .from(flows)
      .where(and(isNull(flows.archivedAt), isNotNull(flows.published)))
      .limit(2000);
    const list: LiveFlow[] = [];
    for (const row of rows) {
      const graph = asGraph(row.published);
      const key = `${row.id}:${row.version}`;
      let compiled = this.compiled.get(key);
      try {
        if (!compiled) {
          compiled = compile(graph);
          if (this.compiled.size > 500) this.compiled.clear();
          this.compiled.set(key, compiled);
        }
      } catch {
        continue;
      }
      list.push({
        id: row.id,
        workspaceId: row.workspaceId,
        name: row.name,
        scope: row.scope === 'session' ? 'session' : 'all',
        sessionId: row.sessionId,
        triggerType: compiled.trigger.type,
        version: row.version,
        graph,
        compiled,
        settings: row.settings as FlowSettingsRecord,
        webhookTokenHash: row.webhookTokenHash,
      });
    }
    this.cache = { at: Date.now(), list };
    return list;
  }

  async byId(workspaceId: string, id: string): Promise<LiveFlow | null> {
    return (await this.all()).find((f) => f.id === id && f.workspaceId === workspaceId) ?? null;
  }

  /** The flows that listen for one kind of event in one session. */
  async listening(
    workspaceId: string,
    type: string,
    sessionId: string | null,
  ): Promise<LiveFlow[]> {
    return (await this.all()).filter(
      (f) =>
        f.workspaceId === workspaceId &&
        f.triggerType === type &&
        (f.scope === 'all' || (f.sessionId !== null && f.sessionId === sessionId)),
    );
  }
}
