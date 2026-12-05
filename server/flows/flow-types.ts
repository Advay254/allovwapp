import type { Config, FlowNode } from '@allov/shared';
import type { Settings } from '@allov/shared';
import type { AppContext } from '../lib/context.js';

export type RunMode = 'live' | 'test_dry' | 'test_live';
export type RunStatus =
  | 'succeeded'
  | 'succeeded_with_warnings'
  | 'failed'
  | 'timed_out'
  | 'cancelled';

export const isSuccess = (status: string): boolean =>
  status === 'succeeded' || status === 'succeeded_with_warnings';

/** A failure inside one step. Only the message and code ever reach a person or a log. */
export class FlowStepError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly retryable = false,
    readonly hint: string | null = null,
    readonly extra: { statusCode?: number; snippet?: string; cause?: string } = {},
  ) {
    super(message);
    this.name = 'FlowStepError';
  }
}

/** The run is over, for a reason that is not a step failing. */
export class RunAbort extends Error {
  constructor(
    readonly status: RunStatus,
    message: string,
  ) {
    super(message);
    this.name = 'RunAbort';
  }
}

export interface TriggerData {
  type: string;
  /** A few words for lists, such as "Message from 2547..." */
  label: string;
  /** What {{trigger.*}} reads. */
  data: Record<string, unknown>;
  sessionId: string | null;
  chatId: string | null;
  /** Provider message id of the triggering message, for React and Mark as read. */
  messageRef: { messageId: string; sender: string | null } | null;
}

export interface StepLog {
  id: string;
  name: string;
  type: string;
  status: 'succeeded' | 'failed' | 'skipped' | 'continued';
  attempts: number;
  startedAt: string | null;
  durationMs: number;
  output: unknown;
  error: {
    code: string;
    message: string;
    hint: string | null;
    cause?: string | null;
    statusCode?: number;
    snippet?: string;
  } | null;
  /** Which outputs the run followed after this step. */
  followed: string[];
  note: string | null;
}

export interface FlowSettingsRecord {
  timeoutMinutes?: number;
  saveSuccess?: boolean;
  saveFailed?: boolean;
  saveTest?: boolean;
  errorFlowId?: string | null;
}

export interface RunServices {
  ctx: AppContext;
  settings: Settings;
  secrets: Record<string, string>;
  aiKey: string | null;
  waits: {
    wait(
      runId: string,
      sessionId: string,
      chatId: string,
      ms: number,
      signal: AbortSignal,
    ): Promise<{ text: string; messageId: string } | null>;
  };
  runFlow(
    flowId: string,
    inputs: Record<string, unknown>,
    parent: RunState,
  ): Promise<{ status: RunStatus; returns: unknown; message: string | null }>;
}

export interface RunState {
  runId: string;
  workspaceId: string;
  flowId: string;
  flowName: string;
  mode: RunMode;
  trigger: TriggerData;
  depth: number;
  signal: AbortSignal;
  services: RunServices;
  vars: Record<string, unknown>;
  inputs: Record<string, unknown>;
  error: unknown;
  /** Outputs by node name (lower case), for {{nodes["Name"].output...}}. */
  outputs: Map<string, { id: string; name: string; output: unknown }>;
  steps: number;
  maxSteps: number;
}

export interface NodeResult {
  output?: unknown;
  /** Output handles to follow. Default is the single "out" handle. */
  handles?: string[];
  stop?: { outcome: 'success' | 'failure'; message: string; returns: unknown };
  note?: string;
}

export type NodeExecutor = (node: FlowNode, config: Config, run: RunState) => Promise<NodeResult>;
