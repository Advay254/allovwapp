import {
  nameKey,
  type FlowEdge,
  type FlowGraph,
  type FlowNode,
  type FlowNodeType,
} from '@allov/shared';
import { describeError } from '../lib/log.js';
import { aiNode } from './flow-node-ai.js';
import {
  filterNode,
  ifNode,
  mergeNode,
  runFlowNode,
  setVariableNode,
  sleep,
  stopNode,
  switchNode,
  triggerNode,
  waitNode,
  waitReplyNode,
  abortReason,
} from './flow-node-core.js';
import { httpNode } from './flow-node-http.js';
import { memoryNode } from './flow-node-memory.js';
import { markReadNode, reactNode, sendNode } from './flow-node-send.js';
import { redactSecrets } from './flow-resolve.js';
import {
  FlowStepError,
  RunAbort,
  type NodeExecutor,
  type RunState,
  type RunStatus,
  type StepLog,
} from './flow-types.js';

export interface Compiled {
  nodes: Map<string, FlowNode>;
  order: string[];
  incoming: Map<string, FlowEdge[]>;
  outgoing: Map<string, FlowEdge[]>;
  trigger: FlowNode;
}

export function compile(graph: FlowGraph): Compiled {
  const nodes = new Map(graph.nodes.map((n) => [n.id, n]));
  const incoming = new Map<string, FlowEdge[]>();
  const outgoing = new Map<string, FlowEdge[]>();
  for (const e of graph.edges) {
    incoming.set(e.target, [...(incoming.get(e.target) ?? []), e]);
    outgoing.set(e.source, [...(outgoing.get(e.source) ?? []), e]);
  }
  const indegree = new Map(graph.nodes.map((n) => [n.id, incoming.get(n.id)?.length ?? 0]));
  const queue = graph.nodes.filter((n) => (indegree.get(n.id) ?? 0) === 0).map((n) => n.id);
  const order: string[] = [];
  while (queue.length) {
    const id = queue.shift() as string;
    order.push(id);
    for (const e of outgoing.get(id) ?? []) {
      const d = (indegree.get(e.target) ?? 1) - 1;
      indegree.set(e.target, d);
      if (d === 0) queue.push(e.target);
    }
  }
  const trigger = graph.nodes.find((n) => n.type.startsWith('trigger.'));
  if (!trigger || order.length !== graph.nodes.length)
    throw new Error('The published flow is not valid.');
  return { nodes, order, incoming, outgoing, trigger };
}

const EXECUTORS: Record<FlowNodeType, NodeExecutor> = {
  'trigger.message': triggerNode,
  'trigger.webhook': triggerNode,
  'trigger.schedule': triggerNode,
  'trigger.session_status': triggerNode,
  'trigger.status_received': triggerNode,
  'trigger.error': triggerNode,
  'trigger.called': triggerNode,
  'logic.if': ifNode,
  'logic.switch': switchNode,
  'logic.merge': mergeNode,
  'logic.filter': filterNode,
  'logic.stop': stopNode,
  'action.send': sendNode,
  'action.react': reactNode,
  'action.mark_read': markReadNode,
  'action.set_variable': setVariableNode,
  'action.wait': waitNode,
  'action.wait_reply': waitReplyNode,
  'action.http': httpNode,
  'action.ai': aiNode,
  'action.memory': memoryNode,
  'action.run_flow': runFlowNode,
};

const OUTPUT_CAP = 4096;

/** What is stored for a step: the value, or a clipped preview when it is large. */
export function clip(value: unknown): unknown {
  try {
    const text = JSON.stringify(value ?? null);
    if (text.length <= OUTPUT_CAP) return value ?? null;
    return { truncated: true, preview: text.slice(0, 2000) };
  } catch {
    return null;
  }
}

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

/** Walks the flow once. Steps run one after another in a fixed order; a step runs when a path leads to it. */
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

