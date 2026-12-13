import { createReadStream, openAsBlob } from 'node:fs';
import { mkdtemp, open, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AppError } from '../lib/app-error.js';

/** Downloads go to a temporary file with a running byte count, so no file is held whole in memory. */

const MAX_TRANSFERS = 3;
const MAX_WAITING = 25;
let running = 0;
const waiting: Array<() => void> = [];

/** At most three transfers run at once. A short line waits, then the answer is "try again". */
export async function transfer<T>(work: () => Promise<T>): Promise<T> {
  if (running >= MAX_TRANSFERS) {
    if (waiting.length >= MAX_WAITING) throw new AppError('transfers_busy');
    await new Promise<void>((resolve) => waiting.push(resolve));
  } else {
    running += 1;
  }
  try {
    return await work();
  } finally {
    // A waiting transfer takes over the slot.
    const next = waiting.shift();
    if (next) next();
    else running -= 1;
  }
}

const inFlight = new Map<string, Promise<unknown>>();

/** The same message handled twice at the same moment does the work once. */
export async function once<T>(key: string, work: () => Promise<T>): Promise<T> {
  const current = inFlight.get(key);
  if (current) return current as Promise<T>;
  const next = work().finally(() => inFlight.delete(key));
  inFlight.set(key, next);
  return next;
}

export class TooLarge extends Error {
  constructor() {
    super('The file is larger than the allowed size.');
  }
}

export interface Spooled {
  path: string;
  size: number;
  /** A file backed body with a known length, for uploading without reading it into memory. */
  blob(mimetype: string): Promise<Blob>;
  read(start?: number, end?: number): ReturnType<typeof createReadStream>;
  remove(): Promise<void>;
}

export async function spool(source: AsyncIterable<Buffer>, maxBytes: number): Promise<Spooled> {
  const folder = await mkdtemp(join(tmpdir(), 'allov-media-'));
  const path = join(folder, 'file');
  const remove = () => rm(folder, { recursive: true, force: true });
  try {
    const handle = await open(path, 'w');
    let size = 0;
    try {
      for await (const chunk of source) {
        size += chunk.length;
        if (size > maxBytes) throw new TooLarge();
        await handle.write(chunk);
      }
    } finally {
      await handle.close();
    }
    return {
      path,
      size: (await stat(path)).size,
      blob: (mimetype) => openAsBlob(path, { type: mimetype }),
      read: (start, end) =>
        createReadStream(path, start === undefined ? {} : { start, ...(end ? { end } : {}) }),
      remove,
    };
  } catch (err) {
    await remove();
    throw err;
  }
}
