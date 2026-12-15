import { asc, eq } from 'drizzle-orm';
import { Value } from '@sinclair/typebox/value';
import {
  SETTINGS_DEFAULTS,
  SettingsSchema,
  settingsProblem,
  type Settings,
  type SettingsPatch,
  type SettingsView,
} from '@allov/shared';
import type { Executor } from '../db/connection.js';
import { workspaceSettings, workspaces } from '../db/schema.js';
import { AppError } from '../lib/app-error.js';
import type { AppContext } from '../lib/context.js';
import { createCryptoBox, type CryptoBox } from '../lib/crypto-box.js';
import { DOWNLOAD_KEY } from '../tools/tool-download-server.js';

const TTL_MS = 30_000;
const SECRET_KEY = 'storageSecretAccessKey';
const AI_KEY = 'aiApiKey';
const FLOW_PREFIX = 'flow:';

const aadFor = (workspaceId: string, key: string): string => `allov|setting|${workspaceId}|${key}`;
const aad = (workspaceId: string): string => aadFor(workspaceId, SECRET_KEY);

type Section = Record<string, unknown>;

function merge(base: Settings, stored: unknown): Settings {
  const given = (stored && typeof stored === 'object' ? stored : {}) as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [name, defaults] of Object.entries(base) as Array<[string, Section]>) {
    const part = given[name];
    const next: Section = {
      ...defaults,
      ...(part && typeof part === 'object' ? (part as Section) : {}),
    };
    for (const [key, value] of Object.entries(defaults)) {
      const stack = next[key];
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        next[key] = {
          ...(value as Section),
          ...(stack && typeof stack === 'object' ? (stack as Section) : {}),
        };
      }
    }
    out[name] = next;
  }
  const candidate = out as unknown as Settings;
  // A stored value that no longer fits the schema falls back to the defaults, never to a crash.
  return Value.Check(SettingsSchema, candidate) ? candidate : base;
}

interface Entry {
  values: Settings;
  secrets: Record<string, string>;
  at: number;
}

/**
 * Operator settings kept in the database, cached in memory for 30 seconds and cleared on every
 * change made through this process. A second process picks a change up within the cache time.
 */
export const THENA_KEY = 'thenaApiKey';

export class SettingsStore {
  private readonly cache = new Map<string, Entry>();
  private primary: { id: string; at: number } | null = null;
  private instanceValues: Settings = SETTINGS_DEFAULTS;
  private readonly box: CryptoBox;

  constructor(private readonly ctx: AppContext) {
    this.box = createCryptoBox(ctx.config.encryptionKey);
  }

  private get db(): Executor {
    return this.ctx.database.db;
  }

  private async load(workspaceId: string): Promise<Entry> {
    const hit = this.cache.get(workspaceId);
    if (hit && Date.now() - hit.at < TTL_MS) return hit;
    const rows = await this.db
      .select({ data: workspaceSettings.data, secrets: workspaceSettings.secrets })
      .from(workspaceSettings)
      .where(eq(workspaceSettings.workspaceId, workspaceId))
      .limit(1);
    const entry: Entry = {
      values: merge(SETTINGS_DEFAULTS, rows[0]?.data),
      secrets: rows[0]?.secrets ?? {},
      at: Date.now(),
    };
    this.cache.set(workspaceId, entry);
    return entry;
  }

  async forWorkspace(workspaceId: string): Promise<Settings> {
    return (await this.load(workspaceId)).values;
  }

  /** Settings of the first workspace. The instance wide layers (rate limits, pruning) use it. */
  async primaryWorkspaceId(): Promise<string | null> {
    if (this.primary && Date.now() - this.primary.at < TTL_MS) return this.primary.id;
    const rows = await this.db
      .select({ id: workspaces.id })
      .from(workspaces)
      .orderBy(asc(workspaces.createdAt))
      .limit(1);
    const id = rows[0]?.id ?? null;
    if (id) this.primary = { id, at: Date.now() };
    return id;
  }

  /** Synchronous read for hot paths. Always valid: the defaults apply until the first refresh. */
  instance(): Settings {
    return this.instanceValues;
  }

  async refreshInstance(): Promise<Settings> {
    const id = await this.primaryWorkspaceId();
    if (id) this.instanceValues = (await this.load(id)).values;
    return this.instanceValues;
  }

  async storageSecret(workspaceId: string): Promise<string | null> {
    const sealed = (await this.load(workspaceId)).secrets[SECRET_KEY];
    if (!sealed) return null;
    try {
      return this.box.open(sealed, aad(workspaceId));
    } catch {
      return null;
    }
  }

