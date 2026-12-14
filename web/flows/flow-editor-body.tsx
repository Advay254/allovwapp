import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useCallback, useMemo, useRef, useState } from 'react';
import { ArrowLeft, PanelLeftClose, PanelLeftOpen, Plus, X } from 'lucide-react';
import { Button } from '../components/button';
import { Dialog } from '../components/dialog';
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
import { FlowEditorBanners } from './flow-editor-banners';
import { useFlowMutations } from './use-flow-mutations';
import { useAutosave } from './use-autosave';
import { useLiveRun } from './use-live-run';
import { useFollowedEdges } from './use-followed-edges';
import { useFlowGraph } from './flow-state';
import { useEditorKeys } from './use-editor-keys';
import { flowTargets, saveLabelOf, useInspectorContext } from './use-inspector-context';
import { useFlowEdits } from './use-flow-edits';

type Panel = 'step' | 'test' | 'runs' | null;
const PANEL_TITLE = { step: 'Step', test: 'Test', runs: 'Runs' } as const;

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
  const [params] = useSearchParams();
  // One panel at a time, all closed until asked for.
  const [panel, setPanel] = useState<Panel>(params.get('panel') === 'runs' ? 'runs' : null);
  const [adding, setAdding] = useState(false);
  const [hintSeen, setHintSeen] = useSavedFlag('allov.flow.hint-seen', false);
  const [overlay, setOverlay] = useState<FlowExecutionDetail | null>(null);
  const [insertEdge, setInsertEdge] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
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
      // A new step is selected, not opened, so the canvas stays in view.
      onAdded: () => setAdding(false),
      insertEdge,
      setInsertEdge,
    });
  useEditorKeys({
    undo,
    redo,
    save: () => void autosave.flush(),
    duplicate: duplicateSelected,
    focusSteps: () => {
      if (window.matchMedia?.('(max-width: 1023px)').matches) setAdding(true);
      setPaletteCollapsed(false);
      setTimeout(() => searchRef.current?.focus(), 0);
    },
    openTest: () => setPanel('test'),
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
  const openStep = useCallback((id: string) => {
    setSelected(id);
    setPanel('step');
  }, []);
  const closePanel = () => setPanel(null);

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
        onTest={() => setPanel('test')}
        onRuns={() => setPanel('runs')}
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

      {hintSeen ? null : (
        <div className="flex items-center gap-2 border-b border-line bg-soft-info px-3 text-sm text-ink">
          <p className="flex-1 py-2">
            Tap a step to select it. Double tap to edit it. Use the plus on a line to add a step.
          </p>
          <button
            type="button"
            aria-label="Dismiss the hint"
            onClick={() => setHintSeen(true)}
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        <aside
          className={`hidden shrink-0 flex-col border-r border-line bg-surface lg:flex ${paletteCollapsed ? 'w-12' : 'w-56'}`}
        >
          <button
            type="button"
            onClick={() => setPaletteCollapsed(!paletteCollapsed)}
            aria-expanded={!paletteCollapsed}
            aria-label={paletteCollapsed ? 'Show the steps list' : 'Hide the steps list'}
            className="flex min-h-11 min-w-11 items-center justify-center self-end text-muted hover:text-ink"
          >
            {paletteCollapsed ? (
              <PanelLeftOpen className="h-5 w-5" aria-hidden="true" />
            ) : (
              <PanelLeftClose className="h-5 w-5" aria-hidden="true" />
            )}
          </button>
          {paletteCollapsed ? null : (
            <div className="flex min-h-0 flex-1 flex-col">
              <FlowPalette onAdd={addNode} hasTrigger={hasTrigger} searchRef={searchRef} />
            </div>
          )}
        </aside>
        <main className="flex min-w-0 flex-1 flex-col" aria-label="Canvas">
          <div className="relative min-h-0 flex-1">
            <FlowCanvas
              graph={graph}
              onGraph={(g, record) => commit(g, record)}
              selectedId={selected}
              onSelect={setSelected}
              onEdit={openStep}
              onDuplicate={duplicateSelected}
              fitKey={panel ?? 'closed'}
              issues={issues}
              marks={marks}
              followed={followed}
              onInsertOnEdge={setInsertEdge}
              onDeleteNode={deleteNode}
              readOnly={readOnly}
            />
            <div className="absolute right-3 top-3 flex flex-wrap justify-end gap-2">
              {overlay ? (
                <Button variant="secondary" onClick={() => setOverlay(null)}>
                  Hide run
                </Button>
              ) : null}
              {readOnly ? null : (
                <div className="lg:hidden">
                  <Button variant="secondary" icon={Plus} onClick={() => setAdding(true)}>
                    Add step
                  </Button>
                </div>
              )}
            </div>
          </div>
          <FlowProblems issues={issues} errorCount={errors.length} onSelect={openStep} />
        </main>
        {panel ? (
          <aside
            aria-label={PANEL_TITLE[panel]}
            className="fixed inset-0 z-40 flex flex-col overflow-y-auto bg-surface lg:static lg:z-auto lg:w-[22rem] lg:shrink-0 lg:border-l lg:border-line"
          >
            <div className="sticky top-0 z-10 flex items-center gap-2 border-b border-line bg-surface px-2">
              <button
                type="button"
                onClick={closePanel}
                aria-label="Back to the canvas"
                className="inline-flex h-11 w-11 items-center justify-center rounded-md hover:bg-canvas lg:hidden"
              >
                <ArrowLeft className="h-5 w-5" aria-hidden="true" />
              </button>
              <h2 className="flex-1 py-3 font-display text-base font-semibold lg:pl-2">
                {PANEL_TITLE[panel]}
              </h2>
              <button
                type="button"
                onClick={closePanel}
                aria-label="Close the panel"
                className="hidden h-11 w-11 items-center justify-center rounded-md text-muted hover:text-ink lg:inline-flex"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <FlowSidePanel
              tab={panel === 'step' ? 'edit' : panel}
              graph={graph}
              selectedNode={selectedNode}
              data={data}
              readOnly={readOnly}
              inspectorCtx={inspectorCtx}
              flowId={flow.id}
              overlay={overlay}
              onOverlay={setOverlay}
              onShowCanvas={() => {
                if (window.matchMedia?.('(max-width: 1023px)').matches) setPanel(null);
              }}
              testDisabled={readOnly || autosave.state !== 'saved' || errors.length > 0}
              onPatchNode={patchNode}
              onCommit={commit}
              onNotice={setNotice}
              onDeleteNode={deleteNode}
            />
          </aside>
        ) : null}
      </div>
      <Dialog open={adding} onClose={() => setAdding(false)} title="Add step">
        <div className="flex max-h-[60dvh] flex-col">
          <FlowPalette onAdd={addNode} hasTrigger={hasTrigger} searchRef={searchRef} />
        </div>
      </Dialog>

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
