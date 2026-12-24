const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

export function relativeTime(iso: string, now: number = Date.now()): string {
  const seconds = Math.round((new Date(iso).getTime() - now) / 1000);
  const abs = Math.abs(seconds);
  if (abs < 45) return 'just now';
  if (abs < 3600) return relative.format(Math.round(seconds / 60), 'minute');
  if (abs < 86400) return relative.format(Math.round(seconds / 3600), 'hour');
  return relative.format(Math.round(seconds / 86400), 'day');
}

export function formatUptime(totalSeconds: number): string {
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  if (days > 0) return `${days} d ${hours} h`;
  if (hours > 0) return `${hours} h ${minutes} min`;
  if (minutes > 0) return `${minutes} min`;
  return `${totalSeconds} s`;
}

export function formatCountdown(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export function absoluteTime(iso: string): string {
  return new Date(iso).toLocaleString('en', { dateStyle: 'medium', timeStyle: 'short' });
}

const ROLE_LABELS: Record<string, string> = {
  owner: 'Owner',
  admin: 'Admin',
  developer: 'Developer',
  read_only: 'Read only',
};

export function roleLabel(role: string): string {
  return ROLE_LABELS[role] ?? role;
}

const ACTION_LABELS: Record<string, string> = {
  'auth.login': 'Signed in',
  'auth.logout': 'Signed out',
  'auth.login_failed': 'Failed sign in attempt',
  'auth.session_revoked': 'A session was signed out',
  'auth.sessions_revoked': 'Other sessions were signed out',
  'auth.owner_created': 'Owner account created',
  'auth.password_updated_from_environment': 'Owner password updated from the environment',
  'guest.invited': 'A guest was invited',
  'guest.signed_in': 'A guest signed in',
  'guest.revoked': 'A guest was revoked',
  'session.warmup_changed': 'Warm-up changed on a session',
  'messages.deleted_purged': 'Kept deleted messages were removed',
  'member.ownership_transferred': 'Ownership was handed over',
  'workspace.created': 'Workspace created',
  'workspace.renamed': 'Workspace renamed',
  'session.created': 'Session created',
  'session.link_started': 'Linking started',
  'session.link_cancelled': 'Linking cancelled',
  'session.linked': 'Phone linked',
  'session.connect_requested': 'Connect requested',
  'session.disconnect_requested': 'Disconnect requested',
  'session.logout_requested': 'Log out requested',
  'session.deleted': 'Session deleted',
  'session.automation_updated': 'Session automation changed',
  'settings.updated': 'Settings changed',
  'data.purged': 'Data deleted by hand',
  'auth.confirmed': 'Password confirmed for a sensitive action',
  'auth.confirm_failed': 'Wrong password for a sensitive action',
  'auth.password_changed': 'Password changed',
  'auth.password_change_failed': 'Failed password change',
  'webhook.tested': 'Webhook test sent',
  'api_key.created': 'API key created',
  'api_key.revoked': 'API key revoked',
  'webhook.created': 'Webhook added',
  'webhook.updated': 'Webhook changed',
  'webhook.deleted': 'Webhook removed',
  'webhook.replayed': 'Webhook event replayed',
  'flow.created': 'Flow created',
  'flow.published': 'Flow published',
  'flow.unpublished': 'Flow unpublished',
  'flow.archived': 'Flow archived',
  'flow.unarchived': 'Flow unarchived',
  'flow.deleted': 'Flow deleted',
  'flow.test_live': 'Flow tested with real sends',
  'flow.webhook_token_regenerated': 'Flow webhook address replaced',
  'flow.memory_cleared': 'Flow memory cleared',
  'flow.error_report_off': 'Error report switched off, its error flow is gone',
};

export function actionLabel(action: string): string {
  return ACTION_LABELS[action] ?? action;
}

export function describeDevice(userAgent: string | null): string {
  if (!userAgent) return 'Unknown device';
  const os = /Android/i.test(userAgent)
    ? 'Android'
    : /iPhone|iPad|iOS/i.test(userAgent)
      ? 'iOS'
      : /Windows/i.test(userAgent)
        ? 'Windows'
        : /Mac OS X|Macintosh/i.test(userAgent)
          ? 'macOS'
          : /Linux/i.test(userAgent)
            ? 'Linux'
            : null;
  const browser = /Edg\//.test(userAgent)
    ? 'Edge'
    : /OPR\/|Opera/.test(userAgent)
      ? 'Opera'
      : /Firefox\//.test(userAgent)
        ? 'Firefox'
        : /Chrome\/|CriOS\//.test(userAgent)
          ? 'Chrome'
          : /Safari\//.test(userAgent)
            ? 'Safari'
            : null;
  if (browser && os) return `${browser} on ${os}`;
  return browser ?? os ?? 'Unknown device';
}

export type PillTone = 'ok' | 'warn' | 'bad' | 'neutral';

export const SESSION_STATUS_INFO: Record<string, { label: string; tone: PillTone; help: string }> =
  {
    created: {
      label: 'Not linked',
      tone: 'neutral',
      help: 'Link a phone to start using this session.',
    },
    connecting: { label: 'Connecting', tone: 'warn', help: 'Opening the connection to WhatsApp.' },
    qr_required: {
      label: 'Waiting for scan',
      tone: 'warn',
      help: 'Scan the QR code with the phone.',
    },
    connected: {
      label: 'Connected',
      tone: 'ok',
      help: 'The session is online and can send and receive.',
    },
    reconnecting: {
      label: 'Reconnecting',
      tone: 'warn',
      help: 'The connection dropped. It will retry on its own.',
    },
    disconnected: {
      label: 'Disconnected',
      tone: 'neutral',
      help: 'The session is stopped. Connect it to go online.',
    },
    logged_out: {
      label: 'Logged out',
      tone: 'bad',
      help: 'The phone unlinked this device. Link it again to continue.',
    },
    error: {
      label: 'Needs attention',
      tone: 'bad',
      help: 'WhatsApp refused the connection. Read the note below before you try again.',
    },
  };

export function sessionStatusInfo(status: string) {
  return SESSION_STATUS_INFO[status] ?? { label: status, tone: 'neutral' as PillTone, help: '' };
}

const CLOSE_CODES: Record<number, string> = {
  401: 'WhatsApp logged this device out.',
  403: 'WhatsApp refused the account.',
  408: 'The connection timed out.',
  411: 'The linked device data no longer matches.',
  428: 'The connection was closed.',
  440: 'Another session of the same account replaced this one.',
  500: 'WhatsApp reported a bad session.',
  515: 'WhatsApp asked for a restart.',
};

export function closeCodeLabel(code: number | null): string | null {
  if (code === null) return null;
  return CLOSE_CODES[code] ?? `Closed with code ${code}.`;
}

export function chatLabel(chatId: string): string {
  if (chatId.endsWith('@s.whatsapp.net')) return chatId.replace('@s.whatsapp.net', '');
  if (chatId.endsWith('@g.us')) return `Group ${chatId.replace('@g.us', '')}`;
  return chatId;
}

export const SCOPE_LABELS: Record<string, string> = {
  'sessions:read': 'Read sessions',
  'sessions:write': 'Create and change sessions',
  'messages:send': 'Send messages',
  'messages:read': 'Read messages',
  'webhooks:manage': 'Manage webhooks',
  'flows:read': 'Read flows and their runs',
  'flows:write': 'Create, change, publish and archive flows',
  'keys:manage': 'Create and revoke API keys (with no more access than this key)',
};

export const EVENT_LABELS: Record<string, string> = {
  'message.received': 'Message received',
  'message.status': 'Message status changed',
  'message.reaction': 'Reaction added or removed',
  'message.edited': 'Message edited',
  'message.deleted': 'Message deleted',
  'status.received': 'Status posted by a contact',
  'view_once.captured': 'A view once message was saved',
  'session.status': 'Session status changed',
  'session.automation': 'Automation event (for example a chat taken over)',
  'chat.updated': 'A chat changed (read, renamed, taken over or handed back)',
  'webhook.test': 'Test event',
};
