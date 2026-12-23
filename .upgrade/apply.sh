set -euo pipefail
cat > /home/claude/e.py <<'EOF'
import sys,pathlib
def rep(f,old,new,count=1):
    p=pathlib.Path(f); s=p.read_text()
    assert s.count(old)>=1, (f,old)
    p.write_text(s.replace(old,new,count))
EOF

cat > /home/claude/e1.py <<'EOF'
exec(open('/home/claude/e.py').read())
C='shared/constants.ts'
rep(C,"export const APP_VERSION = '1.6.0';","export const APP_VERSION = '1.7.0';")
rep(C,"  'flows:write',\n] as const;","""  'flows:write',
  'keys:manage',
] as const;

/** Keys made by another key always expire. A key that makes keys never passes on keys:manage. */
export const KEY_LIMITS = { defaultExpiryDays: 90, maxExpiryDays: 365, changesPerMinute: 10 } as const;
/** How long a signed media link works. */
export const MEDIA_LINK_SECONDS = 600;
/** Every media link signature starts with this, so logs and stored runs can find and hide it. */
export const MEDIA_LINK_MARK = 'ml1_';""")
S='shared/schemas.ts'
rep(S,"""    scopes: Type.Array(ScopeSchema, { minItems: 1, maxItems: API_KEY_SCOPES.length }),
  },""","""    scopes: Type.Array(ScopeSchema, { minItems: 1, maxItems: API_KEY_SCOPES.length }),
    expiresInDays: Type.Optional(
      Type.Integer({ minimum: 1, maximum: KEY_LIMITS.maxExpiryDays }),
    ),
  },""")
rep(S,"""  createdBy: NullableString,
});
export const ApiKeyListSchema""","""  createdBy: NullableString,
  /** Null means the key does not expire. */
  expiresAt: NullableIso,
  /** Set when another API key created this one. */
  createdByKeyId: NullableString,
});
export const ApiKeyListSchema""")
import re
s=open(S).read()
s=re.sub(r"(import \{[^}]*?)API_KEY_SCOPES",r"\1API_KEY_SCOPES,\n  KEY_LIMITS",s,count=1)
open(S,'w').write(s)
rep('server/db/schema.ts',"""    revokedAt: timestamptz('revoked_at'),
    createdBy""","""    revokedAt: timestamptz('revoked_at'),
    expiresAt: timestamptz('expires_at'),
    createdByKey: uuid('created_by_key'),
    createdBy""")
D='server/db/schema-sync.ts'
rep(D,"""      created_by: 'uuid',
      created_at: 'timestamp with time zone DEFAULT now() NOT NULL',
    },
    constraints: {
      api_keys_workspace_id""","""      created_by: 'uuid',
      created_at: 'timestamp with time zone DEFAULT now() NOT NULL',
      expires_at: 'timestamp with time zone',
      created_by_key: 'uuid',
    },
    constraints: {
      api_keys_workspace_id""")
rep(D,"""    sql: `alter table allov.webhook_deliveries alter column payload drop not null`,
  },
""","""    sql: `alter table allov.webhook_deliveries alter column payload drop not null`,
  },
  {
    // Release 1.7.0: gives keys:manage to the one active key named "MCP GATEWAY". With no match,
    // or more than one, nothing changes. Running it again changes nothing.
    id: '2026-12-grant-mcp-gateway-keys-manage',
    sql: `do $$
declare matches int := 0;
begin
  select count(*) into matches from allov.api_keys
    where name = 'MCP GATEWAY' and revoked_at is null and (expires_at is null or expires_at > now());
  if matches <> 1 then
    raise notice 'keys:manage NOT granted: % active keys are named MCP GATEWAY, expected exactly 1', matches;
    return;
  end if;
  with changed as (
    update allov.api_keys set scopes = array_append(scopes, 'keys:manage')
      where name = 'MCP GATEWAY' and revoked_at is null and (expires_at is null or expires_at > now())
        and not ('keys:manage' = any(scopes))
      returning id, workspace_id
  )
  insert into allov.audit_logs (workspace_id, action, target_type, target_id, metadata)
    select workspace_id, 'api_key.scope_granted', 'api_key', id::text,
      '{"actor":"system","scope":"keys:manage","name":"MCP GATEWAY"}'::jsonb from changed;
  raise notice 'keys:manage granted to the key named MCP GATEWAY';
end $$`,
  },
""")

K='server/keys/apikey-service.ts'
rep(K,"""    createdBy,
  };
}""","""    createdBy,
    expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
    createdByKeyId: row.createdByKey,
  };
}""")
rep(K,"""  input: { workspaceId: string; userId: string; name: string; scopes: ApiKeyScope[] },
)""","""  input: {
    workspaceId: string;
    userId: string | null;
    name: string;
    scopes: ApiKeyScope[];
    expiresAt?: Date | null;
    createdByKey?: string | null;
  },
)""")
rep(K,"""      createdBy: input.userId,
    })""","""      createdBy: input.userId,
      expiresAt: input.expiresAt ?? null,
      createdByKey: input.createdByKey ?? null,
    })""")
rep(K,"export async function revokeApiKey(","""/** One key of the workspace, revoked or not. */
export async function getApiKeyRow(db: Executor, workspaceId: string, id: string): Promise<Row> {
  const rows = await db
    .select()
    .from(apiKeys)
    .where(and(eq(apiKeys.id, id), eq(apiKeys.workspaceId, workspaceId)))
    .limit(1);
  if (!rows[0]) throw new AppError('not_found');
  return rows[0];
}

export async function revokeApiKey(""")

P='server/http/principal.ts'
rep(P,"""  keyId: string | null;
}""","""  keyId: string | null;
  /** When the key stops working. A key it creates never outlives it. */
  keyExpiresAt?: Date | null;
}""")
rep(P,"""  noteKeyUsed(() => ctx.database.db, row.id);""","""  // Checked here and not in the lookup, so a cached row cannot outlive its expiry.
  if (row.expiresAt && row.expiresAt.getTime() <= Date.now()) throw new AppError('invalid_api_key');
  noteKeyUsed(() => ctx.database.db, row.id);""")
rep(P,"""    keyId: row.id,
  };""","""    keyId: row.id,
    keyExpiresAt: row.expiresAt,
  };""")
rep(P,"/** Key management is for signed in people only, so a key can never create another key. */","""/** Dashboard half of key management. A key goes through authorize(principal, 'keys:manage'). */""")
rep(P,"""/**
 * Checks one permission.""","""/** Every scope the key may use, including the reads that a write scope implies. */
export function heldScopes(principal: Principal): ReadonlySet<string> {
  const held = new Set(principal.scopes ?? []);
  if (held.has('sessions:write')) held.add('sessions:read');
  if (held.has('flows:write')) held.add('flows:read');
  return held;
}

/**
 * Checks one permission.""")

G='server/http/confirm-guard.ts'
s=open(G).read()
s+="""
/**
 * Destructive actions open to a key with the right scope: it has no password, so it must repeat
 * the id of the thing it destroys as ?confirm=<id>. The caller checks the scope first.
 */
export function requireKeyConfirmation(request: FastifyRequest, targetId: string): void {
  const confirm = (request.query as { confirm?: unknown } | undefined)?.confirm;
  if (confirm !== targetId) {
    throw new AppError('confirmation_required', {
      message: 'Send confirm with the exact id of the item to remove.',
    });
  }
}
"""
s=s.replace(" * (their own password) for this action and this target. Developers, read only people and API\n * keys are never allowed."," * (their own password) for this action and this target. Developers, read only people and API\n * keys are never allowed here.")
open(G,'w').write(s)

