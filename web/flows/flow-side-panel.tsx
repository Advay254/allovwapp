import { isTrigger, type FlowExecutionDetail, type FlowGraph, type FlowNode } from '@allov/shared';
import { Button } from '../components/button';
import { DataContext } from './flow-fields';
import type { DataItem } from './flow-data';
import { FlowInspector, type InspectorContext } from './flow-inspector';
import { ExecutionsPanel, TestPanel } from './flow-run-panel';
import { renameNode } from './flow-state';

interface Props {
  tab: 'edit' | 'test' | 'runs';
  graph: FlowGraph;
  selectedNode: FlowNode | null;
  data: DataItem[];
  readOnly: boolean;
  inspectorCtx: InspectorContext;
  flowId: string;
  overlay: FlowExecutionDetail | null;
  onOverlay: (detail: FlowExecutionDetail | null) => void;
  onShowCanvas: () => void;
  testDisabled: boolean;
  onPatchNode: (id: string, patch: Partial<FlowNode>) => void;
  onCommit: (graph: FlowGraph) => void;
  onNotice: (text: string) => void;
  onDeleteNode: (id: string) => void;
}

/** What the open panel shows: the selected step, the test run or past runs. */
export function FlowSidePanel(props: Props) {
  const {
    tab,
    graph,
    selectedNode,
    data,
    readOnly,
    inspectorCtx,
    flowId,
    overlay,
    onOverlay,
    onShowCanvas,
    testDisabled,
    onPatchNode,
    onCommit,
    onNotice,
    onDeleteNode,
  } = props;
  return (
    <>
      <div className="p-4">
        {tab === 'edit' ? (
          selectedNode ? (
            <DataContext.Provider value={data}>
              <fieldset disabled={readOnly} className="min-w-0">
                <FlowInspector
                  key={selectedNode.id}
                  node={selectedNode}
                  ctx={inspectorCtx}
                  onConfig={(patch) =>
                    onPatchNode(selectedNode.id, { config: { ...selectedNode.config, ...patch } })
                  }
                  onNode={(patch) => onPatchNode(selectedNode.id, patch)}
                  onRename={(to) => {
                    if (
                      graph.nodes.some(
                        (n) =>
                          n.id !== selectedNode.id &&
                          n.name.trim().toLowerCase() === to.trim().toLowerCase(),
                      )
                    ) {
                      onNotice(`Another step is already called "${to}". Choose a different name.`);
                      return;
                    }
                    const r = renameNode(graph, selectedNode.id, to);
                    onCommit(r.graph);
                    onNotice(
                      r.updated
                        ? `Renamed. ${r.updated} reference${r.updated === 1 ? '' : 's'} updated.`
                        : 'Renamed.',
                    );
                  }}
                  onDelete={() => onDeleteNode(selectedNode.id)}
                />
              </fieldset>
            </DataContext.Provider>
          ) : (
            <p className="text-sm text-muted">Select a step on the canvas to edit it.</p>
          )
        ) : null}
        {tab === 'test' ? (
          <TestPanel
            key={graph.nodes.find((n) => isTrigger(n.type))?.type ?? 'none'}
            flowId={flowId}
            triggerType={graph.nodes.find((n) => isTrigger(n.type))?.type ?? null}
            needsSession={graph.nodes.some((n) =>
              [
                'action.send',
                'action.react',
                'action.mark_read',
                'action.memory',
                'action.group',
                'action.wait_reply',
                'trigger.message',
                'trigger.session_status',
                'trigger.status_received',
              ].includes(n.type),
            )}
            onResult={onOverlay}
            disabled={testDisabled}
          />
        ) : null}
        {tab === 'runs' ? (
          <ExecutionsPanel
            flowId={flowId}
            onOpen={(d) => {
              onOverlay(d);
              onShowCanvas();
            }}
          />
        ) : null}
        {overlay ? (
          <div className="mt-4">
            <Button variant="secondary" onClick={() => onOverlay(null)}>
              Hide run on canvas
            </Button>
          </div>
        ) : null}
      </div>
    </>
  );
}
