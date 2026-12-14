/** Stable error codes. The message is the default text shown to people. */
export const ERROR_CODES = {
  validation_failed: {
    status: 400,
    message: 'The request was not valid. Check the fields and try again.',
  },
  unauthenticated: {
    status: 401,
    message: 'You are not signed in, or your session has ended. Sign in again.',
  },
  invalid_credentials: { status: 401, message: 'The username or password is not correct.' },
  csrf_failed: {
    status: 403,
    message: 'The request could not be verified. Reload the page and try again.',
  },
  forbidden: { status: 403, message: 'Your role does not allow this action.' },
  flow_invalid: {
    status: 422,
    message: 'The flow has problems that must be fixed before it can be published.',
  },
  flow_is_live: {
    status: 409,
    message:
      'This flow is live. Send "unpublish": true to unpublish it and archive it in one step.',
  },
  flow_not_archived: {
    status: 409,
    message: 'Only archived flows can be deleted. Archive the flow first.',
  },
  not_found: { status: 404, message: 'That item was not found. Refresh the page and try again.' },
  payload_too_large: { status: 413, message: 'The request is too large. Send less at once.' },
  too_many_attempts: {
    status: 429,
    message: 'Too many failed sign in attempts. Wait before trying again.',
  },
  rate_limited: { status: 429, message: 'Too many requests. Slow down and try again shortly.' },
  internal_error: {
    status: 500,
    message:
      'Something went wrong on the server. Try again, and report the request id if it continues.',
  },
  insufficient_scope: {
    status: 403,
    message: 'This API key does not have the scope that this action needs.',
  },
  invalid_api_key: { status: 401, message: 'The API key is not valid, or it has been revoked.' },
  session_limit_reached: {
    status: 409,
    message: 'The maximum number of sessions for this service has been reached.',
  },
  session_name_taken: {
    status: 409,
    message: 'A session with that name already exists. Choose another name.',
  },
  session_already_linked: {
    status: 409,
    message: 'This session is already linked. Log it out first to link a different number.',
  },
  session_not_linked: { status: 409, message: 'This session is not linked yet. Link it first.' },
  session_not_connected: {
    status: 409,
    message: 'This session is not connected to WhatsApp right now.',
  },
  link_in_progress: {
    status: 409,
    message: 'A link attempt is already running for this session. Cancel it or wait for it to end.',
  },
  link_not_active: { status: 409, message: 'There is no active link attempt for this session.' },
  link_rate_limited: {
    status: 429,
    message: 'Too many link attempts. Wait before trying again.',
  },
  invalid_phone_number: {
    status: 400,
    message: 'Enter the phone number with digits only, including the country code, 7 to 15 digits.',
  },
  capability_unavailable: {
    status: 501,
    message: 'This connection provider does not support that action.',
  },
  duplicate_message: {
    status: 409,
    message: 'This message was already sent to this chat. Wait a moment or change the text.',
  },
  bulk_message_blocked: {
    status: 409,
    message: 'This message has gone to many people just now. Wait or change the text.',
  },
  confirmation_required: {
    status: 403,
    message: 'Confirm with your password first. Use the confirmation dialog in the dashboard.',
  },
  confirmation_invalid: {
    status: 403,
    message: 'The confirmation is missing, expired or for a different action. Confirm again.',
  },
  dashboard_only: {
    status: 403,
    message: 'This action is only available from the signed in dashboard, not with an API key.',
  },
  storage_not_configured: {
    status: 409,
    message: 'File storage is not set up. Add it in Settings, Storage.',
  },
  media_unavailable: {
    status: 404,
    message: 'The file for this message is no longer available. Ask for it to be sent again.',
  },
  message_not_editable: {
    status: 409,
    message: 'Only your own text messages that were sent can be edited.',
  },
  idempotency_conflict: {
    status: 409,
    message: 'That Idempotency-Key was already used for a different request.',
  },
  media_too_large: {
    status: 413,
    message: 'The file is larger than the allowed size. Send a smaller one.',
  },
  transfers_busy: { status: 503, message: 'Too many files are moving at once. Try again shortly.' },
  media_unsupported: {
    status: 400,
    message: 'That file type cannot be sent. Put it in a zip file.',
  },
  media_fetch_failed: {
    status: 422,
    message: 'The file could not be downloaded from that address. Check the address.',
  },
  sticker_failed: {
    status: 422,
    message: 'The sticker could not be made. Try another picture or a shorter video.',
  },
  group_action_failed: {
    status: 422,
    message: 'WhatsApp did not accept that group change. Check that the session is an admin.',
  },
  url_not_allowed: {
    status: 400,
    message: 'That address is not allowed. It must be a public http or https address.',
  },
  password_change_required: {
    status: 403,
    message: 'You must choose a new password before you can continue.',
  },
  username_taken: {
    status: 409,
    message: 'A member with that username already exists. Choose another one.',
  },
  last_owner: {
    status: 409,
    message: 'The last owner cannot be removed, disabled or changed to another role.',
  },
  mcp_disabled: { status: 403, message: 'MCP is turned off in Settings for this workspace.' },
  database_unavailable: {
    status: 503,
    message: 'The database is not ready yet. Try again in a moment.',
  },
} as const;

export type ErrorCode = keyof typeof ERROR_CODES;

export interface ApiErrorBody {
  error: { code: string; message: string; requestId: string };
}
