import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import type { Settings, SettingsView } from '@allov/shared';
import { Banner } from '../components/banner';
import { Button } from '../components/button';
import { Card } from '../components/card';
import { ConfirmDialog } from '../components/confirm-dialog';
import { TextField } from '../components/field';
import { ModelCombobox } from '../components/model-combobox';
import { Toggle } from '../components/toggle';
import { ApiError, api } from '../lib/api';
import { useAiModels } from '../lib/use-ai-models';
import { useCanWrite } from '../lib/use-write-access';
import { Num, SectionCard } from './settings-section';

type F = Settings['flows'];

export function FlowLimitsCard({ view }: { view: SettingsView }) {
  return (
    <SectionCard
      title="Automation"
      description="Limits that keep flows safe and cheap to run. A flow can ask for less than these, never more. Each flow keeps at most 6 saved runs per kind, and only the kinds it turns on."
      view={view}
      build={(d) => ({ flows: d.flows })}
    >
      {(d, set, off) => {
        const f = d.flows;
        const put = (patch: Partial<F>) => set({ ...d, flows: { ...f, ...patch } });
        const n = (label: string, key: keyof F, min: number, max: number, helper?: string) => (
          <Num
            label={label}
            helper={helper}
            value={f[key]}
            min={min}
            max={max}
            disabled={off}
            onChange={(v) => put({ [key]: v })}
          />
        );
        return (
          <div className="grid gap-4 sm:grid-cols-2">
            {n('Steps in one flow', 'maxNodes', 5, 300)}
            {n('Default run time (minutes)', 'defaultTimeoutMinutes', 1, 1440)}
            {n('Longest run time (minutes)', 'maxTimeoutMinutes', 1, 1440)}
            {n('Steps in one run', 'maxSteps', 10, 5000, 'A run that goes past this is stopped.')}
            {n('Runs at the same time', 'maxConcurrentRuns', 1, 500, 'More runs wait in line.')}
            {n('Flow calls inside flow calls', 'maxCallDepth', 1, 8)}
            {n('HTTP request time (seconds)', 'httpTimeoutSeconds', 1, 120)}
            {n('HTTP answer size (KB)', 'httpMaxResponseKb', 1, 4096)}
            {n('Memory lasts by default (hours)', 'memoryDefaultExpiryHours', 1, 720)}
            {n(
              'Memory lasts at most (hours)',
              'memoryMaxExpiryHours',
              1,
              720,
              'Never more than 720 hours.',
            )}
            {n('Longest memory key (bytes)', 'memoryMaxKeyBytes', 8, 256)}
            {n('Largest remembered value (bytes)', 'memoryMaxValueBytes', 64, 65536)}
            {n('Remembered values per chat', 'memoryMaxKeysPerChat', 1, 500)}
            {n('Remembered values in total', 'memoryMaxKeysTotal', 10, 100000)}
            {n('Earlier messages an AI step may read', 'maxAiHistory', 0, 100)}
          </div>
        );
      }}
    </SectionCard>
  );
}

