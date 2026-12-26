/**
 * The whole database, in one file. Applied at every start by syncSchema().
 * Section A creates what is missing and never alters or drops anything.
 * Section B is an ordered list of one-time steps for everything else.
 */
import { createHash } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';

export const SCHEMA_LOCK_KEY = 7447210001;

export class MigrationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MigrationError';
  }
}

export interface Table {
  columns: Record<string, string>;
  constraints?: Record<string, string>;
  /** SQL expressions used to fill a new NOT NULL column that has no default. */
  backfill?: Record<string, string>;
}
export interface Step {
  id: string;
  sql: string;
}
export interface Schema {
  enums: Record<string, readonly string[]>;
  tables: Record<string, Table>;
  indexes: Record<string, string>;
  steps: readonly Step[];
}

/* ---------- Section A: the full current schema ---------- */
export const enums: Schema['enums'] = {
  workspace_role: ['owner', 'admin', 'developer', 'read_only', 'guest'],
};

export const tables: Schema['tables'] = {
  users: {
    columns: {
      id: 'uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL',
      username: 'text NOT NULL',
      password_hash: 'text NOT NULL',
      created_at: 'timestamp with time zone DEFAULT now() NOT NULL',
      last_login_at: 'timestamp with time zone',
      disabled_at: 'timestamp with time zone',
      avatar_key: 'text',
    },
    constraints: {
      users_username_unique: 'UNIQUE("username")',
      users_username_lowercase: 'CHECK ("username" = lower("username"))',
    },
  },
  workspaces: {
    columns: {
      id: 'uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL',
      name: 'text NOT NULL',
      created_at: 'timestamp with time zone DEFAULT now() NOT NULL',
      updated_at: 'timestamp with time zone DEFAULT now() NOT NULL',
    },
    constraints: {},
  },
  workspace_members: {
    columns: {
      workspace_id: 'uuid NOT NULL',
      user_id: 'uuid NOT NULL',
      role: '"allov"."workspace_role" NOT NULL',
      created_at: 'timestamp with time zone DEFAULT now() NOT NULL',
    },
    constraints: {
      workspace_members_workspace_id_user_id_pk: 'PRIMARY KEY("workspace_id","user_id")',
      workspace_members_workspace_id_workspaces_id_fk:
        'FOREIGN KEY ("workspace_id") REFERENCES "allov"."workspaces"("id") ON DELETE cascade ON UPDATE no action',
      workspace_members_user_id_users_id_fk:
        'FOREIGN KEY ("user_id") REFERENCES "allov"."users"("id") ON DELETE cascade ON UPDATE no action',
    },
  },
  auth_sessions: {
    columns: {
      id: 'uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL',
      user_id: 'uuid NOT NULL',
      token_hash: 'text NOT NULL',
      csrf_secret: 'text NOT NULL',
      created_at: 'timestamp with time zone DEFAULT now() NOT NULL',
      expires_at: 'timestamp with time zone NOT NULL',
      last_seen_at: 'timestamp with time zone DEFAULT now() NOT NULL',
      ip: 'text',
      user_agent: 'text',
    },
    constraints: {
      auth_sessions_user_id_users_id_fk:
        'FOREIGN KEY ("user_id") REFERENCES "allov"."users"("id") ON DELETE cascade ON UPDATE no action',
    },
  },
  login_attempts: {
    columns: {
      key: 'text PRIMARY KEY NOT NULL',
      failures: 'integer DEFAULT 0 NOT NULL',
      window_started_at: 'timestamp with time zone DEFAULT now() NOT NULL',
      blocked_until: 'timestamp with time zone',
    },
    constraints: {},
  },
  audit_logs: {
    columns: {
      id: 'uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL',
      workspace_id: 'uuid NOT NULL',
      actor_user_id: 'uuid',
      action: 'text NOT NULL',
      target_type: 'text',
      target_id: 'text',
      metadata: "jsonb DEFAULT '{}'::jsonb NOT NULL",
      request_id: 'text',
      ip: 'text',
      created_at: 'timestamp with time zone DEFAULT now() NOT NULL',
    },
    constraints: {
      audit_logs_workspace_id_workspaces_id_fk:
        'FOREIGN KEY ("workspace_id") REFERENCES "allov"."workspaces"("id") ON DELETE cascade ON UPDATE no action',
      audit_logs_actor_user_id_users_id_fk:
        'FOREIGN KEY ("actor_user_id") REFERENCES "allov"."users"("id") ON DELETE set null ON UPDATE no action',
    },
  },
  system_meta: {
    columns: {
      key: 'text PRIMARY KEY NOT NULL',
      value: 'text NOT NULL',
      updated_at: 'timestamp with time zone DEFAULT now() NOT NULL',
    },
    constraints: {},
  },
  sessions: {
    columns: {
      id: 'uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL',
      workspace_id: 'uuid NOT NULL',
      name: 'text NOT NULL',
      status: "text DEFAULT 'created' NOT NULL",
      desired_state: "text DEFAULT 'stopped' NOT NULL",
      phone_number: 'text',
      linked_at: 'timestamp with time zone',
      last_connected_at: 'timestamp with time zone',
      last_disconnected_at: 'timestamp with time zone',
      last_close_code: 'integer',
      last_error: 'text',
      reconnect_streak: 'integer DEFAULT 0 NOT NULL',
      created_at: 'timestamp with time zone DEFAULT now() NOT NULL',
      updated_at: 'timestamp with time zone DEFAULT now() NOT NULL',
      automation: "jsonb DEFAULT '{}'::jsonb NOT NULL",
      retries_answered: 'integer DEFAULT 0 NOT NULL',
      retries_unanswered: 'integer DEFAULT 0 NOT NULL',
    },
    constraints: {
      sessions_status_check:
        "CHECK (\"status\" IN ('created','connecting','qr_required','connected','reconnecting','disconnected','logged_out','error'))",
      sessions_desired_state_check:
        "CHECK (\"desired_state\" IN ('running','stopped','logout_requested','delete_requested'))",
      sessions_workspace_id_workspaces_id_fk:
        'FOREIGN KEY ("workspace_id") REFERENCES "allov"."workspaces"("id") ON DELETE cascade ON UPDATE no action',
    },
  },
  session_credentials: {
    columns: {
      session_id: 'uuid NOT NULL',
      workspace_id: 'uuid NOT NULL',
      key: 'text NOT NULL',
      value: 'text NOT NULL',
      updated_at: 'timestamp with time zone DEFAULT now() NOT NULL',
    },
    constraints: {
      session_credentials_session_id_key_pk: 'PRIMARY KEY("session_id","key")',
      session_credentials_session_id_sessions_id_fk:
        'FOREIGN KEY ("session_id") REFERENCES "allov"."sessions"("id") ON DELETE cascade ON UPDATE no action',
      session_credentials_workspace_id_workspaces_id_fk:
        'FOREIGN KEY ("workspace_id") REFERENCES "allov"."workspaces"("id") ON DELETE cascade ON UPDATE no action',
    },
  },
  session_leases: {
    columns: {
      session_id: 'uuid PRIMARY KEY NOT NULL',
      workspace_id: 'uuid NOT NULL',
      owner_id: 'text NOT NULL',
      expires_at: 'timestamp with time zone NOT NULL',
      updated_at: 'timestamp with time zone DEFAULT now() NOT NULL',
    },
    constraints: {
      session_leases_session_id_sessions_id_fk:
        'FOREIGN KEY ("session_id") REFERENCES "allov"."sessions"("id") ON DELETE cascade ON UPDATE no action',
      session_leases_workspace_id_workspaces_id_fk:
        'FOREIGN KEY ("workspace_id") REFERENCES "allov"."workspaces"("id") ON DELETE cascade ON UPDATE no action',
    },
  },
  session_challenges: {
    columns: {
      session_id: 'uuid PRIMARY KEY NOT NULL',
      workspace_id: 'uuid NOT NULL',
      method: 'text NOT NULL',
      state: 'text NOT NULL',
      payload: 'text',
      failure_reason: 'text',
      requested_by: 'uuid',
      started_at: 'timestamp with time zone NOT NULL',
      expires_at: 'timestamp with time zone NOT NULL',
      code_requested_at: 'timestamp with time zone',
      attempt_window_started_at: 'timestamp with time zone NOT NULL',
      attempts_in_window: 'integer DEFAULT 1 NOT NULL',
      updated_at: 'timestamp with time zone DEFAULT now() NOT NULL',
    },
    constraints: {
      session_challenges_method_check: "CHECK (\"method\" IN ('pairing_code','qr'))",
      session_challenges_state_check:
        "CHECK (\"state\" IN ('requested','ready','linked','failed','cancelled','expired'))",
      session_challenges_session_id_sessions_id_fk:
        'FOREIGN KEY ("session_id") REFERENCES "allov"."sessions"("id") ON DELETE cascade ON UPDATE no action',
      session_challenges_workspace_id_workspaces_id_fk:
        'FOREIGN KEY ("workspace_id") REFERENCES "allov"."workspaces"("id") ON DELETE cascade ON UPDATE no action',
      session_challenges_requested_by_users_id_fk:
        'FOREIGN KEY ("requested_by") REFERENCES "allov"."users"("id") ON DELETE set null ON UPDATE no action',
    },
  },
  session_events: {
    columns: {
      id: 'uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL',
      session_id: 'uuid NOT NULL',
      workspace_id: 'uuid NOT NULL',
      at: 'timestamp with time zone DEFAULT now() NOT NULL',
      from_status: 'text',
      to_status: 'text NOT NULL',
      close_code: 'integer',
      reason: 'text',
      socket_uptime_seconds: 'integer',
      instance_id: 'text',
    },
    constraints: {
      session_events_session_id_sessions_id_fk:
        'FOREIGN KEY ("session_id") REFERENCES "allov"."sessions"("id") ON DELETE cascade ON UPDATE no action',
      session_events_workspace_id_workspaces_id_fk:
        'FOREIGN KEY ("workspace_id") REFERENCES "allov"."workspaces"("id") ON DELETE cascade ON UPDATE no action',
    },
  },
  api_keys: {
    columns: {
      id: 'uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL',
      workspace_id: 'uuid NOT NULL',
      name: 'text NOT NULL',
      prefix: 'text NOT NULL',
      secret_hash: 'text NOT NULL',
      scopes: 'text[] NOT NULL',
      last_used_at: 'timestamp with time zone',
      revoked_at: 'timestamp with time zone',
      created_by: 'uuid',
      created_at: 'timestamp with time zone DEFAULT now() NOT NULL',
      expires_at: 'timestamp with time zone',
      created_by_key: 'uuid',
    },
    constraints: {
      api_keys_workspace_id_workspaces_id_fk:
        'FOREIGN KEY ("workspace_id") REFERENCES "allov"."workspaces"("id") ON DELETE cascade ON UPDATE no action',
      api_keys_created_by_users_id_fk:
        'FOREIGN KEY ("created_by") REFERENCES "allov"."users"("id") ON DELETE set null ON UPDATE no action',
    },
  },
  messages: {
    columns: {
      id: 'uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL',
      workspace_id: 'uuid NOT NULL',
      session_id: 'uuid NOT NULL',
      direction: 'text NOT NULL',
      chat_id: 'text NOT NULL',
      type: 'text NOT NULL',
      text: 'text',
      media_ref: 'text',
      media_data: 'bytea',
      media_mimetype: 'text',
      media_filename: 'text',
      provider_message_id: 'text',
      status: 'text NOT NULL',
      error: 'text',
      idempotency_key: 'text',
      idempotency_hash: 'text',
      created_at: 'timestamp with time zone DEFAULT now() NOT NULL',
      sent_at: 'timestamp with time zone',
      delivered_at: 'timestamp with time zone',
      read_at: 'timestamp with time zone',
      updated_at: 'timestamp with time zone DEFAULT now() NOT NULL',
      quoted_provider_id: 'text',
      emoji: 'text',
      sender: 'text',
      meta: 'jsonb',
      media_info: 'jsonb',
      media_size: 'integer',
      simulate: 'boolean DEFAULT true NOT NULL',
      edited_at: 'timestamp with time zone',
      deleted_at: 'timestamp with time zone',
      media_key: 'text',
      media_note: 'text',
      sender_name: 'text',
      quoted: 'jsonb',
    },
    constraints: {
      messages_direction_check: "CHECK (\"direction\" IN ('inbound','outbound'))",
      messages_status_check: "CHECK (\"status\" IN ('queued','sent','delivered','read','failed'))",
      messages_workspace_id_workspaces_id_fk:
        'FOREIGN KEY ("workspace_id") REFERENCES "allov"."workspaces"("id") ON DELETE cascade ON UPDATE no action',
      messages_session_id_sessions_id_fk:
        'FOREIGN KEY ("session_id") REFERENCES "allov"."sessions"("id") ON DELETE cascade ON UPDATE no action',
    },
  },
  webhook_endpoints: {
    columns: {
      id: 'uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL',
      workspace_id: 'uuid NOT NULL',
      url: 'text NOT NULL',
      secret: 'text NOT NULL',
      event_types: 'text[] NOT NULL',
      active: 'boolean DEFAULT true NOT NULL',
      created_by: 'uuid',
      created_at: 'timestamp with time zone DEFAULT now() NOT NULL',
      updated_at: 'timestamp with time zone DEFAULT now() NOT NULL',
      session_id: 'uuid',
    },
    constraints: {
      webhook_endpoints_workspace_id_workspaces_id_fk:
        'FOREIGN KEY ("workspace_id") REFERENCES "allov"."workspaces"("id") ON DELETE cascade ON UPDATE no action',
      webhook_endpoints_created_by_users_id_fk:
        'FOREIGN KEY ("created_by") REFERENCES "allov"."users"("id") ON DELETE set null ON UPDATE no action',
      webhook_endpoints_session_id_sessions_id_fk:
        'FOREIGN KEY ("session_id") REFERENCES "allov"."sessions"("id") ON DELETE cascade ON UPDATE no action',
    },
  },
  webhook_deliveries: {
    columns: {
      id: 'uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL',
      workspace_id: 'uuid NOT NULL',
      endpoint_id: 'uuid NOT NULL',
      event_id: 'uuid NOT NULL',
      event_type: 'text NOT NULL',
      payload: 'jsonb',
      status: "text DEFAULT 'pending' NOT NULL",
      attempts: 'integer DEFAULT 0 NOT NULL',
      next_attempt_at: 'timestamp with time zone',
      last_status_code: 'integer',
      last_error: 'text',
      created_at: 'timestamp with time zone DEFAULT now() NOT NULL',
      delivered_at: 'timestamp with time zone',
      updated_at: 'timestamp with time zone DEFAULT now() NOT NULL',
    },
    constraints: {
      webhook_deliveries_status_check: "CHECK (\"status\" IN ('pending','delivered','failed'))",
      webhook_deliveries_workspace_id_workspaces_id_fk:
        'FOREIGN KEY ("workspace_id") REFERENCES "allov"."workspaces"("id") ON DELETE cascade ON UPDATE no action',
      webhook_deliveries_endpoint_id_webhook_endpoints_id_fk:
        'FOREIGN KEY ("endpoint_id") REFERENCES "allov"."webhook_endpoints"("id") ON DELETE cascade ON UPDATE no action',
    },
  },
  workspace_settings: {
    columns: {
      workspace_id: 'uuid PRIMARY KEY NOT NULL',
      data: "jsonb DEFAULT '{}'::jsonb NOT NULL",
      secrets: "jsonb DEFAULT '{}'::jsonb NOT NULL",
      updated_at: 'timestamp with time zone DEFAULT now() NOT NULL',
    },
    constraints: {
      workspace_settings_workspace_id_workspaces_id_fk:
        'FOREIGN KEY ("workspace_id") REFERENCES "allov"."workspaces"("id") ON DELETE cascade ON UPDATE no action',
    },
  },
  metrics_hourly: {
    columns: {
      workspace_id: 'uuid NOT NULL',
      session_id: 'uuid NOT NULL',
      hour: 'timestamp with time zone NOT NULL',
      sent: 'integer DEFAULT 0 NOT NULL',
      received: 'integer DEFAULT 0 NOT NULL',
      delivered: 'integer DEFAULT 0 NOT NULL',
      read: 'integer DEFAULT 0 NOT NULL',
      failed: 'integer DEFAULT 0 NOT NULL',
      webhooks_ok: 'integer DEFAULT 0 NOT NULL',
      webhooks_failed: 'integer DEFAULT 0 NOT NULL',
      connected_seconds: 'integer DEFAULT 0 NOT NULL',
    },
    constraints: {
      metrics_hourly_workspace_id_session_id_hour_pk:
        'PRIMARY KEY("workspace_id","session_id","hour")',
      metrics_hourly_workspace_id_workspaces_id_fk:
        'FOREIGN KEY ("workspace_id") REFERENCES "allov"."workspaces"("id") ON DELETE cascade ON UPDATE no action',
    },
  },
  chats: {
    columns: {
      session_id: 'uuid NOT NULL',
      chat_id: 'text NOT NULL',
      workspace_id: 'uuid NOT NULL',
      name: 'text',
      is_group: 'boolean DEFAULT false NOT NULL',
      last_text: 'text',
      last_type: 'text',
      last_direction: 'text',
      last_at: 'timestamp with time zone NOT NULL',
      unread: 'integer DEFAULT 0 NOT NULL',
      message_count: 'integer DEFAULT 0 NOT NULL',
      paused_until: 'timestamp with time zone',
      member_count: 'integer',
      info_checked_at: 'timestamp with time zone',
    },
    constraints: {
      chats_session_id_chat_id_pk: 'PRIMARY KEY("session_id","chat_id")',
      chats_session_id_sessions_id_fk:
        'FOREIGN KEY ("session_id") REFERENCES "allov"."sessions"("id") ON DELETE cascade ON UPDATE no action',
      chats_workspace_id_workspaces_id_fk:
        'FOREIGN KEY ("workspace_id") REFERENCES "allov"."workspaces"("id") ON DELETE cascade ON UPDATE no action',
    },
  },
  session_contacts: {
    columns: {
      session_id: 'uuid NOT NULL',
      jid: 'text NOT NULL',
      workspace_id: 'uuid NOT NULL',
      name: 'text',
      seen_at: 'timestamp with time zone DEFAULT now() NOT NULL',
    },
    constraints: {
      session_contacts_session_id_jid_pk: 'PRIMARY KEY("session_id","jid")',
      session_contacts_session_id_sessions_id_fk:
        'FOREIGN KEY ("session_id") REFERENCES "allov"."sessions"("id") ON DELETE cascade ON UPDATE no action',
      session_contacts_workspace_id_workspaces_id_fk:
        'FOREIGN KEY ("workspace_id") REFERENCES "allov"."workspaces"("id") ON DELETE cascade ON UPDATE no action',
    },
  },
  resend_store: {
    columns: {
      session_id: 'uuid NOT NULL',
      provider_message_id: 'text NOT NULL',
      workspace_id: 'uuid NOT NULL',
      payload: 'text NOT NULL',
      created_at: 'timestamp with time zone DEFAULT now() NOT NULL',
    },
    constraints: {
      resend_store_session_id_provider_message_id_pk:
        'PRIMARY KEY("session_id","provider_message_id")',
      resend_store_session_id_sessions_id_fk:
        'FOREIGN KEY ("session_id") REFERENCES "allov"."sessions"("id") ON DELETE cascade ON UPDATE no action',
      resend_store_workspace_id_workspaces_id_fk:
        'FOREIGN KEY ("workspace_id") REFERENCES "allov"."workspaces"("id") ON DELETE cascade ON UPDATE no action',
    },
  },
  statuses: {
    columns: {
      id: 'uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL',
      workspace_id: 'uuid NOT NULL',
      session_id: 'uuid NOT NULL',
      provider_message_id: 'text NOT NULL',
      sender_jid: 'text NOT NULL',
      sender_name: 'text',
      type: 'text NOT NULL',
      text: 'text',
      mimetype: 'text',
      storage_key: 'text',
      size: 'integer',
      posted_at: 'timestamp with time zone NOT NULL',
      expires_at: 'timestamp with time zone NOT NULL',
      failure: 'text',
    },
    constraints: {
      statuses_workspace_id_workspaces_id_fk:
        'FOREIGN KEY ("workspace_id") REFERENCES "allov"."workspaces"("id") ON DELETE cascade ON UPDATE no action',
      statuses_session_id_sessions_id_fk:
        'FOREIGN KEY ("session_id") REFERENCES "allov"."sessions"("id") ON DELETE cascade ON UPDATE no action',
    },
  },
  flows: {
    columns: {
      id: 'uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL',
      workspace_id: 'uuid NOT NULL',
      name: 'text NOT NULL',
      description: "text DEFAULT '' NOT NULL",
      scope: "text DEFAULT 'all' NOT NULL",
      session_id: 'uuid',
      draft: 'jsonb NOT NULL',
      published: 'jsonb',
      published_at: 'timestamp with time zone',
      version: 'integer DEFAULT 0 NOT NULL',
      trigger_type: 'text',
      settings: "jsonb DEFAULT '{}'::jsonb NOT NULL",
      webhook_token_hash: 'text',
      archived_at: 'timestamp with time zone',
      created_by: 'uuid',
      created_at: 'timestamp with time zone DEFAULT now() NOT NULL',
      updated_at: 'timestamp with time zone DEFAULT now() NOT NULL',
      created_via: 'text',
    },
    constraints: {
      flows_workspace_id_workspaces_id_fk:
        'FOREIGN KEY ("workspace_id") REFERENCES "allov"."workspaces"("id") ON DELETE cascade ON UPDATE no action',
      flows_session_id_sessions_id_fk:
        'FOREIGN KEY ("session_id") REFERENCES "allov"."sessions"("id") ON DELETE set null ON UPDATE no action',
    },
  },
  flow_executions: {
    columns: {
      id: 'uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL',
      workspace_id: 'uuid NOT NULL',
      flow_id: 'uuid NOT NULL',
      kind: 'text NOT NULL',
      status: 'text NOT NULL',
      trigger_label: "text DEFAULT '' NOT NULL",
      session_id: 'uuid',
      started_at: 'timestamp with time zone NOT NULL',
      finished_at: 'timestamp with time zone',
      duration_ms: 'integer',
      error_message: 'text',
      detail: 'jsonb NOT NULL',
      run_id: 'text',
      source_run_id: 'text',
    },
    constraints: {
      flow_executions_workspace_id_workspaces_id_fk:
        'FOREIGN KEY ("workspace_id") REFERENCES "allov"."workspaces"("id") ON DELETE cascade ON UPDATE no action',
      flow_executions_flow_id_flows_id_fk:
        'FOREIGN KEY ("flow_id") REFERENCES "allov"."flows"("id") ON DELETE cascade ON UPDATE no action',
    },
  },
  flow_runs: {
    columns: {
      id: 'uuid PRIMARY KEY NOT NULL',
      workspace_id: 'uuid NOT NULL',
      flow_id: 'uuid NOT NULL',
      instance_id: 'text NOT NULL',
      started_at: 'timestamp with time zone NOT NULL',
      deadline_at: 'timestamp with time zone NOT NULL',
      heartbeat_at: 'timestamp with time zone NOT NULL',
      wait_chat_id: 'text',
      wait_node_id: 'text',
      wait_expires_at: 'timestamp with time zone',
    },
    constraints: {
      flow_runs_workspace_id_workspaces_id_fk:
        'FOREIGN KEY ("workspace_id") REFERENCES "allov"."workspaces"("id") ON DELETE cascade ON UPDATE no action',
      flow_runs_flow_id_flows_id_fk:
        'FOREIGN KEY ("flow_id") REFERENCES "allov"."flows"("id") ON DELETE cascade ON UPDATE no action',
    },
  },
  flow_jobs: {
    columns: {
      seq: 'integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "allov"."flow_jobs_seq_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1)',
      workspace_id: 'uuid NOT NULL',
      flow_id: 'uuid NOT NULL',
      dedupe_key: 'text NOT NULL',
      session_id: 'uuid',
      chat_key: 'text',
      payload: 'jsonb NOT NULL',
      created_at: 'timestamp with time zone DEFAULT now() NOT NULL',
      claimed_at: 'timestamp with time zone',
      claimed_by: 'text',
    },
    constraints: {
      flow_jobs_workspace_id_workspaces_id_fk:
        'FOREIGN KEY ("workspace_id") REFERENCES "allov"."workspaces"("id") ON DELETE cascade ON UPDATE no action',
      flow_jobs_flow_id_flows_id_fk:
        'FOREIGN KEY ("flow_id") REFERENCES "allov"."flows"("id") ON DELETE cascade ON UPDATE no action',
    },
  },
  flow_memory: {
    columns: {
      workspace_id: 'uuid NOT NULL',
      owner: 'text NOT NULL',
      namespace: 'text NOT NULL',
      key: 'text NOT NULL',
      value: 'jsonb NOT NULL',
      session_id: 'uuid',
      flow_id: 'uuid',
      expires_at: 'timestamp with time zone NOT NULL',
      updated_at: 'timestamp with time zone DEFAULT now() NOT NULL',
    },
    constraints: {
      flow_memory_workspace_id_owner_namespace_key_pk:
        'PRIMARY KEY("workspace_id","owner","namespace","key")',
      flow_memory_workspace_id_workspaces_id_fk:
        'FOREIGN KEY ("workspace_id") REFERENCES "allov"."workspaces"("id") ON DELETE cascade ON UPDATE no action',
      flow_memory_session_id_sessions_id_fk:
        'FOREIGN KEY ("session_id") REFERENCES "allov"."sessions"("id") ON DELETE cascade ON UPDATE no action',
      flow_memory_flow_id_flows_id_fk:
        'FOREIGN KEY ("flow_id") REFERENCES "allov"."flows"("id") ON DELETE cascade ON UPDATE no action',
    },
  },
  flow_metrics_hourly: {
    columns: {
      workspace_id: 'uuid NOT NULL',
      flow_id: 'uuid NOT NULL',
      hour: 'timestamp with time zone NOT NULL',
      started: 'integer DEFAULT 0 NOT NULL',
      succeeded: 'integer DEFAULT 0 NOT NULL',
      failed: 'integer DEFAULT 0 NOT NULL',
      timed_out: 'integer DEFAULT 0 NOT NULL',
      reports_sent: 'integer DEFAULT 0 NOT NULL',
      reports_failed: 'integer DEFAULT 0 NOT NULL',
    },
    constraints: {
      flow_metrics_hourly_flow_id_hour_pk: 'PRIMARY KEY("flow_id","hour")',
      flow_metrics_hourly_workspace_id_workspaces_id_fk:
        'FOREIGN KEY ("workspace_id") REFERENCES "allov"."workspaces"("id") ON DELETE cascade ON UPDATE no action',
      flow_metrics_hourly_flow_id_flows_id_fk:
        'FOREIGN KEY ("flow_id") REFERENCES "allov"."flows"("id") ON DELETE cascade ON UPDATE no action',
    },
  },
  member_accounts: {
    columns: {
      user_id: 'uuid PRIMARY KEY NOT NULL',
      must_change_password: 'boolean DEFAULT false NOT NULL',
      created_by: 'uuid',
      password_changed_at: 'timestamp with time zone',
    },
    constraints: {
      member_accounts_user_id_users_id_fk:
        'FOREIGN KEY ("user_id") REFERENCES "allov"."users"("id") ON DELETE cascade ON UPDATE no action',
      member_accounts_created_by_users_id_fk:
        'FOREIGN KEY ("created_by") REFERENCES "allov"."users"("id") ON DELETE set null ON UPDATE no action',
    },
  },
  flow_last_runs: {
    columns: {
      flow_id: 'uuid PRIMARY KEY NOT NULL',
      workspace_id: 'uuid NOT NULL',
      last_at: 'timestamp with time zone NOT NULL',
      last_status: 'text NOT NULL',
      last_message: 'text',
      failed_at: 'timestamp with time zone',
      failed_message: 'text',
    },
    constraints: {
      flow_last_runs_flow_id_flows_id_fk:
        'FOREIGN KEY ("flow_id") REFERENCES "allov"."flows"("id") ON DELETE cascade ON UPDATE no action',
      flow_last_runs_workspace_id_workspaces_id_fk:
        'FOREIGN KEY ("workspace_id") REFERENCES "allov"."workspaces"("id") ON DELETE cascade ON UPDATE no action',
    },
  },
  flow_watchers: {
    columns: {
      flow_id: 'uuid PRIMARY KEY NOT NULL',
      until: 'timestamp with time zone NOT NULL',
    },
    constraints: {
      flow_watchers_flow_id_flows_id_fk:
        'FOREIGN KEY ("flow_id") REFERENCES "allov"."flows"("id") ON DELETE cascade ON UPDATE no action',
    },
  },
  flow_progress: {
    columns: {
      run_id: 'uuid PRIMARY KEY NOT NULL',
      workspace_id: 'uuid NOT NULL',
      flow_id: 'uuid NOT NULL',
      mode: 'text NOT NULL',
      state: "text DEFAULT 'running' NOT NULL",
      reason: 'text',
      steps: "jsonb DEFAULT '[]'::jsonb NOT NULL",
      updated_at: 'timestamp with time zone DEFAULT now() NOT NULL',
    },
    constraints: {
      flow_progress_flow_id_flows_id_fk:
        'FOREIGN KEY ("flow_id") REFERENCES "allov"."flows"("id") ON DELETE cascade ON UPDATE no action',
      flow_progress_workspace_id_workspaces_id_fk:
        'FOREIGN KEY ("workspace_id") REFERENCES "allov"."workspaces"("id") ON DELETE cascade ON UPDATE no action',
    },
  },
  view_once_captures: {
    columns: {
      id: 'uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL',
      workspace_id: 'uuid NOT NULL',
      session_id: 'uuid NOT NULL',
      provider_message_id: 'text NOT NULL',
      chat_id: 'text NOT NULL',
      sender_jid: 'text NOT NULL',
      sender_name: 'text',
      kind: 'text NOT NULL',
      caption: 'text',
      mimetype: 'text',
      storage_key: 'text',
      size: 'integer',
      received_at: 'timestamp with time zone NOT NULL',
      expires_at: 'timestamp with time zone NOT NULL',
      failure: 'text',
    },
    constraints: {
      view_once_captures_workspace_id_workspaces_id_fk:
        'FOREIGN KEY ("workspace_id") REFERENCES "allov"."workspaces"("id") ON DELETE cascade ON UPDATE no action',
      view_once_captures_session_id_sessions_id_fk:
        'FOREIGN KEY ("session_id") REFERENCES "allov"."sessions"("id") ON DELETE cascade ON UPDATE no action',
    },
  },
  contacts: {
    columns: {
      session_id: 'uuid NOT NULL',
      canonical_id: 'text NOT NULL',
      workspace_id: 'uuid NOT NULL',
      phone: 'text',
      lid: 'text',
      saved_name: 'text',
      push_name: 'text',
      group_subject: 'text',
      group_member_count: 'integer',
      updated_at: 'timestamp with time zone DEFAULT now() NOT NULL',
    },
    constraints: {
      contacts_session_id_canonical_id_pk: 'PRIMARY KEY("session_id","canonical_id")',
      contacts_session_id_sessions_id_fk:
        'FOREIGN KEY ("session_id") REFERENCES "allov"."sessions"("id") ON DELETE cascade ON UPDATE no action',
      contacts_workspace_id_workspaces_id_fk:
        'FOREIGN KEY ("workspace_id") REFERENCES "allov"."workspaces"("id") ON DELETE cascade ON UPDATE no action',
    },
  },
  status_schedules: {
    columns: {
      id: 'uuid PRIMARY KEY DEFAULT gen_random_uuid()',
      workspace_id: 'uuid NOT NULL',
      session_id: 'uuid NOT NULL',
      type: 'text NOT NULL',
      text: 'text NOT NULL',
      background: 'text NOT NULL',
      storage_key: 'text',
      mimetype: 'text',
      run_at: 'timestamptz NOT NULL',
      total: 'integer NOT NULL',
      done: 'integer NOT NULL DEFAULT 0',
      state: "text NOT NULL DEFAULT 'scheduled'",
      failure: 'text',
      created_at: 'timestamptz NOT NULL DEFAULT now()',
    },
    constraints: {},
  },
  scheduled_messages: {
    columns: {
      id: 'uuid PRIMARY KEY DEFAULT gen_random_uuid()',
      workspace_id: 'uuid NOT NULL',
      session_id: 'uuid NOT NULL',
      chat_id: 'text NOT NULL',
      text: 'text NOT NULL',
      run_at: 'timestamptz NOT NULL',
      state: "text NOT NULL DEFAULT 'scheduled'",
      failure: 'text',
      message_id: 'uuid',
      created_at: 'timestamptz NOT NULL DEFAULT now()',
      file_data: 'text',
      file_name: 'text',
      mimetype: 'text',
      file_bytes: 'integer NOT NULL DEFAULT 0',
    },
    constraints: {},
  },
};

