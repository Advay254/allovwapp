import type { RunMode, RunStatus, StepLog } from './flow-types.js';

export interface RunOptions {
  mode: RunMode;
  depth?: number;
  parentSignal?: AbortSignal;
  inputs?: Record<string, unknown>;
  jobSeq?: number | null;
  /** Called flows and tests want the full result back. */
}

export interface RunOutcome {
  runId: string;
  executionId: string | null;
  steps: StepLog[];
  status: RunStatus;
  message: string | null;
  returns: unknown;
}
