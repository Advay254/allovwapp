import { removeSessionChatMedia } from '../messages/message-media-store.js';
import { setWarmup } from '../messages/send-pacing.js';
import { getSettings } from '../settings/settings-store.js';
import { randomBytes } from 'node:crypto';
import { hostname } from 'node:os';
import { eq } from 'drizzle-orm';
import { LINK_LIMITS, type LinkMethod, type SessionStatus } from '@allov/shared';
import { recordAudit } from '../audit/audit-service.js';
import { sessions } from '../db/schema.js';
import type { AppContext } from '../lib/context.js';
import type { CryptoBox } from '../lib/crypto-box.js';
import { describeError } from '../lib/log.js';
import { onWake } from '../lib/wake.js';
import type {
  ProviderConnection,
  ProviderEvent,
  ResendSource,
  WhatsAppProvider,
} from '../provider/provider-index.js';
import {
  createCredentialStore,
  deleteSessionCredentials,
  type ManagedCredentialStore,
} from './session-credentials.js';
import {
  LEASE_SAFETY_MS,
  LEASE_SECONDS,
  acquireLease,
  releaseAllLeases,
  releaseLease,
  renewLeases,
} from './session-leases.js';
import {
  deleteChallenge,
  endChallenge,
  isActive,
  markChallengeReady,
  readChallenge,
  readPayload,
  type ChallengeRow,
} from './session-link.js';
import { listAllSessionRows, transitionStatus, type SessionRow } from './session-service.js';
import { idleMs } from '../lib/idle.js';

const TICK_MS = 2000;
const IDLE_STEADY_MS = 5000;
const IDLE_EMPTY_MS = 15_000;
const BACKOFF_BASE_MS = 5000;
const BACKOFF_MAX_MS = 300_000;
const BACKOFF_JITTER = 0.3;
const BOOT_GAP_MS: [number, number] = [20_000, 60_000];
const HEALTHY_RESET_MS = 10 * 60 * 1000;
const LOGOUT_TIMEOUT_MS = 8000;

export interface SessionRef {
  id: string;
  workspaceId: string;
  name: string;
  /** Digits of the linked number, once known. */
  phone: string | null;
}

/** Messaging hooks, so this folder never reads another feature's tables. */
export interface SupervisorHooks {
  /** Every provider event that is not about the connection itself. */
  onEvent(
    session: SessionRef,
    event: ProviderEvent,
    conn: ProviderConnection | null,
  ): Promise<void>;
  /** The socket of a session became ready (true) or went away (false). */
  onConnection(session: SessionRef, connected: boolean): void;
  /** Where the provider finds stored messages when WhatsApp asks for a resend. */
  resendFor(session: SessionRef): ResendSource;
}

interface Attempt {
  startedAt: number;
  method: LinkMethod;
  codeRequested: boolean;
}

interface Runtime {
  ref: SessionRef;
  conn: ProviderConnection | null;
  creds: ManagedCredentialStore | null;
  held: boolean;
  leaseValidUntil: number;
  connecting: boolean;
  nextAttemptAt: number;
  socketCreatedAt: number;
  connectedSince: number;
  attempt: Attempt | null;
  bootScheduled: boolean;
  generation: number;
  events: Promise<void>;
}

/** Exponential backoff with jitter: 5 seconds doubling up to 5 minutes, plus or minus 30 percent. */
export function backoffMs(streak: number, random: () => number = Math.random): number {
  const raw = Math.min(BACKOFF_BASE_MS * 2 ** Math.max(0, streak - 1), BACKOFF_MAX_MS);
  const jitter = 1 + (random() * 2 - 1) * BACKOFF_JITTER;
  return Math.max(BACKOFF_BASE_MS, Math.round(raw * jitter));
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('timed out')), ms);
  });
  return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
}

export function formatPairingCode(raw: string): string {
  const clean = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return clean.match(/.{1,4}/g)?.join('-') ?? clean;
}

/**
 * The worker side of sessions. The API only writes intent into the database. This class owns
 * every socket: it holds a lease for each session it runs, connects and reconnects, links new
 * phones, and records every status change.
 */