R='server/keys/apikey-routes.ts'
s=open(R).read()
s=s[:s.index('/** Key management needs')]
s=s.replace("""  IdParamsSchema,
} from '@allov/shared';""","""  IdParamsSchema,
  KEY_LIMITS,
  type ApiKeyScope,
} from '@allov/shared';""")
s=s.replace("import { requireConfirmation } from '../http/confirm-guard.js';\nimport { authenticatePrincipal, requirePrincipal, requireUserWriter } from '../http/principal.js';","""import { requireConfirmation, requireKeyConfirmation } from '../http/confirm-guard.js';
import {
  authenticatePrincipal,
  authorize,
  heldScopes,
  requirePrincipal,
  requireUserWriter,
  type Principal,
} from '../http/principal.js';
import { enforce, limiter } from '../http/rate-limit.js';""")
s=s.replace("import { createApiKey, listApiKeys, revokeApiKey } from './apikey-service.js';","""import { createApiKey, getApiKeyRow, listApiKeys, revokeApiKey } from './apikey-service.js';""")
s+="""const DAY_MS = 86_400_000;

/** A key may only hand out what it holds itself, and never the right to manage keys. */
function assertGrantable(principal: Principal, wanted: readonly ApiKeyScope[]): void {
  if (wanted.includes('keys:manage')) {
    throw new AppError('insufficient_scope', {
      message: 'A key cannot create a key with the "keys:manage" scope.',
    });
  }
  const held = heldScopes(principal);
  const missing = wanted.find((scope) => !held.has(scope));
  if (missing) {
    throw new AppError('insufficient_scope', {
      message: `This API key does not have the "${missing}" scope, so it cannot grant it.`,
    });
  }
}

/** A key made by a key expires by default, and never later than the key that made it. */
function expiryFor(principal: Principal, days: number | undefined): Date | null {
  const byKey = principal.kind === 'key';
  const wanted = days ?? (byKey ? KEY_LIMITS.defaultExpiryDays : undefined);
  if (wanted === undefined) return null;
  const at = new Date(Date.now() + wanted * DAY_MS);
  const limit = principal.keyExpiresAt;
  return byKey && limit && limit < at ? limit : at;
}

/**
 * Key management: a signed in person who may write, or a key with keys:manage. Such a key can
 * only grant scopes it holds, never keys:manage, and can only revoke keys it created itself.
 */
export function registerApiKeyRoutes(app: FastifyInstance, ctx: AppContext): void {
  const r = app.withTypeProvider<TypeBoxTypeProvider>();
  const guard = authenticatePrincipal(ctx);

  r.get(
    '/api-keys',
    { onRequest: guard, schema: { response: { 200: ApiKeyListSchema } } },
    async (request) => {
      const principal = requirePrincipal(request);
      if (principal.kind === 'key') authorize(principal, 'keys:manage', false);
      return { items: await listApiKeys(ctx.database.db, principal.workspaceId) };
    },
  );

  r.post(
    '/api-keys',
    {
      onRequest: guard,
      schema: { body: ApiKeyCreateBodySchema, response: { 201: ApiKeyCreatedSchema } },
    },
    async (request, reply) => {
      const principal = requirePrincipal(request);
      if (principal.kind === 'key') {
        authorize(principal, 'keys:manage', true);
        enforce(
          reply,
          limiter.hit(`key-changes:${principal.keyId}`, KEY_LIMITS.changesPerMinute),
        );
        assertGrantable(principal, request.body.scopes);
      } else {
        requireUserWriter(principal);
      }
      const db = ctx.database.db;
      const created = await createApiKey(db, {
        workspaceId: principal.workspaceId,
        userId: principal.userId,
        name: request.body.name,
        scopes: request.body.scopes,
        expiresAt: expiryFor(principal, request.body.expiresInDays),
        createdByKey: principal.keyId,
      });
      await recordAudit(
        db,
        {
          workspaceId: principal.workspaceId,
          actorUserId: principal.userId,
          action: 'api_key.created',
          targetType: 'api_key',
          targetId: created.key.id,
          metadata: {
            actor: principal.actor,
            name: created.key.name,
            scopes: created.key.scopes,
            expiresAt: created.key.expiresAt,
          },
          requestId: request.id,
          ip: request.ip,
        },
        request.log,
      );
      reply.header('cache-control', 'no-store');
      return reply.status(201).send(created);
    },
  );

  r.delete(
    '/api-keys/:id',
    {
      onRequest: guard,
      schema: { params: IdParamsSchema, response: { 200: ApiKeySchema } },
    },
    async (request, reply) => {
      const principal = requirePrincipal(request);
      const db = ctx.database.db;
      const { id } = request.params;
      if (principal.kind === 'key') {
        authorize(principal, 'keys:manage', true);
        enforce(
          reply,
          limiter.hit(`key-changes:${principal.keyId}`, KEY_LIMITS.changesPerMinute),
        );
        requireKeyConfirmation(request, id);
        const target = await getApiKeyRow(db, principal.workspaceId, id);
        if (target.createdByKey !== principal.keyId) {
          throw new AppError('forbidden', {
            message: 'A key can only revoke keys that it created itself.',
          });
        }
      } else {
        requireUserWriter(principal);
        requireConfirmation(request, principal, 'api_key.revoke', id);
      }
      const key = await revokeApiKey(db, principal.workspaceId, id);
      await recordAudit(
        db,
        {
          workspaceId: principal.workspaceId,
          actorUserId: principal.userId,
          action: 'api_key.revoked',
          targetType: 'api_key',
          targetId: key.id,
          metadata: { actor: principal.actor, name: key.name },
          requestId: request.id,
          ip: request.ip,
        },
        request.log,
      );
      return key;
    },
  );
}
"""
open(R,'w').write(s)

W='server/webhooks/webhook-routes.ts'
rep(W,"import { requireConfirmation } from","import { requireConfirmation, requireKeyConfirmation } from")
rep(W,"""      requireConfirmation(request, principal, 'webhook.delete', request.params.id);""","""      if (principal.kind === 'key') {
        authorize(principal, 'webhooks:manage', true);
        requireKeyConfirmation(request, request.params.id);
      } else {
        requireConfirmation(request, principal, 'webhook.delete', request.params.id);
      }""")
F='server/flows/flow-routes-actions.ts'
rep(F,"import { requireConfirmation } from","import { requireConfirmation, requireKeyConfirmation } from")
rep(F,"import { requirePrincipal } from","import { authorize, requirePrincipal } from")
rep(F,"""  // Dashboard only, on purpose. The public API has no delete endpoint for flows.""","""  // A person confirms with their password. A key with flows:write repeats the id as ?confirm=.
  // Either way the flow must be archived first.""")
rep(F,"""      requireConfirmation(request, p, 'flow.delete', request.params.id);""","""      if (p.kind === 'key') {
        authorize(p, 'flows:write', true);
        requireKeyConfirmation(request, request.params.id);
      } else {
        requireConfirmation(request, p, 'flow.delete', request.params.id);
      }""")

L='server/lib/log.ts'
rep(L,"""    .replace(/\\ballov_[A-Za-z0-9_-]{8,}/g, '[redacted]')""","""    .replace(/\\ballov_[A-Za-z0-9_-]{8,}/g, '[redacted]')
    .replace(/ml1_[A-Za-z0-9_-]+/g, '[redacted]')""")
EOF
python3 /home/claude/e1.py

cat > server/media/media-link.ts <<'EOF'
import { createHmac } from 'node:crypto';
import { MEDIA_LINK_MARK, MEDIA_LINK_SECONDS } from '@allov/shared';
import type { AppConfig } from '../config/index.js';
import { safeEqual } from '../lib/crypto.js';
import type { TriggerData } from '../flows/flow-types.js';

const UUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const SIGNATURE = /ml1_[A-Za-z0-9_-]+/g;

/** The signature covers one message and one expiry time. Its key is derived, never the raw secret. */
function sign(secret: string, messageId: string, exp: number): string {
  const key = createHmac('sha256', secret).update('allov:media-link:v1').digest();
  const mac = createHmac('sha256', key).update(`${messageId}.${exp}`).digest('base64url');
  return `${MEDIA_LINK_MARK}${mac}`;
}

/** A download address for one file that works without a login until it expires. */
export function mediaLink(
  config: AppConfig,
  messageId: string,
  now = Date.now(),
): { url: string; expiresAt: string } {
  const exp = Math.floor(now / 1000) + MEDIA_LINK_SECONDS;
  const sig = sign(config.encryptionKey, messageId, exp);
  return {
    url: `${config.baseUrl}/files/messages/${messageId}?exp=${exp}&sig=${sig}`,
    expiresAt: new Date(exp * 1000).toISOString(),
  };
}

export function validMediaLink(
  config: AppConfig,
  messageId: string,
  exp: unknown,
  sig: unknown,
  now = Date.now(),
): boolean {
  if (!UUID.test(messageId) || typeof exp !== 'string' || typeof sig !== 'string') return false;
  if (!/^\d{1,12}$/.test(exp) || Number(exp) * 1000 <= now) return false;
  return safeEqual(sig, sign(config.encryptionKey, messageId, Number(exp)));
}

/** Hides link signatures in anything that is about to be stored. */
export function scrubMediaLinks<T>(value: T): T {
  if (typeof value === 'string') return value.replace(SIGNATURE, '[redacted]') as T;
  if (Array.isArray(value)) return value.map((item) => scrubMediaLinks(item)) as T;
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, scrubMediaLinks(v)]),
    ) as T;
  }
  return value;
}

/**
 * Adds {{trigger.mediaUrl}} to a New message trigger. It is made when the run starts, so the ten
 * minutes are not spent in the queue and the link is never part of the queued job.
 */
