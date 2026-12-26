import { and, asc, count, eq, inArray, isNotNull, lte, ne, sum } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { Type, type TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import { authenticatePrincipal, authorize, requirePrincipal } from '../http/principal.js';
import { scheduledMessages as table } from '../db/schema-scheduled.js';
import type { AppContext } from '../lib/context.js';
import { AppError } from '../lib/app-error.js';
import { parseRecipient } from '../lib/phone.js';
import { describeError } from '../lib/log.js';
import { getSessionRow } from '../sessions/session-service.js';
import { getSettings } from '../settings/settings-store.js';
import { largestFileBytes } from '../media/media-limit.js';
import { uploadStore } from './message-uploads.js';
import { queueMessage } from './message-service.js';
import { postDueStatuses } from '../statuses/status-schedule.js';

const MAX_AHEAD_MS = 30 * 86_400_000;
const GRACE_MS = 30 * 60_000;
const MAX_PER_CHAT = 20;
const MAX_PER_WORKSPACE = 200;

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_HELD_BYTES = 50 * 1024 * 1024;

const kindOf = (mimetype: string) =>
  /^image\/(jpeg|png|webp)$/.test(mimetype)
    ? ('image' as const)
    : mimetype.startsWith('video/')
      ? ('video' as const)
      : mimetype.startsWith('audio/')
        ? ('audio' as const)
        : ('document' as const);

/** Rows go to the dashboard without the file itself. */
const shown = ({ fileData: _file, ...row }: typeof table.$inferSelect) => row;

const invalid = (message: string) => new AppError('validation_failed', { message });

/** Sends what is due. The idempotency key makes a second worker or a restart harmless. */
export async function sendDue(ctx: AppContext): Promise<void> {
  const db = ctx.database.db;
  const due = await db
    .select()
    .from(table)
    .where(and(eq(table.state, 'scheduled'), lte(table.runAt, new Date())))
    .orderBy(asc(table.runAt))
    .limit(20);
  for (const row of due) {
    const finish = (patch: Partial<typeof table.$inferInsert>) =>
      db
        .update(table)
        .set(patch)
        .where(and(eq(table.id, row.id), eq(table.state, 'scheduled')));
    const late = Date.now() - row.runAt.getTime() > GRACE_MS;
    try {
      if (late) {
        await finish({ state: 'missed', failure: 'It could not be sent within 30 minutes.' });
        continue;
      }
      const to = parseRecipient(row.chatId);
      if (!to) throw new Error('The recipient is not valid.');
      const settings = await getSettings(ctx).forWorkspace(row.workspaceId);
      const type = row.fileData ? kindOf(row.mimetype ?? '') : ('text' as const);
      const { message } = await queueMessage(db, {
        ...(row.fileData
          ? {
              upload: {
                data: Buffer.from(row.fileData, 'base64'),
                mimetype: row.mimetype ?? 'application/octet-stream',
              },
              uploads: uploadStore(ctx, row.workspaceId, row.sessionId),
              fileName: row.fileName ?? undefined,
              caption: type === 'audio' ? undefined : row.text || undefined,
              simulate: false,
            }
          : { text: row.text }),
        workspaceId: row.workspaceId,
        sessionId: row.sessionId,
        to,
        type,
        idempotencyKey: `scheduled-${row.id}`,
        maxMediaBytes: await largestFileBytes(ctx, row.workspaceId),
        rules: settings.messaging,
      });
      await finish({ state: 'sent', messageId: message.id, fileData: null, fileBytes: 0 });
    } catch (err) {
      // Not connected yet: leave it for the next round until the grace period ends.
      if (err instanceof AppError && err.code === 'session_not_connected') continue;
      await finish({ state: 'failed', failure: describeError(err).message.slice(0, 200) });
    }
  }
}

export function startScheduleWorker(ctx: AppContext): () => void {
  let busy = false;
  const timer = setInterval(() => {
    if (busy) return;
    busy = true;
    void sendDue(ctx)
      .then(() => postDueStatuses(ctx))
      .catch((err) => ctx.logger.warn({ err: describeError(err) }, 'scheduled sends failed'))
      .finally(() => (busy = false));
  }, 30_000);
  return () => clearInterval(timer);
}

export function registerScheduledRoutes(app: FastifyInstance, ctx: AppContext): void {
  const r = app.withTypeProvider<TypeBoxTypeProvider>();
  const onRequest = authenticatePrincipal(ctx);
  const Id = Type.Object({ id: Type.String({ format: 'uuid' }) });

  r.post(
    '/sessions/:id/messages/schedule',
    {
      onRequest,
      bodyLimit: 8 * 1024 * 1024,
      schema: {
        params: Id,
        body: Type.Object({
          to: Type.String(),
          text: Type.String({ maxLength: 4096 }),
          runAt: Type.String({ format: 'date-time' }),
          file: Type.Optional(
            Type.Object({
              data: Type.String(),
              name: Type.String({ maxLength: 200 }),
              mimetype: Type.String({ maxLength: 120 }),
            }),
          ),
        }),
      },
    },
    async (request) => {
      const principal = requirePrincipal(request);
      authorize(principal, 'messages:send', true);
      const db = ctx.database.db;
      const workspaceId = principal.workspaceId;
      const sessionId = request.params.id;
      await getSessionRow(db, workspaceId, sessionId);
      const to = parseRecipient(request.body.to);
      if (!to) throw invalid('The recipient is not valid.');
      const runAt = new Date(request.body.runAt);
      const ahead = runAt.getTime() - Date.now();
      if (!(ahead > 0 && ahead <= MAX_AHEAD_MS))
        throw invalid('Pick a time in the future, at most 30 days from now.');
      const pending = async (chatId?: string) => {
        const [row] = await db
          .select({ n: count() })
          .from(table)
          .where(
            and(
              eq(table.workspaceId, workspaceId),
              eq(table.state, 'scheduled'),
              chatId ? eq(table.chatId, chatId) : undefined,
            ),
          );
        return row?.n ?? 0;
      };
      if ((await pending(to.chatId)) >= MAX_PER_CHAT)
        throw invalid(`This chat already has ${MAX_PER_CHAT} messages waiting.`);
      if ((await pending()) >= MAX_PER_WORKSPACE)
        throw invalid(`There are already ${MAX_PER_WORKSPACE} messages waiting.`);
      const { file, text } = request.body;
      if (!file && !text.trim()) throw invalid('Write a message or attach a file.');
      const fileBytes = file ? Buffer.from(file.data, 'base64').length : 0;
      if (file && fileBytes === 0) throw invalid('The file is empty.');
      if (fileBytes > MAX_FILE_BYTES) throw invalid('A scheduled file can be up to 5 MB.');
      const [held] = await db
        .select({ n: sum(table.fileBytes) })
        .from(table)
        .where(and(eq(table.workspaceId, workspaceId), ne(table.state, 'cancelled')));
      if (Number(held?.n ?? 0) + fileBytes > MAX_HELD_BYTES)
        throw invalid('Waiting files are at the 50 MB limit. Cancel one first.');
      const [row] = await db
        .insert(table)
        .values({
          workspaceId,
          sessionId,
          chatId: to.chatId,
          text,
          runAt,
          fileData: file?.data,
          fileName: file?.name,
          mimetype: file?.mimetype,
          fileBytes,
        })
        .returning();
      return row ? shown(row) : null;
    },
  );

  r.get(
    '/scheduled',
    { onRequest, schema: { querystring: Type.Object({ chatId: Type.Optional(Type.String()) }) } },
    async (request) => {
      const principal = requirePrincipal(request);
      authorize(principal, 'messages:send', false);
      const { chatId } = request.query;
      const items = await ctx.database.db
        .select()
        .from(table)
        .where(
          and(
            eq(table.workspaceId, principal.workspaceId),
            chatId ? eq(table.chatId, chatId) : undefined,
          ),
        )
        .orderBy(asc(table.runAt))
        .limit(200);
      return { items: items.map(shown) };
    },
  );

  // Also sends a missed or failed one again: it goes back to waiting with a new time.
  r.patch(
    '/scheduled/:id',
    {
      onRequest,
      schema: {
        params: Id,
        body: Type.Object({
          text: Type.String({ maxLength: 4096 }),
          runAt: Type.String({ format: 'date-time' }),
        }),
      },
    },
    async (request) => {
      const principal = requirePrincipal(request);
      authorize(principal, 'messages:send', true);
      const runAt = new Date(request.body.runAt);
      const ahead = runAt.getTime() - Date.now();
      if (!(ahead > 0 && ahead <= MAX_AHEAD_MS))
        throw invalid('Pick a time in the future, at most 30 days from now.');
      const rows = await ctx.database.db
        .update(table)
        .set({ text: request.body.text, runAt, state: 'scheduled', failure: null })
        .where(
          and(
            eq(table.id, request.params.id),
            eq(table.workspaceId, principal.workspaceId),
            inArray(table.state, ['scheduled', 'missed', 'failed']),
            request.body.text.trim() ? undefined : isNotNull(table.fileData),
          ),
        )
        .returning();
      if (!rows[0]) throw invalid('This message can no longer be changed.');
      return shown(rows[0]);
    },
  );

  r.delete('/scheduled/:id', { onRequest, schema: { params: Id } }, async (request) => {
    const principal = requirePrincipal(request);
    authorize(principal, 'messages:send', true);
    await ctx.database.db
      .update(table)
      .set({ state: 'cancelled', fileData: null, fileBytes: 0 })
      .where(
        and(
          eq(table.id, request.params.id),
          eq(table.workspaceId, principal.workspaceId),
          eq(table.state, 'scheduled'),
        ),
      );
    return { ok: true };
  });
}
