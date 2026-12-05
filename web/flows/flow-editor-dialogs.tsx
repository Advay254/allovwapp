import {
  FLOW_NODE_TYPES,
  FLOW_SPECS,
  isTrigger,
  type FlowDetail,
  type FlowNodeType,
} from '@allov/shared';
import { Banner } from '../components/banner';
import { Button } from '../components/button';
import { Dialog } from '../components/dialog';
import { FlowSettingsDialog } from './flow-settings-dialog';

interface Props {
  archiveOpen: boolean;
  onCloseArchive: () => void;
  flow: FlowDetail;
  dependents:
    | {
        errorReports: Array<{ id: string; name: string }>;
        callers: Array<{ id: string; name: string }>;
      }
    | undefined;
  archiving: boolean;
  onArchive: () => void;
  insertOpen: boolean;
  onCloseInsert: () => void;
  onInsert: (type: FlowNodeType) => void;
  settingsOpen: boolean;
  onCloseSettings: () => void;
  sessions: Array<{ id: string; name: string }>;
  errorTargets: Array<{ id: string; name: string }>;
  defaultTimeout: number;
  maxTimeout: number;
  isErrorFlow: boolean;
  onNote: (text: string | null) => void;
}

/** The archive confirmation, the add-a-step list for a line, and the flow settings. */
export function FlowEditorDialogs(p: Props) {
  const { flow } = p;
  return (
    <>
      <Dialog open={p.archiveOpen} onClose={() => p.onCloseArchive()} title="Archive this flow?">
        <div className="space-y-3 text-sm text-ink">
          {flow.published ? (
            <Banner
              tone="warning"
              title="This flow is live. It will be unpublished, runs in progress will be stopped, and then it will be archived."
            />
          ) : (
            <p>
              Archived flows never run and are hidden from the list. You can unarchive it later as a
              draft.
            </p>
          )}
          {p.dependents?.errorReports.length ? (
            <p>
              These flows will lose their error report:{' '}
              {p.dependents.errorReports.map((f) => f.name).join(', ')}.
            </p>
          ) : null}
          {p.dependents?.callers.length ? (
            <p>
              These flows call it and will fail at the Run flow step:{' '}
              {p.dependents.callers.map((f) => f.name).join(', ')}.
            </p>
          ) : null}
          <div className="flex justify-end gap-3">
            <Button variant="secondary" onClick={() => p.onCloseArchive()}>
              Cancel
            </Button>
            <Button loading={p.archiving} onClick={() => p.onArchive()}>
              {flow.published ? 'Unpublish and archive' : 'Archive'}
            </Button>
          </div>
        </div>
      </Dialog>
      <Dialog open={p.insertOpen} onClose={() => p.onCloseInsert()} title="Add a step here">
        <ul className="grid gap-2 sm:grid-cols-2">
          {FLOW_NODE_TYPES.filter((t) => !isTrigger(t)).map((t) => (
            <li key={t}>
              <button
                type="button"
                onClick={() => p.onInsert(t)}
                className="min-h-11 w-full rounded-md border border-line bg-surface px-3 text-left text-sm text-ink hover:bg-canvas"
              >
                {FLOW_SPECS[t].label}
              </button>
            </li>
          ))}
        </ul>
      </Dialog>
      {p.settingsOpen ? (
        <FlowSettingsDialog
          open
          onClose={p.onCloseSettings}
          flow={flow}
          sessions={p.sessions}
          errorTargets={p.errorTargets}
          defaultTimeout={p.defaultTimeout}
          maxTimeout={p.maxTimeout}
          isErrorFlow={p.isErrorFlow}
          onNote={p.onNote}
        />
      ) : null}
    </>
  );
}
