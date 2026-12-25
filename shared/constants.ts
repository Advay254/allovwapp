export const APP_VERSION = '1.7.0';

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

export const WORKSPACE_ROLES = ['owner', 'admin', 'developer', 'read_only', 'guest'] as const;
export type WorkspaceRole = (typeof WORKSPACE_ROLES)[number];

/** Dashboard routes that exist, relative to the admin path prefix. */
export const DASHBOARD_PATHS = [
  '',
  '/login',
  '/settings',
  '/sessions',
  '/chats',
  '/statuses',
  '/view-once',
  '/messages',
  '/scheduled',
  '/tools',
  '/api-keys',
  '/webhooks',
  '/flows',
  '/audit',
  '/members',
  '/profile',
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
export const DESIRED_STATES = [
  'running',
  'stopped',
  'logout_requested',
  'delete_requested',
] as const;
export type DesiredState = (typeof DESIRED_STATES)[number];

export const LINK_METHODS = ['pairing_code', 'qr'] as const;
export type LinkMethod = (typeof LINK_METHODS)[number];

export const LINK_STATES = [
  'requested',
  'ready',
  'linked',
  'failed',
  'cancelled',
  'expired',
] as const;
export type LinkState = (typeof LINK_STATES)[number];

export const API_KEY_SCOPES = [
  'sessions:read',
  'sessions:write',
  'messages:send',
  'messages:read',
  'webhooks:manage',
  'flows:read',
  'flows:write',
  'keys:manage',
] as const;

/** Keys made by another key always expire. A key that makes keys never passes on keys:manage. */
export const KEY_LIMITS = {
  defaultExpiryDays: 90,
  maxExpiryDays: 365,
  changesPerMinute: 10,
} as const;
/** How long a signed media link works. */
export const MEDIA_LINK_SECONDS = 600;
/** Every media link signature starts with this, so logs and stored runs can find and hide it. */
export const MEDIA_LINK_MARK = 'ml1_';
export type ApiKeyScope = (typeof API_KEY_SCOPES)[number];

export const WEBHOOK_EVENT_TYPES = [
  'message.received',
  'message.status',
  'message.reaction',
  'message.edited',
  'message.deleted',
  'chat.updated',
  'status.received',
  'view_once.captured',
  'session.status',
  'session.automation',
  'session.slowed_down',
  'session.paused',
] as const;
export type WebhookEventType = (typeof WEBHOOK_EVENT_TYPES)[number];

export const CAPABILITY_IDS = [
  'session.link.pairing_code',
  'session.link.qr',
  'session.disconnect',
  'session.logout',
  'message.send.text',
  'message.send.media',
  'message.send.location',
  'message.send.contact',
  'message.send.sticker',
  'message.react',
  'message.edit',
  'message.delete',
  'message.receive',
  'message.status',
  'chat.read',
  'chat.presence',
  'status.read',
  'group.read',
  'group.manage',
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
  'voice',
  'video',
  'sticker',
  'location',
  'contact',
  'view_once',
  'other',
] as const;
export type MessageType = (typeof MESSAGE_TYPES)[number];
/** Types that can be sent through the API. */
export const SENDABLE_TYPES = [
  'text',
  'image',
  'video',
  'document',
  'audio',
  'voice',
  'location',
  'contact',
  'sticker',
] as const;
export type SendableType = (typeof SENDABLE_TYPES)[number];

/** Link attempt limits, shown to people when a refusal happens. */
export const LINK_LIMITS = {
  attemptTimeoutSeconds: 180,
  codeSpacingSeconds: 60,
  attemptsPerHour: 5,
  settleMilliseconds: 3000,
} as const;

export const WEBHOOK_MAX_ATTEMPTS = 8;

/** The "Largest file" setting. The ceiling is the safe limit for WhatsApp media. */
export const MEDIA_LIMITS = { defaultMb: 30, minMb: 1, ceilingMb: 50 } as const;

// ---------------------------------------------------------------------------------------------
// Platform (v1.2.0)
// ---------------------------------------------------------------------------------------------

export const CONFIRM_HEADER = 'X-Allov-Confirm';
export const RATE_LIMIT_CODE = 'rate_limited';

/** Actions that need the signed in admin's password again. Each token is bound to one of these. */
export const CONFIRM_ACTIONS = [
  'session.delete',
  'session.logout',
  'session.disconnect',
  'api_key.revoke',
  'webhook.delete',
  'data.purge',
  'flow.delete',
  'flow.clear_memory',
  'settings.ai_private_network',
  'member.remove',
  'member.reset_password',
  'member.transfer_ownership',
] as const;
export type ConfirmAction = (typeof CONFIRM_ACTIONS)[number];

export const PRESENCE_STATES = [
  'composing',
  'recording',
  'paused',
  'available',
  'unavailable',
] as const;
export type PresenceState = (typeof PRESENCE_STATES)[number];

/** Anything the dashboard can purge by hand. */
export const PURGE_TARGETS = ['messages', 'statuses', 'view_once', 'webhook_events'] as const;
export type PurgeTarget = (typeof PURGE_TARGETS)[number];

export const MAX_TEXT_LENGTH = 4096;

// ---------------------------------------------------------------------------------------------
// Platform (v1.4.0)
// ---------------------------------------------------------------------------------------------

/** The MCP endpoint, served by the same application as the REST API. */
export const MCP_PATH = '/mcp';

/** Roles that may perform destructive actions with their own password. */
export const CONFIRMING_ROLES: readonly WorkspaceRole[] = ['owner', 'admin'];

/** Rules for a new member's username and for any password a person chooses. */
export const MEMBER_USERNAME_PATTERN = '^[a-z0-9][a-z0-9._-]{2,31}$';
export const MEMBER_PASSWORD_MIN = 12;
export const MEMBER_PASSWORD_MAX = 128;

/** Sent by the guest dashboard, so the server reads the guest cookie and leaves a member's alone. */
export const VIEW_HEADER = 'x-allov-view';
export const GUEST_VIEW = 'guest';
