import { spawn } from 'node:child_process';
import { delimiter, dirname, isAbsolute } from 'node:path';
import { AppError } from '../lib/app-error.js';

/**
 * Finds ffmpeg and runs conversions with a limit on how many run at once and how long each may
 * take. FFMPEG_PATH wins and the bundled binary is then never loaded. Without it the optional
 * package @ffmpeg-installer/ffmpeg is used, then "ffmpeg" on the PATH.
 */

export interface ConversionLimits {
  maxConversions: number;
  conversionSeconds: number;
}

export const DEFAULT_CONVERSION_LIMITS: ConversionLimits = {
  maxConversions: 2,
  conversionSeconds: 60,
};

const MAX_WAITING = 8;
let running = 0;
const waiting: Array<() => void> = [];

export async function conversion<T>(limit: number, work: () => Promise<T>): Promise<T> {
  while (running >= limit) {
    if (waiting.length >= MAX_WAITING) throw new AppError('transfers_busy');
    await new Promise<void>((resolve) => waiting.push(resolve));
  }
  running += 1;
  try {
    return await work();
  } finally {
    running -= 1;
    waiting.shift()?.();
  }
}

let bundled: Promise<string | null> | null = null;

export async function ffmpegPath(): Promise<string> {
  const own = process.env['FFMPEG_PATH']?.trim();
  if (own) return own;
  bundled ??= import('@ffmpeg-installer/ffmpeg')
    .then((module) => module.default.path)
    .catch(() => null);
  return (await bundled) ?? 'ffmpeg';
}

export async function runFfmpeg(args: string[], seconds: number): Promise<void> {
  const binary = await ffmpegPath();
  return new Promise((resolve, reject) => {
    const child = spawn(binary, args, { stdio: ['ignore', 'ignore', 'ignore'] });
    const fail = (message: string) => {
      clearTimeout(timer);
      reject(new AppError('sticker_failed', { message }));
    };
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      fail('The video took too long to convert. Use a shorter clip.');
    }, seconds * 1000);
    child.on('error', () =>
      fail('ffmpeg is missing, so videos cannot be converted. Pictures work without it.'),
    );
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new AppError('sticker_failed', { message: 'The video could not be converted.' }));
    });
  });
}

/**
 * The WhatsApp library runs "ffmpeg" from the PATH to make video preview pictures. This puts the
 * bundled one there, so previews work on a host with no ffmpeg of its own.
 */
export async function exposeFfmpeg(): Promise<void> {
  const binary = await ffmpegPath();
  if (!isAbsolute(binary)) return;
  const folder = dirname(binary);
  const path = process.env['PATH'] ?? '';
  if (!path.split(delimiter).includes(folder)) {
    process.env['PATH'] = path ? `${path}${delimiter}${folder}` : folder;
  }
}
