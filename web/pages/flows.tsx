import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { FLOW_SPECS, type FlowDetail, type FlowNodeType, type FlowSummary } from '@allov/shared';
import { Banner } from '../components/banner';
import { Button } from '../components/button';
import { ConfirmDialog } from '../components/confirm-dialog';
import { Dialog } from '../components/dialog';
import { DataTable, useUrlFilters } from '../components/data-table';
import { useToast } from '../components/toast';
import { TextField } from '../components/field';
import { PageHeader } from '../components/page-header';
import { StatusPill } from '../components/status-pill';
import { ApiError, api } from '../lib/api';
import { runtimeConfig } from '../lib/config';
import { relativeTime } from '../lib/format';
import { useCanWrite } from '../lib/use-write-access';
import { FLOW_TEMPLATES } from '../flows/flow-templates';

function NewFlowDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const navigate = useNavigate();
  const { prefix } = runtimeConfig();
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [template, setTemplate] = useState('away-message');
  const create = useMutation({
    mutationFn: () =>
      api.post<FlowDetail>('/flows', {
        name: name.trim(),
        graph: FLOW_TEMPLATES.find((t) => t.id === template)?.graph,
      }),
    onSuccess: (flow) => {
      void queryClient.invalidateQueries({ queryKey: ['flows'] });
      navigate(`${prefix}/flows/${flow.id}`);
    },
  });
  return (
    <Dialog open={open} onClose={onClose} title="New flow">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) create.mutate();
        }}
        noValidate
      >
        <TextField
          label="Name"
          value={name}
          autoFocus
          maxLength={80}
          onChange={(e) => setName(e.target.value)}
          placeholder="Price enquiry reply"
        />
        <fieldset>
          <legend className="text-sm font-medium text-ink">Start from</legend>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {FLOW_TEMPLATES.map((t) => (
              <label
                key={t.id}
                className={`flex min-h-11 cursor-pointer gap-3 rounded-md border p-3 text-sm ${template === t.id ? 'border-ink bg-canvas' : 'border-line'}`}
              >
                <input
                  type="radio"
                  name="template"
                  className="mt-1 h-4 w-4"
                  checked={template === t.id}
                  onChange={() => setTemplate(t.id)}
                />
                <span>
                  <span className="block font-medium text-ink">{t.name}</span>
                  <span className="block text-muted">{t.description}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        {create.error instanceof ApiError ? (
          <Banner tone="danger" title={create.error.message} />
        ) : null}
        <div className="flex justify-end gap-3">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={create.isPending} disabled={!name.trim()}>
            Create flow
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

export function FlowsPage() {
  const { prefix } = runtimeConfig();
  const canWrite = useCanWrite();
  const queryClient = useQueryClient();
  const [filters, setFilters] = useUrlFilters({ tab: 'active', q: '' });
  const tab = (['active', 'draft', 'archived'].includes(filters.tab) ? filters.tab : 'active') as
    | 'active'
    | 'draft'
    | 'archived';
  const search = filters.q;
  const toast = useToast();
  const archived = tab === 'archived';
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<FlowSummary | null>(null);
  const list = useQuery({
    queryKey: ['flows', tab],
    queryFn: () => api.get<{ items: FlowSummary[] }>(`/flows?state=${tab}`),
  });
  const unarchive = useMutation({
    mutationFn: (id: string) => api.post<FlowDetail>(`/flows/${id}/unarchive`, {}),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['flows'] });
      toast.show('Flow unarchived. It is a draft until you publish it.');
    },
    onError: (e) => toast.show(e instanceof Error ? e.message : 'Could not unarchive.', 'danger'),
  });
  const rows = (list.data?.items ?? []).filter(
    (f) => !search.trim() || f.name.toLowerCase().includes(search.trim().toLowerCase()),
  );
  const duplicate = useMutation({
    mutationFn: (id: string) => api.post<FlowDetail>(`/flows/${id}/duplicate`, {}),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['flows'] });
      toast.show('Flow duplicated as a draft.');
    },
    onError: (e) => toast.show(e instanceof Error ? e.message : 'Could not duplicate.', 'danger'),
  });
  return (
    <div>
      <PageHeader
        title="Flows"
        helper="Build automations on a canvas. A flow starts from a trigger, such as a message, and follows the steps you connect."
      />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex gap-2" role="group" aria-label="Show">
            {(['active', 'draft', 'archived'] as const).map((t) => (
              <button
                key={t}
                type="button"
                aria-pressed={tab === t}
                onClick={() => setFilters({ tab: t })}
                className={`min-h-11 rounded-md border px-4 text-sm font-medium ${tab === t ? 'border-ink bg-ink text-surface' : 'border-line-strong bg-surface text-ink'}`}
              >
                {t === 'active' ? 'Active' : t === 'draft' ? 'Drafts' : 'Archived'}
              </button>
            ))}
          </div>
          <label className="sr-only" htmlFor="flow-search">
            Search flows
          </label>
          <input
            id="flow-search"
            type="search"
            value={search}
            onChange={(e) => setFilters({ q: e.target.value })}
            placeholder="Search flows"
            className="min-h-11 rounded-md border border-line-strong bg-surface px-3 text-base text-ink"
          />
        </div>
        {canWrite ? (
          <Button icon={Plus} onClick={() => setCreating(true)}>
            New flow
          </Button>
        ) : null}
      </div>
      <DataTable
        caption="Flows"
        rows={rows}
        rowKey={(f) => f.id}
        loading={list.isPending}
        error={list.error}
        onRetry={() => void list.refetch()}
        empty={
          <>
            <p>
              {search
                ? 'No flow matches that search.'
                : archived
                  ? 'No archived flows.'
                  : tab === 'draft'
                    ? 'No drafts.'
                    : 'No live flows yet.'}
            </p>
            {tab === 'active' && !search && canWrite ? (
              <p className="mt-1 text-sm text-muted">
                Start from a template, such as an away message or an AI answer with a fallback.
              </p>
            ) : null}
          </>
        }
        columns={[
          {
            key: 'name',
            header: 'Name',
            rowHeader: true,
            cell: (f) => (
              <>
                <Link to={`${prefix}/flows/${f.id}`} className="text-link">
                  {f.name}
                </Link>
                {f.description ? (
                  <span className="block font-normal text-muted">{f.description}</span>
                ) : null}
              </>
            ),
          },
          {
            key: 'trigger',
            header: 'Starts from',
            cell: (f) =>
              f.triggerType
                ? (FLOW_SPECS[f.triggerType as FlowNodeType]?.label ?? f.triggerType)
                : 'No trigger',
          },
          {
            key: 'session',
            header: 'Runs on',
            cell: (f) => (f.scope === 'session' ? 'One session' : 'Every session'),
          },
          {
            key: 'status',
            header: 'Status',
            cell: (f) =>
              f.archived ? (
                <StatusPill tone="neutral">Archived</StatusPill>
              ) : f.published ? (
                <StatusPill tone={f.hasChanges ? 'warn' : 'ok'}>
                  {f.hasChanges ? 'Live, unpublished changes' : 'Live'}
                </StatusPill>
              ) : (
                <StatusPill tone="neutral">Draft</StatusPill>
              ),
          },
          {
            key: 'runs',
            header: 'Last 24 hours',
            cell: (f) => (
              <span className="tabular-nums">
                {f.started24h} runs{f.failed24h ? `, ${f.failed24h} failed` : ''}
              </span>
            ),
          },
          {
            key: 'changed',
            header: 'Changed',
            cell: (f) => <span className="text-muted">{relativeTime(f.updatedAt)}</span>,
          },
          {
            key: 'actions',
            header: '',
            align: 'right',
            cell: (f) => (
              <div className="flex justify-end gap-1">
                {canWrite && f.archived ? (
                  <Button
                    variant="secondary"
                    loading={unarchive.isPending && unarchive.variables === f.id}
                    onClick={() => unarchive.mutate(f.id)}
                  >
                    Unarchive
                  </Button>
                ) : null}
                {canWrite ? (
                  <Button
                    variant="secondary"
                    icon={Copy}
                    aria-label={`Duplicate ${f.name}`}
                    loading={duplicate.isPending && duplicate.variables === f.id}
                    onClick={() => duplicate.mutate(f.id)}
                  />
                ) : null}
                {canWrite ? (
                  <span
                    title={
                      f.archived
                        ? undefined
                        : 'Archive the flow first. Only archived flows can be deleted.'
                    }
                  >
                    <Button
                      variant="danger"
                      icon={Trash2}
                      aria-label={
                        f.archived ? `Delete ${f.name}` : `Delete ${f.name} (archive it first)`
                      }
                      disabled={!f.archived}
                      onClick={() => setDeleting(f)}
                    />
                  </span>
                ) : null}
              </div>
            ),
          },
        ]}
      />
      {creating ? <NewFlowDialog open onClose={() => setCreating(false)} /> : null}
      {deleting ? (
        <ConfirmDialog
          open
          onClose={() => setDeleting(null)}
          title={`Delete ${deleting.name}?`}
          description="The flow, its runs and its remembered values are removed for good."
          action="flow.delete"
          targetId={deleting.id}
          confirmLabel="Delete flow"
          run={async (token) => {
            await api.del(`/flows/${deleting.id}`, { confirm: token });
            void queryClient.invalidateQueries({ queryKey: ['flows'] });
          }}
        />
      ) : null}
    </div>
  );
}
