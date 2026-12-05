import { useMutation, useQuery } from '@tanstack/react-query';
import { CircleAlert, CircleCheck } from 'lucide-react';
import { useState } from 'react';
import type { FlowExecutionDetail, FlowExecutionSummary } from '@allov/shared';
import { Banner } from '../components/banner';
import { Button } from '../components/button';
import { ApiError, api } from '../lib/api';
import { absoluteTime } from '../lib/format';
import { TEXT_SAMPLE } from './flow-sample';

export interface StepView {
  id: string;
  name: string;
  type: string;
  status: 'succeeded' | 'failed' | 'skipped' | 'continued';
  attempts: number;
  durationMs: number;
  output: unknown;
  error: { code: string; message: string; hint: string | null } | null;
  followed: string[];
  note: string | null;
}

export function stepsOf(detail: FlowExecutionDetail | undefined): StepView[] {
  const steps = detail?.detail['steps'];
  return Array.isArray(steps) ? (steps as StepView[]) : [];
}

function StepList({ steps }: { steps: StepView[] }) {
  return (
    <ol className="space-y-2">
      {steps.map((s) => (
        <li key={s.id} className="rounded-md border border-line bg-surface p-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-2 font-medium text-ink">
              {s.status === 'failed' ? (
                <CircleAlert className="h-4 w-4 text-danger" aria-hidden="true" />
              ) : (
                <CircleCheck
                  className={`h-4 w-4 ${s.status === 'skipped' ? 'text-muted' : 'text-ok'}`}
                  aria-hidden="true"
                />
              )}
              {s.name}
            </span>
            <span className="text-xs text-muted">
              {s.status === 'skipped'
                ? 'Not run'
                : s.status === 'continued'
                  ? 'Failed, error path followed'
                  : s.status === 'failed'
                    ? 'Failed'
                    : 'Succeeded'}
              {s.attempts > 1 ? `, ${s.attempts} attempts` : ''}
              {s.status !== 'skipped' ? `, ${s.durationMs} ms` : ''}
            </span>
          </div>
          {s.error ? (
            <p className="mt-2 text-danger">
              {s.error.message}
              {s.error.hint ? ` ${s.error.hint}` : ''}
            </p>
          ) : null}
          {s.note ? <p className="mt-1 text-muted">{s.note}</p> : null}
          {s.output !== null && s.output !== undefined && s.status !== 'skipped' ? (
            <pre className="mt-2 max-h-40 overflow-auto rounded-sm bg-canvas p-2 font-mono text-xs text-ink">
              {JSON.stringify(s.output, null, 2)}
            </pre>
          ) : null}
        </li>
      ))}
    </ol>
  );
}

interface TestProps {
  flowId: string;
  triggerType: string | null;
  onResult: (detail: FlowExecutionDetail | null) => void;
  disabled: boolean;
}