export function withMediaUrl(config: AppConfig, trigger: TriggerData): TriggerData {
  if (trigger.type !== 'trigger.message') return trigger;
  const id = String(trigger.data['messageId'] ?? '');
  const hasFile = Boolean(trigger.data['media']) && UUID.test(id);
  return {
    ...trigger,
    data: { ...trigger.data, mediaUrl: hasFile ? mediaLink(config, id).url : '' },
  };
}
EOF

cat > server/messages/message-media-serve.ts <<'EOF'
import { Readable } from 'node:stream';
import type { FastifyReply } from 'fastify';
import { largestFileBytes } from '../media/media-limit.js';
import { liveFile } from '../media/media-live.js';
import { serveLocal, serveStored } from '../media/media-serve.js';
import { AppError } from '../lib/app-error.js';
import type { AppContext } from '../lib/context.js';
import type { MediaInfo } from '../provider/provider-index.js';
import { bucketFor } from '../storage/storage-s3.js';
import type { MessageRow } from './message-store.js';

/** Whether there is a file to give out. A deleted message keeps it only when a copy was kept. */
export function hasFile(row: MessageRow): boolean {
  if (row.deletedAt && !row.mediaKey) return false;
  return Boolean(row.mediaKey || row.mediaData || row.mediaInfo);
}

export function fileNameOf(row: MessageRow): string {
  return (row.mediaFilename ?? `file-${row.id}`).replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 120);
}

/** Streams the file of a message. The caller has already decided who may have it. */
export async function serveMessageFile(
  ctx: AppContext,
  reply: FastifyReply,
  row: MessageRow,
  range: string | undefined,
  { download }: { download: boolean },
): Promise<FastifyReply> {
  if (row.deletedAt && !row.mediaKey) throw new AppError('media_unavailable');
  const info = (row.mediaInfo ?? {
    kind: row.type,
    mimetype: row.mediaMimetype,
  }) as unknown as MediaInfo;
  const inline = !download && ['image', 'video', 'audio', 'sticker'].includes(info.kind);
  const options = {
    mimetype: info.mimetype ?? row.mediaMimetype,
    range,
    disposition: `${inline ? 'inline' : 'attachment'}; filename="${fileNameOf(row)}"`,
  };
  // The copy in storage comes first.
  if (row.mediaKey) {
    const bucket = await bucketFor(ctx, row.workspaceId);
    if (bucket && (await serveStored(reply, bucket, row.mediaKey, options))) return reply;
  }
  // Rows from before files left the database, until the move job has copied them.
  const legacy = row.mediaData;
  if (legacy) {
    await serveLocal(
      reply,
      {
        size: legacy.length,
        read: (start = 0, end = legacy.length - 1) =>
          Readable.from([legacy.subarray(start, end + 1)]),
      },
      options,
    );
    return reply;
  }
  if (!row.mediaInfo) throw new AppError('media_unavailable');
  const limit = await largestFileBytes(ctx, row.workspaceId);
  const file = await liveFile(row.id, row.sessionId, info, limit).catch((err: unknown) => {
    if (err instanceof AppError) throw err;
    throw new AppError('media_unavailable');
  });
  await serveLocal(reply, file, options);
  return reply;
}
EOF

cat > server/media/media-link-routes.ts <<'EOF'
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { messages } from '../db/schema.js';
import { enforce, limiter } from '../http/rate-limit.js';
import { AppError } from '../lib/app-error.js';
import type { AppContext } from '../lib/context.js';
import { hasFile, serveMessageFile } from '../messages/message-media-serve.js';
import { getSettings } from '../settings/settings-store.js';
import { validMediaLink } from './media-link.js';

/**
 * The public end of a media link: GET /files/messages/<id>?exp=&sig=. No login. Anything wrong,
 * expired or altered answers 404, so a guess learns nothing.
 */
export function registerMediaLinkRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.get<{ Params: { id: string }; Querystring: { exp?: string; sig?: string } }>(
    '/files/messages/:id',
    async (request, reply) => {
      enforce(
        reply,
        limiter.hit(
          `media-link:${request.ip}`,
          getSettings(ctx).instance().security.apiKeyPerMinute,
        ),
      );
      const { id } = request.params;
      const { exp, sig } = request.query;
      if (!validMediaLink(ctx.config, id, exp, sig)) throw new AppError('not_found');
      if (!ctx.database.isReady()) throw new AppError('database_unavailable');
      const rows = await ctx.database.db.select().from(messages).where(eq(messages.id, id)).limit(1);
      const row = rows[0];
      if (!row || !hasFile(row)) throw new AppError('not_found');
      const range = typeof request.headers.range === 'string' ? request.headers.range : undefined;
      return serveMessageFile(ctx, reply, row, range, { download: true });
    },
  );
}
EOF

cat > /home/claude/e2.py <<'EOF'
exec(open('/home/claude/e.py').read())
A='server/messages/message-action-routes.ts'
s=open(A).read()
a=s.index("      if (row.sessionId !== request.params.id) throw new AppError('not_found');\n      if (row.deletedAt")
b=s.index("  // The people this session knows")
s=s[:a]+"""      if (row.sessionId !== request.params.id) throw new AppError('not_found');
      const range = typeof request.headers.range === 'string' ? request.headers.range : undefined;
      return serveMessageFile(ctx, reply, row, range, { download: false });
    },
  );

"""+s[b:]
for line in ["import { largestFileBytes }","import { liveFile }","import { serveLocal, serveStored }","import type { MediaInfo }","import { bucketFor }","import { Readable }"]:
    used_name={'import { largestFileBytes }':'largestFileBytes(','import { liveFile }':'liveFile(','import { serveLocal, serveStored }':'serveStored(','import type { MediaInfo }':'as MediaInfo','import { bucketFor }':'bucketFor(','import { Readable }':'Readable.'}[line]
    body=s
    if used_name not in body:
        s='\n'.join(l for l in s.split('\n') if not l.startswith(line))
s=s.replace("} from './message-actions.js';","} from './message-actions.js';\nimport { serveMessageFile } from './message-media-serve.js';")
open(A,'w').write(s)

M='server/messages/message-routes.ts'
rep(M,"import { getMessage, listMessages } from './message-store.js';","""import { getMessage, getMessageRow, listMessages } from './message-store.js';
import { fileNameOf, hasFile } from './message-media-serve.js';
import { mediaLink } from '../media/media-link.js';""")
rep(M,"""      return getMessage(dbOf(), principal.workspaceId, request.params.id);
    },
  );""","""      return getMessage(dbOf(), principal.workspaceId, request.params.id);
    },
  );

  r.post(
    '/messages/:id/media-link',
    {
      onRequest: guard,
      schema: { params: IdParamsSchema, response: { 200: MediaLinkSchema } },
    },
    async (request, reply) => {
      const principal = requirePrincipal(request);
      authorize(principal, 'messages:read', false);
      const row = await getMessageRow(dbOf(), principal.workspaceId, request.params.id);
      if (!hasFile(row)) throw new AppError('media_unavailable');
      reply.header('cache-control', 'no-store');
      return {
        ...mediaLink(ctx.config, row.id),
        fileName: fileNameOf(row),
        mimetype: row.mediaMimetype,
        size: row.mediaSize,
      };
    },
  );""")
rep(M,"  IdParamsSchema,\n","  IdParamsSchema,\n  MediaLinkSchema,\n")
S='shared/schemas.ts'
s=open(S).read()
s=s.replace("export const ApiKeyCreateBodySchema","""export const MediaLinkSchema = Type.Object({
  /** Works without a login until expiresAt. Treat it like a password for this one file. */
  url: Type.String(),
  expiresAt: Iso,
  fileName: Type.String(),
  mimetype: NullableString,
  size: NullableInt,
});

export const ApiKeyCreateBodySchema""")
open(S,'w').write(s)
H='server/http/app.ts'
rep(H,"import { registerMcpRoutes }","import { registerMediaLinkRoutes } from '../media/media-link-routes.js';\nimport { registerMcpRoutes }")
rep(H,"  registerFlowHookRoutes(app, ctx);\n","  registerFlowHookRoutes(app, ctx);\n  registerMediaLinkRoutes(app, ctx);\n")
E='server/flows/flow-engine.ts'
rep(E,"import { finishRun } from './flow-finish.js';","import { finishRun } from './flow-finish.js';\nimport { withMediaUrl } from '../media/media-link.js';")
rep(E,"const state = buildRunState(this, flow, trigger, options,","const state = buildRunState(this, flow, withMediaUrl(this.ctx.config, trigger), options,")
FI='server/flows/flow-finish.ts'
rep(FI,"import { redactSecrets } from './flow-resolve.js';","import { redactSecrets } from './flow-resolve.js';\nimport { scrubMediaLinks } from '../media/media-link.js';")
rep(FI,"const message = rawMessage ? redactSecrets(rawMessage, state.services.secrets) : null;","""const message = rawMessage
    ? scrubMediaLinks(redactSecrets(rawMessage, state.services.secrets))
    : null;""")
