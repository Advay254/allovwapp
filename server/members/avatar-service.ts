import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { users } from '../db/schema.js';
import { AppError } from '../lib/app-error.js';
import type { AppContext } from '../lib/context.js';
import { bucketFor, type Bucket } from '../storage/storage-s3.js';

/** Profile photos live in the bucket. The database holds only the key. */

export const AVATAR_MAX_BYTES = 1024 * 1024;

/** The type is read from the file itself, never from what the browser claims. */
export function imageType(data: Buffer): { mimetype: string; ext: string } | null {
  if (data.length < 12) return null;
  if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff)
    return { mimetype: 'image/jpeg', ext: 'jpg' };
  if (data.subarray(0, 8).toString('hex') === '89504e470d0a1a0a')
    return { mimetype: 'image/png', ext: 'png' };
  if (data.toString('latin1', 0, 4) === 'RIFF' && data.toString('latin1', 8, 12) === 'WEBP')
    return { mimetype: 'image/webp', ext: 'webp' };
  return null;
}

export async function avatarKeyOf(ctx: AppContext, userId: string): Promise<string | null> {
  const [row] = await ctx.database.db
    .select({ key: users.avatarKey })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return row?.key ?? null;
}

export const versionOf = (key: string | null): string | null =>
  key ? (key.split('/').pop()?.split('.')[0] ?? null) : null;

async function needBucket(ctx: AppContext, workspaceId: string): Promise<Bucket> {
  const bucket = await bucketFor(ctx, workspaceId);
  if (!bucket) throw new AppError('storage_not_configured');
  return bucket;
}

/** Best effort: a file that cannot be removed is left behind, never a reason to fail. */
export async function dropAvatarFile(ctx: AppContext, workspaceId: string, key: string | null) {
  if (!key) return;
  const bucket = await bucketFor(ctx, workspaceId);
  await bucket?.remove(key).catch(() => undefined);
}

export async function saveAvatar(
  ctx: AppContext,
  workspaceId: string,
  userId: string,
  data: Buffer,
): Promise<string> {
  const type = imageType(data);
  if (!type) {
    throw new AppError('validation_failed', { message: 'Choose a JPEG, PNG or WebP picture.' });
  }
  const bucket = await needBucket(ctx, workspaceId);
  const before = await avatarKeyOf(ctx, userId);
  const key = `${workspaceId}/avatars/${userId}/${randomUUID()}.${type.ext}`;
  await bucket.put(key, data, type.mimetype);
  await ctx.database.db.update(users).set({ avatarKey: key }).where(eq(users.id, userId));
  await dropAvatarFile(ctx, workspaceId, before);
  return key;
}

export async function removeAvatar(ctx: AppContext, workspaceId: string, userId: string) {
  // Without the bucket the file could not be deleted, so the photo is kept as it is.
  await needBucket(ctx, workspaceId);
  const before = await avatarKeyOf(ctx, userId);
  await ctx.database.db.update(users).set({ avatarKey: null }).where(eq(users.id, userId));
  await dropAvatarFile(ctx, workspaceId, before);
}
