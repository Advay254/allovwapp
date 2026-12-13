import { describe, expect, it } from 'vitest';
import { parseRange } from '../media/media-serve.js';
import { spool, TooLarge, transfer } from '../media/media-spool.js';

async function* chunks(...sizes: number[]) {
  for (const size of sizes) yield Buffer.alloc(size, 1);
}

describe('media serving', () => {
  it('reads single byte ranges', () => {
    expect(parseRange(undefined, 100)).toBeNull();
    expect(parseRange('bytes=0-', 100)).toEqual({ start: 0, end: 99 });
    expect(parseRange('bytes=10-19', 100)).toEqual({ start: 10, end: 19 });
    expect(parseRange('bytes=-10', 100)).toEqual({ start: 90, end: 99 });
    expect(parseRange('bytes=90-500', 100)).toEqual({ start: 90, end: 99 });
    expect(parseRange('bytes=100-', 100)).toBe(false);
  });

  it('stops a download at the limit', async () => {
    const file = await spool(chunks(10, 10), 20);
    expect(file.size).toBe(20);
    await file.remove();
    await expect(spool(chunks(10, 11), 20)).rejects.toBeInstanceOf(TooLarge);
  });

  it('runs at most three transfers at once', async () => {
    let running = 0;
    let most = 0;
    await Promise.all(
      Array.from({ length: 10 }, () =>
        transfer(async () => {
          most = Math.max(most, (running += 1));
          await new Promise((resolve) => setTimeout(resolve, 5));
          running -= 1;
        }),
      ),
    );
    expect(most).toBe(3);
  });
});