export const indexes: Schema['indexes'] = {
  workspace_members_user_idx:
    'CREATE INDEX "workspace_members_user_idx" ON "allov"."workspace_members" USING btree ("user_id")',
  auth_sessions_token_hash_idx:
    'CREATE UNIQUE INDEX "auth_sessions_token_hash_idx" ON "allov"."auth_sessions" USING btree ("token_hash")',
  auth_sessions_expires_at_idx:
    'CREATE INDEX "auth_sessions_expires_at_idx" ON "allov"."auth_sessions" USING btree ("expires_at")',
  auth_sessions_user_idx:
    'CREATE INDEX "auth_sessions_user_idx" ON "allov"."auth_sessions" USING btree ("user_id")',
  audit_logs_workspace_created_idx:
    'CREATE INDEX "audit_logs_workspace_created_idx" ON "allov"."audit_logs" USING btree ("workspace_id","created_at" DESC NULLS LAST)',
  audit_logs_created_idx:
    'CREATE INDEX "audit_logs_created_idx" ON "allov"."audit_logs" USING btree ("created_at")',
  sessions_workspace_name_idx:
    'CREATE UNIQUE INDEX "sessions_workspace_name_idx" ON "allov"."sessions" USING btree ("workspace_id",lower("name"))',
  sessions_workspace_idx:
    'CREATE INDEX "sessions_workspace_idx" ON "allov"."sessions" USING btree ("workspace_id")',
  session_credentials_session_idx:
    'CREATE INDEX "session_credentials_session_idx" ON "allov"."session_credentials" USING btree ("session_id")',
  session_leases_expires_idx:
    'CREATE INDEX "session_leases_expires_idx" ON "allov"."session_leases" USING btree ("expires_at")',
  session_events_session_at_idx:
    'CREATE INDEX "session_events_session_at_idx" ON "allov"."session_events" USING btree ("session_id","at" DESC NULLS LAST)',
  session_events_at_idx:
    'CREATE INDEX "session_events_at_idx" ON "allov"."session_events" USING btree ("at")',
  api_keys_prefix_idx:
    'CREATE UNIQUE INDEX "api_keys_prefix_idx" ON "allov"."api_keys" USING btree ("prefix")',
  api_keys_workspace_idx:
    'CREATE INDEX "api_keys_workspace_idx" ON "allov"."api_keys" USING btree ("workspace_id")',
  messages_workspace_created_idx:
    'CREATE INDEX "messages_workspace_created_idx" ON "allov"."messages" USING btree ("workspace_id","created_at" DESC NULLS LAST)',
  messages_session_chat_idx:
    'CREATE INDEX "messages_session_chat_idx" ON "allov"."messages" USING btree ("session_id","chat_id","created_at" DESC NULLS LAST)',
  messages_queued_idx:
    'CREATE INDEX "messages_queued_idx" ON "allov"."messages" USING btree ("session_id","created_at") WHERE "status" = \'queued\' AND "direction" = \'outbound\'',
  messages_provider_id_idx:
    'CREATE UNIQUE INDEX "messages_provider_id_idx" ON "allov"."messages" USING btree ("session_id","direction","provider_message_id") WHERE "provider_message_id" IS NOT NULL',
  messages_idempotency_idx:
    'CREATE UNIQUE INDEX "messages_idempotency_idx" ON "allov"."messages" USING btree ("workspace_id","idempotency_key") WHERE "idempotency_key" IS NOT NULL',
  messages_created_idx:
    'CREATE INDEX "messages_created_idx" ON "allov"."messages" USING btree ("created_at")',
  webhook_endpoints_workspace_idx:
    'CREATE INDEX "webhook_endpoints_workspace_idx" ON "allov"."webhook_endpoints" USING btree ("workspace_id")',
  webhook_deliveries_due_idx:
    'CREATE INDEX "webhook_deliveries_due_idx" ON "allov"."webhook_deliveries" USING btree ("next_attempt_at") WHERE "status" = \'pending\'',
  webhook_deliveries_workspace_idx:
    'CREATE INDEX "webhook_deliveries_workspace_idx" ON "allov"."webhook_deliveries" USING btree ("workspace_id","created_at" DESC NULLS LAST)',
  webhook_deliveries_endpoint_idx:
    'CREATE INDEX "webhook_deliveries_endpoint_idx" ON "allov"."webhook_deliveries" USING btree ("endpoint_id","created_at" DESC NULLS LAST)',
  metrics_hourly_workspace_hour_idx:
    'CREATE INDEX "metrics_hourly_workspace_hour_idx" ON "allov"."metrics_hourly" USING btree ("workspace_id","hour")',
  chats_session_last_idx:
    'CREATE INDEX "chats_session_last_idx" ON "allov"."chats" USING btree ("session_id","last_at" DESC NULLS LAST)',
  chats_last_idx: 'CREATE INDEX "chats_last_idx" ON "allov"."chats" USING btree ("last_at")',
  session_contacts_seen_idx:
    'CREATE INDEX "session_contacts_seen_idx" ON "allov"."session_contacts" USING btree ("seen_at")',
  resend_store_created_idx:
    'CREATE INDEX "resend_store_created_idx" ON "allov"."resend_store" USING btree ("created_at")',
  statuses_provider_id_idx:
    'CREATE UNIQUE INDEX "statuses_provider_id_idx" ON "allov"."statuses" USING btree ("session_id","provider_message_id")',
  statuses_workspace_posted_idx:
    'CREATE INDEX "statuses_workspace_posted_idx" ON "allov"."statuses" USING btree ("workspace_id","posted_at" DESC NULLS LAST)',
  statuses_expires_idx:
    'CREATE INDEX "statuses_expires_idx" ON "allov"."statuses" USING btree ("expires_at")',
  flows_workspace_idx:
    'CREATE INDEX "flows_workspace_idx" ON "allov"."flows" USING btree ("workspace_id","archived_at")',
  flows_published_idx:
    'CREATE INDEX "flows_published_idx" ON "allov"."flows" USING btree ("workspace_id","trigger_type")',
  flow_executions_flow_idx:
    'CREATE INDEX "flow_executions_flow_idx" ON "allov"."flow_executions" USING btree ("flow_id","kind","started_at" DESC NULLS LAST)',
  flow_runs_flow_idx:
    'CREATE INDEX "flow_runs_flow_idx" ON "allov"."flow_runs" USING btree ("flow_id")',
  flow_runs_heartbeat_idx:
    'CREATE INDEX "flow_runs_heartbeat_idx" ON "allov"."flow_runs" USING btree ("heartbeat_at")',
  flow_jobs_dedupe_idx:
    'CREATE UNIQUE INDEX "flow_jobs_dedupe_idx" ON "allov"."flow_jobs" USING btree ("flow_id","dedupe_key")',
  flow_jobs_claim_idx:
    'CREATE INDEX "flow_jobs_claim_idx" ON "allov"."flow_jobs" USING btree ("claimed_at","seq")',
  flow_memory_expires_idx:
    'CREATE INDEX "flow_memory_expires_idx" ON "allov"."flow_memory" USING btree ("expires_at")',
  flow_metrics_workspace_hour_idx:
    'CREATE INDEX "flow_metrics_workspace_hour_idx" ON "allov"."flow_metrics_hourly" USING btree ("workspace_id","hour")',
  flow_last_runs_workspace_idx:
    'CREATE INDEX "flow_last_runs_workspace_idx" ON "allov"."flow_last_runs" USING btree ("workspace_id","failed_at")',
  flow_progress_flow_idx:
    'CREATE INDEX "flow_progress_flow_idx" ON "allov"."flow_progress" USING btree ("flow_id","updated_at")',
  view_once_provider_id_idx:
    'CREATE UNIQUE INDEX "view_once_provider_id_idx" ON "allov"."view_once_captures" USING btree ("session_id","provider_message_id")',
  view_once_workspace_received_idx:
    'CREATE INDEX "view_once_workspace_received_idx" ON "allov"."view_once_captures" USING btree ("workspace_id","received_at" DESC NULLS LAST)',
  view_once_expires_idx:
    'CREATE INDEX "view_once_expires_idx" ON "allov"."view_once_captures" USING btree ("expires_at")',
  contacts_session_lid_idx:
    'CREATE INDEX "contacts_session_lid_idx" ON "allov"."contacts" USING btree ("session_id","lid")',
  contacts_updated_idx:
    'CREATE INDEX "contacts_updated_idx" ON "allov"."contacts" USING btree ("updated_at")',
  messages_media_key_idx:
    'CREATE INDEX "messages_media_key_idx" ON "allov"."messages" USING btree ("workspace_id","created_at") WHERE "allov"."messages"."media_key" IS NOT NULL',
  flow_executions_run_idx:
    'CREATE INDEX IF NOT EXISTS "flow_executions_run_idx" ON "allov"."flow_executions" USING btree ("workspace_id","run_id")',
  flow_executions_source_run_idx:
    'CREATE INDEX IF NOT EXISTS "flow_executions_source_run_idx" ON "allov"."flow_executions" USING btree ("workspace_id","source_run_id")',
  scheduled_messages_due:
    'CREATE INDEX "scheduled_messages_due" ON "allov"."scheduled_messages" ("state", "run_at")',
};

