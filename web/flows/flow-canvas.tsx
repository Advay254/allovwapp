import {
  Background,
  BaseEdge,
  Controls,
  EdgeLabelRenderer,
  ReactFlow,
  ReactFlowProvider,
  getBezierPath,
  useReactFlow,
  type Connection,
  type EdgeProps,
  type Node,
  type NodeChange,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { Plus } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import {
  handlesOf,
  type FlowEdge,
  type FlowGraph,
  type FlowIssueBody,
  type FlowNodeType,
} from '@allov/shared';
import { FlowNodeView, type MarkInfo, type NodeData } from './flow-node-view';
import { makeNode, newId } from './flow-state';

export const DRAG_TYPE = 'application/x-allov-flow-node';

interface EdgeData extends Record<string, unknown> {
  onInsert: (edgeId: string) => void;
  state: 'followed' | 'idle' | 'dead';
  error: boolean;
}

function InsertEdge(props: EdgeProps) {
  const { id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, selected } =
    props;
  const data = props.data as EdgeData;
  const [path, lx, ly] = getBezierPath({
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
  });
  const color = data.error
    ? 'var(--allov-danger)'
    : data.state === 'followed'
      ? 'var(--allov-green-deep)'
      : 'var(--allov-border-strong)';
  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        style={{
          stroke: color,
          strokeWidth: selected || data.state === 'followed' ? 3 : 2,
          strokeDasharray: data.state === 'dead' ? '5 5' : undefined,
        }}
      />
      <EdgeLabelRenderer>
        <button
          type="button"
          aria-label="Add a step on this line"
          onClick={() => data.onInsert(id)}
          style={{ transform: `translate(-50%, -50%) translate(${lx}px, ${ly}px)` }}
          className="canvas-add-step nodrag nopan absolute flex h-8 w-8 items-center justify-center rounded-full border border-line-strong bg-surface text-ink shadow-card hover:bg-canvas"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
        </button>
      </EdgeLabelRenderer>
    </>
  );
}

const nodeTypes = { flow: FlowNodeView };
const edgeTypes = { insert: InsertEdge };

interface Props {
  graph: FlowGraph;
  onGraph: (graph: FlowGraph, record: boolean) => void;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  issues: FlowIssueBody[];
  marks: Map<string, MarkInfo> | null;
  followed: Set<string> | null;
  onInsertOnEdge: (edgeId: string) => void;
  onDeleteNode: (id: string) => void;
  onEdit: (id: string) => void;
  onDuplicate: () => void;
  /** Changes when a panel opens or closes, so the steps are fitted into the new space. */
  fitKey: string;
  readOnly: boolean;
}

