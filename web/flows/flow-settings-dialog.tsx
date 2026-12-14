import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { FlowDetail, FlowSettingsBody } from '@allov/shared';
import { Banner } from '../components/banner';
import { Button } from '../components/button';
import { ConfirmDialog } from '../components/confirm-dialog';
import { Dialog } from '../components/dialog';
import { Toggle } from '../components/toggle';
import { ApiError, api } from '../lib/api';
import { useCanConfirm } from '../lib/use-write-access';
import { runtimeConfig } from '../lib/config';
import { NumberField, PlainSelect, TemplateField } from './flow-fields';

interface Props {
  open: boolean;
  onClose: () => void;
  flow: FlowDetail;
  sessions: Array<{ id: string; name: string }>;
  errorTargets: Array<{ id: string; name: string }>;
  defaultTimeout: number;
  maxTimeout: number;
  isErrorFlow: boolean;
  onNote: (text: string) => void;
}

export function FlowSettingsDialog({
  open,
  onClose,
  flow,
  sessions,
  errorTargets,
  defaultTimeout,
  maxTimeout,
  isErrorFlow,
  onNote,
}: Props) {
  const queryClient = useQueryClient();
  const { prefix } = runtimeConfig();
  const [scope, setScope] = useState<'all' | 'session'>(flow.scope);
  const [sessionId, setSessionId] = useState(flow.sessionId ?? '');
  const [timeout, setTimeoutMinutes] = useState(flow.settings.timeoutMinutes ?? defaultTimeout);
  const [saveSuccess, setSaveSuccess] = useState(flow.settings.saveSuccess === true);
  const [saveFailed, setSaveFailed] = useState(flow.settings.saveFailed === true);
  const [saveTest, setSaveTest] = useState(flow.settings.saveTest === true);
  const [report, setReport] = useState(Boolean(flow.settings.errorFlowId));
  const [errorFlowId, setErrorFlowId] = useState(flow.settings.errorFlowId ?? '');
  const [notes, setNotes] = useState(flow.description);
  const [clearing, setClearing] = useState(false);
  const canConfirm = useCanConfirm();
  const save = useMutation({
    mutationFn: () =>
      api.patch<FlowDetail>(`/flows/${flow.id}`, {
        description: notes,
        scope,
        sessionId: scope === 'session' ? sessionId || null : null,
        settings: {
          timeoutMinutes: timeout,
          saveSuccess,
          saveFailed,
          saveTest,
          errorFlowId: report && errorFlowId ? errorFlowId : null,
        } satisfies FlowSettingsBody,
      }),
    onSuccess: (updated) => {
      queryClient.setQueryData(['flow', flow.id], (old: FlowDetail | undefined) =>
        old ? { ...old, ...updated, graph: old.graph } : updated,
      );
      void queryClient.invalidateQueries({ queryKey: ['flows'] });
      onClose();
    },
  });
  const none = errorTargets.length === 0;
  return (
    <Dialog open={open} onClose={onClose} title="Flow settings">
      <div className="space-y-4">
        <PlainSelect
          label="Runs on"
          info="Whether the flow listens to every session or only one."
          value={scope}
          onChange={(v) => setScope(v as 'all' | 'session')}
          options={[
            ['all', 'Every session'],
            ['session', 'One session'],
          ]}
        />
        {scope === 'session' ? (
          <PlainSelect
            label="Session"
            info="The linked number this uses. Left empty, it uses the one the flow started from."
            value={sessionId}
            onChange={setSessionId}
            options={[
              ['', 'Choose a session'],
              ...sessions.map((s): [string, string] => [s.id, s.name]),
            ]}
          />
        ) : null}
        <NumberField
          label="Run time limit (minutes)"
          value={timeout}
          min={1}
          max={maxTimeout}
          onChange={setTimeoutMinutes}
          helper={`A run that takes longer is stopped. The most you can set is ${maxTimeout} minutes.`}
        />
        <fieldset className="space-y-1">
          <legend className="text-sm font-medium text-ink">Saved runs</legend>
          <p className="text-sm text-muted">
            Each kind keeps the latest 6. Nothing is stored for a kind that is off.
          </p>
          <Toggle
            label="Save successful runs"
            info="On, runs that worked are kept in the history and take up database space."
            checked={saveSuccess}
            onChange={setSaveSuccess}
          />
          <Toggle
            label="Save failed runs"
            info="On, runs that failed are kept so you can see what went wrong."
            checked={saveFailed}
            onChange={setSaveFailed}
          />
          <Toggle
            label="Save test runs"
            info="On, your tests are kept in the run history."
            checked={saveTest}
            onChange={setSaveTest}
          />
        </fieldset>
        <div className="space-y-2">
          <Toggle
            label="Error report"
            info="On, a failed run starts the error flow you choose."
            checked={report}
            disabled={none || isErrorFlow}
            onChange={setReport}
            help={
              isErrorFlow
                ? 'A flow that starts with an Error trigger cannot report its own errors onward.'
                : none
                  ? 'Create a flow that starts with an Error trigger first.'
                  : 'When a live run of this flow fails or times out, start another flow with the details.'
            }
          />
          {none && !isErrorFlow ? (
            <p className="text-sm">
              <Link to={`${prefix}/flows`} className="text-link">
                Create one from a template
              </Link>
            </p>
          ) : null}
          {report && !none ? (
            <PlainSelect
              label="Error flow"
              info="The flow that runs when this one fails."
              value={errorFlowId}
              onChange={setErrorFlowId}
              options={[
                ['', 'Choose a flow'],
                ...errorTargets.map((s): [string, string] => [s.id, s.name]),
              ]}
            />
          ) : null}
        </div>
        <TemplateField
          multiline
          label="Notes"
          info="Only people in this workspace see them."
          value={notes}
          onChange={setNotes}
          rows={2}
          placeholder="Add a short note for your team"
        />
        {canConfirm ? (
          <div>
            <Button variant="secondary" onClick={() => setClearing(true)}>
              Clear memory
            </Button>
            <p className="mt-1 text-sm text-muted">
              Removes every value this flow remembers. Needs your password.
            </p>
          </div>
        ) : null}
        {save.error instanceof ApiError ? (
          <Banner tone="warning" title={save.error.message} />
        ) : null}
        <div className="flex justify-end gap-3">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={save.isPending} onClick={() => save.mutate()}>
            Save settings
          </Button>
        </div>
      </div>
      {clearing ? (
        <ConfirmDialog
          open
          onClose={() => setClearing(false)}
          title="Clear this flow's memory?"
          description="Every value this flow remembers is removed. Flows that rely on it will start again from nothing."
          action="flow.clear_memory"
          targetId={flow.id}
          confirmLabel="Clear memory"
          run={async (token) => {
            const r = await api.post<{ removed: number }>(
              `/flows/${flow.id}/memory/clear`,
              {},
              { confirm: token },
            );
            onNote(`Memory cleared. ${r.removed} value${r.removed === 1 ? '' : 's'} removed.`);
          }}
        />
      ) : null}
    </Dialog>
  );
}