tables['guest_invites'] = {
  columns: {
    id: 'uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL',
    workspace_id: 'uuid NOT NULL',
    user_id: 'uuid NOT NULL',
    label: 'text NOT NULL',
    code_hash: 'text NOT NULL',
    created_by: 'uuid',
    expires_at: 'timestamp with time zone NOT NULL',
    created_at: 'timestamp with time zone DEFAULT now() NOT NULL',
    last_seen_at: 'timestamp with time zone',
    revoked_at: 'timestamp with time zone',
  },
  constraints: {
    guest_invites_workspace_id_workspaces_id_fk:
      'FOREIGN KEY ("workspace_id") REFERENCES "allov"."workspaces"("id") ON DELETE cascade',
    guest_invites_user_id_users_id_fk:
      'FOREIGN KEY ("user_id") REFERENCES "allov"."users"("id") ON DELETE cascade',
    guest_invites_created_by_users_id_fk:
      'FOREIGN KEY ("created_by") REFERENCES "allov"."users"("id") ON DELETE set null',
  },
};
indexes['guest_invites_code_idx'] =
  'CREATE UNIQUE INDEX "guest_invites_code_idx" ON "allov"."guest_invites" USING btree ("code_hash")';
indexes['guest_invites_workspace_idx'] =
  'CREATE INDEX "guest_invites_workspace_idx" ON "allov"."guest_invites" USING btree ("workspace_id","expires_at")';

