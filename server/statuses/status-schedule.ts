import { randomUUID } from 'node:crypto';
import { and, asc, count, desc, eq, isNotNull, like, lte } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { Type, type TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import { statusSchedules as table } from '../db/schema-status-schedules.js';
import { contacts } from '../db/schema.js';
import { authenticatePrincipal, authorize, requirePrincipal } from '../http/principal.js';
import { AppError } from '../lib/app-error.js';
import type { AppContext } from '../lib/context.js';
import { describeError } from '../lib/log.js';
import { connectionOf } from '../sessions/session-connections.js';
import { getSessionRow } from '../sessions/session-service.js';
import { bucketFor } from '../storage/storage-s3.js';

const DAY = 86_400_000;
/** A status lasts 24 hours. The next one goes up five minutes after it expires. */
export const REPEAT_MS = DAY + 5 * 60_000;
const MAX_SPAN_MS = 30 * DAY;
const GRACE_MS = 30 * 60_000;
const MAX_ACTIVE = 50;
const MAX_FILE_BYTES = 16 * 1024 * 1024;

const invalid = (message: string) => new AppError('validation_failed', { message });

/** The first post and every repeat must fall within 30 days from now. */
export function checkPlan(runAt: Date, times: number, now = Date.now()): void {
  if (!Number.isFinite(runAt.getTime()) || runAt.getTime() < now - 60_000)
    throw invalid('Choose a time in the future.');
  if (!Number.isInteger(times) || times < 1) throw invalid('A status is posted at least once.');
  if (runAt.getTime() + (times - 1) * REPEAT_MS > now + MAX_SPAN_MS)
    throw invalid('All posts must fall within 30 days. Choose fewer repeats or an earlier start.');
}

/** Only contacts saved on the phone see a scheduled status, never everyone who has written. */
async function audienceOf(ctx: AppContext, sessionId: string): Promise<string[]> {
  const rows = await ctx.database.db
    .select({ id: contacts.canonicalId })
    .from(contacts)
    .where(
      and(
        eq(contacts.sessionId, sessionId),
        isNotNull(contacts.savedName),
        like(contacts.canonicalId, '%@s.whatsapp.net'),
      ),
    );
  return rows.map((row) => row.id);
}

async function dropFile(ctx: AppContext, workspaceId: string, key: string | null) {
  if (!key) return;
  const bucket = await bucketFor(ctx, workspaceId);
  await bucket?.remove(key).catch(() => undefined);
}

export async function postDueStatuses(ctx: AppContext, now = new Date()): Promise<void> {
  const db = ctx.database.db;
  const due = await db
    .select()
    .from(table)
    .where(and(eq(table.state, 'scheduled'), lte(table.runAt, now)))
    .orderBy(asc(table.runAt))
    .limit(10);
  for (const row of due) {
    const late = now.getTime() - row.runAt.getTime() > GRACE_MS;
    const conn = connectionOf(row.sessionId);
    // Not connected yet: try again on the next round until the grace period ends.
    if (!conn && !late) continue;
    const done = row.done + 1;
    const finished = done >= row.total;
    // Claimed before posting, so a second worker or a restart cannot post it twice.
    const claimed = await db
      .update(table)
      .set({
        done,
        state: finished ? 'done' : 'scheduled',
        runAt: finished ? row.runAt : new Date(now.getTime() + REPEAT_MS),
      })
      .where(and(eq(table.id, row.id), eq(table.done, row.done), eq(table.state, 'scheduled')))
      .returning({ id: table.id });
    if (!claimed[0]) continue;
    let failure: string | null = null;
    try {
      if (!conn || late) throw new Error('The session was not connected in time.');
      const audience = await audienceOf(ctx, row.sessionId);
      if (audience.length === 0)
        throw new Error('No saved contacts are known for this number yet.');
      let data: Buffer | null = null;
      if (row.storageKey) {
        const bucket = await bucketFor(ctx, row.workspaceId);
        if (!bucket) throw new Error('File storage is not set up.');
        data = Buffer.from(await (await bucket.get(row.storageKey)).arrayBuffer());
      }
      await conn.postStatus(
        {
          type: row.type as 'text' | 'image' | 'video',
          text: row.text,
          background: row.background,
          data,
        },
        audience,
      );
    } catch (err) {
      failure = describeError(err).message.slice(0, 200);
      ctx.logger.warn({ statusScheduleId: row.id, failure }, 'a scheduled status was not posted');
    }
    await db
      .update(table)
      .set({ failure, ...(finished && failure ? { state: 'failed' } : {}) })
      .where(eq(table.id, row.id));
    if (finished) await dropFile(ctx, row.workspaceId, row.storageKey);
  }
}

const shown = (row: typeof table.$inferSelect) => ({
  id: row.id,
  sessionId: row.sessionId,
  type: row.type,
  text: row.text,
  background: row.background,
  runAt: row.runAt.toISOString(),
  total: row.total,
  done: row.done,
  state: row.state,
  failure: row.failure,
});

export function registerStatusScheduleRoutes(app: FastifyInstance, ctx: AppContext): void {
  const r = app.withTypeProvider<TypeBoxTypeProvider>();
  const onRequest = authenticatePrincipal(ctx);
  const Id = Type.Object({ id: Type.String({ format: 'uuid' }) });

  r.get('/status-schedules', { onRequest }, async (request) => {
    const principal = requirePrincipal(request);
    authorize(principal, 'messages:read', false);
    const rows = await ctx.database.db
      .select()
      .from(table)
      .where(eq(table.workspaceId, principal.workspaceId))
      .orderBy(desc(table.createdAt))
      .limit(100);
    return { items: rows.map(shown) };
  });

  r.post(
    '/sessions/:id/statuses/schedule',
    {
      onRequest,
      bodyLimit: 23 * 1024 * 1024,
      schema: {
        params: Id,
        body: Type.Object({
          type: Type.Union([Type.Literal('text'), Type.Literal('image'), Type.Literal('video')]),
          text: Type.String({ maxLength: 700 }),
          runAt: Type.String({ format: 'date-time' }),
          times: Type.Integer({ minimum: 1, maximum: 30 }),
          background: Type.Optional(Type.String({ pattern: '^#[0-9a-fA-F]{6}$' })),
          file: Type.Optional(
            Type.Object({ data: Type.String(), mimetype: Type.String({ maxLength: 120 }) }),
          ),
        }),
      },
    },
    async (request) => {
      const principal = requirePrincipal(request);
      authorize(principal, 'messages:send', true);
      const db = ctx.database.db;
      const { workspaceId } = principal;
      const sessionId = request.params.id;
      await getSessionRow(db, workspaceId, sessionId);
      const body = request.body;
      const runAt = new Date(body.runAt);
      checkPlan(runAt, body.times);
      const [active] = await db
        .select({ n: count() })
        .from(table)
        .where(and(eq(table.workspaceId, workspaceId), eq(table.state, 'scheduled')));
      if ((active?.n ?? 0) >= MAX_ACTIVE) throw invalid('Cancel a scheduled status first.');

      let storageKey: string | null = null;
      let mimetype: string | null = null;
      if (body.type === 'text') {
        if (!body.text.trim()) throw invalid('Write the status text.');
      } else {
        const file = body.file;
        const wanted = body.type === 'image' ? /^image\/(jpeg|png|webp)$/ : /^video\/mp4$/;
        if (!file || !wanted.test(file.mimetype))
          throw invalid(body.type === 'image' ? 'Choose a picture.' : 'Choose an MP4 video.');
        const data = Buffer.from(file.data, 'base64');
        if (data.length === 0 || data.length > MAX_FILE_BYTES)
          throw invalid('The file must be 16 MB or smaller.');
        const bucket = await bucketFor(ctx, workspaceId);
        if (!bucket) throw new AppError('storage_not_configured');
        mimetype = file.mimetype;
        storageKey = `${workspaceId}/status-schedules/${randomUUID()}`;
        await bucket.put(storageKey, data, mimetype);
      }
      const [row] = await db
        .insert(table)
        .values({
          workspaceId,
          sessionId,
          type: body.type,
          text: body.text,
          background: body.background ?? '#1a3a9c',
          storageKey,
          mimetype,
          runAt,
          total: body.times,
        })
        .returning();
      if (!row) throw new AppError('internal_error');
      return shown(row);
    },
  );

  r.delete('/status-schedules/:id', { onRequest, schema: { params: Id } }, async (request) => {
    const principal = requirePrincipal(request);
    authorize(principal, 'messages:send', true);
    const rows = await ctx.database.db
      .delete(table)
      .where(and(eq(table.id, request.params.id), eq(table.workspaceId, principal.workspaceId)))
      .returning();
    if (!rows[0]) throw new AppError('not_found');
    await dropFile(ctx, principal.workspaceId, rows[0].storageKey);
    return { ok: true };
  });
}
