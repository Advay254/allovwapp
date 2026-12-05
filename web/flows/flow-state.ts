import { useCallback, useRef, useState } from 'react';
import {
  FLOW_SPECS,
  collectStrings,
  defaultNameFor,
  mapStrings,
  renameInTemplate,
  uniqueName,
  type FlowEdge,
  type FlowGraph,
  type FlowNode,
  type FlowNodeType,
} from '@allov/shared';

const HISTORY = 80;

export function newId(prefix: string): string {
  return `${prefix}${Math.random().toString(36).slice(2, 8)}`;
}

export function makeNode(
  type: FlowNodeType,
  graph: FlowGraph,
  at: { x: number; y: number },
): FlowNode {
  return {
    id: newId('n'),
    type,
    name: uniqueName(
      defaultNameFor(type),
      graph.nodes.map((n) => n.name),
    ),
    position: at,
    config: FLOW_SPECS[type].defaults(),
  };
}

/** Renames a step and rewrites every {{nodes["Old"]...}} reference in the other steps. */
export function renameNode(
  graph: FlowGraph,
  id: string,
  to: string,
): { graph: FlowGraph; updated: number } {
  const node = graph.nodes.find((n) => n.id === id);
  if (!node) return { graph, updated: 0 };
  const from = node.name;
  let updated = 0;
  const nodes = graph.nodes.map((n) => {
    if (n.id === id) return { ...n, name: to };
    if (collectStrings(n.config).every((s) => !s.includes('{{'))) return n;
    let changed = false;
    const config = mapStrings(n.config, (text) => {
      const r = renameInTemplate(text, from, to);
      if (r.changed) {
        updated += r.changed;
        changed = true;
      }
      return r.text;
    }) as FlowNode['config'];
    return changed ? { ...n, config } : n;
  });
  return { graph: { ...graph, nodes }, updated };
}

/** Removes a step. Its single way in is joined to its single way out, so the line is not cut. */
export function removeNode(graph: FlowGraph, id: string): FlowGraph {
  const incoming = graph.edges.filter((e) => e.target === id);
  const outgoing = graph.edges.filter((e) => e.source === id);
  const rest = graph.edges.filter((e) => e.source !== id && e.target !== id);
  const bridge: FlowEdge[] =
    incoming.length === 1 && outgoing.length === 1 && incoming[0] && outgoing[0]
      ? [
          {
            id: newId('e'),
            source: incoming[0].source,
            sourceHandle: incoming[0].sourceHandle,
            target: outgoing[0].target,
          },
        ]
      : [];
  return { nodes: graph.nodes.filter((n) => n.id !== id), edges: [...rest, ...bridge] };
}

/** Graph state with undo and redo. Every change that is not a drag goes on the history. */
export function useFlowGraph(initial: FlowGraph) {
  const [graph, setGraphState] = useState<FlowGraph>(initial);
  const past = useRef<FlowGraph[]>([]);
  const future = useRef<FlowGraph[]>([]);
  const current = useRef(graph);
  const [, bump] = useState(0);
  current.current = graph;

  const commit = useCallback((next: FlowGraph, record = true) => {
    if (record) {
      past.current = [...past.current.slice(-HISTORY), current.current];
      future.current = [];
    }
    current.current = next;
    setGraphState(next);
    bump((n) => n + 1);
  }, []);

  const undo = useCallback(() => {
    const prev = past.current[past.current.length - 1];
    if (!prev) return;
    past.current = past.current.slice(0, -1);
    future.current = [current.current, ...future.current];
    current.current = prev;
    setGraphState(prev);
    bump((n) => n + 1);
  }, []);

  const redo = useCallback(() => {
    const next = future.current[0];
    if (!next) return;
    future.current = future.current.slice(1);
    past.current = [...past.current, current.current];
    current.current = next;
    setGraphState(next);
    bump((n) => n + 1);
  }, []);

  return {
    graph,
    commit,
    undo,
    redo,
    canUndo: past.current.length > 0,
    canRedo: future.current.length > 0,
  };
}
