import { render, renderValue } from './flow-resolve.js';
import { memoryDelete, memoryGet, memorySet, type MemoryScope } from './flow-memory.js';
import { FlowStepError, type NodeExecutor } from './flow-types.js';

const SCOPES = ['chat', 'session', 'workspace'];

/**
 * A dry run keeps its own scratch memory, one per run. It is thrown away with the run, so a
 * template that reads what it wrote passes without a session and without touching real data.
 */
const scratch = new WeakMap<object, Map<string, unknown>>();

function scratchOf(run: object): Map<string, unknown> {
  let store = scratch.get(run);
  if (!store) {
    store = new Map();
    scratch.set(run, store);
  }
  return store;
}

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

export const memoryNode: NodeExecutor = async (_node, config, run) => {
  const scope = str(config['scope']) || 'chat';
  if (!SCOPES.includes(scope)) {
    throw new FlowStepError('memory_scope', 'Memory scope must be chat, session or workspace.');
  }
  const target = {
    workspaceId: run.workspaceId,
    flowId: run.flowId,
    sessionId: run.trigger.sessionId,
    chatId: run.trigger.chatId,
    scope: scope as MemoryScope,
    shared: config['shared'] === true,
  };
  const key = render(str(config['key']), run).trim();
  if (run.mode === 'test_dry') {
    const slot = `${scope}|${config['shared'] === true ? '*' : run.flowId}|${key}`;
    const store = scratchOf(run);
    const operation = str(config['operation']) || 'set';
    if (operation === 'get') {
      const found = store.has(slot);
      const fallback = str(config['defaultValue'])
        ? renderValue(str(config['defaultValue']), run)
        : null;
      return {
        output: { found, value: found ? store.get(slot) : fallback },
        note: 'Test run: read from a temporary memory that is discarded after the run.',
      };
    }
    if (operation === 'delete') {
      return {
        output: { deleted: store.delete(slot) },
        note: 'Test run: nothing real was deleted.',
      };
    }
    const value = renderValue(typeof config['value'] === 'string' ? config['value'] : '', run);
    store.set(slot, value);
    return {
      output: { key, value, stored: false },
      note: 'Test run: kept in a temporary memory that is discarded after the run.',
    };
  }
  const db = run.services.ctx.database.db;
  const operation = str(config['operation']) || 'set';
  if (operation === 'get') {
    const hit = await memoryGet(db, target, key);
    const fallback = str(config['defaultValue'])
      ? renderValue(str(config['defaultValue']), run)
      : null;
    return { output: { found: hit.found, value: hit.found ? hit.value : fallback } };
  }
  if (operation === 'delete') {
    return { output: { deleted: await memoryDelete(db, target, key) } };
  }
  const value = renderValue(typeof config['value'] === 'string' ? config['value'] : '', run);
  const hours = Number(config['expiryHours']);
  const result = await memorySet(
    db,
    run.services.settings.flows,
    target,
    key,
    value,
    Number.isFinite(hours) && hours > 0 ? hours : null,
  );
  return { output: { key, value, stored: true, expiresAt: result.expiresAt } };
};
