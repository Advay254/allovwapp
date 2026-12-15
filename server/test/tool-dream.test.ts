import { describe, expect, it } from 'vitest';
import { dreamPayload } from '../tools/tool-dream.js';

describe('dream options', () => {
  it('reads Zoro style flags out of the prompt', () => {
    expect(dreamPayload('a red bus -anime 16:9 -fast')).toMatchObject({
      prompt: 'a red bus',
      width: 1024,
      height: 576,
      fastMode: true,
    });
  });
});