/* ---------- Section B: one-time steps. Ids are permanent; never edit an applied step. ---------- */
export const steps: readonly Step[] = [
  {
    // Only acts on a database that stopped before the old migration 0006.
    id: '2026-12-backfill-contacts',
    sql: `do $$
declare done int := 0; moved bigint := 0;
begin
  if to_regclass('allov.__drizzle_migrations') is not null then
    execute 'select count(*) from allov.__drizzle_migrations' into done;
  end if;
  if done between 1 and 6 then
    insert into allov.contacts (session_id, canonical_id, workspace_id, phone, saved_name, updated_at)
    select session_id, jid, workspace_id,
      case when jid like '%@s.whatsapp.net' then split_part(jid, '@', 1) end, name, seen_at
    from allov.session_contacts on conflict do nothing;
    get diagnostics moved = row_count;
  end if;
  raise notice 'contacts backfilled: % rows', moved;
end $$`,
  },
  {
    // Release 1.2.0 dropped these unused columns and this index. A database that never saw that
    // release still has them. Both columns were only ever read by code that no longer exists.
    id: '2026-12-drop-legacy-send-columns',
    sql: `alter table allov.messages drop column if exists send_class, drop column if exists fingerprint;
drop index if exists allov.messages_session_created_idx`,
  },
  {
    // Relaxes a constraint only. No data changes.
    id: '2026-12-webhook-payload-nullable',
    sql: `alter table allov.webhook_deliveries alter column payload drop not null`,
  },
  {
    // Release 1.7.0: gives keys:manage to the one active key named "MCP GATEWAY". With no match,
    // or more than one, nothing changes. Running it again changes nothing.
    id: '2026-12-grant-mcp-gateway-keys-manage',
    sql: `do $$
declare matches int := 0;
begin
  select count(*) into matches from allov.api_keys
    where name = 'MCP GATEWAY' and revoked_at is null and (expires_at is null or expires_at > now());
  if matches <> 1 then
    raise notice 'keys:manage NOT granted: % active keys are named MCP GATEWAY, expected exactly 1', matches;
    return;
  end if;
  with changed as (
    update allov.api_keys set scopes = array_append(scopes, 'keys:manage')
      where name = 'MCP GATEWAY' and revoked_at is null and (expires_at is null or expires_at > now())
        and not ('keys:manage' = any(scopes))
      returning id, workspace_id
  )
  insert into allov.audit_logs (workspace_id, action, target_type, target_id, metadata)
    select workspace_id, 'api_key.scope_granted', 'api_key', id::text,
      '{"actor":"system","scope":"keys:manage","name":"MCP GATEWAY"}'::jsonb from changed;
  raise notice 'keys:manage granted to the key named MCP GATEWAY';
end $$`,
  },
];

