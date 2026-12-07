import type { FlowNode } from '@allov/shared';
import { Banner } from '../components/banner';
import type { LiveRun } from './use-live-run';

/** A run's message often starts with the step name already. It is not said twice. */
function startsWithName(reason: string | null, name: string | undefined): boolean {
  return !!reason && !!name && reason.startsWith(`${name}:`);
}

/** Says whether a run is going, and which step failed or is waiting. */
export function LiveRunBanner({
  liveRun,
  nodes,
  onHide,
}: {
  liveRun: LiveRun;
  nodes: FlowNode[];
  onHide: () => void;
}) {
  const nameOf = (id: string | null) => nodes.find((n) => n.id === id)?.name;
  return (
    <div className="px-4 pt-2" aria-live="polite">
      <Banner
        tone={
          liveRun.state === 'running'
            ? 'info'
            : liveRun.state === 'succeeded'
              ? 'success'
              : 'danger'
        }
        title={
          liveRun.state === 'running'
            ? 'Running'
            : liveRun.state === 'succeeded'
              ? 'Succeeded'
              : liveRun.reason?.toLowerCase().includes('longer than')
                ? 'Timed out'
                : 'Failed'
        }
      >
        {liveRun.failedStep ? (
          <span>
            {startsWithName(liveRun.reason, nameOf(liveRun.failedStep))
              ? liveRun.reason
              : `${nameOf(liveRun.failedStep) ?? 'A step'}: ${liveRun.reason ?? 'It failed.'}`}
          </span>
        ) : null}
        {[...liveRun.waitUntil.entries()].map(([id, until]) => (
          <span key={id} className="block">
            {nameOf(id)}: waiting, {Math.max(0, Math.round((until - Date.now()) / 1000))}s left
          </span>
        ))}
        {liveRun.state !== 'running' ? (
          <button type="button" className="mt-1 text-link underline" onClick={() => onHide()}>
            Hide
          </button>
        ) : null}
      </Banner>
    </div>
  );
}
