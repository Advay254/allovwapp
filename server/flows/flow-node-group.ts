import { GROUP_OPERATIONS, type GroupAction } from '@allov/shared';
import {
  changeParticipants,
  getGroup,
  parseGroupId,
  setGroupLocked,
  tagMembers,
} from '../groups/group-service.js';
import { isGroupJid } from '../lib/phone.js';
import { findByProviderId, getMessageRow } from '../messages/message-store.js';
import { asStepError, sessionFor } from './flow-node-send.js';
import { render } from './flow-resolve.js';
import { FlowStepError, type NodeExecutor, type RunState } from './flow-types.js';

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const userPart = (id: string): string => (id.split('@')[0] ?? '').split(':')[0] ?? '';

/** The member whose message the triggering message replied to. */
async function quotedSender(run: RunState, sessionId: string): Promise<string> {
  const db = run.services.ctx.database.db;
  const triggerId = String(run.trigger.data['messageId'] ?? '');
  const trigger = triggerId
    ? await getMessageRow(db, run.workspaceId, triggerId).catch(() => null)
    : null;
  const quoted = trigger?.quotedProviderId
    ? await findByProviderId(db, run.workspaceId, sessionId, trigger.quotedProviderId)
    : null;
  if (!quoted?.sender || quoted.direction === 'outbound') {
    throw new FlowStepError(
      'no_quoted_member',
      'Reply to a message of the member this should apply to.',
    );
  }
  return quoted.sender;
}

export const groupNode: NodeExecutor = async (_node, config, run) => {
  const operation = str(config['operation']) || 'tag_all';
  if (!GROUP_OPERATIONS.some(([id]) => id === operation)) {
    throw new FlowStepError('unknown_operation', 'Choose what this step should do in the group.');
  }
  const sessionId = sessionFor(config, run);
  const chatId = run.trigger.chatId ?? '';
  const groupText =
    render(str(config['groupId']), run).trim() || (isGroupJid(chatId) ? chatId : '');
  if (!groupText) {
    throw new FlowStepError(
      'no_group',
      'There is no group. Start the flow from a group message, or give the group address in the step.',
    );
  }
  let groupId: string;
  try {
    groupId = parseGroupId(groupText);
  } catch (err) {
    return asStepError(err);
  }
  if (run.mode === 'test_dry') {
    return {
      output: { ok: false, operation, groupId },
      note: 'Test run: the group was not changed.',
    };
  }
  const ctx = run.services.ctx;
  try {
    // The person who typed the command must be an admin, unless the flow does not start from a
    // message or the step is set to skip the check.
    const senderJid = String(run.trigger.data['fromJid'] ?? '');
    if (config['requireAdmin'] !== false && senderJid) {
      const group = await getGroup(ctx, run.workspaceId, sessionId, groupId);
      const sender = userPart(senderJid);
      const senderNumber = String(run.trigger.data['from'] ?? '');
      const isAdmin = group.participants.some(
        (p) =>
          p.admin !== null &&
          (userPart(p.id) === sender || (senderNumber !== '' && p.phone === senderNumber)),
      );
      if (!isAdmin) {
        throw new FlowStepError('sender_not_admin', 'Only a group admin can use this.');
      }
    }
    if (operation === 'tag_all' || operation === 'tag_admins') {
      const sent = await tagMembers(
        ctx,
        ctx.database.db,
        run.workspaceId,
        sessionId,
        groupId,
        render(str(config['text']), run),
        operation === 'tag_admins',
      );
      return { output: { ok: true, operation, groupId, ...sent } };
    }
    if (operation === 'lock' || operation === 'unlock') {
      await setGroupLocked(ctx, run.workspaceId, sessionId, groupId, operation === 'lock');
      return { output: { ok: true, operation, groupId } };
    }
    const members =
      (str(config['target']) || 'quoted') === 'quoted'
        ? [await quotedSender(run, sessionId)]
        : render(str(config['members']), run)
            .split(/[\s,;]+/)
            .map((m) => m.replace(/^@/, ''))
            .filter(Boolean);
    if (members.length === 0)
      throw new FlowStepError('no_members', 'There are no members to change.');
    const results = await changeParticipants(
      ctx,
      run.workspaceId,
      sessionId,
      groupId,
      operation as GroupAction,
      members.slice(0, 50),
    );
    const failed = results.filter((r) => !r.ok);
    return {
      output: { ok: failed.length === 0, operation, groupId, count: results.length, results },
      ...(failed.length > 0
        ? { note: `${failed.length} of ${results.length} members were not changed.` }
        : {}),
    };
  } catch (err) {
    if (err instanceof FlowStepError) throw err;
    return asStepError(err);
  }
};
