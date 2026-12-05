import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  handlesOf,
  isTrigger,
  uniqueName,
  validateGraph,
  type FlowDetail,
  type FlowExecutionDetail,
  type FlowGraph,
  type FlowNode,
  type FlowNodeType,
  type FlowSummary,
  type GatewaySessionList,
  type SettingsView,
} from '@allov/shared';
import { Banner } from '../components/banner';
import { useToast } from '../components/toast';
import { ErrorBlock } from '../components/error-block';
import { CardSkeleton } from '../components/skeleton';
import { ApiError, api } from '../lib/api';
import { useDocumentTitle } from '../lib/use-title';
import { useCanWrite } from '../lib/use-write-access';
import { FlowCanvas } from '../flows/flow-canvas';
import { availableData } from '../flows/flow-data';
import { type InspectorContext } from '../flows/flow-inspector';
import { FlowPalette } from '../flows/flow-palette';
import { stepsOf } from '../flows/flow-run-panel';
import { FlowProblems } from '../flows/flow-problems';
import { FlowSidePanel } from '../flows/flow-side-panel';
import { FlowEditorDialogs } from '../flows/flow-editor-dialogs';
import { FlowEditorHeader } from '../flows/flow-editor-header';
import { LiveRunBanner } from '../flows/flow-live-banner';
import { useFlowMutations } from '../flows/use-flow-mutations';
import { useAutosave } from '../flows/use-autosave';
import { useLiveRun } from '../flows/use-live-run';
import { makeNode, newId, removeNode, useFlowGraph } from '../flows/flow-state';

type Panel = 'steps' | 'canvas' | 'edit' | 'run';