function pairingFailureText(detail: string): string {
  const text = detail.toLowerCase();
  if (text.includes('rate') || text.includes('429')) {
    return 'WhatsApp is limiting code requests. Wait a few minutes and try again.';
  }
  if (text.includes('closed') || text.includes('timed out')) {
    return 'The connection to WhatsApp dropped before a code was given. Try again.';
  }
  return 'WhatsApp did not give a pairing code. Check the number and country code, then try again.';
}

export class SessionSupervisor {
  readonly instanceId = `${hostname()}:${process.pid}:${randomBytes(4).toString('hex')}`;
  private readonly runtimes = new Map<string, Runtime>();
  private timer: NodeJS.Timeout | null = null;
  private nextDelay = TICK_MS;
  private unsubscribe: (() => void) | null = null;
  private ticking = false;
  private again = false;
  private stopping = false;
  private lastBootSlot = 0;

  constructor(
    private readonly ctx: AppContext,
    private readonly provider: WhatsAppProvider,
    private readonly box: CryptoBox,
    private readonly hooks: SupervisorHooks,
  ) {}

  private get db() {
    return this.ctx.database.db;
  }

  start(): void {
    if (this.timer) return;
    this.unsubscribe = onWake('sessions', () => setImmediate(() => void this.tick()));
    void this.tick();
  }

