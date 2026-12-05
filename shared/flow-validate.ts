import {
  FLOW_SPECS,
  handlesOf,
  isTrigger,
  nameProblem,
  type FlowGraph,
  type FlowNode,
} from './flow-nodes.js';
import { collectStrings, nameKey, nodeReferences, splitTemplate } from './flow-template.js';

export interface FlowIssue {
  level: 'error' | 'warning';
  nodeId: string | null;
  message: string;
}

export interface ValidateOptions {
  maxNodes: number;
  /** Ids of flows that exist and start with "Called by another flow". Null skips the check. */
  callableFlowIds?: Set<string> | null;
  selfId?: string | null;
}

const MAX_EDGES_PER_NODE = 20;

function topo(graph: FlowGraph): { order: string[]; cyclic: boolean } {
  const indegree = new Map(graph.nodes.map((n) => [n.id, 0]));
  const next = new Map<string, string[]>();
  for (const e of graph.edges) {
    indegree.set(e.target, (indegree.get(e.target) ?? 0) + 1);
    next.set(e.source, [...(next.get(e.source) ?? []), e.target]);
  }
  const queue = [...indegree].filter(([, d]) => d === 0).map(([id]) => id);
  const order: string[] = [];
  while (queue.length > 0) {
    const id = queue.shift() as string;
    order.push(id);
    for (const t of next.get(id) ?? []) {
      const d = (indegree.get(t) ?? 0) - 1;
      indegree.set(t, d);
      if (d === 0) queue.push(t);
    }
  }
  return { order, cyclic: order.length !== graph.nodes.length };
}