rep(FI,"        snippet: node?.snippet ?? null,","        snippet: scrubMediaLinks(node?.snippet ?? null),")
rep(FI,"        cause: node?.cause ?? null,","        cause: scrubMediaLinks(node?.cause ?? null),")
RC='server/flows/flow-record.ts'
rep(RC,"export async function saveExecution(db: Executor, input: ExecutionInput): Promise<string> {","""export async function saveExecution(db: Executor, raw: ExecutionInput): Promise<string> {
  // A signed media link lets anyone download the file, so it is never part of a stored run.
  const input: ExecutionInput = {
    ...raw,
    steps: scrubMediaLinks(raw.steps),
    trigger: scrubMediaLinks(raw.trigger),
    returns: scrubMediaLinks(raw.returns),
    message: scrubMediaLinks(raw.message),
    triggerLabel: scrubMediaLinks(raw.triggerLabel),
  };""")
rep(RC,"import { deleteInBatches }","import { scrubMediaLinks } from '../media/media-link.js';\nimport { deleteInBatches }")
PR='server/flows/flow-progress.ts'
rep(PR,"message: event.message ?? null,","message: scrubMediaLinks(event.message ?? null),")
rep(PR,"reason: final ? (event.message ?? null) : null,","reason: final ? scrubMediaLinks(event.message ?? null) : null,")
rep(PR,"import type { StepEvent }","import { scrubMediaLinks } from '../media/media-link.js';\nimport type { StepEvent }")
rep('web/flows/flow-data.ts',"  'timestamp',\n];","  'timestamp',\n  'mediaUrl',\n];")
rep('web/lib/format.ts',"  'flows:write': 'Create, change, publish and archive flows',","  'flows:write': 'Create, change, publish and archive flows',\n  'keys:manage': 'Create and revoke API keys (with no more access than this key)',")
EOF
python3 /home/claude/e2.py

cat > shared/flow-node-schema.ts <<'EOF'
/**
 * What every flow step takes and gives, in words a program or an AI can follow. The Record types
 * make a new node type fail the build until it is described here.
 */
import { FLOW_SPECS, handlesOf, isTrigger } from './flow-nodes.js';
import { FLOW_NODE_TYPES, OPERATORS, NO_RIGHT_OPERATORS, type FlowNodeType } from './flow-model.js';
import { FLOW_UTILITIES, GROUP_OPERATIONS } from './flow-tool-catalog.js';

interface NodeDoc {
  /** Config field name to what it holds. Text fields accept {{references}} unless said otherwise. */
  fields: Record<string, string>;
  /** For triggers: what {{trigger.*}} reads. */
  triggerVariables?: Record<string, string>;
  /** What {{nodes["Step name"].output.*}} reads. */
  outputFields?: string[];
  example?: Record<string, unknown>;
}

const SESSION = 'Optional session id. Default: the session of the trigger.';
const CONDITION_ROOT =
  'Required. A condition group: {"op":"and"|"or","not"?:boolean,"items":[condition or group]}. See conditionGroup.';
const EXAMPLE_ROOT = {
  root: { op: 'and', items: [{ left: '{{trigger.text}}', operator: 'contains', right: 'hello' }] },
};

const DOCS: Record<FlowNodeType, NodeDoc> = {
  'trigger.message': {
    fields: {
      chatType: '"direct" (default), "group" or "any".',
      senders: 'List of phone numbers in digits. Empty means everyone.',
      mode: '"any", "contains", "starts_with", "equals" or "wildcard".',
      value: 'Text to look for. Required unless mode is "any".',
    },
    triggerVariables: {
      text: 'Message text or caption.',
      command: 'First word of the text.',
      args: 'The rest of the text.',
      type: 'text, image, document, audio, voice, video, sticker, location, contact, other.',
      chatId: 'Chat address.',
      isGroup: 'true in a group.',
      from: 'Sender phone number.',
      fromJid: 'Sender address.',
      fromName: 'Sender name.',
      messageId: 'Id of the stored message.',
      providerMessageId: 'WhatsApp message id.',
      sessionId: 'Session id.',
      media: 'null, or {mimetype,size,fileName,seconds}. Read {{trigger.media.fileName}}.',
      mediaUrl:
        'For a message with a file: a download address that needs no login and works for 10 minutes after the run starts. Empty otherwise. Hidden in stored runs.',
      timestamp: 'ISO time.',
    },
  },
  'trigger.webhook': {
    fields: { sample: 'Object used as test data.' },
    triggerVariables: {
      body: 'The JSON sent to the secret address. Its top level keys can also be read directly.',
    },
  },
  'trigger.schedule': {
    fields: { cron: 'Five field cron, for example "0 9 * * *".', timezone: 'IANA name.' },
    triggerVariables: { scheduledFor: 'ISO time.', timezone: 'IANA name.' },
  },
  'trigger.session_status': {
    fields: { statuses: 'List of session statuses, for example ["disconnected"].' },
    triggerVariables: {
      sessionId: '',
      name: 'Session name.',
      status: '',
      previousStatus: '',
      reason: '',
    },
  },
  'trigger.status_received': {
    fields: { senders: 'List of phone numbers. Empty means every contact.' },
    triggerVariables: { from: '', fromName: '', type: '', text: '', sessionId: '', postedAt: '' },
  },
  'trigger.error': {
    fields: { sample: 'Object used as test data.' },
    triggerVariables: {
      workflow: '{id,name}',
      run: '{id,status,trigger,startedAt,finishedAt,url}',
      node: '{id,name,type} or null',
      error: '{code,message,cause,hint,attempts,statusCode,snippet}',
    },
  },
  'trigger.called': {
    fields: { inputs: 'List of {"name": string}.', sample: 'Object used as test data.' },
    triggerVariables: { '<input name>': 'Each input passed by the calling flow.' },
  },
  'logic.if': {
    fields: { root: CONDITION_ROOT },
    outputFields: ['result'],
    example: EXAMPLE_ROOT,
  },
  'logic.switch': {
    fields: {
      value: 'Text to compare.',
      cases:
        'List of {"id","label","operator","value"}. Each id is an output handle, plus "default".',
    },
    outputFields: ['value', 'matched'],
  },
  'logic.merge': { fields: {} },
  'logic.filter': {
    fields: { root: CONDITION_ROOT },
    outputFields: ['passed'],
    example: EXAMPLE_ROOT,
  },
  'logic.stop': {
    fields: {
      outcome: '"success" or "failure".',
      message: 'Required for failure.',
      returns: 'List of {"key","value"} given back to a calling flow.',
    },
    outputFields: ['returns'],
  },
  'action.send': {
    fields: {
      to: '"chat" (reply to the trigger chat) or "custom".',
      recipient: 'Phone number or group address when to is "custom".',
      type: '"text" (default), image, video, document, audio, voice, sticker, location, contact.',
      text: 'Message text, or the caption of a file.',
      url: 'File address for media types.',
      fileName: 'Optional file name.',
      source: 'Sticker only: "url" (default), "trigger" or "quoted".',
      stickerPack: 'Optional.',
      stickerAuthor: 'Optional.',
      latitude: 'Location only.',
      longitude: 'Location only.',
      placeName: 'Location only, optional.',
      contactName: 'Contact only.',
      contactPhone: 'Contact only.',
      sessionId: SESSION,
    },
    outputFields: ['to', 'type', 'sent', 'messageId'],
  },
  'action.react': {
    fields: {
      emoji: 'Required.',
      target: '"trigger" (default) or "custom".',
      messageId: 'Message id when target is "custom".',
      sessionId: SESSION,
    },
    outputFields: ['emoji', 'reacted'],
  },
  'action.mark_read': { fields: { sessionId: SESSION } },
  'action.set_variable': {
    fields: { name: 'Variable name, read as {{vars.name}}.', value: 'Value.' },
    outputFields: ['name', 'value'],
  },
  'action.wait': {
    fields: { seconds: 'Number from 1 to 86400.' },
    outputFields: ['waited'],
  },
  'action.wait_reply': {
    fields: { timeoutSeconds: 'Number. Output handles are "reply" and "noreply".' },
    outputFields: ['replied', 'text', 'messageId'],
  },
  'action.http': {
    fields: {
      method: 'GET, POST, PUT, PATCH or DELETE.',
      url: 'Required.',
      headers: 'List of {"key","value"}.',
      body: 'Text or JSON as text. Ignored for GET.',
      timeoutSeconds: 'Number.',
    },
    outputFields: ['status', 'ok', 'body', 'text'],
  },
  'action.ai': {
    fields: {
      systemPrompt: '',
      userPrompt: 'Required.',
      model: 'Empty uses the workspace model.',
      temperature: '0 to 2.',
      maxTokens: '1 to 4000.',
      historyCount: 'Earlier chat messages to include.',
      timeoutSeconds: '5 to 120.',
      onError: '"fail" or "continue_empty".',
    },
    outputFields: ['text', 'model'],
  },
  'action.memory': {
    fields: {
      operation: '"set" (default), "get" or "delete".',
      key: 'Required.',
      value: 'Value to store.',
      scope: '"chat", "session" or "workspace".',
      shared: 'true shares the value between flows.',
      expiryHours: 'Number.',
      defaultValue: 'Used by get when nothing is stored.',
    },
    outputFields: ['found', 'value', 'stored', 'deleted'],
  },
  'action.run_flow': {
    fields: {
      flowId: 'Id of a published flow that starts with trigger.called.',
      inputs: 'List of {"name","value"}.',
      wait: 'false starts it and continues.',
    },
    outputFields: ['returns'],
  },
  'action.group': {
    fields: {
      operation: GROUP_OPERATIONS.map(([id]) => id).join(', '),
      groupId: 'Group address. Default: the trigger chat.',
      text: 'Text sent with a mention.',
      target: '"quoted" (default), "sender" or "custom".',
      members: 'Phone numbers when target is "custom".',
      requireAdmin: 'true requires the sender to be a group admin.',
      sessionId: SESSION,
    },
    outputFields: ['ok', 'operation', 'groupId', 'count', 'results'],
  },
  'action.tool': {
    fields: {
      tool: FLOW_UTILITIES.map((t) => t.id).join(', '),
      query: 'The input of the tool.',
      option: 'A second choice for some tools.',
      sessionId: SESSION,
    },
    outputFields: ['found', 'text', 'url'],
  },
};

