import { and, eq, gt, lte, sql } from 'drizzle-orm';
import type { Settings } from '@allov/shared';
import type { Executor } from '../db/connection.js';
import { flowMemory } from '../db/schema.js';
import { deleteInBatches } from '../lib/batch-delete.js';
import { FlowStepError } from './flow-types.js';

export type MemoryScope = 'chat' | 'session' | 'workspace';
const KEY = /^[A-Za-z0-9_.:-]{1,64}$/;

export interface MemoryTarget {
  workspaceId: string;
  flowId: string;
  sessionId: string | null;
  chatId: string | null;
  scope: MemoryScope;
  shared: boolean;
}

function ownerOf(t: MemoryTarget): string {
  if (t.scope === 'workspace') return 'workspace';
  if (!t.sessionId)
    throw new FlowStepError(
      'memory_scope',
      'This run has no session, so session and chat memory cannot be used.',
    );
  if (t.scope === 'session') return `session:${t.sessionId}`;
  if (!t.chatId)
    throw new FlowStepError(
      'memory_scope',
      'This run has no chat, so chat memory cannot be used. Use session or workspace memory.',
    );
  return `chat:${t.sessionId}:${t.chatId}`;
}

const namespaceOf = (t: MemoryTarget): string => (t.shared ? '*' : t.flowId);

function checkKey(key: string, maxBytes = 64): void {
  if (Buffer.byteLength(key) > maxBytes || !KEY.test(key)) {
    throw new FlowStepError(
      'memory_key',
      'A memory key is 1 to 64 letters, digits, dots, hyphens, underscores or colons.',
    );
  }
}

export async function memoryGet(
  db: Executor,
  t: MemoryTarget,
  key: string,
): Promise<{ found: boolean; value: unknown }> {
  checkKey(key);
  const rows = await db
    .select({ value: flowMemory.value })
    .from(flowMemory)
    .where(
      and(
        eq(flowMemory.workspaceId, t.workspaceId),
        eq(flowMemory.owner, ownerOf(t)),
        eq(flowMemory.namespace, namespaceOf(t)),
        eq(flowMemory.key, key),
        gt(flowMemory.expiresAt, new Date()),
      ),
    )
    .limit(1);
  return rows[0] ? { found: true, value: rows[0].value } : { found: false, value: null };
}

export async function memorySet(
  db: Executor,
  limits: Settings['flows'],
  t: MemoryTarget,
  key: string,
  value: unknown,
  expiryHours: number | null,
): Promise<{ expiresAt: string }> {
  checkKey(key, limits.memoryMaxKeyBytes);
  const bytes = Buffer.byteLength(JSON.stringify(value ?? null));
  if (bytes > limits.memoryMaxValueBytes) {
    throw new FlowStepError(
      'memory_too_large',
      `That value is ${bytes} bytes. Memory values are limited to ${limits.memoryMaxValueBytes} bytes.`,
    );
  }
  const hours = Math.min(
    Math.max(expiryHours ?? limits.memoryDefaultExpiryHours, 1),
    limits.memoryMaxExpiryHours,
  );
  const owner = ownerOf(t);
  const namespace = namespaceOf(t);
  const existing = await memoryGet(db, t, key);
  if (!existing.found) {
    const chatCount = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(flowMemory)
      .where(
        and(
          eq(flowMemory.workspaceId, t.workspaceId),
          eq(flowMemory.owner, owner),
          gt(flowMemory.expiresAt, new Date()),
        ),
      );
    if (t.scope === 'chat' && (chatCount[0]?.n ?? 0) >= limits.memoryMaxKeysPerChat) {
      throw new FlowStepError(
        'memory_full',
        `This chat already holds ${limits.memoryMaxKeysPerChat} remembered values. Delete one first.`,
      );
    }
    const total = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(flowMemory)
      .where(eq(flowMemory.workspaceId, t.workspaceId));
    if ((total[0]?.n ?? 0) >= limits.memoryMaxKeysTotal) {
      throw new FlowStepError('memory_full', 'Flow memory for this workspace is full.');
    }
  }
  const expiresAt = new Date(Date.now() + hours * 3_600_000);
  await db
    .insert(flowMemory)
    .values({
      workspaceId: t.workspaceId,
      owner,
      namespace,
      key,
      value: value ?? null,
      sessionId: t.scope === 'workspace' ? null : t.sessionId,
      flowId: t.shared ? null : t.flowId,
      expiresAt,
    })
    .onConflictDoUpdate({
      target: [flowMemory.workspaceId, flowMemory.owner, flowMemory.namespace, flowMemory.key],
      set: { value: value ?? null, expiresAt, updatedAt: new Date() },
    });
  return { expiresAt: expiresAt.toISOString() };
}

export async function memoryDelete(db: Executor, t: MemoryTarget, key: string): Promise<boolean> {
  checkKey(key);
  const rows = await db
    .delete(flowMemory)
    .where(
      and(
        eq(flowMemory.workspaceId, t.workspaceId),
        eq(flowMemory.owner, ownerOf(t)),
        eq(flowMemory.namespace, namespaceOf(t)),
        eq(flowMemory.key, key),
      ),
    )
    .returning({ key: flowMemory.key });
  return rows.length > 0;
}

/** Removes every value a flow owns. Used by Clear memory in the flow settings. */
export async function clearFlowMemory(
  db: Executor,
  workspaceId: string,
  flowId: string,
): Promise<number> {
  const rows = await db
    .delete(flowMemory)
    .where(and(eq(flowMemory.workspaceId, workspaceId), eq(flowMemory.flowId, flowId)))
    .returning({ key: flowMemory.key });
  return rows.length;
}

/** Removes expired values. Called by the retention sweep. */
export async function pruneMemory(db: Executor): Promise<number> {
  return deleteInBatches(db, 'flow_memory', lte(flowMemory.expiresAt, new Date()));
}
