import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface Landing {
  html: string;
  csp: string;
}

function findLandingDir(): string | null {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    resolve(process.cwd(), 'landing'),
    resolve(here, '../../../landing'),
    resolve(here, '../../landing'),
  ];
  return candidates.find((dir) => existsSync(join(dir, 'index.html'))) ?? null;
}

/**
 * Reads the landing page once at start. It has its own inline style and script, so it is sent
 * with its own hash-based policy (from landing/_headers) instead of the app's policy.
 * Returns null when the folder is missing, and the caller shows the plain public page.
 */
export function loadLanding(baseUrl: string): Landing | null {
  const dir = findLandingDir();
  if (!dir) return null;
  const csp = /Content-Security-Policy:\s*(.+)/.exec(
    readFileSync(join(dir, '_headers'), 'utf8'),
  )?.[1];
  if (!csp) return null;
  const canonical = `<link rel="canonical" href="${baseUrl}/">`;
  const html = readFileSync(join(dir, 'index.html'), 'utf8')
    // The folder's relative docs links point at the app's own API reference here.
    .replace(/href="docs\/[^"]*"/g, 'href="/docs"')
    .replace('<link rel="icon"', () => `${canonical}\n<link rel="icon"`);
  return { html, csp: csp.trim() };
}