/** The catalogue, for all node types or one. */
export function flowNodeSchema(type?: string) {
  return {
    graph: {
      node: '{"id","type","name","position":{"x","y"},"config":{},"retries"?:0-5,"retryWaitSeconds"?:1-5,"errorBranch"?:boolean}',
      edge: '{"id","source":node id,"sourceHandle":output handle,"target":node id}',
      note: 'A flow has exactly one trigger node. errorBranch adds the output handle "error".',
    },
    references:
      '{{trigger.x}}, {{vars.x}}, {{nodes["Step name"].output.x}}, {{secrets.x}}, {{chat.id}}, {{flow.runId}}, {{error.x}}, {{inputs.x}}. Filters: {{x|lower}}, upper, trim, default("y"), length, json.',
    conditionGroup: {
      shape: '{"op":"and"|"or","not"?:boolean,"items":[...]}. items must not be empty.',
      condition: '{"left":"{{trigger.text}}","operator":"contains","right":"hi","right2"?,"not"?}',
      operators: OPERATORS.map(([id]) => id),
      noRightValue: NO_RIGHT_OPERATORS,
      note: '"between" uses right and right2.',
    },
    nodes: FLOW_NODE_TYPES.filter((t) => !type || t === type).map((t) => {
      const spec = FLOW_SPECS[t];
      const defaults = spec.defaults();
      return {
        type: t,
        label: spec.label,
        help: spec.help,
        isTrigger: isTrigger(t),
        ...DOCS[t],
        defaults,
        outputHandles: handlesOf({
          id: 'x',
          type: t,
          name: spec.label,
          position: { x: 0, y: 0 },
          config: defaults,
        }).map((h) => h.id),
      };
    }),
  };
}
EOF

cat > server/mcp/mcp-tools-admin.ts <<'EOF'
import { Type } from '@sinclair/typebox';
import {
  ApiKeyCreateBodySchema,
  FLOW_NODE_TYPES,
  FlowExportSchema,
  WebhookCreateBodySchema,
  WebhookUpdateBodySchema,
} from '@allov/shared';
import type { McpTool } from './mcp-types.js';

const Id = Type.String({ format: 'uuid', description: 'The id of the item.' });
const Confirm = Type.String({
  format: 'uuid',
  description: 'Repeat the same id to confirm. This cannot be undone.',
});
const only = (id: string) => Type.Object({ [id]: Id }, { additionalProperties: false });
const confirmed = (id: string) =>
  Type.Object({ [id]: Id, confirm: Confirm }, { additionalProperties: false });
const str = (v: unknown): string => String(v);
const rest = (a: Record<string, unknown>, drop: string[]) =>
  Object.fromEntries(Object.entries(a).filter(([k]) => !drop.includes(k)));

/** A webhook signing secret is for a person. It never goes out through MCP. */
function withoutSigningSecret(result: unknown): unknown {
  const endpoint = (result as { endpoint?: unknown } | null)?.endpoint;
  return {
    endpoint,
    note: 'The signing secret is not returned over MCP. Create the webhook in the dashboard if you need to check signatures.',
  };
}

export const ADMIN_TOOLS: McpTool[] = [
  {
    name: 'api_keys_list',
    description: 'List API keys with scopes and expiry. Secrets are never returned.',
    scope: 'keys:manage',
    input: Type.Object({}, { additionalProperties: false }),
    call: () => ({ method: 'GET', path: '/api-keys' }),
  },
  {
    name: 'api_keys_create',
    description:
      'Create an API key with only scopes this key already has (never keys:manage). The secret is in this answer only. Expires after 90 days unless expiresInDays says otherwise.',
    scope: 'keys:manage',
    input: ApiKeyCreateBodySchema,
    call: (a) => ({ method: 'POST', path: '/api-keys', body: a }),
  },
  {
    name: 'api_keys_revoke',
    description: 'Revoke a key that this key created. confirm must equal keyId.',
    scope: 'keys:manage',
    input: confirmed('keyId'),
    call: (a) => ({
      method: 'DELETE',
      path: `/api-keys/${str(a['keyId'])}`,
      query: { confirm: a['confirm'] },
    }),
  },
  {
    name: 'messages_media_link',
    description:
      'Get a download URL for the file of one message. It needs no login or API key, works for 10 minutes and serves only that file.',
    scope: 'messages:read',
    input: only('messageId'),
    call: (a) => ({ method: 'POST', path: `/messages/${str(a['messageId'])}/media-link` }),
  },
  {
    name: 'webhooks_create',
    description: 'Create a webhook endpoint. The signing secret is not returned over MCP.',
    scope: 'webhooks:manage',
    input: WebhookCreateBodySchema,
    call: (a) => ({ method: 'POST', path: '/webhooks', body: a }),
    clean: withoutSigningSecret,
  },
  {
    name: 'webhooks_update',
    description: 'Change the address, events, session filter or active state of a webhook.',
    scope: 'webhooks:manage',
    input: Type.Composite([only('webhookId'), WebhookUpdateBodySchema], {
      additionalProperties: false,
    }),
    call: (a) => ({
      method: 'PATCH',
      path: `/webhooks/${str(a['webhookId'])}`,
      body: rest(a, ['webhookId']),
    }),
  },
  {
    name: 'webhooks_delete',
    description: 'Delete a webhook endpoint. confirm must equal webhookId.',
    scope: 'webhooks:manage',
    input: confirmed('webhookId'),
    call: (a) => ({
      method: 'DELETE',
      path: `/webhooks/${str(a['webhookId'])}`,
      query: { confirm: a['confirm'] },
    }),
  },
  {
    name: 'webhooks_test',
    description: 'Queue a test delivery to a webhook endpoint.',
    scope: 'webhooks:manage',
    input: only('webhookId'),
    call: (a) => ({ method: 'POST', path: `/webhooks/${str(a['webhookId'])}/test` }),
  },
  {
    name: 'flows_delete',
    description: 'Delete an archived flow for good. confirm must equal flowId.',
    scope: 'flows:write',
    input: confirmed('flowId'),
    call: (a) => ({
      method: 'DELETE',
      path: `/flows/${str(a['flowId'])}`,
      query: { confirm: a['confirm'] },
    }),
  },
  {
    name: 'flows_export',
    description: 'Export the draft of a flow as JSON. Exports hold no secrets.',
    scope: 'flows:read',
    input: only('flowId'),
    call: (a) => ({ method: 'GET', path: `/flows/${str(a['flowId'])}/export` }),
  },
  {
    name: 'flows_import',
    description: 'Create a draft flow from an exported flow.',
    scope: 'flows:write',
    input: FlowExportSchema,
    call: (a) => ({ method: 'POST', path: '/flows/import', body: a }),
  },
  {
    name: 'flows_node_schema',
    description:
      'Exact config fields, output handles and trigger variables of every flow node type, with the condition format. Read this before building a flow.',
    scope: 'flows:read',
    input: Type.Object(
      { type: Type.Optional(Type.Union(FLOW_NODE_TYPES.map((t) => Type.Literal(t)))) },
      { additionalProperties: false },
    ),
    call: (a) => ({ method: 'GET', path: '/flows/node-schema', query: a }),
  },
];
EOF

