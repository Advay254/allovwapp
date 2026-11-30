export const APP_VERSION = '1.1.0';

export const PRODUCT_NAME = 'AllovWapp';
export const TAGLINE = 'One gateway. Every integration.';
export const PARENT_BRAND = 'By Allovity';
export const PUBLIC_DESCRIPTION =
  'AllovWapp is becoming a WhatsApp developer platform that connects messaging sessions to your applications through a REST API and a dashboard. It is in development and is not available yet.';

export const API_PREFIX = '/api/v1';
export const CSRF_HEADER = 'X-Allov-CSRF';
export const REQUEST_ID_HEADER = 'X-Allov-Request-Id';
export const SESSION_COOKIE_SECURE = '__Host-allov_session';
export const SESSION_COOKIE_PLAIN = 'allov_session';

export const SESSION_TTL_SECONDS = 6 * 60 * 60;
export const LOGIN_MAX_FAILURES = 5;

export const WORKSPACE_ROLES = ['owner', 'admin', 'developer', 'read_only'] as const;
export type WorkspaceRole = (typeof WORKSPACE_ROLES)[number];

/** Dashboard routes that exist, relative to the admin path prefix. */
export const DASHBOARD_PATHS = [
  '',
  '/login',
  '/settings',
  '/sessions',
  '/messages',
  '/api-keys',
  '/webhooks',
] as const;

// ---------------------------------------------------------------------------------------------
// Core gateway (v1.1.0)
// ---------------------------------------------------------------------------------------------

/** Every API key starts with this prefix. Nothing else may use it. */
export const API_KEY_PREFIX = 'allov_';
export const WORKSPACE_HEADER = 'X-Allov-Workspace';
export const IDEMPOTENCY_HEADER = 'Idempotency-Key';
export const WEBHOOK_SIGNATURE_HEADER = 'X-Allov-Signature';
export const WEBHOOK_EVENT_ID_HEADER = 'X-Allov-Event-Id';
export const WEBHOOK_EVENT_TYPE_HEADER = 'X-Allov-Event-Type';
export const WEBHOOK_DELIVERY_ID_HEADER = 'X-Allov-Delivery-Id';

export const SESSION_STATUSES = [
  'created',
  'connecting',
  'qr_required',
  'connected',
  'reconnecting',
  'disconnected',
  'logged_out',
  'error',
] as const;
export type SessionStatus = (typeof SESSION_STATUSES)[number];

/** What the worker has been asked to do with a session. */
export const DESIRED_STATES = ['running', 'stopped', 'logout_requested', 'delete_requested'] as const;
export type DesiredState = (typeof DESIRED_STATES)[number];

export const LINK_METHODS = ['pairing_code', 'qr'] as const;
export type LinkMethod = (typeof LINK_METHODS)[number];

export const LINK_STATES = ['requested', 'ready', 'linked', 'failed', 'cancelled', 'expired'] as const;
export type LinkState = (typeof LINK_STATES)[number];

export const API_KEY_SCOPES = [
  'sessions:read',
  'sessions:write',
  'messages:send',
  'messages:read',
  'webhooks:manage',
] as const;
export type ApiKeyScope = (typeof API_KEY_SCOPES)[number];

export const WEBHOOK_EVENT_TYPES = ['message.received', 'message.status', 'session.status'] as const;
export type WebhookEventType = (typeof WEBHOOK_EVENT_TYPES)[number];

export const CAPABILITY_IDS = [
  'session.link.pairing_code',
  'session.link.qr',
  'session.disconnect',
  'session.logout',
  'message.send.text',
  'message.send.media',
  'message.receive',
  'message.status',
] as const;
export type CapabilityId = (typeof CAPABILITY_IDS)[number];

export const MESSAGE_DIRECTIONS = ['inbound', 'outbound'] as const;
export const MESSAGE_STATUSES = ['queued', 'sent', 'delivered', 'read', 'failed'] as const;
export type MessageStatus = (typeof MESSAGE_STATUSES)[number];
export const MESSAGE_TYPES = [
  'text',
  'image',
  'document',
  'audio',
  'video',
  'sticker',
  'view_once',
  'other',
] as const;
export type MessageType = (typeof MESSAGE_TYPES)[number];
/** Types that can be sent through the API. */
export const SENDABLE_TYPES = ['text', 'image', 'document', 'audio'] as const;
export type SendableType = (typeof SENDABLE_TYPES)[number];

/** Link attempt limits, shown to people when a refusal happens. */
export const LINK_LIMITS = {
  attemptTimeoutSeconds: 180,
  codeSpacingSeconds: 60,
  attemptsPerHour: 5,
  settleMilliseconds: 3000,
} as const;

export const WEBHOOK_MAX_ATTEMPTS = 8;