export const schema: Schema = { enums, tables, indexes, steps };

export interface SyncResult {
  applied: string[];
  drift: string[];
}

const checksum = (step: Step) => createHash('sha256').update(step.sql).digest('hex');

async function transaction(client: PoolClient, label: string, work: () => Promise<void>) {
  await client.query('begin');
  try {
    await work();
    await client.query('commit');
  } catch (err) {
    await client.query('rollback').catch(() => undefined);
    const code = (err as { code?: string }).code ?? '';
    // Broken connections are passed on unchanged so that the caller retries.
    if (!/^[0-9A-Z]{5}$/.test(code) || /^(08|53|57P)/.test(code)) throw err;
    throw new MigrationError(`Database schema step "${label}" failed: ${(err as Error).message}`);
  }
}

async function names(client: PoolClient, sql: string): Promise<Set<string>> {
  const result = await client.query<{ n: string }>(sql);
  return new Set(result.rows.map((row) => row.n));
}

/** Enum values cannot always be added inside a transaction, so each is added on its own. */
async function syncEnums(client: PoolClient, target: Schema, applied: string[]) {
  for (const [name, values] of Object.entries(target.enums)) {
    const have = await names(
      client,
      `select e.enumlabel as n from pg_enum e join pg_type t on t.oid = e.enumtypid
       join pg_namespace s on s.oid = t.typnamespace
       where s.nspname = 'allov' and t.typname = '${name}'`,
    );
    const quoted = values.map((value) => `'${value}'`);
    if (have.size === 0) {
      await client.query(`create type allov."${name}" as enum (${quoted.join(', ')})`);
      applied.push(`type ${name}`);
      continue;
    }
    for (const value of values.filter((v) => !have.has(v))) {
      await client.query(`alter type allov."${name}" add value if not exists '${value}'`);
      applied.push(`value ${name}.${value}`);
    }
  }
}

