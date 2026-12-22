import { describe, expect, it } from 'vitest';
import { createLogger, scrubText } from '../lib/log.js';

function capture(write: (log: ReturnType<typeof createLogger>) => void): string {
  const lines: string[] = [];
  const log = createLogger('debug', { write: (line: string) => void lines.push(line) });
  write(log);
  return lines.join('\n');
}

const SECRETS = [
  'S3cr3t-Passw0rd!',
  'allov_AbCdEfGhIjKlMnOpQrStUvWx',
  'whsec_1234567890abcdef',
  'csrf-secret-value-123',
  'cookie-session-value-xyz',
  'enc-key-0123456789abcdef0123456789',
  'guest-code-ABCDEFGHIJKLMNOPQRSTU',
  'confirm-token-ABCDEFG123',
  'sk-ai-key-1234567890',
  'hunter2-db-password',
];

describe('nothing secret reaches the log', () => {
  it('hides secrets in fields at any depth', () => {
    const out = capture((log) =>
      log.info(
        {
          password: SECRETS[0],
          apiKey: SECRETS[1],
          webhookSecret: SECRETS[2],
          csrfSecret: SECRETS[3],
          headers: { cookie: SECRETS[4], 'x-allov-confirm': SECRETS[7] },
          deep: { a: { b: { c: { encryptionKey: SECRETS[5], list: [{ code: SECRETS[6] }] } } } },
          ai: { openaiKey: SECRETS[8] },
          db: { password: SECRETS[9] },
          user: 'owner',
          count: 3,
        },
        'event',
      ),
    );
    for (const secret of SECRETS) expect(out).not.toContain(secret);
    expect(out).toContain('owner');
    expect(out).toContain('"count":3');
  });
  it('hides secrets inside messages, errors and URLs', () => {
    const out = capture((log) => {
      log.warn(
        `call failed with Bearer ${SECRETS[1]} to postgres://app:${SECRETS[9]}@db.internal/allov`,
      );
      log.error(
        { err: new Error(`bad key ${SECRETS[1]} at /x?token=${SECRETS[7]}&page=2`) },
        'failed',
      );
      log.info({ url: `/api/v1/things?api_key=${SECRETS[8]}&limit=5` }, 'request');
    });
    for (const secret of SECRETS) expect(out).not.toContain(secret);
    expect(out).toContain('limit=5');
    expect(out).toContain('page=2');
  });
  it('scrubs the shapes it knows', () => {
    expect(scrubText('Authorization: Bearer abc.def.ghi123')).toBe(
      'Authorization: Bearer [redacted]',
    );
    expect(scrubText('eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTYifQ.abcdEFGH')).toBe('[redacted]');
  });
});
