import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { loadLanding } from '../http/landing.js';

describe('landing page', () => {
  process.chdir(new URL('../..', import.meta.url).pathname);
  const page = loadLanding('https://allov.example');

  it('fills in the public address', () => {
    expect(page?.html).toContain('rel="canonical" href="https://allov.example/"');
  });

  it('has a policy that allows its own inline style and script', () => {
    for (const tag of ['style', 'script']) {
      const body = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(page!.html)![1]!;
      expect(page!.csp).toContain(createHash('sha256').update(body).digest('base64'));
    }
  });
});
