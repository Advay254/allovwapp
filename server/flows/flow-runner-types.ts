import type { RunStatus, StepLog } from './flow-types.js';

export interface RunResult {
  status: RunStatus;
  message: string | null;
  steps: StepLog[];
  returns: unknown;
  filtered: boolean;
  failedNode: {
    id: string;
    name: string;
    type: string;
    code: string;
    message: string;
    attempts: number;
    hint: string | null;
    cause: string | null;
    statusCode: number | null;
    snippet: string | null;
  } | null;
}

export interface RunHooks {
  warn: (o: object, m: string) => void;
  /** Small per step notices for an editor that is watching. Never stored. */
  event: (event: StepEvent) => void;
}

export interface StepEvent {
  nodeId: string;
  state: 'started' | 'succeeded' | 'failed' | 'skipped' | 'retrying' | 'waiting';
  attempt?: number;
  of?: number;
  nextInMs?: number;
  untilMs?: number;
  message?: string;
}
