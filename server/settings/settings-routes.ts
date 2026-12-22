import type { FastifyInstance } from 'fastify';
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import {
  AiModelsBodySchema,
  AiModelsResultSchema,
  PurgeBodySchema,
  PurgeResultSchema,
  SettingsPatchSchema,
  SettingsViewSchema,
  StorageTestSchema,
} from '@allov/shared';
import { recordAudit } from '../audit/audit-service.js';
import { requireConfirmation } from '../http/confirm-guard.js';
import { authenticatePrincipal, requirePrincipal, requireUserWriter } from '../http/principal.js';
import { AppError } from '../lib/app-error.js';
import type { AppContext } from '../lib/context.js';
import { testStorage } from '../storage/storage-s3.js';
import { testDownloadServer } from '../tools/tool-download-test.js';
import { purgeData } from '../system/system-purge.js';
import { listAiModels, testAi } from './settings-ai.js';
import { getSettings } from './settings-store.js';

/** Settings that only the owner may change, and settings that an admin may change too. Everything else (flow secrets) is open to developers. */
const OWNER_ONLY = ['security', 'storage', 'storageSecretAccessKey', 'ai', 'aiApiKey', 'mcp'];
const OWNER_OR_ADMIN = ['messaging', 'retention', 'flows', 'tools', 'cobaltApiKey', 'thenaApiKey'];

export function requireSettingsRole(role: string | null | undefined, keys: string[]): void {
  if (keys.some((key) => OWNER_ONLY.includes(key)) && role !== 'owner') {
    throw new AppError('forbidden');
  }
  if (keys.some((key) => OWNER_OR_ADMIN.includes(key)) && role !== 'owner' && role !== 'admin') {
    throw new AppError('forbidden');
  }
}

export function registerSettingsRoutes(app: FastifyInstance, ctx: AppContext): void {
  const r = app.withTypeProvider<TypeBoxTypeProvider>();
  const guard = authenticatePrincipal(ctx);
  const store = getSettings(ctx);

  r.get(
    '/settings',
    { onRequest: guard, schema: { response: { 200: SettingsViewSchema } } },
    async (request) => {
      const principal = requirePrincipal(request);
      if (principal.kind !== 'user') throw new AppError('dashboard_only');
      return store.view(principal.workspaceId);
    },
  );

  r.patch(
    '/settings',
    {
      onRequest: guard,
      schema: { body: SettingsPatchSchema, response: { 200: SettingsViewSchema } },
    },
    async (request) => {
      const principal = requirePrincipal(request);
      requireUserWriter(principal);
      requireSettingsRole(principal.role, Object.keys(request.body));
      if (request.body.ai?.allowPrivateNetwork === true) {
        const now = await store.forWorkspace(principal.workspaceId);
        if (!now.ai.allowPrivateNetwork) {
          requireConfirmation(
            request,
            principal,
            'settings.ai_private_network',
            principal.workspaceId,
          );
        }
      }
      const view = await store.update(principal.workspaceId, request.body);
      await recordAudit(
        ctx.database.db,
        {
          workspaceId: principal.workspaceId,
          actorUserId: principal.userId,
          action: 'settings.updated',
          targetType: 'settings',
          // Only the names of the sections that changed. Values, secrets included, stay out.
          metadata: {
            actor: principal.actor,
            sections: Object.keys(request.body).filter(
              (key) =>
                ![
                  'storageSecretAccessKey',
                  'aiApiKey',
                  'cobaltApiKey',
                  'thenaApiKey',
                  'flowSecrets',
                ].includes(key),
            ),
            secretChanged: request.body.storageSecretAccessKey !== undefined,
            aiKeyChanged: request.body.aiApiKey !== undefined,
            // Names only. A secret value never reaches the audit trail.
            flowSecretsChanged: Object.keys(request.body.flowSecrets ?? {}).sort(),
          },
          requestId: request.id,
          ip: request.ip,
        },
        request.log,
      );
      return view;
    },
  );

  r.post(
    '/settings/storage/test',
    { onRequest: guard, schema: { response: { 200: StorageTestSchema } } },
    async (request) => {
      const principal = requirePrincipal(request);
      requireUserWriter(principal);
      requireSettingsRole(principal.role, ['storage']);
      return testStorage(ctx, principal.workspaceId);
    },
  );

  r.post(
    '/settings/tools/download-test',
    { onRequest: guard, schema: { response: { 200: StorageTestSchema } } },
    async (request) => {
      const principal = requirePrincipal(request);
      requireUserWriter(principal);
      if (principal.role !== 'owner' && principal.role !== 'admin') throw new AppError('forbidden');
      return testDownloadServer(ctx, principal.workspaceId);
    },
  );

  r.post(
    '/settings/ai/test',
    { onRequest: guard, schema: { response: { 200: StorageTestSchema } } },
    async (request) => {
      const principal = requirePrincipal(request);
      requireUserWriter(principal);
      requireSettingsRole(principal.role, ['ai']);
      return testAi(ctx, principal.workspaceId);
    },
  );

  // Dashboard sessions only, and only owners and admins. Keys and MCP never reach it.
  r.post(
    '/settings/ai/models',
    {
      onRequest: guard,
      schema: { body: AiModelsBodySchema, response: { 200: AiModelsResultSchema } },
    },
    async (request) => {
      const principal = requirePrincipal(request);
      if (principal.kind !== 'user') throw new AppError('dashboard_only');
      if (principal.role !== 'owner' && principal.role !== 'admin') throw new AppError('forbidden');
      return listAiModels(ctx, principal.workspaceId, request.body);
    },
  );

  r.post(
    '/data/purge',
    { onRequest: guard, schema: { body: PurgeBodySchema, response: { 200: PurgeResultSchema } } },
    async (request) => {
      const principal = requirePrincipal(request);
      requireConfirmation(request, principal, 'data.purge', principal.workspaceId);
      const removed = await purgeData(ctx, principal.workspaceId, request.body.targets);
      await recordAudit(
        ctx.database.db,
        {
          workspaceId: principal.workspaceId,
          actorUserId: principal.userId,
          action: 'data.purged',
          targetType: 'data',
          metadata: { actor: principal.actor, targets: request.body.targets, removed },
          requestId: request.id,
          ip: request.ip,
        },
        request.log,
      );
      return { ok: true, removed };
    },
  );
}
