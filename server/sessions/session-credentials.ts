import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Db, Executor } from '../db/connection.js';
import { sessionCredentials } from '../db/schema.js';
import { aadCredential, type CryptoBox } from '../lib/crypto-box.js';
import { describeError, type Logger } from '../lib/log.js';
import type { CredentialStore } from '../provider/provider-index.js';

export interface SessionRef {
  id: string;
  workspaceId: string;
}

export interface ManagedCredentialStore extends CredentialStore {
  /** After this, queued and later writes are dropped. Used right before credentials are deleted. */
  retire(): void;
}

const READ_CHUNK = 500;
const WRITE_CHUNK = 200;
const RETRY_DELAYS_MS = [500, 2000];

/**
 * Stored credentials of one session. One row per key, AES-256-GCM, bound to the session id and
 * the key name. Reads are batched. All writes go through one ordered queue, so a slow write is
 * never overtaken by a newer one, and a failed write does not block the ones behind it.
 */
export function createCredentialStore(
  db: Db,
  box: CryptoBox,
  ref: SessionRef,
  log: Logger,
): ManagedCredentialStore {
  let chain: Promise<unknown> = Promise.resolve();
  let retired = false;

  async function withRetry(task: () => Promise<void>): Promise<void> {
    for (let attempt = 0; ; attempt += 1) {
      try {
        await task();
        return;
      } catch (err) {
        const delay = RETRY_DELAYS_MS[attempt];
        if (delay === undefined) throw err;
        log.warn(
          { sessionId: ref.id, err: describeError(err) },
          'Saving credentials failed, retrying',
        );
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
    }
  }

  return {
    async readMany(names) {
      const found = new Map<string, string>();
      for (let i = 0; i < names.length; i += READ_CHUNK) {
        const chunk = names.slice(i, i + READ_CHUNK);
        const rows = await db
          .select({ key: sessionCredentials.key, value: sessionCredentials.value })
          .from(sessionCredentials)
          .where(
            and(eq(sessionCredentials.sessionId, ref.id), inArray(sessionCredentials.key, chunk)),
          );
        for (const row of rows) {
          try {
            found.set(row.key, box.open(row.value, aadCredential(ref.id, row.key)));
          } catch {
            throw new Error(
              'Stored credentials could not be decrypted. ENCRYPTION_KEY may have changed since they were saved.',
            );
          }
        }
      }
      return found;
    },

    writeMany(entries) {
      if (retired || entries.length === 0) return Promise.resolve();
      // Last value for a name wins, and encryption happens now so the queue holds no plain text.
      const latest = new Map<string, string | null>();
      for (const [name, value] of entries) latest.set(name, value);
      const upserts: Array<{ key: string; value: string }> = [];
      const deletes: string[] = [];
      for (const [name, value] of latest) {
        if (value === null) deletes.push(name);
        else upserts.push({ key: name, value: box.seal(value, aadCredential(ref.id, name)) });
      }
      const run = chain.then(() =>
        withRetry(async () => {
          if (retired) return;
          await db.transaction(async (tx) => {
            if (deletes.length > 0) {
              await tx
                .delete(sessionCredentials)
                .where(
                  and(
                    eq(sessionCredentials.sessionId, ref.id),
                    inArray(sessionCredentials.key, deletes),
                  ),
                );
            }
            for (let i = 0; i < upserts.length; i += WRITE_CHUNK) {
              await tx
                .insert(sessionCredentials)
                .values(
                  upserts.slice(i, i + WRITE_CHUNK).map((row) => ({
                    sessionId: ref.id,
                    workspaceId: ref.workspaceId,
                    key: row.key,
                    value: row.value,
                  })),
                )
                .onConflictDoUpdate({
                  target: [sessionCredentials.sessionId, sessionCredentials.key],
                  set: { value: sql`excluded.value`, updatedAt: sql`now()` },
                });
            }
          });
        }),
      );
      chain = run.catch(() => undefined);
      return run;
    },

    flush: async () => {
      await chain;
    },

    retire() {
      retired = true;
    },
  };
}

/**
 * The only function that deletes credentials. It is called in exactly four situations: the
 * person logs the session out, the session is deleted, WhatsApp reports the device logged out,
 * and the person starts linking a session that is not linked.
 */
export async function deleteSessionCredentials(db: Executor, sessionId: string): Promise<number> {
  const removed = await db
    .delete(sessionCredentials)
    .where(eq(sessionCredentials.sessionId, sessionId))
    .returning({ key: sessionCredentials.key });
  return removed.length;
}