export async function executeFlow(
  compiled: Compiled,
  run: RunState,
  log: RunHooks,
): Promise<RunResult> {
  const edgeState = new Map<string, 'fired' | 'dead'>();
  const steps: StepLog[] = [];
  const result: RunResult = {
    status: 'succeeded',
    message: null,
    steps,
    returns: null,
    filtered: false,
    failedNode: null,
  };
  let stopped = false;
  const secrets = run.services.secrets;
  const killOutgoing = (id: string): void => {
    for (const e of compiled.outgoing.get(id) ?? []) edgeState.set(e.id, 'dead');
  };

  for (const id of compiled.order) {
    const node = compiled.nodes.get(id) as FlowNode;
    const base = {
      id: node.id,
      name: node.name,
      type: node.type,
      output: null,
      error: null,
      followed: [],
      note: null,
    };
    const incoming = compiled.incoming.get(id) ?? [];
    const reached =
      node.id === compiled.trigger.id || incoming.some((e) => edgeState.get(e.id) === 'fired');
    if (stopped || !reached) {
      killOutgoing(id);
      steps.push({ ...base, status: 'skipped', attempts: 0, startedAt: null, durationMs: 0 });
      log.event({ nodeId: id, state: 'skipped' });
      continue;
    }
    if (run.signal.aborted) throw abortReason(run.signal);
    run.steps += 1;
    if (run.steps > run.maxSteps) {
      throw new RunAbort('failed', `The run was stopped after ${run.maxSteps} steps.`);
    }

    const startedAt = new Date();
    const maxAttempts = 1 + Math.min(Math.max(node.retries ?? 0, 0), 5);
    const wait = Math.min(Math.max(node.retryWaitSeconds ?? 2, 1), 5);
    let attempts = 0;
    const waitSeconds = Number(node.config['seconds'] ?? node.config['timeoutSeconds'] ?? 0);
    log.event(
      node.type === 'action.wait' || node.type === 'action.wait_reply'
        ? { nodeId: id, state: 'waiting', untilMs: Date.now() + waitSeconds * 1000 }
        : { nodeId: id, state: 'started' },
    );
    let failure: FlowStepError | null = null;
    let outcome: Awaited<ReturnType<NodeExecutor>> | null = null;
    while (attempts < maxAttempts) {
      attempts += 1;
      try {
        outcome = await EXECUTORS[node.type](node, node.config, run);
        failure = null;
        break;
      } catch (err) {
        if (err instanceof RunAbort) throw err;
        if (run.signal.aborted) throw abortReason(run.signal);
        failure =
          err instanceof FlowStepError
            ? err
            : (log.warn(
                { err: describeError(err), node: node.type },
                'A flow step threw an unexpected error',
              ),
              new FlowStepError('internal', 'Something went wrong inside this step.'));
        if (!failure.retryable || attempts >= maxAttempts) break;
        log.event({
          nodeId: id,
          state: 'retrying',
          attempt: attempts + 1,
          of: maxAttempts,
          nextInMs: wait * 1000,
          message: failure.message,
        });
        await sleep(wait * 1000, run.signal);
      }
    }
    const durationMs = Date.now() - startedAt.getTime();
    const started = startedAt.toISOString();

    if (failure || !outcome) {
      const err = failure as FlowStepError;
      const info = {
        code: err.code,
        message: redactSecrets(err.message, secrets),
        hint: err.hint,
        cause: err.extra.cause ?? null,
        ...(err.extra.statusCode ? { statusCode: err.extra.statusCode } : {}),
        ...(err.extra.snippet ? { snippet: redactSecrets(err.extra.snippet, secrets) } : {}),
      };
      if (node.errorBranch) {
        run.error = { node: node.id, nodeName: node.name, nodeType: node.type, ...info, attempts };
        run.outputs.set(nameKey(node.name), {
          id: node.id,
          name: node.name,
          output: { error: run.error },
        });
        for (const e of compiled.outgoing.get(id) ?? []) {
          edgeState.set(e.id, e.sourceHandle === 'error' ? 'fired' : 'dead');
        }
        steps.push({
          ...base,
          status: 'continued',
          attempts,
          startedAt: started,
          durationMs,
          error: info,
          followed: ['error'],
        });
        log.event({ nodeId: id, state: 'failed', message: info.message });
        continue;
      }
      killOutgoing(id);
      steps.push({
        ...base,
        status: 'failed',
        attempts,
        startedAt: started,
        durationMs,
        error: info,
      });
      log.event({ nodeId: id, state: 'failed', message: info.message });
      result.status = 'failed';
      result.message = `${node.name}: ${info.message}`;
      result.failedNode = {
        id: node.id,
        name: node.name,
        type: node.type,
        code: err.code,
        message: info.message,
        attempts,
        hint: err.hint,
        cause: info.cause,
        statusCode: err.extra.statusCode ?? null,
        snippet: info.snippet ?? null,
      };
      stopped = true;
      continue;
    }

    run.outputs.set(nameKey(node.name), {
      id: node.id,
      name: node.name,
      output: outcome.output ?? null,
    });
    const handles = outcome.handles ?? ['out'];
    for (const e of compiled.outgoing.get(id) ?? []) {
      edgeState.set(e.id, handles.includes(e.sourceHandle) ? 'fired' : 'dead');
    }
    const stoppedHere = outcome.stop;
    const stoppedFailure = stoppedHere?.outcome === 'failure';
    steps.push({
      ...base,
      status: stoppedFailure ? 'failed' : 'succeeded',
      error: stoppedFailure
        ? { code: 'stopped', message: stoppedHere?.message ?? '', hint: null }
        : null,
      attempts,
      startedAt: started,
      durationMs,
      output: redactSecrets(clip(outcome.output), secrets),
      followed: stoppedHere ? [] : handles,
      note: outcome.note ?? (stoppedHere ? stoppedHere.message || null : null),
    });
    log.event({
      nodeId: id,
      state: stoppedFailure ? 'failed' : 'succeeded',
      ...(stoppedFailure ? { message: stoppedHere?.message ?? '' } : {}),
    });
    if (stoppedHere) {
      stopped = true;
      result.returns = stoppedHere.returns;
      if (node.type === 'logic.filter') result.filtered = true;
      if (stoppedHere.outcome === 'failure') {
        result.status = 'failed';
        result.message =
          stoppedHere.message || `${node.name}: the flow was stopped with a failure.`;
      }
    }
  }
  if (result.status === 'succeeded' && steps.some((s) => s.status === 'continued')) {
    result.status = 'succeeded_with_warnings';
  }
  return result;
}
