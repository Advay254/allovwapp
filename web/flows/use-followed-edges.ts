import { useMemo } from 'react';
import type { FlowExecutionDetail, FlowGraph } from '@allov/shared';
import { stepsOf } from './flow-run-panel';
import type { LiveRun } from './use-live-run';

/** Edges the shown run actually followed, so the canvas can draw them. None while a run is live. */
export function useFollowedEdges(
  graph: FlowGraph,
  overlay: FlowExecutionDetail | null,
  liveRun: LiveRun | null,
) {
  const { edges } = graph;
  return useMemo(() => {
    if (!overlay || liveRun) return null;
    const steps = new Map(stepsOf(overlay).map((s) => [s.id, s]));
    return new Set(
      edges
        .filter(
          (e) =>
            steps.get(e.source)?.followed.includes(e.sourceHandle) &&
            steps.get(e.target)?.status !== 'skipped',
        )
        .map((e) => e.id),
    );
  }, [overlay, liveRun, edges]);
}
