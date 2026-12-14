import type { FlowNode } from '@allov/shared';
import { Banner } from '../components/banner';
import { LiveRunBanner } from './flow-live-banner';
import type { LiveRun } from './use-live-run';

/** Everything the editor says above the canvas: run state, publish errors, the one time secret. */
export function FlowEditorBanners({
  liveRun,
  nodes,
  onHideRun,
  publishError,
  revealed,
  archived,
}: {
  liveRun: LiveRun | null;
  nodes: FlowNode[];
  onHideRun: () => void;
  publishError: string | null;
  revealed: string | null;
  archived: boolean;
}) {
  return (
    <>
      {liveRun ? <LiveRunBanner liveRun={liveRun} nodes={nodes} onHide={onHideRun} /> : null}
      {publishError ? (
        <div className="px-4 pt-2">
          <Banner tone="warning" title={publishError} />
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
      {archived ? (
        <div className="px-4 pt-2">
          <Banner tone="info" title="This flow is archived and does not run. Restore it to edit." />
        </div>
      ) : null}
    </>
  );
}
