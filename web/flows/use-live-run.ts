import { useEffect, useMemo, useState } from 'react';
import type { FlowExecutionDetail } from '@allov/shared';
import { api } from '../lib/api';
import { onFlowNotice, type FlowStepNotice } from '../lib/live';
import { stepsOf } from './flow-run-panel';
import type { MarkInfo } from './flow-node-view';

export interface LiveRun {
  marks: Map<string, MarkInfo>;
  state: 'running' | 'succeeded' | 'failed';
  reason: string | null;
  failedStep: string | null;
  waitUntil: Map<string, number>;
}

/**
 * Tells the server this editor is watching the flow, paints step notices as they arrive, and
 * merges them with the result of a stored or test run that is shown on the canvas.
 */
export function useLiveRun(flowId: string, overlay: FlowExecutionDetail | null) {
  const [liveRun, setLiveRun] = useState<LiveRun | null>(null);
  const [, setTick] = useState(0);
  const marks = useMemo(() => {
    if (liveRun) return liveRun.marks;
    if (!overlay) return null;
    return new Map(
      stepsOf(overlay).map((s): [string, MarkInfo] => [
        s.id,
        { mark: s.status, label: s.error?.message },
      ]),
    );
  }, [overlay, liveRun]);

  // Tell the server this editor is watching, and paint step notices as they arrive.
  useEffect(() => {
    const ping = () => void api.post(`/flows/${flowId}/watch`, {}).catch(() => undefined);
    ping();
    const timer = setInterval(ping, 20_000);
    const off = onFlowNotice((n: FlowStepNotice) => {
      if (n.flowId !== flowId) return;
      setLiveRun((old) => {
        const base =
          old && old.state === 'running'
            ? old
            : {
                marks: new Map<string, MarkInfo>(),
                state: 'running' as const,
                reason: null,
                failedStep: null,
                waitUntil: new Map<string, number>(),
              };
        const e = n.event;
        if (!e) return base;
        if (e.nodeId === '')
          return {
            ...base,
            state: e.state === 'failed' ? 'failed' : 'succeeded',
            reason: e.message ?? null,
          };
        const marks = new Map(base.marks);
        const waitUntil = new Map(base.waitUntil);
        if (e.state === 'started') marks.set(e.nodeId, { mark: 'running' });
        else if (e.state === 'waiting') {
          marks.set(e.nodeId, { mark: 'waiting' });
          if (e.untilMs) waitUntil.set(e.nodeId, e.untilMs);
        } else if (e.state === 'retrying')
          marks.set(e.nodeId, {
            mark: 'retrying',
            label: `Retrying (${e.attempt} of ${e.of}), next attempt in ${Math.round((e.nextInMs ?? 0) / 1000)}s`,
          });
        else if (e.state === 'succeeded') {
          marks.set(e.nodeId, { mark: 'succeeded' });
          waitUntil.delete(e.nodeId);
        } else if (e.state === 'failed') {
          marks.set(e.nodeId, {
            mark: 'failed',
            label: e.message ? `Failed: ${e.message}` : 'Failed',
          });
          return {
            ...base,
            marks,
            waitUntil,
            failedStep: e.nodeId,
            reason: e.message ?? base.reason,
          };
        } else if (e.state === 'skipped') marks.set(e.nodeId, { mark: 'skipped' });
        return { ...base, marks, waitUntil };
      });
    });
    const clock = setInterval(() => setTick((t) => t + 1), 1000);
    return () => {
      clearInterval(timer);
      clearInterval(clock);
      off();
    };
  }, [flowId]);
  return { liveRun, setLiveRun, marks };
}