  /** Fast while something is changing, slow when every session is steady or there are none. */
  private schedule(): void {
    if (this.stopping) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.tick(), this.nextDelay);
    this.timer.unref();
  }

  /** The live connection of a session, or null when it is not connected right now. */
  getConnection(sessionId: string): ProviderConnection | null {
    const runtime = this.runtimes.get(sessionId);
    return runtime && runtime.conn && runtime.connectedSince > 0 ? runtime.conn : null;
  }

  /** Sessions with a live connection right now. */
  connectedRefs(): SessionRef[] {
    return [...this.runtimes.values()]
      .filter((runtime) => runtime.conn && runtime.connectedSince > 0)
      .map((runtime) => runtime.ref);
  }

  async stop(): Promise<void> {
    this.stopping = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.unsubscribe?.();
    const all = [...this.runtimes.values()];
    for (const runtime of all) runtime.conn?.close();
    // Queued credential writes are saved before any lease is released.
    await Promise.all(all.map((runtime) => runtime.creds?.flush().catch(() => undefined)));
    for (const runtime of all) {
      if (runtime.connectedSince > 0) {
        await transitionStatus(
          this.db,
          runtime.ref,
          'disconnected',
          { reason: 'The service stopped.', instanceId: this.instanceId },
          this.ctx.logger,
        ).catch(() => undefined);
      }
    }
    try {
      if (this.ctx.database.isReady()) await releaseAllLeases(this.db, this.instanceId);
    } catch (err) {
      this.ctx.logger.warn({ err: describeError(err) }, 'Could not release session leases');
    }
  }

  // Supervisor loop ---------------------------------------------------------------------------

  private async tick(): Promise<void> {
    if (this.stopping) return;
    if (this.ticking) {
      this.again = true;
      return;
    }
    this.ticking = true;
    try {
      do {
        this.again = false;
        await this.cycle();
      } while (this.again && !this.stopping);
    } finally {
      this.ticking = false;
      this.schedule();
    }
  }

  private async cycle(): Promise<void> {
    if (!this.ctx.database.isReady()) {
      this.enforceDeadlines();
      return;
    }
    try {
      const rows = await listAllSessionRows(this.db);
      this.nextDelay = rows.some((row) => this.isChanging(row))
        ? TICK_MS
        : rows.length === 0
          ? IDLE_EMPTY_MS
          : idleMs(this.ctx.config.role, IDLE_STEADY_MS, 15_000);
      const known = new Set(rows.map((row) => row.id));
      for (const [id, runtime] of [...this.runtimes]) {
        if (!known.has(id)) this.forget(runtime);
      }
      await this.renew();
      for (const row of rows) {
        try {
          await this.handle(row);
        } catch (err) {
          this.ctx.logger.warn(
            { sessionId: row.id, err: describeError(err) },
            'Session cycle failed',
          );
        }
      }
    } catch (err) {
      this.ctx.logger.warn(
        { err: describeError(err) },
        'Session supervisor could not finish a cycle',
      );
    }
    this.enforceDeadlines();
  }

  private isChanging(row: SessionRow): boolean {
    if (row.desiredState === 'logout_requested' || row.desiredState === 'delete_requested')
      return true;
    if (['connecting', 'qr_required', 'reconnecting'].includes(row.status)) return true;
    const wantsRunning = row.desiredState === 'running';
    return wantsRunning !== (row.status === 'connected');
  }

  /** Renews every lease we hold in one statement. A lease that is gone stops its socket. */
  private async renew(): Promise<void> {
    const held = [...this.runtimes.values()].filter((runtime) => runtime.held);
    if (held.length === 0) return;
    const startedAt = Date.now();
    const still = await renewLeases(
      this.db,
      this.instanceId,
      held.map((runtime) => runtime.ref.id),
    );
    for (const runtime of held) {
      if (still.has(runtime.ref.id)) {
        runtime.leaseValidUntil = startedAt + LEASE_SECONDS * 1000 - LEASE_SAFETY_MS;
      } else {
        this.loseLease(runtime, 'its lease was taken over by another instance');
      }
    }
  }

  private enforceDeadlines(): void {
    const now = Date.now();
    for (const runtime of this.runtimes.values()) {
      if (runtime.held && now > runtime.leaseValidUntil) {
        this.loseLease(runtime, 'its lease could not be renewed in time');
      }
    }
  }

  private loseLease(runtime: Runtime, why: string): void {
    this.ctx.logger.warn({ sessionId: runtime.ref.id }, `Stopping a socket: ${why}`);
    runtime.held = false;
    runtime.leaseValidUntil = 0;
    runtime.connectedSince = 0;
    runtime.generation += 1;
    runtime.conn?.close();
    runtime.conn = null;
  }

  private forget(runtime: Runtime): void {
    runtime.generation += 1;
    runtime.conn?.close();
    runtime.conn = null;
    runtime.creds?.retire();
    this.runtimes.delete(runtime.ref.id);
  }

  private runtimeFor(row: SessionRow): Runtime {
    let runtime = this.runtimes.get(row.id);
    if (!runtime) {
      runtime = {
        ref: { id: row.id, workspaceId: row.workspaceId, name: row.name, phone: row.phoneNumber },
        conn: null,
        creds: null,
        held: false,
        leaseValidUntil: 0,
        connecting: false,
        nextAttemptAt: 0,
        socketCreatedAt: 0,
        connectedSince: 0,
        attempt: null,
        bootScheduled: false,
        generation: 0,
        events: Promise.resolve(),
      };
      this.runtimes.set(row.id, runtime);
    }
    runtime.ref.name = row.name;
    return runtime;
  }

  private async ensureLease(runtime: Runtime): Promise<boolean> {
    if (runtime.held) return true;
    const startedAt = Date.now();
    const ok = await acquireLease(this.db, runtime.ref, this.instanceId);
    if (ok) {
      runtime.held = true;
      runtime.leaseValidUntil = startedAt + LEASE_SECONDS * 1000 - LEASE_SAFETY_MS;
    }
    return ok;
  }

  private async dropLease(runtime: Runtime): Promise<void> {
    runtime.held = false;
    runtime.leaseValidUntil = 0;
    await releaseLease(this.db, runtime.ref.id, this.instanceId).catch(() => undefined);
  }

  // One session ---------------------------------------------------------------------------------

  private async handle(row: SessionRow): Promise<void> {
    const existing = this.runtimes.get(row.id);
    const desired = row.desiredState;

    if (desired === 'delete_requested') return this.removeSession(row);
    if (desired === 'logout_requested') return this.logoutSession(row);

    const challenge = await readChallenge(this.db, row.id);
    const linking = !row.linkedAt && isActive(challenge);
    if (!row.linkedAt) {
      if (linking && challenge) return this.runLinkAttempt(row, challenge);
      if (existing?.attempt) return this.finishAttempt(row, challenge);
      if (desired === 'running') {
        // An attempt ended while no worker was looking (for example it was cancelled during a restart).
        await transitionStatus(
          this.db,
          this.runtimeFor(row).ref,
          row.phoneNumber ? 'logged_out' : 'created',
          {
            reason: 'Linking ended.',
            instanceId: this.instanceId,
            patch: { desiredState: 'stopped' },
          },
          this.ctx.logger,
        );
        return;
      }
    }

    if (desired === 'running' && row.linkedAt) {
      const runtime = this.runtimeFor(row);
      this.resetHealthyStreak(row, runtime);
      return this.keepConnected(row, runtime);
    }

    if (desired === 'stopped' && existing && (existing.conn || existing.connecting)) {
      await this.stopSocket(existing, 'disconnected', 'Disconnected on request.');
    }
  }

  private resetHealthyStreak(row: SessionRow, runtime: Runtime): void {
    if (
      row.reconnectStreak > 0 &&
      runtime.connectedSince > 0 &&
      Date.now() - runtime.connectedSince >= HEALTHY_RESET_MS
    ) {
      void this.db.update(sessions).set({ reconnectStreak: 0 }).where(eq(sessions.id, row.id));
    }
  }

  private async keepConnected(row: SessionRow, runtime: Runtime): Promise<void> {
    if (!(await this.ensureLease(runtime))) return;
    if (runtime.conn || runtime.connecting) return;
    // A manual connect writes desired_state running again, which lifts an earlier stop.
    if (!Number.isFinite(runtime.nextAttemptAt)) runtime.nextAttemptAt = 0;
    const now = Date.now();
    if (!runtime.bootScheduled) {
      // After a start, the first session connects at once and the others follow 20 to 60 seconds apart.
      runtime.bootScheduled = true;
      runtime.nextAttemptAt = Math.max(runtime.nextAttemptAt, this.nextBootSlot());
    }
    if (now < runtime.nextAttemptAt) return;
    await this.connect(row, runtime, row.reconnectStreak > 0 ? 'reconnecting' : 'connecting');
  }

  private nextBootSlot(): number {
    const now = Date.now();
    const [low, high] = BOOT_GAP_MS;
    const slot = this.lastBootSlot
      ? Math.max(now, this.lastBootSlot + low + Math.random() * (high - low))
      : now;
    this.lastBootSlot = slot;
    return Math.round(slot);
  }

  /** Opens a socket. The caller holds the lease. */
  private async connect(row: SessionRow, runtime: Runtime, status: SessionStatus): Promise<void> {
    runtime.connecting = true;
    const generation = (runtime.generation += 1);
    try {
      if (row.status !== status) {
        await transitionStatus(
          this.db,
          runtime.ref,
          status,
          { instanceId: this.instanceId },
          this.ctx.logger,
        );
      }
      if (runtime.creds) await runtime.creds.flush().catch(() => undefined);
      const creds = createCredentialStore(this.db, this.box, runtime.ref, this.ctx.logger);
      runtime.creds = creds;
      const conn = await this.provider.open({
        sessionId: row.id,
        pairingCode: runtime.attempt?.method === 'pairing_code',
        credentials: creds,
        onEvent: (event) => this.enqueueEvent(runtime, generation, event),
        onCredentialError: (message) => this.ctx.logger.error({ sessionId: row.id }, message),
        resend: this.hooks.resendFor(runtime.ref),
      });
      if (
        this.stopping ||
        !runtime.held ||
        runtime.generation !== generation ||
        !this.runtimes.has(row.id)
      ) {
        conn.close();
        return;
      }
      runtime.conn = conn;
      runtime.socketCreatedAt = Date.now();
    } catch (err) {
      runtime.conn = null;
      const reason = describeError(err).message;
      if (runtime.attempt) {
        await this.failAttempt(
          row,
          runtime,
          'failed',
          'The connection could not be started. Try again.',
        );
        return;
      }
      const streak = row.reconnectStreak + 1;
      runtime.nextAttemptAt = Date.now() + backoffMs(streak);
      await transitionStatus(
        this.db,
        runtime.ref,
        'reconnecting',
        {
          reason,
          instanceId: this.instanceId,
          patch: { reconnectStreak: streak, lastDisconnectedAt: new Date() },
        },
        this.ctx.logger,
      );
    } finally {
      runtime.connecting = false;
    }
  }

  private async stopSocket(runtime: Runtime, status: SessionStatus, reason: string): Promise<void> {
    const uptime = this.uptimeSeconds(runtime);
    runtime.generation += 1;
    runtime.conn?.close();
    runtime.conn = null;
    runtime.connectedSince = 0;
    await runtime.creds?.flush().catch(() => undefined);
    await transitionStatus(
      this.db,
      runtime.ref,
      status,
      {
        reason,
        socketUptimeSeconds: uptime,
        instanceId: this.instanceId,
        patch: { lastDisconnectedAt: new Date() },
      },
      this.ctx.logger,
    );
    await this.dropLease(runtime);
  }

  private uptimeSeconds(runtime: Runtime): number | null {
    return runtime.socketCreatedAt
      ? Math.round((Date.now() - runtime.socketCreatedAt) / 1000)
      : null;
  }

  // Linking -------------------------------------------------------------------------------------

  private async runLinkAttempt(row: SessionRow, challenge: ChallengeRow): Promise<void> {
    const runtime = this.runtimeFor(row);
    if (!(await this.ensureLease(runtime))) return;
    const startedAt = challenge.startedAt.getTime();

    if (!runtime.attempt || runtime.attempt.startedAt !== startedAt) {
      // A new attempt starts from nothing. The old socket and its queued writes are dropped, and
      // credentials are deleted again so nothing from the old socket can come back.
      runtime.generation += 1;
      runtime.conn?.close();
      runtime.conn = null;
      runtime.creds?.retire();
      runtime.creds = null;
      runtime.connectedSince = 0;
      await deleteSessionCredentials(this.db, row.id);
      runtime.attempt = {
        startedAt,
        method: challenge.method as LinkMethod,
        codeRequested: false,
      };
    }
    const attempt = runtime.attempt;
    if (!attempt) return;

    if (!runtime.conn && !runtime.connecting) {
      // Also reached after the restart WhatsApp asks for right after pairing. Credentials stay.
      await this.connect(row, runtime, 'connecting');
      return;
    }
    const conn = runtime.conn;
    if (!conn || attempt.method !== 'pairing_code' || attempt.codeRequested || conn.registered)
      return;
    // Asking for a code before the handshake settles looks fine but the phone is never notified.
    if (!conn.handshakeDone) return;
    if (Date.now() - runtime.socketCreatedAt < LINK_LIMITS.settleMilliseconds) return;
    const phone = readPayload(this.box, challenge).phone;
    if (!phone) {
      await this.failAttempt(row, runtime, 'failed', 'The phone number was missing.');
      return;
    }
    attempt.codeRequested = true;
    try {
      const code = formatPairingCode(await conn.requestPairingCode(phone));
      await markChallengeReady(this.db, this.box, challenge, { code }, true);
    } catch (err) {
      const detail = describeError(err).message;
      this.ctx.logger.warn({ sessionId: row.id, reason: detail }, 'Pairing code request failed');
      await this.failAttempt(row, runtime, 'failed', pairingFailureText(detail));
    }
  }

  /** Called when there is a runtime attempt but no active challenge any more. */
  private async finishAttempt(row: SessionRow, challenge: ChallengeRow | undefined): Promise<void> {
    const runtime = this.runtimes.get(row.id);
    if (!runtime?.attempt) return;
    if (challenge?.state === 'cancelled') {
      await this.failAttempt(row, runtime, 'cancelled', 'Cancelled.');
    } else if (challenge && (challenge.state === 'requested' || challenge.state === 'ready')) {
      await this.failAttempt(row, runtime, 'expired', 'The attempt took longer than 3 minutes.');
    } else {
      runtime.attempt = null;
    }
  }

  private async failAttempt(
    row: SessionRow,
    runtime: Runtime,
    state: 'failed' | 'expired' | 'cancelled',
    reason: string,
  ): Promise<void> {
    runtime.attempt = null;
    runtime.generation += 1;
    runtime.conn?.close();
    runtime.conn = null;
    runtime.connectedSince = 0;
    await runtime.creds?.flush().catch(() => undefined);
    await endChallenge(this.db, row.id, state, state === 'cancelled' ? null : reason);
    await transitionStatus(
      this.db,
      runtime.ref,
      row.phoneNumber ? 'logged_out' : 'created',
      {
        reason: state === 'cancelled' ? 'Linking was cancelled.' : reason,
        instanceId: this.instanceId,
        patch: { desiredState: 'stopped' },
      },
      this.ctx.logger,
    );
    await this.dropLease(runtime);
  }

  // Provider events -----------------------------------------------------------------------------

  private enqueueEvent(runtime: Runtime, generation: number, event: ProviderEvent): void {
    runtime.events = runtime.events
      .then(async () => {
        if (generation !== runtime.generation || this.stopping) return;
        await this.processEvent(runtime, event);
      })
      .catch((err: unknown) => {
        this.ctx.logger.warn(
          { sessionId: runtime.ref.id, err: describeError(err) },
          'Event failed',
        );
      });
  }

  private async processEvent(runtime: Runtime, event: ProviderEvent): Promise<void> {
    const ref = runtime.ref;
    switch (event.kind) {
      case 'connection.qr': {
        if (runtime.attempt?.method !== 'qr') return;
        const challenge = await readChallenge(this.db, ref.id);
        if (!challenge || !isActive(challenge)) return;
        await markChallengeReady(this.db, this.box, challenge, { qr: event.qr }, false);
        await transitionStatus(
          this.db,
          ref,
          'qr_required',
          { instanceId: this.instanceId },
          this.ctx.logger,
        );
        return;
      }
      case 'connection.open': {
        const now = new Date();
        runtime.connectedSince = now.getTime();
        runtime.nextAttemptAt = 0;
        const patch: Partial<typeof sessions.$inferInsert> = {
          lastConnectedAt: now,
          reconnectStreak: 0,
          lastError: null,
        };
        if (runtime.attempt) {
          const challenge = await readChallenge(this.db, ref.id);
          const phone = event.phone;
          patch.linkedAt = now;
          if (
            (await getSettings(this.ctx).forWorkspace(ref.workspaceId)).messaging.warmupNewSessions
          ) {
            await setWarmup(this.db, ref.id, true);
          }
          patch.desiredState = 'running';
          if (phone) {
            patch.phoneNumber = phone;
            runtime.ref.phone = phone;
          }
          runtime.attempt = null;
          await deleteChallenge(this.db, ref.id);
          await recordAudit(
            this.db,
            {
              workspaceId: ref.workspaceId,
              actorUserId: challenge?.requestedBy ?? null,
              action: 'session.linked',
              targetType: 'session',
              targetId: ref.id,
              metadata: { actor: 'system', name: ref.name },
            },
            this.ctx.logger,
          );
        }
        await transitionStatus(
          this.db,
          ref,
          'connected',
          { patch, instanceId: this.instanceId },
          this.ctx.logger,
        );
        this.hooks.onConnection(ref, true);
        return;
      }
      case 'connection.close':
        return this.onClose(runtime, event.code, event.reason);
      default:
        return this.hooks.onEvent(ref, event, runtime.conn);
    }
  }

  private async onClose(runtime: Runtime, code: number | null, reason: string): Promise<void> {
    this.hooks.onConnection(runtime.ref, false);
    const ref = runtime.ref;
    const uptime = this.uptimeSeconds(runtime);
    runtime.conn = null;
    runtime.connectedSince = 0;
    await runtime.creds?.flush().catch(() => undefined);
    const base = {
      closeCode: code,
      reason,
      socketUptimeSeconds: uptime,
      instanceId: this.instanceId,
    };
    const closedAt = new Date();
    const terminal = code === 401 || code === 403 || code === 440;
    if (terminal && runtime.attempt) {
      await endChallenge(this.db, ref.id, 'failed', 'WhatsApp ended the connection while linking.');
    }

    if (code === 401) {
      // WhatsApp says this device is logged out. The credentials are dead.
      runtime.creds?.retire();
      await deleteSessionCredentials(this.db, ref.id);
      runtime.attempt = null;
      runtime.nextAttemptAt = Number.POSITIVE_INFINITY;
      await transitionStatus(
        this.db,
        ref,
        'logged_out',
        {
          ...base,
          patch: {
            linkedAt: null,
            desiredState: 'stopped',
            reconnectStreak: 0,
            lastDisconnectedAt: closedAt,
          },
        },
        this.ctx.logger,
      );
      await this.dropLease(runtime);
      return;
    }
    if (code === 403) {
      runtime.attempt = null;
      runtime.nextAttemptAt = Number.POSITIVE_INFINITY;
      await transitionStatus(
        this.db,
        ref,
        'error',
        {
          ...base,
          reason:
            'WhatsApp refused this account (403). Connecting again was stopped. Wait before you try.',
          patch: { desiredState: 'stopped', lastDisconnectedAt: closedAt },
        },
        this.ctx.logger,
      );
      await this.dropLease(runtime);
      return;
    }
    if (code === 440) {
      runtime.attempt = null;
      runtime.nextAttemptAt = Number.POSITIVE_INFINITY;
      await transitionStatus(
        this.db,
        ref,
        'disconnected',
        {
          ...base,
          reason:
            'Another session of the same account replaced this one. Connect again by hand when ready.',
          patch: { desiredState: 'stopped', lastDisconnectedAt: closedAt },
        },
        this.ctx.logger,
      );
      await this.dropLease(runtime);
      return;
    }
    if (code === 515) {
      // WhatsApp asks for a restart, which is normal right after linking. Reconnect at once.
      runtime.nextAttemptAt = 0;
      if (!runtime.attempt) {
        await transitionStatus(
          this.db,
          ref,
          'reconnecting',
          { ...base, patch: { lastDisconnectedAt: closedAt } },
          this.ctx.logger,
        );
      }
      this.again = true;
      setImmediate(() => void this.tick());
      return;
    }
    if (code === 408 && runtime.attempt?.method === 'qr') {
      // The QR codes of this socket ran out. A new socket brings fresh ones.
      runtime.nextAttemptAt = 0;
      this.again = true;
      setImmediate(() => void this.tick());
      return;
    }
    if (runtime.attempt) {
      // Never reconnect before linking is complete, so a failed attempt starts over from the dashboard.
      const row = (
        await this.db.select().from(sessions).where(eq(sessions.id, ref.id)).limit(1)
      )[0];
      if (row)
        await this.failAttempt(
          row,
          runtime,
          'failed',
          code === 405
            ? 'WhatsApp refused the app version. Start linking again to use another one.'
            : 'The connection closed before linking finished. Try again.',
        );
      return;
    }
    const current = (
      await this.db.select().from(sessions).where(eq(sessions.id, ref.id)).limit(1)
    )[0];
    const streak = (current?.reconnectStreak ?? 0) + 1;
    const delay = backoffMs(streak);
    runtime.nextAttemptAt = Date.now() + delay;
    await transitionStatus(
      this.db,
      ref,
      'reconnecting',
      { ...base, patch: { reconnectStreak: streak, lastDisconnectedAt: closedAt } },
      this.ctx.logger,
    );
  }

  // Logout and delete -----------------------------------------------------------------------------

  private async logoutSession(row: SessionRow): Promise<void> {
    const runtime = this.runtimeFor(row);
    if (!(await this.ensureLease(runtime))) return;
    await this.tryLogout(runtime);
    runtime.generation += 1;
    runtime.conn?.close();
    runtime.conn = null;
    runtime.connectedSince = 0;
    runtime.attempt = null;
    runtime.creds?.retire();
    await deleteSessionCredentials(this.db, row.id);
    await deleteChallenge(this.db, row.id);
    runtime.nextAttemptAt = Number.POSITIVE_INFINITY;
    await transitionStatus(
      this.db,
      runtime.ref,
      'logged_out',
      {
        reason: 'Logged out on request.',
        instanceId: this.instanceId,
        patch: {
          linkedAt: null,
          desiredState: 'stopped',
          reconnectStreak: 0,
          lastError: null,
          lastDisconnectedAt: new Date(),
        },
      },
      this.ctx.logger,
    );
    await this.dropLease(runtime);
  }

  private async removeSession(row: SessionRow): Promise<void> {
    const runtime = this.runtimeFor(row);
    if (!(await this.ensureLease(runtime))) return;
    await this.tryLogout(runtime);
    this.forget(runtime);
    // Credentials, events, messages and the lease go with the row.
    await removeSessionChatMedia(this.ctx, row.workspaceId, row.id);
    await this.db.delete(sessions).where(eq(sessions.id, row.id));
  }

  private async tryLogout(runtime: Runtime): Promise<void> {
    if (!runtime.conn) return;
    try {
      await withTimeout(runtime.conn.logout(), LOGOUT_TIMEOUT_MS);
    } catch (err) {
      this.ctx.logger.warn(
        { sessionId: runtime.ref.id, err: describeError(err) },
        'WhatsApp logout did not finish cleanly',
      );
    }
  }
}