  /** One stored secret, opened. Null when it is not set or cannot be opened. */
  async secret(workspaceId: string, key: string): Promise<string | null> {
    const sealed = (await this.load(workspaceId)).secrets[key];
    if (!sealed) return null;
    try {
      return this.box.open(sealed, aadFor(workspaceId, key));
    } catch {
      return null;
    }
  }

  async aiKey(workspaceId: string): Promise<string | null> {
    return this.secret(workspaceId, AI_KEY);
  }

  /** Every flow secret, opened. They are only ever used inside the worker. */
  async flowSecrets(workspaceId: string): Promise<Record<string, string>> {
    const entry = await this.load(workspaceId);
    const out: Record<string, string> = {};
    for (const [key, sealed] of Object.entries(entry.secrets)) {
      if (!key.startsWith(FLOW_PREFIX)) continue;
      try {
        out[key.slice(FLOW_PREFIX.length)] = this.box.open(sealed, aadFor(workspaceId, key));
      } catch {
        /* A value that cannot be opened is treated as not set. */
      }
    }
    return out;
  }

  async view(workspaceId: string): Promise<SettingsView> {
    const entry = await this.load(workspaceId);
    const s = entry.values.storage;
    return {
      values: entry.values,
      defaults: SETTINGS_DEFAULTS,
      storageSecretSet: Boolean(entry.secrets[SECRET_KEY]),
      storageReady: Boolean(s.endpoint && s.bucket && s.accessKeyId && entry.secrets[SECRET_KEY]),
      aiKeySet: Boolean(entry.secrets[AI_KEY]),
      downloadKeySet: Boolean(entry.secrets[DOWNLOAD_KEY]),
      thenaKeySet: Boolean(entry.secrets[THENA_KEY]),
      flowSecretNames: Object.keys(entry.secrets)
        .filter((key) => key.startsWith(FLOW_PREFIX))
        .map((key) => key.slice(FLOW_PREFIX.length))
        .sort(),
    };
  }

  async update(workspaceId: string, patch: SettingsPatch): Promise<SettingsView> {
    const current = await this.load(workspaceId);
    const next = merge(current.values, {
      security: patch.security,
      messaging: patch.messaging,
      storage: patch.storage,
      retention: patch.retention,
      flows: patch.flows,
      ai: patch.ai,
      mcp: patch.mcp,
      tools: patch.tools,
    });
    if (!Value.Check(SettingsSchema, next)) {
      throw new AppError('validation_failed', {
        message: 'One of the settings is outside its allowed range.',
      });
    }
    const problem = settingsProblem(next);
    if (problem) throw new AppError('validation_failed', { message: problem });
    const secrets = { ...current.secrets };
    if (patch.storageSecretAccessKey !== undefined) {
      if (patch.storageSecretAccessKey === '') delete secrets[SECRET_KEY];
      else secrets[SECRET_KEY] = this.box.seal(patch.storageSecretAccessKey, aad(workspaceId));
    }
    if (patch.aiApiKey !== undefined) {
      if (patch.aiApiKey === '') delete secrets[AI_KEY];
      else secrets[AI_KEY] = this.box.seal(patch.aiApiKey, aadFor(workspaceId, AI_KEY));
    }
    if (patch.thenaApiKey !== undefined) {
      if (patch.thenaApiKey === '') delete secrets[THENA_KEY];
      else secrets[THENA_KEY] = this.box.seal(patch.thenaApiKey, aadFor(workspaceId, THENA_KEY));
    }
    if (patch.cobaltApiKey !== undefined) {
      if (patch.cobaltApiKey === '') delete secrets[DOWNLOAD_KEY];
      else {
        secrets[DOWNLOAD_KEY] = this.box.seal(
          patch.cobaltApiKey,
          aadFor(workspaceId, DOWNLOAD_KEY),
        );
      }
    }
    for (const [name, value] of Object.entries(patch.flowSecrets ?? {})) {
      const key = `${FLOW_PREFIX}${name}`;
      if (value === '') delete secrets[key];
      else secrets[key] = this.box.seal(value, aadFor(workspaceId, key));
    }
    await this.db
      .insert(workspaceSettings)
      .values({ workspaceId, data: next, secrets })
      .onConflictDoUpdate({
        target: workspaceSettings.workspaceId,
        set: { data: next, secrets, updatedAt: new Date() },
      });
    this.cache.delete(workspaceId);
    if (workspaceId === (await this.primaryWorkspaceId())) this.instanceValues = next;
    return this.view(workspaceId);
  }
}

const stores = new WeakMap<AppContext, SettingsStore>();

/** One store per application context, created on first use. */
export function getSettings(ctx: AppContext): SettingsStore {
  let store = stores.get(ctx);
  if (!store) {
    store = new SettingsStore(ctx);
    stores.set(ctx, store);
  }
  return store;
}