cat > /home/claude/e3.py <<'EOF'
exec(open('/home/claude/e.py').read())
M='server/mcp/mcp-server.ts'
rep(M,"import { GATEWAY_TOOLS }","import { ADMIN_TOOLS } from './mcp-tools-admin.js';\nimport { GATEWAY_TOOLS }")
rep(M,"[...GATEWAY_TOOLS, ...FLOW_TOOLS];","[...GATEWAY_TOOLS, ...FLOW_TOOLS, ...ADMIN_TOOLS];")
rep(M,"""    const response = await app.inject({""","""    const hasBody = call.method === 'POST' || call.method === 'PATCH';
    const response = await app.inject({""")
rep(M,"...(call.method === 'GET' ? {} : { 'content-type': 'application/json' }),","...(hasBody ? { 'content-type': 'application/json' } : {}),")
rep(M,"...(call.method === 'GET' ? {} : { payload: JSON.stringify(call.body ?? {}) }),","...(hasBody ? { payload: JSON.stringify(call.body ?? {}) } : {}),")
rep('server/mcp/mcp-types.ts',"'GET' | 'POST' | 'PATCH';","'GET' | 'POST' | 'PATCH' | 'DELETE';")
rep('server/mcp/mcp-tools-flows.ts',"'Archive a flow. A live flow needs unpublish true. Deleting a flow is dashboard only.'","'Archive a flow. A live flow needs unpublish true. An archived flow can then be deleted.'")
F='server/flows/flow-routes.ts'
rep(F,"""  r.get(
    '/flows/:id',
""","""  r.get(
    '/flows/node-schema',
    {
      onRequest: guard,
      schema: {
        tags: tag,
        summary: 'Fields of every flow node type',
        querystring: Type.Object({ type: Type.Optional(Type.String({ maxLength: 40 })) }),
      },
    },
    async (request) => {
      reader(request);
      return flowNodeSchema(request.query.type);
    },
  );

  r.get(
    '/flows/:id',
""")
rep(F,"  FlowUpdateSchema,\n","  FlowUpdateSchema,\n  flowNodeSchema,\n")
rep('shared/index.ts',"flow-nodes.js';","flow-nodes.js';\nexport * from './flow-node-schema.js';")
W='web/pages/api-keys.tsx'
rep(W,"""                ) : (
                  <StatusPill tone="ok">Active</StatusPill>
                )}""","""                ) : key.expiresAt && Date.parse(key.expiresAt) <= Date.now() ? (
                  <StatusPill tone="bad">Expired</StatusPill>
                ) : (
                  <StatusPill tone="ok">Active</StatusPill>
                )}""")
rep(W,"""                  'never used'
                )}""","""                  'never used'
                )}
                {key.expiresAt ? (
                  <>
                    {' · '}
                    expires{' '}
                    <time dateTime={key.expiresAt}>{absoluteTime(key.expiresAt)}</time>
                  </>
                ) : null}""")
EOF
python3 /home/claude/e3.py

cat > /home/claude/e4.py <<'EOF'
exec(open('/home/claude/e.py').read())
T='server/test/route-permissions.test.ts'
rep(T,"  'POST /hooks/flows/:id/:token',\n","""  'POST /hooks/flows/:id/:token',
  // A signed media link: the signature and expiry are the permission.
  'GET /files/messages/:id',
""")
rep(T,"  [/\\brequireConfirmation\\(/, 'owner or admin, with the password confirmation'],\n","""  [/\\brequireConfirmation\\(/, 'owner or admin, with the password confirmation'],
  [/\\brequireKeyConfirmation\\(/, 'or a key that sends ?confirm=<id>'],
""")
EOF
python3 /home/claude/e4.py

cat > server/test/mcp-admin.test.ts <<'EOF'
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FLOW_NODE_TYPES, flowNodeSchema, MEDIA_LINK_SECONDS } from '@allov/shared';
import { schema, syncSchema } from '../db/schema-sync.js';
import { saveExecution } from '../flows/flow-record.js';
import { buildApp } from '../http/app.js';
import type { AppContext } from '../lib/context.js';
import { createLogger } from '../lib/log.js';
import { mediaLink, scrubMediaLinks, validMediaLink, withMediaUrl } from '../media/media-link.js';
import { authed, login, OWNER, startFresh, stop, TEST_DB, testConfig } from './helpers.js';

describe('media link signatures', () => {
  const config = testConfig();
  const id = '11111111-1111-4111-8111-111111111111';
  const parts = (url: string) => new URL(url).searchParams;

  it('accepts a fresh link and refuses expired or altered ones', () => {
    const now = Date.now();
    const q = parts(mediaLink(config, id, now).url);
    const exp = q.get('exp') as string;
    const sig = q.get('sig') as string;
    expect(validMediaLink(config, id, exp, sig, now)).toBe(true);
    expect(validMediaLink(config, id, exp, sig, now + (MEDIA_LINK_SECONDS + 1) * 1000)).toBe(false);
    expect(validMediaLink(config, id, String(Number(exp) + 60), sig, now)).toBe(false);
    expect(validMediaLink(config, id.replace('1', '2'), exp, sig, now)).toBe(false);
    expect(validMediaLink(config, id, exp, `${sig.slice(0, -2)}zz`, now)).toBe(false);
    expect(validMediaLink(config, id, exp, undefined, now)).toBe(false);
  });

  it('adds mediaUrl only to messages with a file, and scrubs it', () => {
    const base = { type: 'trigger.message', label: '', sessionId: null, chatId: null };
    const trigger = { ...base, messageRef: null, data: { messageId: id, media: { size: 1 } } };
    const url = String(withMediaUrl(config, trigger).data['mediaUrl']);
    expect(url).toContain(`/files/messages/${id}?exp=`);
    expect(trigger.data).not.toHaveProperty('mediaUrl');
    expect(
      withMediaUrl(config, { ...trigger, data: { messageId: id, media: null } }).data['mediaUrl'],
    ).toBe('');
    const stored = JSON.stringify(
      scrubMediaLinks({ a: [url], b: `see ${encodeURIComponent(url)}` }),
    );
    expect(stored).not.toContain(parts(url).get('sig'));
  });

  it('describes every node type', () => {
    const all = flowNodeSchema().nodes;
    expect(all.map((n) => n.type)).toEqual([...FLOW_NODE_TYPES]);
    for (const node of all) {
      for (const field of Object.keys(node.defaults)) expect(node.fields).toHaveProperty(field);
    }
    expect(flowNodeSchema('logic.filter').nodes[0]?.fields).toHaveProperty('root');
  });
});

