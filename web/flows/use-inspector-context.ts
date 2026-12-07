import { useMemo } from 'react';
import type { UseMutationResult } from '@tanstack/react-query';
import type {
  FlowDetail,
  FlowGraph,
  FlowSummary,
  GatewaySession,
  SettingsView,
} from '@allov/shared';
import { availableData } from './flow-data';
import type { InspectorContext } from './flow-inspector';

/** The data the inspector offers for the selected step, and what its fields need to know. */
export function useInspectorContext(p: {
  graph: FlowGraph;
  selected: string | null;
  flow: FlowDetail;
  settings: SettingsView | undefined;
  sessions: GatewaySession[];
  callable: FlowSummary[];
  errorTargets: FlowSummary[];
  revealed: string | null;
  regenerate: UseMutationResult<unknown, Error, void>;
}) {
  const { graph, selected, flow, settings, regenerate } = p;
  const secretNames = settings?.flowSecretNames ?? [];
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
    sessions: p.sessions,
    callable: p.callable,
    errorTargets: p.errorTargets,
    aiConfigured: Boolean(settings?.values.ai.baseUrl),
    webhook: {
      hasToken: flow.hasWebhookToken,
      flowId: flow.id,
      baseUrl: window.location.origin,
      revealed: p.revealed,
      onRegenerate: () => regenerate.mutate(),
      regenerating: regenerate.isPending,
      published: flow.published,
    },
  };
  return { data, inspectorCtx };
}

export function saveLabelOf(state: string, hasChanges: boolean): string {
  if (state === 'saving') return 'Saving...';
  if (state === 'dirty') return 'Unsaved changes';
  if (state === 'error') return 'Could not save. Retrying on your next change.';
  return hasChanges ? 'Draft saved' : 'Saved';
}

/** Published flows this one may call, and published error flows it may report to. */
export function flowTargets(all: FlowSummary[], selfId: string) {
  const live = all.filter((f) => f.published && f.id !== selfId);
  return {
    callable: live.filter((f) => f.triggerType === 'trigger.called'),
    errorTargets: live.filter((f) => f.triggerType === 'trigger.error'),
  };
}
