import { useCallback, useEffect, useRef, useState } from 'react';
import type { FlowDetail, FlowGraph } from '@allov/shared';
import { api } from '../lib/api';

/** Saves the draft a second after the last change. Returns the state and a way to save at once. */
export function useAutosave(
  flowId: string,
  graph: FlowGraph,
  name: string,
  enabled: boolean,
  onSaved: (d: FlowDetail) => void,
) {
  const [state, setState] = useState<'saved' | 'dirty' | 'saving' | 'error'>('saved');
  const first = useRef(true);
  const latest = useRef({ graph, name });
  latest.current = { graph, name };
  const inflight = useRef<Promise<unknown> | null>(null);
  const save = useCallback(async () => {
    setState('saving');
    try {
      const run = api.patch<FlowDetail>(`/flows/${flowId}`, latest.current);
      inflight.current = run;
      onSaved(await run);
      setState('saved');
    } catch {
      setState('error');
    }
  }, [flowId, onSaved]);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (!enabled) return;
    setState('dirty');
    const t = setTimeout(() => void save(), 1000);
    return () => clearTimeout(t);
  }, [graph, name, enabled, save]);
  return { state, flush: save };
}