describe.skipIf(!TEST_DB)('keys, links and tools over REST and MCP', () => {
  let ctx: AppContext;
  let app: FastifyInstance;
  let session: Awaited<ReturnType<typeof login>>;
  let manager: { id: string; secret: string };
  const logs: string[] = [];
  const secrets: string[] = [];

  const person = async (name: string, scopes: string[], expiresInDays?: number) => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/api-keys',
      headers: authed(session),
      payload: { name, scopes, ...(expiresInDays ? { expiresInDays } : {}) },
    });
    expect(res.statusCode).toBe(201);
    const body = res.json() as { key: { id: string }; secret: string };
    secrets.push(body.secret);
    return { id: body.key.id, secret: body.secret };
  };

  const rest = (key: string, method: 'GET' | 'POST' | 'DELETE', url: string, payload?: object) =>
    app.inject({
      method,
      url: `/api/v1${url}`,
      headers: { authorization: `Bearer ${key}` },
      ...(payload ? { payload } : {}),
    });

  const rpc = async (key: string, method: string, params: object) => {
    const res = await app.inject({
      method: 'POST',
      url: '/mcp',
      headers: {
        authorization: `Bearer ${key}`,
        accept: 'application/json, text/event-stream',
        'content-type': 'application/json',
      },
      payload: { jsonrpc: '2.0', id: 1, method, params },
    });
    return res.json() as {
      result: { tools?: { name: string }[]; content?: { text: string }[]; isError?: boolean };
    };
  };
  const tool = async (key: string, name: string, args: object = {}) => {
    const { result } = await rpc(key, 'tools/call', { name, arguments: args });
    return {
      error: result.isError === true,
      body: JSON.parse(result.content?.[0]?.text ?? '{}') as Record<string, never>,
    };
  };

  beforeAll(async () => {
    const started = await startFresh();
    ctx = started.ctx;
    await started.app.close();
    ctx.logger = createLogger('debug', { write: (line: string) => void logs.push(line) });
    app = await buildApp(ctx, { webDist: null });
    session = await login(app, OWNER.username, OWNER.password);
    manager = await person('manager', ['keys:manage', 'messages:read', 'flows:write']);
  });
  afterAll(async () => {
    await stop(ctx, app);
  });

  it('hides key tools and routes from a key without keys:manage', async () => {
    const plain = await person('plain', ['messages:read']);
    const names = (await rpc(plain.secret, 'tools/list', {})).result.tools?.map((t) => t.name);
    expect(names).toContain('messages_media_link');
    expect(names?.filter((n) => n.startsWith('api_keys_'))).toEqual([]);
    expect((await rest(plain.secret, 'GET', '/api-keys')).statusCode).toBe(403);
    const create = { name: 'x', scopes: ['messages:read'] };
    expect((await rest(plain.secret, 'POST', '/api-keys', create)).statusCode).toBe(403);
  });

  it('refuses scope escalation and gives new keys an expiry', async () => {
    for (const scopes of [['messages:send'], ['keys:manage'], ['messages:read', 'webhooks:manage']]) {
      const res = await rest(manager.secret, 'POST', '/api-keys', { name: 'no', scopes });
      expect(res.statusCode).toBe(403);
    }
    const made = await tool(manager.secret, 'api_keys_create', {
      name: 'child',
      scopes: ['messages:read', 'flows:read'],
    });
    expect(made.error).toBe(false);
    const { key, secret } = made.body as unknown as {
      key: { expiresAt: string };
      secret: string;
    };
    secrets.push(secret);
    const days = (Date.parse(key.expiresAt) - Date.now()) / 86_400_000;
    expect(Math.round(days)).toBe(90);
    expect((await rest(secret, 'GET', '/messages')).statusCode).toBe(200);
    const listed = await tool(manager.secret, 'api_keys_list');
    expect(JSON.stringify(listed.body)).not.toContain(secret);
  });

  it('never lets a child outlive its parent, and expired keys stop working', async () => {
    const short = await person('short', ['keys:manage', 'messages:read'], 5);
    const res = await rest(short.secret, 'POST', '/api-keys', {
      name: 'c',
      scopes: ['messages:read'],
    });
    const child = res.json() as { key: { id: string; expiresAt: string }; secret: string };
    secrets.push(child.secret);
    expect(Date.parse(child.key.expiresAt)).toBeLessThan(Date.now() + 6 * 86_400_000);
    await ctx.database.pool.query(
      `update allov.api_keys set expires_at = now() - interval '1 minute' where id = $1`,
      [child.key.id],
    );
    expect((await rest(child.secret, 'GET', '/messages')).statusCode).toBe(401);
  });

  it('lets a key revoke only its own keys, with confirmation', async () => {
    const other = await person('other', ['messages:read']);
    const foreign = await tool(manager.secret, 'api_keys_revoke', {
      keyId: other.id,
      confirm: other.id,
    });
    expect(foreign.error).toBe(true);
    const made = await rest(manager.secret, 'POST', '/api-keys', {
      name: 'mine',
      scopes: ['messages:read'],
    });
    const mine = made.json() as { key: { id: string }; secret: string };
    secrets.push(mine.secret);
    const wrong = await tool(manager.secret, 'api_keys_revoke', {
      keyId: mine.key.id,
      confirm: other.id,
    });
    expect(wrong.error).toBe(true);
    const done = await tool(manager.secret, 'api_keys_revoke', {
      keyId: mine.key.id,
      confirm: mine.key.id,
    });
    expect(done.error).toBe(false);
    expect((await rest(mine.secret, 'GET', '/messages')).statusCode).toBe(401);
    expect((await rest(other.secret, 'GET', '/messages')).statusCode).toBe(200);
    const audit = await ctx.database.pool.query(
      `select action from allov.audit_logs where target_id = $1 order by created_at`,
      [mine.key.id],
    );
    expect(audit.rows.map((r) => r.action)).toEqual(['api_key.created', 'api_key.revoked']);
  });

  it('serves one file through a signed link with no login', async () => {
    const ws = await ctx.database.pool.query('select id from allov.workspaces limit 1');
    const s = await ctx.database.pool.query(
      `insert into allov.sessions (workspace_id, name) values ($1, 's') returning id`,
      [ws.rows[0].id],
    );
    const m = await ctx.database.pool.query(
      `insert into allov.messages (workspace_id, session_id, direction, chat_id, type, status,
         media_data, media_mimetype, media_filename)
       values ($1, $2, 'inbound', '254700000000@s.whatsapp.net', 'document', 'read',
         $3, 'application/zip', 'a.zip') returning id`,
      [ws.rows[0].id, s.rows[0].id, Buffer.from('zip-bytes')],
    );
    const link = await tool(manager.secret, 'messages_media_link', { messageId: m.rows[0].id });
    expect(link.error).toBe(false);
    const url = new URL(String(link.body['url']));
    const got = await app.inject({ method: 'GET', url: url.pathname + url.search });
    expect(got.statusCode).toBe(200);
    expect(got.body).toBe('zip-bytes');
    expect(got.headers['content-disposition']).toContain('attachment; filename="a.zip"');
    secrets.push(url.searchParams.get('sig') as string);
    url.searchParams.set('exp', String(Number(url.searchParams.get('exp')) + 1));
    const bad = await app.inject({ method: 'GET', url: url.pathname + url.search });
    expect(bad.statusCode).toBe(404);
  });

  it('manages webhooks and deletes only archived, confirmed flows', async () => {
    const admin = await person('admin', ['webhooks:manage', 'flows:write']);
    const hook = await tool(admin.secret, 'webhooks_create', {
      url: 'https://93.184.216.34/hook',
      events: ['message.received'],
    });
    expect(hook.error).toBe(false);
    expect(hook.body).not.toHaveProperty('secret');
    const id = (hook.body as unknown as { endpoint: { id: string } }).endpoint.id;
    expect((await tool(admin.secret, 'webhooks_update', { webhookId: id, active: false })).error)
      .toBe(false);
    expect((await rest(admin.secret, 'DELETE', `/webhooks/${id}`)).statusCode).not.toBe(200);
    const gone = await tool(admin.secret, 'webhooks_delete', { webhookId: id, confirm: id });
    expect(gone.error).toBe(false);

    const flow = await tool(admin.secret, 'flows_create', { name: 'f' });
    const flowId = String(flow.body['id']);
    const args = { flowId, confirm: flowId };
    expect((await tool(admin.secret, 'flows_delete', args)).error).toBe(true);
    const exported = await tool(admin.secret, 'flows_export', { flowId });
    expect((await tool(admin.secret, 'flows_import', exported.body)).error).toBe(false);
    await tool(admin.secret, 'flows_archive', { flowId });
    expect((await tool(admin.secret, 'flows_delete', args)).error).toBe(false);
    expect((await tool(admin.secret, 'flows_node_schema', { type: 'logic.filter' })).error).toBe(
      false,
    );
  });

  it('keeps media links out of saved runs', async () => {
    const ws = (await ctx.database.pool.query('select id from allov.workspaces limit 1')).rows[0]
      .id as string;
    const flow = await ctx.database.pool.query(
      `insert into allov.flows (workspace_id, name, draft) values ($1, 'log', '{}') returning id`,
      [ws],
    );
    const link = mediaLink(ctx.config, '11111111-1111-4111-8111-111111111111').url;
    const id = await saveExecution(ctx.database.db, {
      workspaceId: ws,
      flowId: flow.rows[0].id,
      kind: 'success',
      status: 'succeeded',
      triggerLabel: 't',
      sessionId: null,
      startedAt: new Date(),
      steps: [],
      trigger: { mediaUrl: link },
      message: link,
      returns: { link },
    });
    const saved = await ctx.database.pool.query(
      'select detail, error_message from allov.flow_executions where id = $1',
      [id],
    );
    expect(JSON.stringify(saved.rows[0])).not.toContain(new URL(link).searchParams.get('sig'));
  });

  it('never writes a secret to the log', () => {
    const out = logs.join('\n');
    expect(out.length).toBeGreaterThan(0);
    for (const secret of secrets) expect(out).not.toContain(secret);
  });

  it('grants keys:manage to exactly one MCP GATEWAY key, and is safe to run twice', async () => {
    const step = schema.steps.find((s) => s.id.endsWith('grant-mcp-gateway-keys-manage'));
    const sql = step?.sql as string;
    const scopesOf = async (keyId: string) =>
      (await ctx.database.pool.query('select scopes from allov.api_keys where id = $1', [keyId]))
        .rows[0].scopes as string[];
    const first = await person('MCP GATEWAY', ['messages:read']);
    const second = await person('MCP GATEWAY', ['messages:read']);
    await ctx.database.pool.query(sql);
    expect(await scopesOf(first.id)).toEqual(['messages:read']);
    expect(await scopesOf(second.id)).toEqual(['messages:read']);
    await ctx.database.pool.query(
      'update allov.api_keys set revoked_at = now() where id = $1',
      [second.id],
    );
    await ctx.database.pool.query(sql);
    await ctx.database.pool.query(sql);
    expect(await scopesOf(first.id)).toEqual(['messages:read', 'keys:manage']);
    expect(await scopesOf(second.id)).toEqual(['messages:read']);
    expect((await syncSchema(ctx.database.pool)).applied).toEqual([]);
  });
});
EOF