export function AiCard({ view, workspaceId }: { view: SettingsView; workspaceId: string }) {
  const queryClient = useQueryClient();
  const canWrite = useCanWrite();
  const [baseUrl, setBaseUrl] = useState(view.values.ai.baseUrl);
  const [model, setModel] = useState(view.values.ai.model);
  const [priv, setPriv] = useState(view.values.ai.allowPrivateNetwork);
  const [key, setKey] = useState('');
  const [confirming, setConfirming] = useState(false);
  const catalog = useAiModels();
  const loadCatalog = catalog.load;
  // The list loads after the person leaves the endpoint or key field, not on every keystroke.
  const loadModels = () => {
    if (baseUrl.trim() && (key || view.aiKeySet)) void catalog.load(baseUrl, key || undefined);
  };
  useEffect(() => {
    if (view.values.ai.baseUrl && view.aiKeySet) void loadCatalog(view.values.ai.baseUrl);
  }, [view.values.ai.baseUrl, view.aiKeySet, loadCatalog]);
  useEffect(() => {
    setBaseUrl(view.values.ai.baseUrl);
    setModel(view.values.ai.model);
    setPriv(view.values.ai.allowPrivateNetwork);
  }, [view.values.ai]);
  const patch = () => ({
    ai: { baseUrl: baseUrl.trim(), model: model.trim(), allowPrivateNetwork: priv },
    ...(key ? { aiApiKey: key } : {}),
  });
  const save = useMutation({
    mutationFn: (confirm?: string) =>
      api.patch<SettingsView>('/settings', patch(), confirm ? { confirm } : undefined),
    onSuccess: (next) => {
      queryClient.setQueryData(['settings'], next);
      setKey('');
    },
  });
  const clear = useMutation({
    mutationFn: () => api.patch<SettingsView>('/settings', { aiApiKey: '' }),
    onSuccess: (next) => queryClient.setQueryData(['settings'], next),
  });
  const test = useMutation({
    mutationFn: () => api.post<{ ok: boolean; message: string }>('/settings/ai/test'),
  });
  const needsConfirm = priv && !view.values.ai.allowPrivateNetwork;
  return (
    <Card
      title="Integrations: AI"
      description="Any OpenAI compatible endpoint, for AI reply steps in flows. Your key is stored encrypted and never shown again."
    >
      <form
        className="space-y-4"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (needsConfirm) setConfirming(true);
          else save.mutate(undefined);
        }}
      >
        <TextField
          label="Endpoint"
          placeholder="https://api.openai.com/v1"
          value={baseUrl}
          disabled={!canWrite}
          onChange={(e) => setBaseUrl(e.target.value)}
          onBlur={loadModels}
          info="The web address of your AI provider. It usually ends in /v1. Models are loaded from it."
          helper="The address that ends in /v1, or the full /chat/completions address."
        />
        <TextField
          label="API key"
          type="password"
          autoComplete="new-password"
          value={key}
          disabled={!canWrite}
          placeholder={view.aiKeySet ? 'Saved. Type to replace.' : ''}
          onChange={(e) => setKey(e.target.value)}
          onBlur={loadModels}
          info="The secret that lets AllovWapp use your AI account. It is stored encrypted and is never shown again."
        />
        <div>
          <ModelCombobox
            label="Default model"
            info="The model AI steps use unless a step picks another one. Pick it from the list, then Save."
            value={model}
            onChange={setModel}
            models={catalog.models}
            listAvailable={catalog.listAvailable}
            loading={catalog.loading}
            disabled={!canWrite}
            helper="A step can use a different model."
          />
          <div className="mt-2 flex flex-wrap items-center gap-3">
            {canWrite ? (
              <Button
                variant="secondary"
                loading={catalog.loading}
                disabled={!baseUrl.trim() || !(key || view.aiKeySet)}
                onClick={loadModels}
              >
                Refresh models
              </Button>
            ) : null}
            {catalog.message ? (
              <p
                role="status"
                className={`text-sm ${catalog.message.ok ? 'text-ok' : 'text-muted'}`}
              >
                {catalog.message.text}
              </p>
            ) : null}
          </div>
        </div>
        <Toggle
          label="Allow a private network address"
          info="Lets AI steps reach a model on your own network. Leave it off for cloud providers."
          checked={priv}
          disabled={!canWrite}
          onChange={setPriv}
          help="Turn on only to reach a model that runs on your own network. Cloud metadata addresses stay blocked. Needs your password to switch on."
        />
        {save.error instanceof ApiError ? (
          <Banner tone="warning" title={save.error.message} />
        ) : null}
        {save.isSuccess ? <Banner tone="success" title="Saved" /> : null}
        {test.data ? (
          <Banner tone={test.data.ok ? 'success' : 'danger'} title={test.data.message} />
        ) : null}
        {canWrite ? (
          <div className="flex flex-wrap gap-3">
            <Button type="submit" loading={save.isPending}>
              Save
            </Button>
            <Button variant="secondary" loading={test.isPending} onClick={() => test.mutate()}>
              Test connection
            </Button>
            {view.aiKeySet ? (
              <Button variant="secondary" loading={clear.isPending} onClick={() => clear.mutate()}>
                Remove the saved key
              </Button>
            ) : null}
          </div>
        ) : null}
      </form>
      {confirming ? (
        <ConfirmDialog
          open
          onClose={() => setConfirming(false)}
          title="Allow a private network address?"
          description="AI steps will be able to reach addresses on private networks. Only do this for a model you run yourself."
          action="settings.ai_private_network"
          targetId={workspaceId}
          confirmLabel="Allow"
          run={async (token) => {
            await save.mutateAsync(token);
          }}
        />
      ) : null}
    </Card>
  );
}

export function FlowSecretsCard({ view }: { view: SettingsView }) {
  const queryClient = useQueryClient();
  const canWrite = useCanWrite();
  const [name, setName] = useState('');
  const [value, setValue] = useState('');
  const validName = /^[A-Za-z_][A-Za-z0-9_]{0,39}$/.test(name);
  const save = useMutation({
    mutationFn: (body: Record<string, string>) =>
      api.patch<SettingsView>('/settings', { flowSecrets: body }),
    onSuccess: (next) => {
      queryClient.setQueryData(['settings'], next);
      setName('');
      setValue('');
    },
  });
  return (
    <Card
      title="Integrations: flow secrets"
      description="Keys and tokens for HTTP steps. Use one as {{secrets.NAME}} in a header. Values are stored encrypted, never shown again, and removed from run logs."
    >
      {view.flowSecretNames.length ? (
        <ul className="mb-4 divide-y divide-line rounded-md border border-line">
          {view.flowSecretNames.map((n) => (
            <li key={n} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
              <span className="font-mono text-ink">{n}</span>
              {canWrite ? (
                <Button variant="danger" onClick={() => save.mutate({ [n]: '' })}>
                  Remove
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mb-4 text-sm text-muted">No secrets yet.</p>
      )}
      {canWrite ? (
        <form
          className="space-y-3"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (validName && value) save.mutate({ [name]: value });
          }}
        >
          <TextField
            label="Name"
            info="Flows use the secret by this name."
            value={name}
            onChange={(e) => setName(e.target.value)}
            helper="Letters, digits and underscores, for example SHOP_API_KEY."
            error={
              name && !validName
                ? 'Use letters, digits and underscores, starting with a letter.'
                : undefined
            }
          />
          <TextField
            label="Value"
            info="Stored encrypted and never shown again."
            type="password"
            autoComplete="new-password"
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
          {save.error instanceof ApiError ? (
            <Banner tone="warning" title={save.error.message} />
          ) : null}
          <Button type="submit" loading={save.isPending} disabled={!validName || !value}>
            Save secret
          </Button>
        </form>
      ) : null}
    </Card>
  );
}
