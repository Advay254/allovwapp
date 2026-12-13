import { MEDIA_LIMITS } from '@allov/shared';
import { AppError } from '../lib/app-error.js';
import type { AppContext } from '../lib/context.js';
import { getSettings } from '../settings/settings-store.js';

export const MEBIBYTE = 1024 * 1024;
export const CEILING_BYTES = MEDIA_LIMITS.ceilingMb * MEBIBYTE;

/** The "Largest file" setting in bytes. Read on every use; the settings store caches it briefly. */
export async function largestFileBytes(ctx: AppContext, workspaceId: string): Promise<number> {
  const { largestFileMb } = (await getSettings(ctx).forWorkspace(workspaceId)).tools;
  return Math.min(largestFileMb, MEDIA_LIMITS.ceilingMb) * MEBIBYTE;
}

export function tooLargeText(maxBytes: number): string {
  return `The file is larger than the ${Math.floor(maxBytes / MEBIBYTE)} MB limit. An owner or admin can change it in Settings, Tools.`;
}

export function tooLargeError(maxBytes: number): AppError {
  return new AppError('media_too_large', { message: tooLargeText(maxBytes) });
}
