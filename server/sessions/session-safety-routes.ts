import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { sessions } from '../db/schema.js';
import { Type } from '@sinclair/typebox';
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import { IdParamsSchema, OkSchema } from '@allov/shared';
import { recordAudit } from '../audit/audit-service.js';
import { authenticatePrincipal, authorize, requirePrincipal } from '../http/principal.js';
import { AppError } from '../lib/app-error.js';
import type { AppContext } from '../lib/context.js';
import { countSends, pacingFor, setWarmup, warmupDay } from '../messages/send-pacing.js';
import { getSettings } from '../settings/settings-store.js';
import { getSessionRow } from './session-service.js';

const Warmup = Type.Union([
  Type.Object({ day: Type.Number(), days: Type.Number(), cap: Type.Number() }),
  Type.Null(),
]);
const SafetyItem = Type.Object({
  id: Type.String(),
  name: Type.String(),
  sentToday: Type.Number(),
  dailyCap: Type.Number(),
  slowedDown: Type.Boolean(),
  paused: Type.Boolean(),
  warmupDay: Type.Union([Type.Number(), Type.Null()]),
  warmupDays: Type.Union([Type.Number(), Type.Null()]),
});
const SafetyResult = Type.Object({
  sentToday: Type.Number(),
  dailyCap: Type.Number(),
  hourlyCap: Type.Number(),
  minuteCap: Type.Number(),
  gapMinMs: Type.Number(),
  gapMaxMs: Type.Number(),
  slowedDown: Type.Boolean(),
  paused: Type.Boolean(),
  warmup: Warmup,
  note: Type.String(),
});

/** The "Number safety" numbers of one session, and the per-session warm-up switch. */
export function registerSafetyRoutes(app: FastifyInstance, ctx: AppContext): void {
  const r = app.withTypeProvider<TypeBoxTypeProvider>();
  const guard = authenticatePrincipal(ctx);
  const db = () => ctx.database.db;
  const manager = (request: Parameters<typeof requirePrincipal>[0]) => {
    const p = requirePrincipal(request);
    if (p.kind !== 'user' || (p.role !== 'owner' && p.role !== 'admin')) {
      throw new AppError('forbidden');
    }
    return p;
  };

  r.get(
    '/sessions/:id/safety',
    { onRequest: guard, schema: { params: IdParamsSchema, response: { 200: SafetyResult } } },
    async (request) => {
      const p = requirePrincipal(request);
      authorize(p, 'sessions:read', false);
      const session = await getSessionRow(db(), p.workspaceId, request.params.id);
      const rules = (await getSettings(ctx).forWorkspace(p.workspaceId)).messaging;
      const counts = await countSends(db(), session.id, rules.slowdownWindowMinutes);
      const pacing = pacingFor(rules, counts, await warmupDay(db(), session.id));
      return {
        sentToday: counts.day,
        dailyCap: pacing.caps.day,
        hourlyCap: pacing.caps.hour,
        minuteCap: pacing.caps.minute,
        gapMinMs: rules.paceMinMs * pacing.gapFactor,
        gapMaxMs: rules.paceMaxMs * pacing.gapFactor,
        slowedDown: pacing.slowedDown,
        paused: pacing.paused,
        warmup: pacing.warmup,
        note: 'These rules lower the risk. WhatsApp can still restrict a number, and sending to people who did not agree to hear from you is a common cause.',
      };
    },
  );

  r.get(
    '/safety/overview',
    {
      onRequest: guard,
      schema: { response: { 200: Type.Object({ items: Type.Array(SafetyItem) }) } },
    },
    async (request) => {
      const p = requirePrincipal(request);
      authorize(p, 'sessions:read', false);
      const rules = (await getSettings(ctx).forWorkspace(p.workspaceId)).messaging;
      const rows = await db()
        .select({ id: sessions.id, name: sessions.name, linkedAt: sessions.linkedAt })
        .from(sessions)
        .where(eq(sessions.workspaceId, p.workspaceId))
        .orderBy(sessions.createdAt)
        .limit(50);
      const items = [];
      for (const row of rows.filter((r) => r.linkedAt)) {
        const counts = await countSends(db(), row.id, rules.slowdownWindowMinutes);
        const pacing = pacingFor(rules, counts, await warmupDay(db(), row.id));
        items.push({
          id: row.id,
          name: row.name,
          sentToday: counts.day,
          dailyCap: pacing.caps.day,
          slowedDown: pacing.slowedDown,
          paused: pacing.paused,
          warmupDay: pacing.warmup ? pacing.warmup.day + 1 : null,
          warmupDays: pacing.warmup ? pacing.warmup.days : null,
        });
      }
      return { items };
    },
  );

  r.put(
    '/sessions/:id/warmup',
    {
      onRequest: guard,
      schema: {
        params: IdParamsSchema,
        body: Type.Object({ enabled: Type.Boolean() }),
        response: { 200: OkSchema },
      },
    },
    async (request) => {
      const p = manager(request);
      const session = await getSessionRow(db(), p.workspaceId, request.params.id);
      await setWarmup(db(), session.id, request.body.enabled);
      await recordAudit(
        db(),
        {
          workspaceId: p.workspaceId,
          actorUserId: p.userId,
          action: 'session.warmup_changed',
          targetType: 'session',
          targetId: session.id,
          metadata: { actor: p.actor, enabled: request.body.enabled },
          requestId: request.id,
          ip: request.ip,
        },
        request.log,
      );
      return { ok: true };
    },
  );
}
