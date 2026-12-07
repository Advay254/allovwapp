import { useCallback } from 'react';
import {
  handlesOf,
  isTrigger,
  uniqueName,
  type FlowGraph,
  type FlowNode,
  type FlowNodeType,
} from '@allov/shared';
import { makeNode, newId, removeNode } from './flow-state';

interface Edits {
  graph: FlowGraph;
  commit: (graph: FlowGraph, record?: boolean) => void;
  selected: string | null;
  setSelected: (id: string | null) => void;
  readOnly: boolean;
  /** Called after a step is added, so the editor can open its panel. */
  onAdded: () => void;
  insertEdge: string | null;
  setInsertEdge: (id: string | null) => void;
}

/** Adding, inserting, changing, deleting and duplicating steps of the open flow. */
export function useFlowEdits(e: Edits) {
  const { graph, commit, selected, setSelected, readOnly, onAdded, insertEdge, setInsertEdge } = e;
  const selectedNode = graph.nodes.find((n) => n.id === selected) ?? null;

  const addNode = (type: FlowNodeType) => {
    if (readOnly) return;
    const from = selectedNode ?? graph.nodes[graph.nodes.length - 1] ?? null;
    const at = from ? { x: from.position.x, y: from.position.y + 170 } : { x: 0, y: 0 };
    const node = makeNode(type, graph, at);
    let edges = graph.edges;
    if (from && !isTrigger(type)) {
      const free = handlesOf(from).find(
        (h) => !graph.edges.some((x) => x.source === from.id && x.sourceHandle === h.id),
      );
      if (free)
        edges = [
          ...edges,
          { id: newId('e'), source: from.id, sourceHandle: free.id, target: node.id },
        ];
    }
    commit({ nodes: [...graph.nodes, node], edges });
    setSelected(node.id);
    onAdded();
  };

  const insertOn = (type: FlowNodeType) => {
    const edge = graph.edges.find((x) => x.id === insertEdge);
    setInsertEdge(null);
    if (!edge) return;
    const src = graph.nodes.find((n) => n.id === edge.source);
    const dst = graph.nodes.find((n) => n.id === edge.target);
    if (!src || !dst) return;
    const node = makeNode(type, graph, {
      x: (src.position.x + dst.position.x) / 2,
      y: (src.position.y + dst.position.y) / 2,
    });
    commit({
      nodes: [...graph.nodes, node],
      edges: [
        ...graph.edges.filter((x) => x.id !== edge.id),
        { id: newId('e'), source: edge.source, sourceHandle: edge.sourceHandle, target: node.id },
        { id: newId('e'), source: node.id, sourceHandle: 'out', target: edge.target },
      ],
    });
    setSelected(node.id);
  };

  const patchNode = (id: string, patch: Partial<FlowNode>) =>
    commit({ ...graph, nodes: graph.nodes.map((n) => (n.id === id ? { ...n, ...patch } : n)) });

  const deleteNode = useCallback(
    (id: string) => {
      const node = graph.nodes.find((n) => n.id === id);
      if (!node || isTrigger(node.type) || readOnly) return;
      commit(removeNode(graph, id));
      setSelected(null);
    },
    [graph, commit, readOnly, setSelected],
  );

  const duplicateSelected = useCallback(() => {
    const node = graph.nodes.find((n) => n.id === selected);
    if (!node || isTrigger(node.type) || readOnly) return;
    const copy = {
      ...makeNode(node.type, graph, { x: node.position.x + 40, y: node.position.y + 40 }),
      config: structuredClone(node.config),
      retries: node.retries,
      retryWaitSeconds: node.retryWaitSeconds,
      errorBranch: node.errorBranch,
      name: uniqueName(
        node.name,
        graph.nodes.map((n) => n.name),
      ),
    };
    commit({ ...graph, nodes: [...graph.nodes, copy] });
    setSelected(copy.id);
  }, [graph, selected, readOnly, commit, setSelected]);

  return { selectedNode, addNode, insertOn, patchNode, deleteNode, duplicateSelected };
}
