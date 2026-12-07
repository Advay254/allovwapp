import { type FlowEdge, type FlowGraph, type FlowNode } from '@allov/shared';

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