/** Checks a flow before it can be published. Errors block publishing. Warnings do not. */
export function validateGraph(graph: FlowGraph, options: ValidateOptions): FlowIssue[] {
  const issues: FlowIssue[] = [];
  const err = (nodeId: string | null, message: string): void => {
    issues.push({ level: 'error', nodeId, message });
  };
  const warn = (nodeId: string | null, message: string): void => {
    issues.push({ level: 'warning', nodeId, message });
  };
  const label = (n: FlowNode): string => `"${n.name}"`;

  if (graph.nodes.length > options.maxNodes) {
    err(null, `The flow has ${graph.nodes.length} steps. The limit is ${options.maxNodes}.`);
  }
  const triggers = graph.nodes.filter((n) => isTrigger(n.type));
  if (triggers.length === 0) err(null, 'The flow needs a trigger. Add one to start it.');
  if (triggers.length > 1) err(null, 'A flow can have only one trigger.');
  const trigger = triggers[0];

  const ids = new Map(graph.nodes.map((n) => [n.id, n]));
  if (ids.size !== graph.nodes.length) err(null, 'Two steps share the same internal id.');
  const names = new Map<string, FlowNode>();
  for (const n of graph.nodes) {
    const problem = nameProblem(n.name);
    if (problem) err(n.id, `${label(n)}: ${problem}`);
    const key = nameKey(n.name);
    if (names.has(key)) err(n.id, `Two steps are called ${label(n)}. Names must be different.`);
    names.set(key, n);
    for (const message of FLOW_SPECS[n.type].check(n.config)) err(n.id, `${label(n)} ${message}.`);
  }

  const outgoing = new Map<string, string[]>();
  const incoming = new Map<string, string[]>();
  for (const e of graph.edges) {
    const from = ids.get(e.source);
    const to = ids.get(e.target);
    if (!from || !to) {
      err(null, 'A connection points at a step that no longer exists.');
      continue;
    }
    if (!handlesOf(from).some((h) => h.id === e.sourceHandle)) {
      err(from.id, `${label(from)} has a connection from an output that does not exist.`);
    }
    if (isTrigger(to.type)) err(to.id, `Nothing can lead into the trigger ${label(to)}.`);
    outgoing.set(e.source, [...(outgoing.get(e.source) ?? []), e.target]);
    incoming.set(e.target, [...(incoming.get(e.target) ?? []), e.source]);
    if ((outgoing.get(e.source)?.length ?? 0) > MAX_EDGES_PER_NODE) {
      err(from.id, `${label(from)} has too many connections.`);
    }
  }

  const { order, cyclic } = topo(graph);
  if (cyclic) err(null, 'The flow contains a loop. Steps must lead forward and never back.');

  if (trigger && !cyclic) {
    const reach = new Set<string>([trigger.id]);
    for (const id of order) {
      if (!reach.has(id)) continue;
      for (const t of outgoing.get(id) ?? []) reach.add(t);
    }
    for (const n of graph.nodes) {
      if (!reach.has(n.id)) err(n.id, `${label(n)} is not connected to the trigger.`);
    }
    // Dominators: the steps that always run before a step, on every path that can reach it.
    const dom = new Map<string, Set<string>>();
    for (const id of order) {
      const preds = (incoming.get(id) ?? []).filter((p) => reach.has(p));
      const own = new Set<string>();
      preds.forEach((p, index) => {
        const pd = dom.get(p) ?? new Set<string>();
        if (index === 0) pd.forEach((x) => own.add(x));
        else for (const x of [...own]) if (!pd.has(x)) own.delete(x);
      });
      own.add(id);
      dom.set(id, own);
    }
    const ancestors = new Map<string, Set<string>>();
    for (const id of order) {
      const all = new Set<string>();
      for (const p of incoming.get(id) ?? []) {
        all.add(p);
        for (const a of ancestors.get(p) ?? []) all.add(a);
      }
      ancestors.set(id, all);
    }
    for (const n of graph.nodes) {
      const { _note: _ignored, ...checked } = n.config;
      void _ignored;
      for (const text of collectStrings(checked)) {
        const { names: refs, broken } = nodeReferences(text);
        for (const part of splitTemplate(text)) {
          if (part.kind === 'ref' && !part.ref) {
            err(n.id, `${label(n)} has a reference that cannot be read: ${part.text}`);
          }
        }
        void broken;
        for (const ref of refs) {
          const target = names.get(nameKey(ref));
          if (!target) {
            err(n.id, `${label(n)} uses the output of "${ref}", but no step has that name.`);
          } else if (target.id === n.id || !ancestors.get(n.id)?.has(target.id)) {
            err(n.id, `${label(n)} uses "${ref}", which does not run before it.`);
          } else if (!dom.get(n.id)?.has(target.id)) {
            warn(
              n.id,
              `${label(n)} uses "${ref}", which only runs on some paths and may be empty.`,
            );
          }
        }
      }
    }
  }

  for (const n of graph.nodes) {
    if (n.errorBranch && !(outgoing.get(n.id) ?? []).length) {
      /* handled below by edges from the error handle */
    }
    if (
      n.errorBranch &&
      !graph.edges.some((e) => e.source === n.id && e.sourceHandle === 'error')
    ) {
      err(
        n.id,
        `${label(n)} reports errors on its own path, but nothing is connected to On error.`,
      );
    }
    if (n.type === 'action.run_flow' && options.callableFlowIds) {
      const id = typeof n.config['flowId'] === 'string' ? n.config['flowId'] : '';
      if (id && id === options.selfId) err(n.id, `${label(n)} cannot call its own flow.`);
      else if (id && !options.callableFlowIds.has(id)) {
        err(
          n.id,
          `${label(n)} calls a flow that is not published or does not start with "Called by another flow".`,
        );
      }
    }
    if (n.type === 'logic.merge' && (incoming.get(n.id)?.length ?? 0) < 2) {
      warn(n.id, `${label(n)} joins fewer than two paths, so it does nothing.`);
    }
    if (
      (n.type === 'logic.if' || n.type === 'logic.switch') &&
      !graph.edges.some((e) => e.source === n.id)
    ) {
      warn(n.id, `${label(n)} has no paths connected, so nothing happens after it.`);
    }
  }
  return issues;
}

export const hasErrors = (issues: FlowIssue[]): boolean => issues.some((i) => i.level === 'error');
