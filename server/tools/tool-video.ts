import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AppError } from '../lib/app-error.js';
import { conversion, runFfmpeg, type ConversionLimits } from './tool-ffmpeg.js';

/** Smooth motion and slow motion for short videos. Heavy work, so it is off until switched on. */

export const MAX_EFFECT_SECONDS = 15;

const INTERPOLATE = 'minterpolate=fps=60:mi_mode=mci:mc_mode=obmc:me_mode=bilat:me=epzs:vsbmc=0';

export async function videoEffect(
  data: Buffer,
  effect: 'smooth' | 'slow',
  limits: ConversionLimits,
): Promise<Buffer> {
  return conversion(limits.maxConversions, async () => {
    const dir = await mkdtemp(join(tmpdir(), 'allov-video-'));
    try {
      const input = join(dir, 'in');
      const output = join(dir, 'out.mp4');
      await writeFile(input, data);
      // 480 pixels keeps the work small enough for a small host.
      const scale = "scale='min(480,iw)':-2";
      const filter =
        effect === 'slow'
          ? `${scale},${INTERPOLATE},setpts=2.5*PTS,fps=30`
          : `${scale},${INTERPOLATE}`;
      await runFfmpeg(
        [
          '-y',
          '-t',
          String(MAX_EFFECT_SECONDS),
          '-i',
          input,
          '-vf',
          filter,
          // Slowed video would be out of step with its sound, so slow motion has none.
          ...(effect === 'slow' ? ['-an'] : ['-c:a', 'aac']),
          '-c:v',
          'libx264',
          '-preset',
          'veryfast',
          '-pix_fmt',
          'yuv420p',
          '-movflags',
          '+faststart',
          output,
        ],
        limits.conversionSeconds,
      );
      return await readFile(output);
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw new AppError('sticker_failed', { message: 'The video could not be converted.' });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
}