/** Runs the draft with sample data. A dry run sends and writes nothing. */
export function TestPanel({ flowId, triggerType, onResult, disabled }: TestProps) {
  const [sample, setSample] = useState(TEXT_SAMPLE[triggerType ?? ''] ?? '{}');
  const [live, setLive] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [steps, setSteps] = useState<StepView[]>([]);
  const run = useMutation({
    mutationFn: async () => {
      let parsed: Record<string, unknown> = {};
      try {
        parsed = JSON.parse(sample || '{}') as Record<string, unknown>;
      } catch {
        throw new Error('The sample data is not valid JSON.');
      }
      const result = await api.post<{
        executionId: string | null;
        status: string;
        message: string | null;
        steps: StepView[];
      }>(`/flows/${flowId}/test`, { mode: live ? 'live' : 'dry', sample: parsed });
      return { result, steps: result.steps };
    },
    onMutate: () => setParseError(null),
    onSuccess: ({ steps: done, result }) => {
      setSteps(done);
      onResult({
        id: result.executionId ?? 'test',
        flowId,
        kind: 'test',
        status: result.status,
        triggerLabel: 'Test',
        startedAt: new Date().toISOString(),
        durationMs: null,
        errorMessage: result.message,
        detail: { steps: done },
      });
    },
  });
  const message =
    run.error instanceof ApiError
      ? run.error.message
      : run.error instanceof Error
        ? run.error.message
        : null;
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted">
        {live
          ? 'A live test sends real messages and writes real memory.'
          : 'Nothing is sent until you choose Send for real.'}
      </p>
      <label className="block text-sm font-medium text-ink" htmlFor="sample">
        Sample data (JSON)
      </label>
      <textarea
        id="sample"
        value={sample}
        onChange={(e) => setSample(e.target.value)}
        rows={5}
        className="w-full rounded-md border border-line-strong bg-surface p-3 font-mono text-sm text-ink"
        spellCheck={false}
      />
      <label className="flex min-h-11 items-center gap-2 text-sm text-ink">
        <input
          type="checkbox"
          className="h-5 w-5"
          checked={live}
          onChange={(e) => setLive(e.target.checked)}
        />
        Send for real
      </label>
      <Button loading={run.isPending} disabled={disabled} onClick={() => run.mutate()}>
        {live ? 'Run live test' : 'Run test'}
      </Button>
      {parseError ? <Banner tone="danger" title={parseError} /> : null}
      {message ? <Banner tone="danger" title={message} /> : null}
      {run.data ? (
        <Banner
          tone={run.data.result.status.startsWith('succeeded') ? 'success' : 'danger'}
          title={
            run.data.result.status.startsWith('succeeded')
              ? run.data.result.status === 'succeeded'
                ? 'The test run finished.'
                : 'The test run finished with a handled error.'
              : (run.data.result.message ?? 'The test run did not finish.')
          }
        />
      ) : null}
      {steps.length ? <StepList steps={steps} /> : null}
    </div>
  );
}

/** Past runs of the flow, newest first, with the step by step detail of the one you open. */
export function ExecutionsPanel({
  flowId,
  onOpen,
}: {
  flowId: string;
  onOpen: (detail: FlowExecutionDetail | null) => void;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const list = useQuery({
    queryKey: ['flow-executions', flowId],
    queryFn: () => api.get<{ items: FlowExecutionSummary[] }>(`/flows/${flowId}/executions`),
  });
  const detail = useQuery({
    queryKey: ['flow-execution', flowId, openId],
    queryFn: () => api.get<FlowExecutionDetail>(`/flows/${flowId}/executions/${openId}`),
    enabled: openId !== null,
  });
  if (list.isPending) return <p className="text-sm text-muted">Loading runs...</p>;
  if (!list.data?.items.length)
    return (
      <p className="text-sm text-muted">
        No saved runs. Nothing is stored until you turn on saving in the flow's Settings: successful
        runs, failed runs or test runs. Each kind keeps the latest 6.
      </p>
    );
  return (
    <div className="space-y-3">
      <ul className="space-y-1">
        {list.data.items.map((x) => (
          <li key={x.id}>
            <button
              type="button"
              onClick={() => {
                setOpenId(x.id);
                onOpen(null);
              }}
              aria-pressed={openId === x.id}
              className={`flex min-h-11 w-full flex-wrap items-center justify-between gap-2 rounded-md border px-3 text-left text-sm ${openId === x.id ? 'border-ink bg-canvas' : 'border-line bg-surface hover:bg-canvas'}`}
            >
              <span className="text-ink">
                {x.kind === 'test' ? 'Test: ' : ''}
                {x.triggerLabel || 'Run'}
              </span>
              <span className={x.status.startsWith('succeeded') ? 'text-ok' : 'text-danger'}>
                {x.status.replace('_', ' ')}
              </span>
              <span className="w-full text-xs text-muted">
                {absoluteTime(x.startedAt)}
                {x.durationMs !== null ? `, ${x.durationMs} ms` : ''}
                {x.errorMessage ? `. ${x.errorMessage}` : ''}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {detail.data ? (
        <div className="space-y-2">
          <Button variant="secondary" onClick={() => onOpen(detail.data)}>
            Show this run on the canvas
          </Button>
          <StepList steps={stepsOf(detail.data)} />
        </div>
      ) : null}
    </div>
  );
}
