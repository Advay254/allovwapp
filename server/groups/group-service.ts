import type { GroupAction, GroupDto, GroupSummaryDto } from '@allov/shared';
import { largestFileBytes } from '../media/media-limit.js';
import type { Executor } from '../db/connection.js';
import { AppError } from '../lib/app-error.js';
import type { AppContext } from '../lib/context.js';
import { GROUP_SUFFIX, PERSON_SUFFIX, LID_SUFFIX, parsePhoneDigits } from '../lib/phone.js';
import { liveConnection } from '../messages/message-actions.js';
import { queueMessage } from '../messages/message-service.js';
import type { GroupDetails } from '../provider/provider-index.js';
import { getSettings } from '../settings/settings-store.js';

const GROUP_PATTERN = /^[0-9]{5,20}(-[0-9]{1,20})?@g\.us$/;

export function parseGroupId(raw: string): string {
  const id = raw.trim();
  if (!GROUP_PATTERN.test(id)) {
    throw new AppError('validation_failed', {
      message: `A group address looks like 1203630000000000@g.us. It ends with ${GROUP_SUFFIX}.`,
    });
  }
  return id;
}

/** A phone number in digits, or a member address taken from the group, becomes an address. */
export function parseMember(raw: string): string {
  const value = raw.trim().replace(/^\+/, '');
  const digits = parsePhoneDigits(value);
  if (digits) return `${digits}${PERSON_SUFFIX}`;
  if (/^[0-9]{5,20}(@s\.whatsapp\.net|@lid)$/.test(value)) return value;
  throw new AppError('invalid_phone_number', {
    message:
      'Members are phone numbers in digits with the country code, or member addresses from the group.',
  });
}

function toDto(g: GroupDetails): GroupDto {
  return {
    id: g.id,
    subject: g.subject,
    description: g.description,
    size: g.size,
    announce: g.announce,
    restrict: g.restrict,
    createdAt: g.createdAt ? g.createdAt.toISOString() : null,
    selfIsAdmin: g.selfIsAdmin,
    participants: g.participants.map((p) => ({
      id: p.id,
      phone: p.phone,
      admin: p.admin,
      self: p.isSelf,
    })),
  };
}

async function details(
  ctx: AppContext,
  workspaceId: string,
  sessionId: string,
  groupId: string,
): Promise<GroupDetails> {
  const conn = await liveConnection(ctx, workspaceId, sessionId);
  try {
    return await conn.groupDetails(parseGroupId(groupId));
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError('not_found', {
      message: 'That group was not found, or this number is not in it.',
    });
  }
}

export async function listGroups(
  ctx: AppContext,
  workspaceId: string,
  sessionId: string,
): Promise<GroupSummaryDto[]> {
  const conn = await liveConnection(ctx, workspaceId, sessionId);
  const groups = await conn.listGroups().catch(() => {
    throw new AppError('group_action_failed', { message: 'WhatsApp did not return the groups.' });
  });
  return groups.sort((a, b) => a.subject.localeCompare(b.subject));
}

export async function getGroup(
  ctx: AppContext,
  workspaceId: string,
  sessionId: string,
  groupId: string,
): Promise<GroupDto> {
  return toDto(await details(ctx, workspaceId, sessionId, groupId));
}

function assertAdmin(group: GroupDetails): void {
  if (!group.selfIsAdmin) {
    throw new AppError('group_action_failed', {
      message: 'The linked number is not an admin of this group, so it cannot change it.',
    });
  }
}

export interface ParticipantOutcome {
  id: string;
  ok: boolean;
  status: string;
}

/** Add, remove, promote or demote members. The linked number can never remove or demote itself. */
export async function changeParticipants(
  ctx: AppContext,
  workspaceId: string,
  sessionId: string,
  groupId: string,
  action: GroupAction,
  numbers: string[],
): Promise<ParticipantOutcome[]> {
  const group = await details(ctx, workspaceId, sessionId, groupId);
  assertAdmin(group);
  const wanted = [...new Set(numbers.map(parseMember))];
  const own = new Set(group.participants.filter((p) => p.isSelf).map((p) => p.id));
  const bare = (jid: string): string => jid.split('@')[0] ?? '';
  const ownUsers = new Set([...own].map(bare));
  if (action !== 'add' && action !== 'promote') {
    const hit = wanted.find((w) => ownUsers.has(bare(w)));
    if (hit) {
      throw new AppError('validation_failed', {
        message: 'The linked number cannot remove or demote itself.',
      });
    }
  }
  // A person given by phone number may be shown in the group by a private address. The group
  // list is used to find the address WhatsApp expects.
  const byPhone = new Map(group.participants.filter((p) => p.phone).map((p) => [p.phone, p.id]));
  const targets = wanted.map((w) => {
    if (w.endsWith(LID_SUFFIX) || action === 'add') return w;
    return byPhone.get(bare(w)) ?? w;
  });
  const conn = await liveConnection(ctx, workspaceId, sessionId);
  const results = await conn.updateGroupParticipants(group.id, targets, action).catch(() => {
    throw new AppError('group_action_failed');
  });
  return results.map((r) => ({ id: r.id, ok: r.status.startsWith('2'), status: r.status }));
}

/** Locked: only admins can write. Unlocked: everyone can. */
export async function setGroupLocked(
  ctx: AppContext,
  workspaceId: string,
  sessionId: string,
  groupId: string,
  announce: boolean,
): Promise<void> {
  const group = await details(ctx, workspaceId, sessionId, groupId);
  assertAdmin(group);
  const conn = await liveConnection(ctx, workspaceId, sessionId);
  await conn.setGroupAnnounce(group.id, announce).catch(() => {
    throw new AppError('group_action_failed');
  });
}

/** Queues one message that mentions every member, or every admin. */
export async function tagMembers(
  ctx: AppContext,
  db: Executor,
  workspaceId: string,
  sessionId: string,
  groupId: string,
  text: string,
  adminsOnly: boolean,
): Promise<{ messageId: string; mentioned: number }> {
  const group = await details(ctx, workspaceId, sessionId, groupId);
  const chosen = group.participants.filter((p) => !p.isSelf && (!adminsOnly || p.admin !== null));
  if (chosen.length === 0) {
    throw new AppError('validation_failed', { message: 'There is nobody to mention.' });
  }
  const lines = chosen.map((p) => `@${(p.id.split('@')[0] ?? '').split(':')[0] ?? ''}`);
  const body = `${text.trim() ? `${text.trim()}\n\n` : ''}${lines.join(' ')}`;
  const settings = await getSettings(ctx).forWorkspace(workspaceId);
  const { message } = await queueMessage(db, {
    workspaceId,
    sessionId,
    to: { chatId: group.id, kind: 'group' },
    type: 'text',
    text: body,
    mentions: chosen.map((p) => p.id),
    simulate: true,
    maxMediaBytes: await largestFileBytes(ctx, workspaceId),
    rules: settings.messaging,
  });
  return { messageId: message.id, mentioned: chosen.length };
}
