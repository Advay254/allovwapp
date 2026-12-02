import type { Settings } from '@allov/shared';

/**
 * How long to show "typing" or "recording" before a send. The per character time is the one the
 * older gateway used (28 to 62 milliseconds a character, safety/constants.js TYPING). The speed
 * setting divides it, and the result is kept between the minimum and maximum of the settings.
 */

const MS_PER_CHAR_MIN = 28;
const MS_PER_CHAR_MAX = 62;

type Rules = Settings['messaging']['humanLike'];

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

export function typingMs(text: string, rules: Rules, random: () => number = Math.random): number {
  const perChar = MS_PER_CHAR_MIN + random() * (MS_PER_CHAR_MAX - MS_PER_CHAR_MIN);
  const raw = (Array.from(text).length * perChar) / rules.speed;
  return Math.round(clamp(raw, rules.minMs, Math.max(rules.minMs, rules.maxMs)));
}

/**
 * Length of an Ogg audio file in milliseconds, read from the last page's position. Returns null
 * when the file is not Ogg Opus or Vorbis, or cannot be read.
 */
export function oggDurationMs(data: Buffer): number | null {
  if (data.length < 64 || data.toString('latin1', 0, 4) !== 'OggS') return null;
  const end = data.lastIndexOf('OggS');
  if (end < 0 || end + 14 > data.length) return null;
  const granule = data.readBigUInt64LE(end + 6);
  if (granule <= 0n || granule === 0xffffffffffffffffn) return null;
  // Opus counts samples at 48000 a second. The header names the codec.
  const opus = data.includes('OpusHead', 0, 'latin1');
  if (opus) {
    const preSkip = data.readUInt16LE(data.indexOf('OpusHead', 0, 'latin1') + 10);
    return Math.round(((Number(granule) - preSkip) / 48_000) * 1000);
  }
  const vorbis = data.indexOf('\u0001vorbis', 0, 'latin1');
  if (vorbis >= 0 && vorbis + 16 <= data.length) {
    const rate = data.readUInt32LE(vorbis + 12);
    return rate > 0 ? Math.round((Number(granule) / rate) * 1000) : null;
  }
  return null;
}

/** Recording time for a voice note. Without a readable length it is estimated from the size. */
export function recordingMs(data: Buffer, rules: Rules): number {
  const known = oggDurationMs(data);
  // About 16 kilobits a second is typical for a voice note.
  const raw = known ?? Math.round(((data.length * 8) / 16_000) * 1000);
  return Math.round(clamp(raw, rules.minMs, Math.max(rules.minMs, rules.maxMs)));
}
