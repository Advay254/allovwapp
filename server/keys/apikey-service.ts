import { and, desc, eq, isNull } from 'drizzle-orm';
import { API_KEY_PREFIX, type ApiKeyDto, type ApiKeyScope } from '@allov/shared';
import { forgetKeys } from './apikey-cache.js';
import type { Executor } from '../db/connection.js';
import { apiKeys, users } from '../db/schema.js';
import { AppError } from '../lib/app-error.js';
import { randomToken, sha256Hex } from '../lib/crypto.js';

type Row = typeof apiKeys.$inferSelect;

function toDto(row: Row, createdBy: string | null = null): ApiKeyDto {
  return {
    id: row.id,
    name: row.name,
    prefix: row.prefix,
    scopes: row.scopes,
    lastUsedAt: row.lastUsedAt ? row.lastUsedAt.toISOString() : null,
    revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    createdBy,
    expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
    createdByKeyId: row.createdByKey,
  };
}

export function cleanName(input: string): string {
  const name = input.replace(/\s+/g, ' ').trim();
  if (name.length < 1 || name.length > 60 || [...name].some((c) => c.charCodeAt(0) < 32)) {
    throw new AppError('validation_failed', { message: 'Enter a name from 1 to 60 characters.' });
  }
  return name;
}

/** The secret is returned once. Only its SHA-256 hash is stored. */
export async function createApiKey(
  db: Executor,
  input: {
    workspaceId: string;
    userId: string | null;
    name: string;
    scopes: ApiKeyScope[];
    expiresAt?: Date | null;
    createdByKey?: string | null;
  },
): Promise<{ key: ApiKeyDto; secret: string }> {
  const secret = `${API_KEY_PREFIX}${randomToken(6)}_${randomToken(32)}`;
  const prefix = secret.slice(0, API_KEY_PREFIX.length + 8);
  const created = await db
    .insert(apiKeys)
    .values({
      workspaceId: input.workspaceId,
      name: cleanName(input.name),
      prefix,
      secretHash: sha256Hex(secret),
      scopes: [...new Set(input.scopes)],
      createdBy: input.userId,
      expiresAt: input.expiresAt ?? null,
      createdByKey: input.createdByKey ?? null,
    })
    .returning();
  const row = created[0];
  if (!row) throw new Error('The API key could not be created.');
  return { key: toDto(row), secret };
}

export async function listApiKeys(db: Executor, workspaceId: string): Promise<ApiKeyDto[]> {
  const rows = await db
    .select({ key: apiKeys, by: users.username })
    .from(apiKeys)
    .leftJoin(users, eq(users.id, apiKeys.createdBy))
    .where(eq(apiKeys.workspaceId, workspaceId))
    .orderBy(desc(apiKeys.createdAt))
    .limit(200);
  return rows.map((r) => toDto(r.key, r.by));
}

/** One key of the workspace, revoked or not. */
export async function getApiKeyRow(db: Executor, workspaceId: string, id: string): Promise<Row> {
  const rows = await db
    .select()
    .from(apiKeys)
    .where(and(eq(apiKeys.id, id), eq(apiKeys.workspaceId, workspaceId)))
    .limit(1);
  if (!rows[0]) throw new AppError('not_found');
  return rows[0];
}

export async function revokeApiKey(
  db: Executor,
  workspaceId: string,
  id: string,
): Promise<ApiKeyDto> {
  const rows = await db
    .update(apiKeys)
    .set({ revokedAt: new Date() })
    .where(and(eq(apiKeys.id, id), eq(apiKeys.workspaceId, workspaceId), isNull(apiKeys.revokedAt)))
    .returning();
  const row = rows[0];
  forgetKeys();
  if (row) return toDto(row);
  const existing = await db
    .select()
    .from(apiKeys)
    .where(and(eq(apiKeys.id, id), eq(apiKeys.workspaceId, workspaceId)))
    .limit(1);
  if (!existing[0]) throw new AppError('not_found');
  return toDto(existing[0]);
}