async function createMissing(client: PoolClient, target: Schema, applied: string[]) {
  const columns = await names(
    client,
    `select table_name || '.' || column_name as n from information_schema.columns
     where table_schema = 'allov'`,
  );
  const tableNames = await names(
    client,
    `select tablename as n from pg_tables where schemaname = 'allov'`,
  );
  for (const [table, spec] of Object.entries(target.tables)) {
    if (!tableNames.has(table)) {
      const body = [
        ...Object.entries(spec.columns).map(([name, type]) => `"${name}" ${type}`),
        ...Object.entries(spec.constraints ?? {})
          .filter(([, rule]) => !rule.startsWith('FOREIGN KEY'))
          .map(([name, rule]) => `constraint "${name}" ${rule}`),
      ];
      await client.query(`create table allov."${table}" (${body.join(', ')})`);
      applied.push(`table ${table}`);
      continue;
    }
    for (const [name, type] of Object.entries(spec.columns)) {
      if (columns.has(`${table}.${name}`)) continue;
      const needsBackfill = /NOT NULL/i.test(type) && !/DEFAULT|GENERATED/i.test(type);
      const add = needsBackfill ? type.replace(/\s*NOT NULL/i, '') : type;
      await client.query(`alter table allov."${table}" add column "${name}" ${add}`);
      if (needsBackfill) {
        const fill = spec.backfill?.[name];
        if (fill) await client.query(`update allov."${table}" set "${name}" = ${fill}`);
        await client.query(`alter table allov."${table}" alter column "${name}" set not null`);
      }
      applied.push(`column ${table}.${name}`);
    }
  }
  // Constraints come after all tables exist, so foreign keys can point anywhere.
  const constraints = await names(
    client,
    `select c.conname as n from pg_constraint c join pg_namespace s on s.oid = c.connamespace
     where s.nspname = 'allov'`,
  );
  for (const [table, spec] of Object.entries(target.tables)) {
    for (const [name, rule] of Object.entries(spec.constraints ?? {})) {
      // Postgres truncates identifiers to 63 characters.
      if (constraints.has(name.slice(0, 63))) continue;
      if (!tableNames.has(table) && !rule.startsWith('FOREIGN KEY')) continue;
      await client.query(`alter table allov."${table}" add constraint "${name}" ${rule}`);
      if (tableNames.has(table)) applied.push(`constraint ${name}`);
    }
  }
  const indexes = await names(
    client,
    `select indexname as n from pg_indexes where schemaname = 'allov'`,
  );
  for (const [name, sql] of Object.entries(target.indexes)) {
    if (indexes.has(name)) continue;
    await client.query(sql);
    applied.push(`index ${name}`);
  }
}