function Inner({
  graph,
  onGraph,
  selectedId,
  onSelect,
  issues,
  marks,
  followed,
  onInsertOnEdge,
  onDeleteNode,
  onEdit,
  onDuplicate,
  fitKey,
  readOnly,
}: Props) {
  const rf = useReactFlow();
  const lastTap = useRef({ id: '', at: 0 });
  useEffect(() => {
    const timer = setTimeout(() => void rf.fitView({ padding: 0.3, maxZoom: 1 }), 80);
    return () => clearTimeout(timer);
  }, [fitKey, rf]);
  const problems = useMemo(() => {
    const map = new Map<string, number>();
    for (const i of issues)
      if (i.nodeId && i.level === 'error') map.set(i.nodeId, (map.get(i.nodeId) ?? 0) + 1);
    return map;
  }, [issues]);

  const nodes: Node[] = useMemo(
    () =>
      graph.nodes.map((node) => ({
        id: node.id,
        type: 'flow',
        position: node.position,
        selected: node.id === selectedId,
        draggable: !readOnly,
        data: {
          actions: readOnly
            ? null
            : {
                edit: () => onEdit(node.id),
                duplicate: onDuplicate,
                remove: () => onDeleteNode(node.id),
              },
          node,
          mark: marks?.get(node.id) ?? null,
          problems: problems.get(node.id) ?? 0,
          note:
            typeof node.config['_note'] === 'string' && node.config['_note']
              ? node.config['_note']
              : null,
        } satisfies NodeData,
      })),
    [graph.nodes, selectedId, marks, problems, readOnly, onEdit, onDuplicate, onDeleteNode],
  );

  const edges = useMemo(
    () =>
      graph.edges.map((e) => ({
        id: e.id,
        source: e.source,
        target: e.target,
        sourceHandle: e.sourceHandle,
        type: 'insert',
        selectable: !readOnly,
        data: {
          onInsert: onInsertOnEdge,
          error: e.sourceHandle === 'error',
          state: followed ? (followed.has(e.id) ? 'followed' : 'dead') : 'idle',
        } satisfies EdgeData,
      })),
    [graph.edges, followed, onInsertOnEdge, readOnly],
  );

  const onNodesChange = useCallback(
    (changes: NodeChange[]) => {
      if (readOnly) return;
      let next = graph;
      let record = false;
      for (const ch of changes) {
        if (ch.type === 'position' && ch.position) {
          next = {
            ...next,
            nodes: next.nodes.map((n) =>
              n.id === ch.id ? { ...n, position: ch.position as { x: number; y: number } } : n,
            ),
          };
          if (ch.dragging === false) record = true;
        } else if (ch.type === 'remove') onDeleteNode(ch.id);
      }
      if (next !== graph) onGraph(next, record);
    },
    [graph, onGraph, onDeleteNode, readOnly],
  );

  const onConnect = useCallback(
    (c: Connection) => {
      if (readOnly || !c.source || !c.target || c.source === c.target) return;
      const handle = c.sourceHandle ?? 'out';
      const from = graph.nodes.find((n) => n.id === c.source);
      if (!from || !handlesOf(from).some((h) => h.id === handle)) return;
      if (
        graph.edges.some(
          (e) => e.source === c.source && e.sourceHandle === handle && e.target === c.target,
        )
      )
        return;
      const edge: FlowEdge = {
        id: newId('e'),
        source: c.source,
        sourceHandle: handle,
        target: c.target,
      };
      onGraph({ ...graph, edges: [...graph.edges, edge] }, true);
    },
    [graph, onGraph, readOnly],
  );

  const onDrop = (event: React.DragEvent) => {
    event.preventDefault();
    const type = event.dataTransfer.getData(DRAG_TYPE) as FlowNodeType;
    if (!type || readOnly) return;
    const at = rf.screenToFlowPosition({ x: event.clientX, y: event.clientY });
    const node = makeNode(type, graph, at);
    onGraph({ ...graph, nodes: [...graph.nodes, node] }, true);
    onSelect(node.id);
  };

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      onNodesChange={onNodesChange}
      onEdgesChange={(changes) => {
        if (readOnly) return;
        const removed = new Set(changes.filter((c) => c.type === 'remove').map((c) => c.id));
        if (removed.size)
          onGraph({ ...graph, edges: graph.edges.filter((e) => !removed.has(e.id)) }, true);
      }}
      onConnect={onConnect}
      // One tap selects. A second tap soon after, or a double click, opens the settings.
      onNodeClick={(_, n) => {
        const now = Date.now();
        const twice = lastTap.current.id === n.id && now - lastTap.current.at < 400;
        lastTap.current = { id: n.id, at: twice ? 0 : now };
        onSelect(n.id);
        if (twice) onEdit(n.id);
      }}
      zoomOnDoubleClick={false}
      onPaneClick={() => onSelect(null)}
      onDragOver={(e) => e.preventDefault()}
      onDrop={onDrop}
      fitView
      fitViewOptions={{ padding: 0.3, maxZoom: 1 }}
      minZoom={0.2}
      maxZoom={1.5}
      deleteKeyCode={readOnly ? null : ['Delete', 'Backspace']}
      nodesConnectable={!readOnly}
      proOptions={{ hideAttribution: true }}
      aria-label="Flow canvas"
    >
      <Background gap={20} color="var(--allov-border)" />
      <Controls showInteractive={false} />
    </ReactFlow>
  );
}

export function FlowCanvas(props: Props) {
  return (
    <ReactFlowProvider>
      <Inner {...props} />
    </ReactFlowProvider>
  );
}
