import { render, renderValue } from './flow-resolve.js';
import { memoryDelete, memoryGet, memorySet, type MemoryScope } from './flow-memory.js';
import { FlowStepError, type NodeExecutor } from './flow-types.js';

const SCOPES = ['chat', 'session', 'workspace'];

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
    if (run.mode === 'test_dry')
      return { output: { deleted: false }, note: 'Test run: nothing was deleted.' };
    return { output: { deleted: await memoryDelete(db, target, key) } };
  }
  const value = renderValue(typeof config['value'] === 'string' ? config['value'] : '', run);
  if (run.mode === 'test_dry')
    return { output: { key, value, stored: false }, note: 'Test run: nothing was remembered.' };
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
