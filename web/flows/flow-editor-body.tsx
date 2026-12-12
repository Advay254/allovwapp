import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useCallback, useMemo, useRef, useState } from 'react';
import { PanelLeftClose, PanelLeftOpen, X } from 'lucide-react';
import {
  isTrigger,
  validateGraph,
  type FlowDetail,
  type FlowExecutionDetail,
  type FlowGraph,
  type FlowSummary,
  type GatewaySessionList,
  type SettingsView,
} from '@allov/shared';
import { useToast } from '../components/toast';
import { ApiError, api } from '../lib/api';
import { useSavedFlag } from '../lib/use-saved-flag';
import { useCanWrite } from '../lib/use-write-access';
import { FlowCanvas } from './flow-canvas';
import { FlowPalette } from './flow-palette';
import { FlowProblems } from './flow-problems';
import { FlowSidePanel } from './flow-side-panel';
import { FlowEditorDialogs } from './flow-editor-dialogs';
import { FlowEditorHeader } from './flow-editor-header';
import { EditorTabs, type EditorPanel } from './editor-tabs';
import { FlowEditorBanners } from './flow-editor-banners';
import { useFlowMutations } from './use-flow-mutations';
import { useAutosave } from './use-autosave';
import { useLiveRun } from './use-live-run';
import { useFollowedEdges } from './use-followed-edges';
import { useFlowGraph } from './flow-state';
import { useEditorKeys } from './use-editor-keys';
import { flowTargets, saveLabelOf, useInspectorContext } from './use-inspector-context';
import { useFlowEdits } from './use-flow-edits';

type Panel = EditorPanel;

export function EditorBody({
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
  const [params] = useSearchParams();
  const [tab, setTab] = useState<'edit' | 'test' | 'runs'>(
    params.get('panel') === 'runs' ? 'runs' : 'edit',
  );
  const [overlay, setOverlay] = useState<FlowExecutionDetail | null>(null);
  const [insertEdge, setInsertEdge] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [sideOpen, setSideOpen] = useState(false);
  const [paletteCollapsed, setPaletteCollapsed] = useSavedFlag('allov.flow.steps-collapsed', false);
  const toast = useToast();
  const setNotice = useCallback(
    (t: string | null) => t && toast.show(t, t.startsWith('Another step') ? 'danger' : 'success'),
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
    (d: FlowDetail) => setFlow((o) => ({ ...o, ...d, graph: o.graph })),
    [],
  );
  const autosave = useAutosave(flow.id, graph, name, canWrite && !flow.archived, onSaved);

  const localIssues = useMemo(
    () => validateGraph(graph, { maxNodes, callableFlowIds: null }),
    [graph, maxNodes],
  );
  const issues = autosave.state === 'saved' ? flow.issues : localIssues;
  const errors = issues.filter((i) => i.level === 'error');
  const hasTrigger = graph.nodes.some((n) => isTrigger(n.type));
  const readOnly = !canWrite || flow.archived;

  const { callable, errorTargets } = flowTargets(flowSummaries, flow.id);
  const { liveRun, setLiveRun, marks } = useLiveRun(flow.id, overlay);
  const followed = useFollowedEdges(graph, overlay, liveRun);
  const { selectedNode, addNode, insertOn, patchNode, deleteNode, duplicateSelected } =
    useFlowEdits({
      graph,
      commit,
      selected,
      setSelected,
      readOnly,
      onAdded: () => {
        setPanel('edit');
        setTab('edit');
      },
      insertEdge,
      setInsertEdge,
    });
  useEditorKeys({
    undo,
    redo,
    save: () => void autosave.flush(),
    duplicate: duplicateSelected,
    focusSteps: () => {
      setPanel('steps');
      setPaletteCollapsed(false);
      setTimeout(() => searchRef.current?.focus(), 0);
    },
    openTest: () => {
      setPanel('edit');
      setTab('test');
      setSideOpen(true);
    },
  });

  const { publish, unpublish, dependents, archive, regenerate } = useFlowMutations({
    flow,
    setFlow,
    flush: autosave.flush,
    setRevealed,
    archiveOpen,
    setArchiveOpen,
  });
  const { data, inspectorCtx } = useInspectorContext({
    graph,
    selected,
    flow,
    settings: settings.data,
    sessions: sessions.data?.items ?? [],
    callable,
    errorTargets,
    revealed,
    regenerate,
  });

  const saveLabel = saveLabelOf(autosave.state, flow.hasChanges);
  const publishError = publish.error instanceof ApiError ? publish.error.message : null;
  const showSide = selectedNode !== null || sideOpen;
  const panelClass = (p: Panel) =>
    p === 'edit'
      ? `${panel === 'edit' ? 'flex' : 'hidden'} ${showSide ? 'lg:flex' : 'lg:hidden'}`
      : panel === p
        ? 'flex'
        : 'hidden lg:flex';

  return (
    <div className="-m-4 flex h-[calc(100dvh-8rem)] min-h-[30rem] md:h-[calc(100dvh-4rem)] md:min-h-[34rem] flex-col bg-canvas sm:-m-6">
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
          setSideOpen(true);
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
      <FlowEditorBanners
        liveRun={liveRun}
        nodes={graph.nodes}
        onHideRun={() => setLiveRun(null)}
        publishError={publishError}
        revealed={revealed}
        archived={flow.archived}
      />

      <EditorTabs panel={panel} onPanel={setPanel} />

      <div className="flex min-h-0 flex-1">
        <aside
          className={`${panelClass('steps')} w-full shrink-0 flex-col border-r border-line bg-surface ${paletteCollapsed ? 'lg:w-12' : 'lg:w-56'}`}
        >
          <button
            type="button"
            onClick={() => setPaletteCollapsed(!paletteCollapsed)}
            aria-expanded={!paletteCollapsed}
            aria-label={paletteCollapsed ? 'Show the steps list' : 'Hide the steps list'}
            className="hidden min-h-11 min-w-11 items-center justify-center self-end text-muted hover:text-ink lg:flex"
          >
            {paletteCollapsed ? (
              <PanelLeftOpen className="h-5 w-5" aria-hidden="true" />
            ) : (
              <PanelLeftClose className="h-5 w-5" aria-hidden="true" />
            )}
          </button>
          <div
            className={`min-h-0 flex-1 flex-col ${paletteCollapsed ? 'flex lg:hidden' : 'flex'}`}
          >
            <FlowPalette onAdd={addNode} hasTrigger={hasTrigger} searchRef={searchRef} />
          </div>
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
          <button
            type="button"
            onClick={() => {
              setSideOpen(false);
              setSelected(null);
            }}
            aria-label="Close the side panel"
            className="hidden min-h-11 min-w-11 items-center justify-center self-end text-muted hover:text-ink lg:flex"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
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