function EditorBody({
  initial,
  flowSummaries,
}: {
  initial: FlowDetail;
  flowSummaries: FlowSummary[];
}) {
  const canWrite = useCanWrite();
  const { graph, commit, undo, redo, canUndo, canRedo } = useFlowGraph(initial.graph as FlowGraph);
  const [flow, setFlow] = useState(initial);
  const [name, setName] = useState(initial.name);
  const [selected, setSelected] = useState<string | null>(null);
  const [panel, setPanel] = useState<Panel>('canvas');
  const [tab, setTab] = useState<'edit' | 'test' | 'runs'>('edit');
  const [overlay, setOverlay] = useState<FlowExecutionDetail | null>(null);
  const [insertEdge, setInsertEdge] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const toast = useToast();
  const setNotice = useCallback(
    (text: string | null) => {
      if (text) toast.show(text, text.startsWith('Another step') ? 'danger' : 'success');
    },
    [toast],
  );
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [revealed, setRevealed] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const settings = useQuery({
    queryKey: ['settings'],
    queryFn: () => api.get<SettingsView>('/settings'),
  });
  const sessions = useQuery({
    queryKey: ['gw-sessions'],
    queryFn: () => api.get<GatewaySessionList>('/sessions'),
  });
  const maxNodes = settings.data?.values.flows.maxNodes ?? 60;

  const onSaved = useCallback(
    (d: FlowDetail) => setFlow((old) => ({ ...old, ...d, graph: old.graph })),
    [],
  );
  const autosave = useAutosave(flow.id, graph, name, canWrite && !flow.archived, onSaved);

  const localIssues = useMemo(
    () => validateGraph(graph, { maxNodes, callableFlowIds: null }),
    [graph, maxNodes],
  );
  const issues = autosave.state === 'saved' ? flow.issues : localIssues;
  const errors = issues.filter((i) => i.level === 'error');
  const selectedNode = graph.nodes.find((n) => n.id === selected) ?? null;
  const hasTrigger = graph.nodes.some((n) => isTrigger(n.type));
  const readOnly = !canWrite || flow.archived;

  const callable = flowSummaries.filter(
    (f) => f.published && f.triggerType === 'trigger.called' && f.id !== flow.id,
  );
  const errorTargets = flowSummaries.filter(
    (f) => f.published && f.triggerType === 'trigger.error' && f.id !== flow.id,
  );

  const { liveRun, setLiveRun, marks } = useLiveRun(flow.id, overlay);
  const followed = useMemo(() => {
    if (!overlay || liveRun) return null;
    const steps = new Map(stepsOf(overlay).map((s) => [s.id, s]));
    return new Set(
      graph.edges
        .filter(
          (e) =>
            steps.get(e.source)?.followed.includes(e.sourceHandle) &&
            steps.get(e.target)?.status !== 'skipped',
        )
        .map((e) => e.id),
    );
  }, [overlay, liveRun, graph.edges]);

  const addNode = (type: FlowNodeType) => {
    if (readOnly) return;
    const from = selectedNode ?? graph.nodes[graph.nodes.length - 1] ?? null;
    const at = from ? { x: from.position.x, y: from.position.y + 170 } : { x: 0, y: 0 };
    const node = makeNode(type, graph, at);
    let edges = graph.edges;
    if (from && !isTrigger(type)) {
      const free = handlesOf(from).find(
        (h) => !graph.edges.some((e) => e.source === from.id && e.sourceHandle === h.id),
      );
      if (free)
        edges = [
          ...edges,
          { id: newId('e'), source: from.id, sourceHandle: free.id, target: node.id },
        ];
    }
    commit({ nodes: [...graph.nodes, node], edges });
    setSelected(node.id);
    setPanel('edit');
    setTab('edit');
  };

  const insertOn = (type: FlowNodeType) => {
    const edge = graph.edges.find((e) => e.id === insertEdge);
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
        ...graph.edges.filter((e) => e.id !== edge.id),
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
    [graph, commit, readOnly],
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
  }, [graph, selected, readOnly, commit]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      const typing = el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT';
      if (e.key === '/' && !typing) {
        e.preventDefault();
        setPanel('steps');
        setTimeout(() => searchRef.current?.focus(), 0);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !typing) {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y' && !typing) {
        e.preventDefault();
        redo();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void autosave.flush();
      } else if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault();
        setPanel('edit');
        setTab('test');
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'd' && !typing) {
        e.preventDefault();
        duplicateSelected();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, redo, autosave, duplicateSelected]);

  const { publish, unpublish, dependents, archive, regenerate } = useFlowMutations({
    flow,
    setFlow,
    flush: autosave.flush,
    setRevealed,
    archiveOpen,
    setArchiveOpen,
  });
  const secretNames = settings.data?.flowSecretNames ?? [];
  const calledInputs = useMemo(() => {
    const t = graph.nodes.find((n) => n.type === 'trigger.called');
    return Array.isArray(t?.config['inputs'])
      ? (t?.config['inputs'] as Array<{ name: string }>).map((i) => i.name).filter(Boolean)
      : [];
  }, [graph.nodes]);
  const data = useMemo(
    () => (selected ? availableData(graph, selected, secretNames, calledInputs) : []),
    [graph, selected, secretNames, calledInputs],
  );
  const inspectorCtx: InspectorContext = {
    sessions: sessions.data?.items ?? [],
    callable,
    errorTargets,
    aiConfigured: Boolean(settings.data?.values.ai.baseUrl),
    webhook: {
      hasToken: flow.hasWebhookToken,
      flowId: flow.id,
      baseUrl: window.location.origin,
      revealed,
      onRegenerate: () => regenerate.mutate(),
      regenerating: regenerate.isPending,
      published: flow.published,
    },
  };

  const saveLabel =
    autosave.state === 'saving'
      ? 'Saving...'
      : autosave.state === 'dirty'
        ? 'Unsaved changes'
        : autosave.state === 'error'
          ? 'Could not save. Retrying on your next change.'
          : flow.hasChanges
            ? 'Draft saved'
            : 'Saved';
  const publishError = publish.error instanceof ApiError ? publish.error.message : null;
  const panelClass = (p: Panel) => (panel === p ? 'flex' : 'hidden lg:flex');

  return (
    <div className="-m-4 flex h-[calc(100vh-4rem)] min-h-[34rem] flex-col bg-canvas sm:-m-6">
      <FlowEditorHeader
        flow={flow}
        name={name}
        onName={setName}
        readOnly={readOnly}
        canWrite={canWrite}
        saveLabel={saveLabel}
        canUndo={canUndo}
        canRedo={canRedo}
        onUndo={undo}
        onRedo={redo}
        onTest={() => {
          setPanel('edit');
          setTab('test');
        }}
        publishing={publish.isPending}
        publishBlocked={errors.length > 0}
        onPublish={() => publish.mutate()}
        unpublishing={unpublish.isPending}
        onUnpublish={() => unpublish.mutate()}
        onSettings={() => setSettingsOpen(true)}
        archiving={archive.isPending}
        onArchive={() => (flow.archived ? archive.mutate() : setArchiveOpen(true))}
      />
      {liveRun ? (
        <LiveRunBanner liveRun={liveRun} nodes={graph.nodes} onHide={() => setLiveRun(null)} />
      ) : null}
      {publishError ? (
        <div className="px-4 pt-2">
          <Banner tone="danger" title={publishError} />
        </div>
      ) : null}
      {revealed ? (
        <div className="px-4 pt-2">
          <Banner
            tone="warning"
            title="Copy the webhook address now. The secret is shown only once."
          >
            <p className="mt-1 break-all font-mono text-xs">{revealed}</p>
          </Banner>
        </div>
      ) : null}
      {flow.archived ? (
        <div className="px-4 pt-2">
          <Banner tone="info" title="This flow is archived and does not run. Restore it to edit." />
        </div>
      ) : null}

      <div
        className="flex gap-1 border-b border-line bg-surface px-2 lg:hidden"
        role="tablist"
        aria-label="Editor sections"
      >
        {(['steps', 'canvas', 'edit'] as const).map((p) => (
          <button
            key={p}
            role="tab"
            aria-selected={panel === p}
            onClick={() => setPanel(p)}
            className={`min-h-11 flex-1 border-b-2 px-3 text-sm font-medium ${panel === p ? 'border-ink text-ink' : 'border-transparent text-muted'}`}
          >
            {p === 'steps' ? 'Steps' : p === 'canvas' ? 'Canvas' : 'Edit'}
          </button>
        ))}
      </div>

      <div className="flex min-h-0 flex-1">
        <aside
          className={`${panelClass('steps')} w-full shrink-0 border-r border-line bg-surface lg:w-56`}
        >
          <FlowPalette onAdd={addNode} hasTrigger={hasTrigger} searchRef={searchRef} />
        </aside>
        <main className={`${panelClass('canvas')} min-w-0 flex-1 flex-col`} aria-label="Canvas">
          <div className="min-h-0 flex-1">
            <FlowCanvas
              graph={graph}
              onGraph={(g, record) => commit(g, record)}
              selectedId={selected}
              onSelect={(id) => {
                setSelected(id);
                if (id) {
                  setPanel('edit');
                  setTab('edit');
                }
              }}
              issues={issues}
              marks={marks}
              followed={followed}
              onInsertOnEdge={setInsertEdge}
              onDeleteNode={deleteNode}
              readOnly={readOnly}
            />
          </div>
          <FlowProblems issues={issues} errorCount={errors.length} onSelect={setSelected} />
        </main>
        <aside
          className={`${panelClass('edit')} w-full shrink-0 flex-col overflow-y-auto border-l border-line bg-surface lg:w-[22rem]`}
        >
          <FlowSidePanel
            tab={tab}
            onTab={setTab}
            graph={graph}
            selectedNode={selectedNode}
            data={data}
            readOnly={readOnly}
            inspectorCtx={inspectorCtx}
            flowId={flow.id}
            overlay={overlay}
            onOverlay={setOverlay}
            onShowCanvas={() => setPanel('canvas')}
            testDisabled={readOnly || autosave.state !== 'saved' || errors.length > 0}
            onPatchNode={patchNode}
            onCommit={commit}
            onNotice={setNotice}
            onDeleteNode={deleteNode}
          />
        </aside>
      </div>

      <FlowEditorDialogs
        archiveOpen={archiveOpen}
        onCloseArchive={() => setArchiveOpen(false)}
        flow={flow}
        dependents={dependents.data}
        archiving={archive.isPending}
        onArchive={() => archive.mutate()}
        insertOpen={insertEdge !== null}
        onCloseInsert={() => setInsertEdge(null)}
        onInsert={insertOn}
        settingsOpen={settingsOpen}
        onCloseSettings={() => setSettingsOpen(false)}
        sessions={sessions.data?.items ?? []}
        errorTargets={errorTargets}
        defaultTimeout={settings.data?.values.flows.defaultTimeoutMinutes ?? 10}
        maxTimeout={settings.data?.values.flows.maxTimeoutMinutes ?? 60}
        isErrorFlow={graph.nodes.some((n) => n.type === 'trigger.error')}
        onNote={setNotice}
      />
    </div>
  );
}

export function FlowEditorPage() {
  const { id = '' } = useParams();
  const flow = useQuery({
    queryKey: ['flow', id],
    queryFn: () => api.get<FlowDetail>(`/flows/${id}`),
    staleTime: Infinity,
    refetchOnMount: 'always',
  });
  const list = useQuery({
    queryKey: ['flows', 'active'],
    queryFn: () => api.get<{ items: FlowSummary[] }>('/flows'),
  });
  useDocumentTitle(flow.data?.name ?? 'Flow');
  if (flow.isPending) return <CardSkeleton />;
  if (flow.error || !flow.data)
    return <ErrorBlock error={flow.error} onRetry={() => void flow.refetch()} />;
  return (
    <EditorBody key={flow.data.id} initial={flow.data} flowSummaries={list.data?.items ?? []} />
  );
}