async function runSteps(
  client: PoolClient,
  target: Schema,
  applied: string[],
  log: (message: string) => void,
) {
  await client.query(`create table if not exists allov.schema_steps (
    id text primary key, applied_at timestamptz not null default now(), checksum text not null)`);
  for (const step of target.steps) {
    const found = await client.query<{ checksum: string }>(
      'select checksum from allov.schema_steps where id = $1',
      [step.id],
    );
    const old = found.rows[0];
    if (old) {
      if (old.checksum !== checksum(step)) {
        log(`WARNING: applied schema step "${step.id}" has changed in code. It is not run again.`);
      }
      continue;
    }
    await transaction(client, step.id, async () => {
      await client.query(step.sql);
      await client.query('insert into allov.schema_steps (id, checksum) values ($1, $2)', [
        step.id,
        checksum(step),
      ]);
    });
    applied.push(`step ${step.id}`);
  }
}

const TYPE_NAMES: Record<string, string> = {
  integer: 'int4',
  boolean: 'bool',
  'timestamp with time zone': 'timestamptz',
  'text[]': '_text',
  '"allov"."workspace_role"': 'workspace_role',
};

/** Read-only: reports differences that Section A would not repair. */
export async function findDrift(client: PoolClient, target: Schema = schema): Promise<string[]> {
  const result = await client.query<{ t: string; c: string; type: string; nullable: string }>(
    `select table_name as t, column_name as c, udt_name as type, is_nullable as nullable
     from information_schema.columns where table_schema = 'allov'`,
  );
  const drift: string[] = [];
  for (const row of result.rows) {
    const declared = target.tables[row.t]?.columns[row.c];
    if (!declared) continue;
    const raw = /^("allov"\."\w+"|timestamp with time zone|text\[\]|\w+)/.exec(declared)?.[1] ?? '';
    const type = TYPE_NAMES[raw] ?? raw;
    if (type !== row.type) drift.push(`${row.t}.${row.c} is ${row.type}, expected ${type}`);
    const required =
      /NOT NULL|PRIMARY KEY/i.test(declared) ||
      Object.values(target.tables[row.t]?.constraints ?? {}).some(
        (rule) => rule.startsWith('PRIMARY KEY') && rule.includes(`"${row.c}"`),
      );
    if (required === (row.nullable === 'YES')) {
      drift.push(`${row.t}.${row.c} nullability differs from the declared schema`);
    }
  }
  return drift;
}

/** Brings the database up to date while holding a database-wide lock. */
export async function syncSchema(
  pool: Pool,
  log: (message: string) => void = () => undefined,
  target: Schema = schema,
): Promise<SyncResult> {
  const client = await pool.connect();
  const applied: string[] = [];
  const notice = (message: { message?: string }) => {
    if (!message.message?.endsWith('skipping')) log(message.message ?? '');
  };
  client.on('notice', notice);
  const lost = () => undefined; // the pending query rejects; this stops a process crash
  client.on('error', lost);
  try {
    await client.query('select pg_advisory_lock($1)', [SCHEMA_LOCK_KEY]);
    try {
      await client.query('create schema if not exists allov');
      await syncEnums(client, target, applied);
      await transaction(client, 'create-missing', () => createMissing(client, target, applied));
      await runSteps(client, target, applied, log);
      return { applied, drift: await findDrift(client, target) };
    } finally {
      await client.query('select pg_advisory_unlock($1)', [SCHEMA_LOCK_KEY]).catch(() => undefined);
    }
  } finally {
    client.off('notice', notice);
    client.off('error', lost);
    client.release();
  }
}