cat > /home/claude/e5.py <<'EOF'
exec(open('/home/claude/e.py').read())
M='docs/MCP.md'
rep(M,"`messages_list`, `messages_get`, `chats_list`","`messages_list`, `messages_get`, `messages_media_link`, `chats_list`")
rep(M,"`webhooks_list_endpoints`, `webhooks_list_deliveries`","`webhooks_list_endpoints`, `webhooks_list_deliveries`, `webhooks_create`, `webhooks_update`, `webhooks_delete`, `webhooks_test`")
rep(M,"`flows_run_history`, `flows_run_detail`","`flows_run_history`, `flows_run_detail`, `flows_export`, `flows_node_schema`")
rep(M,"`flows_archive`, `flows_unarchive` |","`flows_archive`, `flows_unarchive`, `flows_import`, `flows_delete` |")
rep(M,"`flows_unarchive`, `flows_import`, `flows_delete` |","""`flows_unarchive`, `flows_import`, `flows_delete` |
| `keys:manage`     | `api_keys_list`, `api_keys_create`, `api_keys_revoke` |""")
s=open(M).read()
a=s.index('## What is never available over MCP'); b=s.index('## Test runs')
s=s[:a]+"""## API keys over MCP

A key with `keys:manage` can list keys, create keys and revoke the keys it created. A new key can only have scopes the creating key already has, never `keys:manage`, and it expires after 90 days unless `expiresInDays` (1 to 365) says otherwise. It never outlives a creating key that has its own expiry. Creating and revoking are limited to 10 a minute and written to the audit log. The secret is in the answer once. Revoking a key does not revoke the keys it created, so revoke those first or in the dashboard.

## Downloading files

`messages_media_link` returns a URL for the file of one message. It needs no login or key, serves only that file and stops working after 10 minutes. Anyone who has the URL can download the file during that time, so treat it like a password. In a New message flow, `{{trigger.mediaUrl}}` is the same kind of link.

## Deleting

`api_keys_revoke`, `webhooks_delete` and `flows_delete` need `confirm` set to the same id. A flow must be archived first. Over REST a key sends `?confirm=<id>`.

## What is never available over MCP

Deleting, logging out or disconnecting a session, purging data, members, settings, storage and AI keys, passwords and the warm-up switch stay in the dashboard. Pairing codes and QR codes are not returned. A flow's secret webhook address and webhook signing secrets are never returned by any tool.

"""+s[b:]
a=s.find('## What is left out on purpose')
if a>=0:
    s=s[:a]+"## What is left out on purpose\n\nSee [What is never available over MCP](#what-is-never-available-over-mcp).\n"
open(M,'w').write(s)
s=open('docs/FLOWS.md').read()
i=s.index('\n',s.index('**Commands**:'))
s=s[:i+1]+"\n**Files**: for a message with a file, a message trigger also reads `{{trigger.mediaUrl}}`, a download address that needs no key and works for 10 minutes after the run starts, so an HTTP request step can hand it to n8n or another service. It is hidden in stored runs. Test runs have no file, so it is empty there. The exact fields of every step are at `GET /api/v1/flows/node-schema`.\n"+s[i+1:]
open('docs/FLOWS.md','w').write(s)
C='CHANGELOG.md'
rep(C,"## 1.6.0 (2026-12-20)","""## 1.7.0 (2026-12-23)

### Added

- API keys can be managed by a key with the new `keys:manage` scope (MCP: `api_keys_list`, `api_keys_create`, `api_keys_revoke`). Keys can have an expiry (`expiresInDays`).
- Media links: `POST /messages/:id/media-link`, the MCP tool `messages_media_link`, the public `GET /files/messages/:id` and `{{trigger.mediaUrl}}` in New message flows. A link lasts 10 minutes.
- MCP tools for webhooks (create, update, delete, test), flows (delete, export, import) and `flows_node_schema`, backed by `GET /flows/node-schema`.

### Changed and security

- A key with `webhooks:manage` can now delete webhooks, and a key with `flows:write` can delete archived flows. Both must send `?confirm=<id>`. Before, only a person with a password could. Check which keys hold these scopes.
- A key can only grant scopes it holds, never `keys:manage`, and revokes only keys it created.

### Upgrading

- Two columns are added to `api_keys` at start. A one time step gives `keys:manage` to the active key named `MCP GATEWAY`, only when exactly one exists. It runs on every installation that upgrades; if you have a key with that name and do not want this, revoke it and make a new one.

## 1.6.0 (2026-12-20)""")
EOF
python3 /home/claude/e5.py

cat > /home/claude/e6.py <<'EOF'
exec(open('/home/claude/e.py').read())
rep('docs/API.md',"`POST /api-keys` `{ \"name\", \"scopes\": [...] }` returns `{ key, secret }`. `GET /api-keys` lists. `DELETE /api-keys/:id` revokes.",
 "`POST /api-keys` `{ \"name\", \"scopes\": [...], \"expiresInDays\"?: 1-365 }` returns `{ key, secret }`. `GET /api-keys` lists. `DELETE /api-keys/:id` revokes. A key with `keys:manage` may use all three: it can grant only scopes it has (never `keys:manage`), its new keys expire after 90 days by default, and it revokes only keys it created, with `?confirm=<id>`.\n\n`POST /messages/:id/media-link` (scope `messages:read`) returns `{ url, expiresAt, fileName, mimetype, size }`. The URL (`GET /files/messages/:id`) needs no sign in and works for 10 minutes. `GET /flows/node-schema` (scope `flows:read`) lists every node type's fields.")
rep('docs/API.md',"Deleting a flow, clearing its memory and a live password check are dashboard only.","Clearing a flow's memory and a live password check are dashboard only. An archived flow can be deleted by a key with `flows:write` that sends `?confirm=<id>`; a webhook can be deleted the same way with `webhooks:manage`.")
import re
p=pathlib.Path('docs/SECURITY.md'); out=[]
for line in p.read_text().split('\n'):
    if line.startswith('| `GET /api-keys`, `POST /api-keys`'):
        line='| `GET /api-keys`, `POST /api-keys` | sign in or key | writer role to create, or `keys:manage` | The secret is shown once. Only a hash is stored. A key grants only scopes it has. |'
    elif line.startswith('| `DELETE /api-keys/:id`'):
        line='| `DELETE /api-keys/:id` | sign in or key | writer role plus a confirmation token, or `keys:manage` with `?confirm=<id>` | A key revokes only keys it created. |\n| `GET /files/messages/:id` | none | a signature over the message id and expiry | One file, 10 minutes at most. Signatures are hidden in logs and stored runs. |'
    out.append(line)
p.write_text('\n'.join(out))
EOF
python3 /home/claude/e6.py

sed -i 's/"version": "1\.6\.0"/"version": "1.7.0"/; s/"@allov\/shared": "1\.6\.0"/"@allov\/shared": "1.7.0"/' package.json */package.json
npm install --package-lock-only --ignore-scripts --no-audit --no-fund
npx prettier --write $( (git diff --name-only; git ls-files --others --exclude-standard) | grep -v -e package-lock.json -e '^landing/' )
npm run build
(cd server && WRITE_ROUTE_TABLE=1 npx vitest run test/route-permissions.test.ts)
npm run landing:docs
